import { describe, expect, test } from 'bun:test';
import type { CS2sh } from '../src/lib/@typings/CS2shTypes';
import { computeChange, cs2shVariant, formatPercentChange, isCS2shErrorCode, parseCS2shHistory, parseCS2shSummary, resolveCS2shCurrency, variantFromStyle } from '../src/lib/util/cs2sh';
import { getCS2shURL } from '../src/lib/util/market_urls';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function listingItem(market_hash_name: string, badges?: string[], phase?: string) {
	return { market_hash_name, badges, phase } as Parameters<typeof cs2shVariant>[0];
}

describe('cs2shVariant', () => {
	const blueGemItems = ['AK-47 | Case Hardened (Field-Tested)', 'Five-SeveN | Case Hardened (Minimal Wear)'];
	const fireIceItems = ['★ Bayonet | Marble Fade (Factory New)', '★ Flip Knife | Marble Fade (Factory New)', '★ Gut Knife | Marble Fade (Minimal Wear)', '★ Karambit | Marble Fade (Factory New)'];

	for (const name of blueGemItems) {
		test(`names each blue gem tier on ${name}`, () => {
			expect(cs2shVariant(listingItem(name, ['blue_gem_1']))).toBe('Tier 1');
			expect(cs2shVariant(listingItem(name, ['blue_gem_2']))).toBe('Tier 2');
			expect(cs2shVariant(listingItem(name, ['blue_gem_3']))).toBe('Tier 3');
		});
	}

	for (const name of fireIceItems) {
		test(`names each fire and ice rank on ${name}`, () => {
			expect(cs2shVariant(listingItem(name, ['fi_max_1']))).toBe('1st');
			expect(cs2shVariant(listingItem(name, ['fi_max_2']))).toBe('2nd');
			expect(cs2shVariant(listingItem(name, ['fi_max_3']))).toBe('3rd');
		});
	}

	test('matches StatTrak, Souvenir and knife names by their finish', () => {
		expect(cs2shVariant(listingItem('StatTrak™ AK-47 | Case Hardened (Battle-Scarred)', ['blue_gem_1']))).toBe('Tier 1');
		expect(cs2shVariant(listingItem('Souvenir Five-SeveN | Case Hardened (Field-Tested)', ['blue_gem_2']))).toBe('Tier 2');
		expect(cs2shVariant(listingItem('★ StatTrak™ Karambit | Marble Fade (Factory New)', ['fi_max_1']))).toBe('1st');
	});

	test('ignores badges on items cs2.sh does not classify from CSFloat', () => {
		expect(cs2shVariant(listingItem('★ Karambit | Case Hardened (Field-Tested)', ['blue_gem_1']))).toBeNull();
		expect(cs2shVariant(listingItem('★ Butterfly Knife | Marble Fade (Factory New)', ['fi_max_1']))).toBeNull();
		expect(cs2shVariant(listingItem('AK-47 | Redline (Field-Tested)', ['blue_gem_1']))).toBeNull();
	});

	test("ignores the other family's badges and unknown badge codes", () => {
		expect(cs2shVariant(listingItem('AK-47 | Case Hardened (Field-Tested)', ['fi_max_1']))).toBeNull();
		expect(cs2shVariant(listingItem('★ Karambit | Marble Fade (Factory New)', ['blue_gem_1']))).toBeNull();
		expect(cs2shVariant(listingItem('AK-47 | Case Hardened (Field-Tested)', ['blue_gem_4']))).toBeNull();
	});

	test('returns the base item without badges', () => {
		expect(cs2shVariant(listingItem('AK-47 | Case Hardened (Field-Tested)'))).toBeNull();
		expect(cs2shVariant(listingItem('★ Karambit | Marble Fade (Factory New)', []))).toBeNull();
	});

	test('returns the base item for conflicting badges, and one variant for repeated ones', () => {
		expect(cs2shVariant(listingItem('AK-47 | Case Hardened (Field-Tested)', ['blue_gem_1', 'blue_gem_2']))).toBeNull();
		expect(cs2shVariant(listingItem('★ Karambit | Marble Fade (Factory New)', ['fi_max_1', 'fi_max_3']))).toBeNull();
		expect(cs2shVariant(listingItem('AK-47 | Case Hardened (Field-Tested)', ['blue_gem_1', 'blue_gem_1']))).toBe('Tier 1');
	});

	test('takes the phase first', () => {
		expect(cs2shVariant(listingItem('★ Karambit | Doppler (Factory New)', undefined, 'Sapphire'))).toBe('Sapphire');
		expect(cs2shVariant(listingItem('★ Karambit | Gamma Doppler (Factory New)', undefined, 'Emerald'))).toBe('Emerald');
		expect(cs2shVariant(listingItem('★ Karambit | Doppler (Factory New)', ['fi_max_1'], 'Phase 2'))).toBe('Phase 2');
	});
});

describe('variantFromStyle', () => {
	test('passes a Doppler phase through', () => {
		expect(variantFromStyle('Phase 3')).toBe('Phase 3');
		expect(variantFromStyle('Black Pearl')).toBe('Black Pearl');
	});

	test('returns null for vanilla and no style', () => {
		expect(variantFromStyle('Vanilla')).toBeNull();
		expect(variantFromStyle('')).toBeNull();
		expect(variantFromStyle(null)).toBeNull();
		expect(variantFromStyle(undefined)).toBeNull();
	});
});

describe('getCS2shURL', () => {
	test('slugs the base item', () => {
		expect(getCS2shURL('StatTrak™ AK-47 | Redline (Field-Tested)')).toBe('https://cs2.sh/item/stattrak-ak-47-redline-field-tested?utm_source=betterfloat');
		expect(getCS2shURL('★ Karambit | Doppler (Factory New)', null)).toBe('https://cs2.sh/item/karambit-doppler-factory-new?utm_source=betterfloat');
	});

	test('appends a phase', () => {
		expect(getCS2shURL('★ StatTrak™ Karambit | Doppler (Factory New)', 'Phase 1')).toBe('https://cs2.sh/item/stattrak-karambit-doppler-factory-new-phase-1?utm_source=betterfloat');
		expect(getCS2shURL('★ Karambit | Gamma Doppler (Factory New)', 'Emerald')).toBe('https://cs2.sh/item/karambit-gamma-doppler-factory-new-emerald?utm_source=betterfloat');
	});

	test('appends a badge variant', () => {
		expect(getCS2shURL('AK-47 | Case Hardened (Field-Tested)', 'Tier 1')).toBe('https://cs2.sh/item/ak-47-case-hardened-field-tested-tier-1?utm_source=betterfloat');
		expect(getCS2shURL('★ Karambit | Marble Fade (Factory New)', '1st')).toBe('https://cs2.sh/item/karambit-marble-fade-factory-new-1st?utm_source=betterfloat');
	});
});

describe('formatPercentChange', () => {
	test('rounds to two decimals and signs the result', () => {
		expect(formatPercentChange(1.234)).toBe('+1.23%');
		expect(formatPercentChange(1.235)).toBe('+1.24%');
		expect(formatPercentChange(-2.5)).toBe('-2.50%');
		expect(formatPercentChange(12)).toBe('+12.00%');
	});

	test('shows a change that rounds to zero without a sign', () => {
		expect(formatPercentChange(0)).toBe('0.00%');
		expect(formatPercentChange(0.004)).toBe('0.00%');
		expect(formatPercentChange(-0.004)).toBe('0.00%');
	});
});

describe('resolveCS2shCurrency', () => {
	test('requests a currency cs2.sh converts itself', () => {
		expect(resolveCS2shCurrency('EUR', 0.92)).toEqual({ currency: 'EUR', factor: 1 });
		expect(resolveCS2shCurrency('usd', 1)).toEqual({ currency: 'USD', factor: 1 });
	});

	test('falls back to USD and the site rate for any other currency', () => {
		expect(resolveCS2shCurrency('PLN', 3.95)).toEqual({ currency: 'USD', factor: 3.95 });
		expect(resolveCS2shCurrency('BRL', 0)).toEqual({ currency: 'USD', factor: 1 });
		expect(resolveCS2shCurrency('BRL', -1)).toEqual({ currency: 'USD', factor: 1 });
	});
});

describe('computeChange', () => {
	const now = Date.UTC(2026, 10, 1);
	const row = (t: number, price: number): CS2sh.PriceRow => [t, price, null];

	test('compares the newest price with the last row at or before the window start', () => {
		const rows = [row(now - 2 * DAY, 80), row(now - DAY - 4 * HOUR, 90), row(now - DAY + 4 * HOUR, 95), row(now, 100)];
		expect(computeChange(rows, DAY)).toBeCloseTo(((100 - 90) / 90) * 100);
	});

	test('takes a row exactly at the window start', () => {
		const rows = [row(now - DAY, 50), row(now - 12 * HOUR, 70), row(now, 75)];
		expect(computeChange(rows, DAY)).toBe(50);
	});

	test('returns null when the history does not reach back that far', () => {
		expect(computeChange([row(now - 12 * HOUR, 50), row(now, 75)], DAY)).toBeNull();
		expect(computeChange([row(now, 75)], DAY)).toBeNull();
		expect(computeChange([], DAY)).toBeNull();
	});

	test('returns null for a reference price of zero', () => {
		expect(computeChange([row(now - DAY, 0), row(now, 75)], DAY)).toBeNull();
	});
});

describe('parseCS2shSummary', () => {
	const summary = {
		name: 'AK-47 | Redline (Field-Tested)',
		variant: null,
		currency: 'USD',
		as_of: 1,
		price: 20.25,
		listings: 100,
		price_at: 1,
		change: { '24h': 0.95, '7d': null, '30d': -14.34 },
		sparkline_7d: [21, 20.9],
	};

	test('keeps a valid summary and drops unknown fields', () => {
		expect(parseCS2shSummary({ ...summary, url: 'javascript:alert(1)', extra: '<img>' })).toEqual(summary as CS2sh.Summary);
	});

	test('rejects wrong types, non-finite numbers, unknown enums and oversized arrays', () => {
		expect(parseCS2shSummary(null)).toBeNull();
		expect(parseCS2shSummary([])).toBeNull();
		expect(parseCS2shSummary({ ...summary, price: '<img src=x onerror=alert(1)>' })).toBeNull();
		expect(parseCS2shSummary({ ...summary, sparkline_7d: [1, Number.NaN] })).toBeNull();
		expect(parseCS2shSummary({ ...summary, currency: 'XYZ' })).toBeNull();
		expect(parseCS2shSummary({ ...summary, name: 'x'.repeat(300) })).toBeNull();
		expect(parseCS2shSummary({ ...summary, sparkline_7d: Array(1000).fill(1) })).toBeNull();
		expect(parseCS2shSummary({ ...summary, change: null })).toBeNull();
	});
});

describe('parseCS2shHistory', () => {
	const history = {
		name: 'AK-47 | Redline (Field-Tested)',
		variant: null,
		source: 'csfloat',
		range: '1M',
		interval: '4h',
		currency: 'EUR',
		as_of: 1,
		prices: {
			columns: ['t', 'price', 'listings'],
			rows: [
				[1, 20, 5],
				[2, 21, null],
			],
			last_is_live: true,
		},
		daily: { columns: ['t', 'sale_volume', 'supply'], rows: [[1, null, 10]] },
	};

	test('keeps a valid history', () => {
		expect(parseCS2shHistory(history)).toEqual(history as CS2sh.History);
	});

	test('rejects malformed rows and unknown enums', () => {
		expect(parseCS2shHistory({ ...history, prices: { ...history.prices, rows: [[1, null, 5]] } })).toBeNull();
		expect(parseCS2shHistory({ ...history, prices: { ...history.prices, rows: [[1, 20]] } })).toBeNull();
		expect(parseCS2shHistory({ ...history, prices: { ...history.prices, rows: [[1, '20', 5]] } })).toBeNull();
		expect(parseCS2shHistory({ ...history, prices: { ...history.prices, last_is_live: 'yes' } })).toBeNull();
		expect(parseCS2shHistory({ ...history, interval: '1m' })).toBeNull();
		expect(parseCS2shHistory({ ...history, source: 'buff' })).toBeNull();
	});
});

describe('isCS2shErrorCode', () => {
	test('accepts known codes only', () => {
		expect(isCS2shErrorCode('not_found')).toBe(true);
		expect(isCS2shErrorCode('forbidden')).toBe(true);
		expect(isCS2shErrorCode('<script>')).toBe(false);
		expect(isCS2shErrorCode(undefined)).toBe(false);
	});
});
