import betterfloatLogo from '@@/assets/icon.png?inline';
import { html } from 'common-tags';
import type { CS2sh } from '~lib/@typings/CS2shTypes';
import type { Extension } from '~lib/@typings/ExtensionTypes';
import type { ItemStyle } from '~lib/@typings/FloatTypes';
import { getMarketID } from '~lib/handlers/mappinghandler';
import { buildSparklineSvg, changeTrend, formatPercentChange, resolveCS2shCurrency, variantFromStyle } from './cs2sh';
import { AvailableMarketSources, ICON_CS2SH, ICON_PRICEMPIRE, MarketSource, WEBSITE_URL } from './globals';
import { CurrencyFormatter } from './helperfunctions';
import { getCS2shURL, getMarketURL } from './market_urls';
import { fetchCS2shSummary, fetchMarketComparisonData } from './messaging';

type CacheEntry = {
	data: Extension.APIMarketResponse;
	timestamp: number;
};

const CACHE_TTL = 15 * 60 * 1000; // 15 minutes
const SHOW_DELAY = 200;
const HIDE_GRACE = 150;
const DEFAULT_POPOVER_MAX_HEIGHT = 360;
// Keep the popover readable below the trigger before we give up and flip it above.
const MIN_POPOVER_HEIGHT_BEFORE_FLIP = 200;

const cache = new Map<string, CacheEntry>();
let renderCount = 0;

let popoverEl: HTMLDivElement | null = null;
let showTimer: ReturnType<typeof setTimeout> | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let hideAnimation: Animation | null = null;
let currentTrigger: HTMLElement | null = null;

const ENTER_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
const EXIT_EASING = 'cubic-bezier(0.4, 0, 1, 1)';

function getPopover(): HTMLDivElement {
	if (popoverEl) return popoverEl;

	popoverEl = document.createElement('div');
	popoverEl.className = 'bf-market-popover';
	popoverEl.setAttribute('popover', 'manual');
	popoverEl.addEventListener('mouseenter', () => cancelHide());
	popoverEl.addEventListener('mouseleave', () => scheduleHide());
	popoverEl.addEventListener('click', (e) => {
		const row = (e.target as HTMLElement).closest<HTMLElement>('tr[data-href]');
		if (row?.dataset.href) {
			window.open(row.dataset.href, '_blank');
		}
	});
	document.body.appendChild(popoverEl);
	return popoverEl;
}

function animateIn(el: HTMLElement) {
	// Cancel any pending exit animation
	if (hideAnimation) {
		hideAnimation.cancel();
		hideAnimation = null;
	}

	const slideY = '6px';
	el.style.transformOrigin = 'top center';

	el.animate(
		[
			{ opacity: 0, transform: `translateY(${slideY}) scale(0.97)` },
			{ opacity: 1, transform: 'translateY(0) scale(1)' },
		],
		{ duration: 180, easing: ENTER_EASING, fill: 'forwards' }
	);
}

function animateOut(el: HTMLElement): Promise<void> {
	return new Promise((resolve) => {
		const slideY = '6px';

		hideAnimation = el.animate(
			[
				{ opacity: 1, transform: 'translateY(0) scale(1)' },
				{ opacity: 0, transform: `translateY(${slideY}) scale(0.97)` },
			],
			{ duration: 120, easing: EXIT_EASING, fill: 'forwards' }
		);
		hideAnimation.onfinish = () => {
			hideAnimation = null;
			resolve();
		};
		hideAnimation.oncancel = () => {
			hideAnimation = null;
			resolve();
		};
	});
}

function animateHeight(el: HTMLElement, updateFn: () => void): Promise<void> {
	const startHeight = el.offsetHeight;
	updateFn();
	const endHeight = el.offsetHeight;

	if (startHeight === endHeight || startHeight === 0) return Promise.resolve();

	return new Promise((resolve) => {
		const animation = el.animate(
			[
				{ height: `${startHeight}px`, overflow: 'clip' },
				{ height: `${endHeight}px`, overflow: 'clip' },
			],
			{
				duration: 250,
				easing: ENTER_EASING,
			}
		);
		animation.onfinish = () => resolve();
		animation.oncancel = () => resolve();
	});
}

function getPopoverSize(el: HTMLElement) {
	const rect = el.getBoundingClientRect();
	const computed = window.getComputedStyle(el);
	const maxHeight = Number.parseFloat(computed.maxHeight);
	const effectiveHeight = Number.isFinite(maxHeight) ? Math.min(el.scrollHeight, maxHeight) : el.scrollHeight;

	return {
		width: Math.max(rect.width, el.scrollWidth),
		height: Math.max(rect.height, effectiveHeight),
	};
}

function setPopoverMaxHeight(el: HTMLElement, maxHeight: number) {
	el.style.maxHeight = `${Math.max(0, maxHeight)}px`;
}

function cancelHide() {
	if (hideTimer) {
		clearTimeout(hideTimer);
		hideTimer = null;
	}
	// If exit animation is in progress, cancel it and snap back
	if (hideAnimation) {
		hideAnimation.cancel();
		hideAnimation = null;
	}
}

function cancelShow() {
	if (showTimer) {
		clearTimeout(showTimer);
		showTimer = null;
	}
}

function scheduleHide() {
	cancelHide();
	hideTimer = setTimeout(() => {
		hide();
	}, HIDE_GRACE);
}

async function hide() {
	const el = getPopover();
	currentTrigger = null;

	await animateOut(el);
	try {
		el.hidePopover();
	} catch {
		// ignore if already hidden
	}
}

function positionPopover(trigger: HTMLElement) {
	const el = getPopover();
	const rect = trigger.getBoundingClientRect();
	const viewport = window.visualViewport;
	const viewportTop = viewport?.offsetTop ?? 0;
	const viewportLeft = viewport?.offsetLeft ?? 0;
	const viewportHeight = viewport?.height ?? window.innerHeight;
	const viewportWidth = viewport?.width ?? window.innerWidth;
	const inset = 8;
	const gap = 4;

	const spaceBelow = viewportTop + viewportHeight - rect.bottom - inset;
	const spaceAbove = rect.top - viewportTop - inset;
	const availableBelow = Math.max(0, spaceBelow - gap);
	const availableAbove = Math.max(0, spaceAbove - gap);

	// Start from the default size so we can decide whether shrinking below is enough.
	setPopoverMaxHeight(el, DEFAULT_POPOVER_MAX_HEIGHT);
	const fullSize = getPopoverSize(el);

	let shouldFlip = false;
	let nextMaxHeight = DEFAULT_POPOVER_MAX_HEIGHT;
	// Prefer staying below by shrinking into the available space first.
	// Only flip once the below space would push the popover under the minimum readable height.
	if (fullSize.height > availableBelow) {
		if (availableBelow >= MIN_POPOVER_HEIGHT_BEFORE_FLIP) {
			nextMaxHeight = availableBelow;
		} else if (fullSize.height <= availableAbove) {
			shouldFlip = true;
		} else if (availableAbove >= MIN_POPOVER_HEIGHT_BEFORE_FLIP) {
			shouldFlip = true;
			nextMaxHeight = availableAbove;
		} else {
			shouldFlip = availableAbove > availableBelow;
			nextMaxHeight = shouldFlip ? availableAbove : availableBelow;
		}
	}

	setPopoverMaxHeight(el, Math.min(DEFAULT_POPOVER_MAX_HEIGHT, nextMaxHeight));
	const popoverSize = getPopoverSize(el);

	let top = shouldFlip ? rect.top - popoverSize.height - gap : rect.bottom + gap;
	let left = rect.left + rect.width / 2 - popoverSize.width / 2;

	const minTop = viewportTop + inset;
	const maxTop = Math.max(minTop, viewportTop + viewportHeight - popoverSize.height - inset);
	top = Math.min(Math.max(top, minTop), maxTop);

	// Clamp horizontal
	const minLeft = viewportLeft + inset;
	const maxLeft = Math.max(minLeft, viewportLeft + viewportWidth - popoverSize.width - inset);
	left = Math.min(Math.max(left, minLeft), maxLeft);

	el.style.transformOrigin = shouldFlip ? 'bottom center' : 'top center';

	el.style.top = `${top}px`;
	el.style.left = `${left}px`;
}

function buildPopoverHeader(buffName: string, { itemStyle, isPro }: { itemStyle?: ItemStyle | undefined; isPro: boolean }) {
	const phase = itemStyle !== '' && itemStyle !== 'Vanilla' ? itemStyle : undefined;
	const pricempireUrl = isPro ? getMarketURL({ source: MarketSource.Pricempire, buff_name: buffName, phase }) : '';
	const cs2shUrl = getCS2shURL(buffName, phase);

	return html`
		<div class="bf-popover-header">
			<div class="bf-popover-header-brand">
				<img src="${betterfloatLogo}" class="bf-popover-header-logo" />
				<span>Market Comparison</span>
			</div>
			<div class="bf-popover-header-links">
				${
					pricempireUrl
						? html`
								<a
									class="bf-popover-header-link"
									href="${pricempireUrl}"
									target="_blank"
									rel="noopener noreferrer"
									aria-label="View on Pricempire"
									title="View on Pricempire"
								>
									<img src="${ICON_PRICEMPIRE}" alt="Pricempire" />
								</a>
							`
						: ''
				}
				<a
					class="bf-popover-header-link"
					href="${cs2shUrl}"
					target="_blank"
					rel="noopener noreferrer"
					aria-label="View on CS2.sh"
					title="View on CS2.sh"
				>
					<img src="${ICON_CS2SH}" alt="CS2.sh" />
				</a>
			</div>
		</div>
	`;
}

function renderLoading(buffName: string, isPro: boolean) {
	const el = getPopover();
	el.innerHTML = html`
		${buildPopoverHeader(buffName, { isPro })}
		<div class="bf-popover-loading-dots">
			<span></span>
			<span></span>
			<span></span>
		</div>
	`;
}

function renderError(buffName: string, isPro: boolean) {
	const el = getPopover();
	el.innerHTML = html`
		${buildPopoverHeader(buffName, { isPro })}
		<div class="bf-popover-error">Failed to load prices</div>
	`;
}

function liquidityColor(pct: number): string {
	// HSL interpolation: 0 (red) → 40 (amber) → 120 (green)
	const clamped = Math.max(0, Math.min(100, pct));
	const hue = (clamped / 100) * 120;
	return `hsl(${hue}, 75%, 55%)`;
}

function buildLiquidityHtml(liquidity: number | undefined): string {
	if (liquidity === undefined) return '';
	const color = liquidityColor(liquidity);
	const pct = Math.max(0, Math.min(100, liquidity));
	return html`
		<div class="bf-popover-liquidity">
			<span>Liquidity</span>
			<div class="bf-popover-liquidity-value">
				<div class="bf-popover-liquidity-track">
					<div class="bf-popover-liquidity-fill" style="width: ${pct}%; background: ${color};"></div>
				</div>
				<span style="color: ${color};">${liquidity.toFixed(1)}%</span>
			</div>
		</div>
	`;
}

async function fetchTrend(buffName: string, itemStyle: ItemStyle | undefined, userCurrency: string): Promise<CS2sh.Summary | null> {
	const { currency } = resolveCS2shCurrency(userCurrency, 1);
	const result = await fetchCS2shSummary({ name: buffName, variant: variantFromStyle(itemStyle), currency }).catch(() => null);
	return result?.data ?? null;
}

async function addTrendLate(el: HTMLElement, trigger: HTMLElement, render: string, request: Promise<CS2sh.Summary | null>) {
	const trendHtml = buildTrendHtml(await request);
	if (!trendHtml || currentTrigger !== trigger || el.dataset.bfRender !== render) return;
	const footer = el.querySelector('.bf-popover-footer');
	const anchor = el.querySelector('.bf-popover-table, .bf-popover-loading');
	if (!footer && !anchor) return;
	await animateHeight(el, () => {
		if (footer) footer.insertAdjacentHTML('afterbegin', trendHtml);
		else anchor?.insertAdjacentHTML('afterend', buildFooterHtml(trendHtml, ''));
		positionPopover(trigger);
	});
	if (currentTrigger === trigger) positionPopover(trigger);
}

// One compact footer row: 7D sparkline, then the 24H / 7D / 30D changes. Links to the item on cs2.sh.
function buildTrendHtml(summary: CS2sh.Summary | null): string {
	if (!summary || summary.sparkline_7d.length < 2) return '';
	const weekTrend = changeTrend(summary.change['7d']);
	const color = weekTrend === 'up' ? '#22c55e' : weekTrend === 'down' ? '#ef4444' : '#3e98ff';
	const changes = (
		[
			['24H', summary.change['24h']],
			['7D', summary.change['7d']],
			['30D', summary.change['30d']],
		] as const
	)
		.map(
			([label, change]) =>
				html`<span class="bf-popover-trend-change"><span class="bf-popover-trend-${changeTrend(change)}">${change === null ? '-' : formatPercentChange(change)}</span>${label}</span>`
		)
		.join('');

	return html`
		<a class="bf-popover-trend" href="${getCS2shURL(summary.name, summary.variant)}" target="_blank" rel="noopener noreferrer" title="7-day price trend by cs2.sh">
			${buildSparklineSvg(summary.sparkline_7d, { width: 56, height: 16, color })}
			<span class="bf-popover-trend-changes">${changes}</span>
		</a>
	`;
}

// Sticky footer, so trend and liquidity stay visible however far the market list is scrolled.
function buildFooterHtml(trendHtml: string, liquidityHtml: string): string {
	if (!trendHtml && !liquidityHtml) return '';
	return html`<div class="bf-popover-footer">${trendHtml}${liquidityHtml}</div>`;
}

function buildUpsellHtml(): string {
	return html`<div class="bf-popover-upsell"><a href="${WEBSITE_URL}pricing" target="_blank">Unlock 20+ markets with Pro</a></div>`;
}

async function buildDataHtml(
	data: Extension.APIMarketResponse,
	buffName: string,
	userCurrency: string,
	currencyRate: number,
	isPro: boolean,
	itemStyle?: ItemStyle | undefined,
	trend: CS2sh.Summary | null = null
): Promise<string> {
	const formatter = CurrencyFormatter(userCurrency, 2, 2);

	type MarketRow = { text: string; logo: string; style: string; source: MarketSource; ask: number; bid: number | undefined; id: string | number | undefined };

	const PRIMARY_MARKETS = new Set([MarketSource.Buff, MarketSource.YouPin, MarketSource.CSFloat]);

	const primaryRows: MarketRow[] = [];
	const otherRows: MarketRow[] = [];
	for (const marketInfo of AvailableMarketSources) {
		const entry = data[marketInfo.source];
		const id = await getMarketID(buffName, marketInfo.source);
		if (!entry?.ask) continue;
		const row: MarketRow = {
			text: marketInfo.text,
			logo: marketInfo.logo,
			style: marketInfo.style,
			source: marketInfo.source,
			ask: entry.ask,
			bid: entry.bid ? entry.bid : undefined,
			id,
		};
		if (PRIMARY_MARKETS.has(marketInfo.source)) {
			primaryRows.push(row);
		} else {
			otherRows.push(row);
		}
	}
	primaryRows.sort((a, b) => a.ask - b.ask);
	otherRows.sort((a, b) => a.ask - b.ask);

	const allRows = [...primaryRows, ...otherRows];
	if (allRows.length === 0) {
		return html`
			${buildPopoverHeader(buffName, { itemStyle, isPro })}
			<div class="bf-popover-loading">No prices available</div>
			${buildFooterHtml(buildTrendHtml(trend), '')}
		`;
	}

	const showBidColumn = isPro && allRows.some((r) => r.bid !== undefined);

	const renderRows = (rows: MarketRow[]) =>
		rows
			.map(
				(row) => html`
					<tr data-href="${getMarketURL({ source: row.source, buff_name: buffName, market_id: row.id })}">
						<td>
							<div class="bf-popover-market-cell">
								<img src="${row.logo}" style="${row.style}" />
								<span>${row.text}</span>
							</div>
						</td>
						${showBidColumn ? html`<td class="bf-popover-bid">${row.bid ? formatter.format((row.bid * currencyRate) / 100) : '-'}</td>` : ''}
						<td class="bf-popover-ask">${formatter.format((row.ask * currencyRate) / 100)}</td>
					</tr>
				`
			)
			.join('');

	const hasBothSections = primaryRows.length > 0 && otherRows.length > 0;

	const liquidity = data['meta'] && isPro ? Number((data['meta'] as any).liquidity) : undefined;
	const liquidityHtml = liquidity && Number.isFinite(liquidity) ? buildLiquidityHtml(liquidity) : '';

	return html`
		${buildPopoverHeader(buffName, { itemStyle, isPro })}
		<table class="bf-popover-table">
			<thead>
				<tr>
					<th>Market</th>
					${showBidColumn ? html`<th style="text-align: right;">Bid</th>` : ''}
					<th style="text-align: right;">Ask</th>
				</tr>
			</thead>
			<tbody>
				${renderRows(primaryRows)}
				${hasBothSections ? html`<tr class="bf-popover-separator"><td colspan="${showBidColumn ? 3 : 2}"></td></tr>` : ''}
				${renderRows(otherRows)}
			</tbody>
		</table>
		${buildFooterHtml(buildTrendHtml(trend), liquidityHtml)}
		${!isPro ? buildUpsellHtml() : ''}
	`;
}

type ShowPopoverOptions = {
	trigger: HTMLElement;
	buffName: string;
	itemStyle?: ItemStyle | undefined;
	userCurrency: string;
	currencyRate: number;
	isPro: boolean;
	trend?: boolean;
};

async function showPopover({ trigger, buffName, itemStyle, userCurrency, currencyRate, isPro, trend: withTrend }: ShowPopoverOptions) {
	const el = getPopover();
	currentTrigger = trigger;

	let buff_name = buffName;

	if (itemStyle && itemStyle !== 'Vanilla') {
		buff_name += ` - ${itemStyle}`;
	}

	delete el.dataset.bfRender;
	// Popovers that can show the cs2.sh trend row reserve its width up front (see .bf-popover-has-trend).
	el.classList.toggle('bf-popover-has-trend', !!withTrend);
	renderLoading(buff_name, isPro);

	try {
		el.showPopover();
	} catch {
		// ignore
	}
	animateIn(el);
	positionPopover(trigger);

	if (currentTrigger !== trigger) return;

	const trendRequest = withTrend ? fetchTrend(buffName, itemStyle, userCurrency) : Promise.resolve(null);
	let data: Extension.APIMarketResponse | undefined;
	// Check cache
	const cached = cache.get(buff_name);
	if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
		data = cached.data;
	} else {
		const response = await fetchMarketComparisonData(buff_name, false);
		if (response?.data) {
			data = response.data;
			cache.set(buff_name, { data: response.data, timestamp: Date.now() });
		} else {
			const resizeAnimation = animateHeight(el, () => {
				renderError(buff_name, isPro);
				positionPopover(trigger);
			});
			await resizeAnimation;
			if (currentTrigger === trigger) positionPopover(trigger);
			return;
		}
	}

	if (!data) {
		await animateHeight(el, () => {
			renderError(buffName, isPro);
			positionPopover(trigger);
		});
		if (currentTrigger === trigger) positionPopover(trigger);
		return;
	}

	try {
		const late = Symbol('late');
		const trend = await Promise.race([trendRequest, new Promise<typeof late>((resolve) => setTimeout(() => resolve(late), 0))]);
		if (currentTrigger !== trigger) return;
		const newHtml = await buildDataHtml(data, buffName, userCurrency, currencyRate, isPro, itemStyle, trend === late ? null : trend);
		const render = String(++renderCount);
		await animateHeight(el, () => {
			el.innerHTML = newHtml;
			el.dataset.bfRender = render;
			// The loaded table is often taller than the loading state, so re-evaluate placement immediately.
			positionPopover(trigger);
		});
		if (currentTrigger === trigger) positionPopover(trigger);
		if (trend === late) void addTrendLate(el, trigger, render, trendRequest);
	} catch {
		await animateHeight(el, () => {
			renderError(buffName, isPro);
			positionPopover(trigger);
		});
		if (currentTrigger === trigger) positionPopover(trigger);
	}
}

export function attachMarketPopover(el: HTMLElement, options: { isPro: boolean; currencyRate: number; trend?: boolean }) {
	el.addEventListener('mouseenter', () => {
		cancelHide();
		cancelShow();

		showTimer = setTimeout(() => {
			const bfData = el.getAttribute('data-betterfloat');
			if (!bfData) return;

			try {
				const parsed = JSON.parse(bfData);
				const buffName = parsed.buff_name;
				const userCurrency = parsed.userCurrency || 'USD';
				if (!buffName) return;

				showPopover({
					trigger: el,
					buffName,
					itemStyle: parsed.itemStyle,
					userCurrency,
					currencyRate: options.currencyRate,
					isPro: options.isPro,
					trend: options.trend,
				});
			} catch {
				// ignore parse errors
			}
		}, SHOW_DELAY);
	});

	el.addEventListener('mouseleave', () => {
		cancelShow();
		scheduleHide();
	});
}
