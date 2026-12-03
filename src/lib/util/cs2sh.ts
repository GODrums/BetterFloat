import type { CS2sh } from '~lib/@typings/CS2shTypes';
import type { CSFloat, DopplerPhase, ItemStyle } from '~lib/@typings/FloatTypes';

const CS2SH_CURRENCIES: readonly CS2sh.Currency[] = ['AUD', 'CAD', 'CHF', 'CNY', 'EUR', 'GBP', 'JPY', 'NZD', 'SGD', 'USD'];

type BadgeFamily = 'blue_gem' | 'fi_max';

// The same rules as cs2.sh's CSFloat collector (csfloat_variant_ask_collection.py: SUPPORTED, BADGE_CODES).
// cs2.sh's other variants are classified on other marketplaces, so CSFloat listings of those stay the base item.
const BADGE_FAMILIES: Record<string, BadgeFamily> = {
	'AK-47 | Case Hardened': 'blue_gem',
	'Five-SeveN | Case Hardened': 'blue_gem',
	'Bayonet | Marble Fade': 'fi_max',
	'Flip Knife | Marble Fade': 'fi_max',
	'Gut Knife | Marble Fade': 'fi_max',
	'Karambit | Marble Fade': 'fi_max',
};
const BADGE_VARIANTS: Record<string, string> = {
	blue_gem_1: 'Tier 1',
	blue_gem_2: 'Tier 2',
	blue_gem_3: 'Tier 3',
	fi_max_1: '1st',
	fi_max_2: '2nd',
	fi_max_3: '3rd',
};

export function variantBadgeFamily(marketHashName: string): BadgeFamily | undefined {
	const [finish = ''] = marketHashName
		.replace(/^★ /, '')
		.replace(/^StatTrak™ /, '')
		.replace(/^Souvenir /, '')
		.split(' (');
	return BADGE_FAMILIES[finish];
}

export function cs2shVariant(item: Pick<CSFloat.Item, 'market_hash_name' | 'phase' | 'badges'>): string | null {
	if (item.phase) return item.phase;
	const family = variantBadgeFamily(item.market_hash_name);
	if (!family) return null;
	const [variant, ...conflicting] = new Set(item.badges?.filter((badge) => badge.startsWith(`${family}_`) && badge in BADGE_VARIANTS).map((badge) => BADGE_VARIANTS[badge]));
	return conflicting.length === 0 ? (variant ?? null) : null;
}

export function variantFromStyle(style: ItemStyle | null | undefined): DopplerPhase | null {
	return style && style !== 'Vanilla' ? style : null;
}

export function resolveCS2shCurrency(userCurrency: string, usdRate: number): { currency: CS2sh.Currency; factor: number } {
	const upper = userCurrency.toUpperCase();
	if (CS2SH_CURRENCIES.includes(upper as CS2sh.Currency)) {
		return { currency: upper as CS2sh.Currency, factor: 1 };
	}
	return { currency: 'USD', factor: usdRate > 0 ? usdRate : 1 };
}

export function formatPercentChange(change: number) {
	const rounded = Math.round(change * 100) / 100;
	if (rounded === 0) return '0.00%';
	return `${rounded > 0 ? '+' : '-'}${Math.abs(rounded).toFixed(2)}%`;
}

export function changeTrend(change: number | null): 'up' | 'down' | 'flat' {
	if (change === null) return 'flat';
	const rounded = Math.round(change * 100) / 100;
	if (rounded > 0) return 'up';
	if (rounded < 0) return 'down';
	return 'flat';
}

export function computeChange(rows: CS2sh.PriceRow[], windowMs: number): number | null {
	const last = rows.at(-1);
	if (!last || rows.length < 2) return null;
	const [lastTime, lastPrice] = last;
	const target = lastTime - windowMs;
	const reference = rows.findLast((row) => row !== last && row[0] <= target);
	if (!reference || reference[1] <= 0) return null;
	return ((lastPrice - reference[1]) / reference[1]) * 100;
}

export function buildSparklineSvg(values: number[], { width, height, color }: { width: number; height: number; color: string }) {
	if (values.length < 2) return '';
	const min = Math.min(...values);
	const max = Math.max(...values);
	const span = max - min || 1;
	const padding = 2;
	const step = (width - padding * 2) / (values.length - 1);
	const points = values.map((value, index) => {
		const x = padding + index * step;
		const y = padding + (1 - (value - min) / span) * (height - padding * 2);
		return `${x.toFixed(1)},${y.toFixed(1)}`;
	});
	const area = `${padding},${height} ${points.join(' ')} ${(padding + (values.length - 1) * step).toFixed(1)},${height}`;
	const gradientId = `bf-spark-${Math.random().toString(36).slice(2, 8)}`;
	return `<svg class="bf-sparkline" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
		<defs><linearGradient id="${gradientId}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity="0.25"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
		<polygon points="${area}" fill="url(#${gradientId})"/>
		<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
	</svg>`;
}
