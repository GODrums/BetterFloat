import { AreaSeries, ColorType, CrosshairMode, createChart, type IChartApi, type ISeriesApi, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';

import type { CS2sh } from '~lib/@typings/CS2shTypes';
import type { CSFloat, DopplerPhase } from '~lib/@typings/FloatTypes';
import { changeTrend, computeChange, cs2shVariant, formatPercentChange, resolveCS2shCurrency, variantBadgeFamily, variantFromStyle } from '~lib/util/cs2sh';
import { ICON_ARROWDOWN, ICON_ARROWUP2, ICON_BUFF, ICON_CS2SH, ICON_CSFLOAT, ICON_STEAM, ICON_YOUPIN } from '~lib/util/globals';
import { CurrencyFormatter } from '~lib/util/helperfunctions';
import { getCS2shURL } from '~lib/util/market_urls';
import { fetchCS2shHistory, fetchCS2shSummary } from '~lib/util/messaging';
import { ExtensionStorage } from '~lib/util/storage';

import { getCurrencyRate } from './item/pricing';
import { type BandMetric, lowerBound, VolumeBand } from './priceGraphVolume';
import { getCSFloatSettings } from './runtime';

type GraphItem = {
	name: string;
	variant: string | null;
	title: string;
	quality: string | null;
	details: string;
	cs2shUrl: string;
};

type GraphState = {
	source: CS2sh.Source;
	range: CS2sh.Range;
	metric: BandMetric;
};

type GraphCurrency = { code: string; request: CS2sh.Currency; factor: number };

type LoadOptions = {
	refresh?: boolean;
	motion?: boolean;
};

type GraphView = {
	root: HTMLElement;
	load: (options?: LoadOptions) => Promise<void>;
	syncControls: () => void;
	reveal: () => void;
	destroy: () => void;
};

type Entry<T> = { result: CS2sh.Result<T>; timestamp: number };

type Shown = {
	item: string;
	currency: string;
	source: CS2sh.Source;
	range: CS2sh.Range;
	dataRange: CS2sh.Range;
	history: CS2sh.History;
	fetchedAt: number;
};

type Slots = { from: number; to: number };

const STATE_KEY = 'csf-pricegraph-state';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const FRESH_MS = 60 * 1000;
const STALE_MS = 30 * 60 * 1000;
const REFRESH_AFTER_MS = 5 * 60 * 1000;
const LIVE_MS = 15 * 60 * 1000;
const CACHE_MAX = 24;
const LOADING_DELAY_MS = 150;
// Above the background's worst case (one 6s attempt, a ≤3s back-off, one retry) so the graph never gives up on a request still in flight.
const LOAD_TIMEOUT_MS = 16 * 1000;
const INTENT_DELAY_MS = 80;
const RANGE_ANIMATION_MS = 300;

const CHANGE_WINDOWS: { label: string; key: keyof CS2sh.Summary['change']; ms: number }[] = [
	{ label: '24H', key: '24h', ms: DAY },
	{ label: '7D', key: '7d', ms: 7 * DAY },
	{ label: '30D', key: '30d', ms: 30 * DAY },
];
const RANGES: CS2sh.Range[] = ['1M', '3M', '1Y', 'ALL'];
const RANGE_DAYS: Record<CS2sh.Range, number | null> = { '1M': 30, '3M': 90, '1Y': 365, ALL: null };
const SUPERSET: Partial<Record<CS2sh.Range, CS2sh.Range>> = { '1M': '3M', '1Y': 'ALL' };
const DAILY_RANGES: CS2sh.Range[] = ['1Y', 'ALL'];
const IS_TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const SOURCES: { value: CS2sh.Source; label: string; title: string }[] = [
	{ value: 'csfloat', label: 'CSFloat', title: 'Lowest listing on CSFloat' },
	{
		value: 'aggregate',
		label: [
			['CSFloat', ICON_CSFLOAT],
			['Youpin', ICON_YOUPIN],
			['BUFF', ICON_BUFF],
			['Steam', ICON_STEAM],
		]
			.map(([name, icon]) => `<img class="bf-pg-market-logo" src="${icon}" alt="${name}" />`)
			.join(''),
		title: 'Lowest listing across CSFloat, Youpin, BUFF and Steam',
	},
];
const METRICS: { value: BandMetric; label: string; title: Record<CS2sh.Source, string> }[] = [
	{
		value: 'sales',
		label: 'Sales',
		title: { csfloat: 'Units sold per day on CSFloat', aggregate: 'Units sold per day across all marketplaces, including Steam' },
	},
	{
		value: 'listings',
		label: 'Listings',
		title: { csfloat: 'Active listings on CSFloat', aggregate: 'Active listings across BUFF, Youpin, CSFloat and Steam' },
	},
];

const QUALITY_COLORS: Record<string, string> = {
	'StatTrak™': 'var(--quality-stattrak-color)',
	Souvenir: 'var(--quality-souvenir-color)',
	Highlight: 'var(--quality-highlight-color)',
};
const DOPPLER_COLORS: Partial<Record<DopplerPhase, string>> = {
	'Phase 1': '#c67492',
	'Phase 2': '#ec54a0',
	'Phase 3': '#6b89e4',
	'Phase 4': '#5c92c6',
	Ruby: '#f05775',
	Sapphire: '#2f8dfa',
	'Black Pearl': '#ac75dd',
};
const GAMMA_DOPPLER_COLORS: Partial<Record<DopplerPhase, string>> = {
	'Phase 1': '#33b1ff',
	'Phase 2': '#1bd841',
	'Phase 3': '#10e3eb',
	'Phase 4': '#12a404',
	Emerald: '#00c853',
};

const LINE_COLOR = '#3e98ff';
const AREA_TOP = 'rgba(62, 152, 255, 0.25)';
const AREA_BOTTOM = 'rgba(62, 152, 255, 0)';

const ICON_EXPAND = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M5 15H3v6h6v-2H5v-4Zm0-6h0V5h4V3H3v6h2Zm14 10h-4v2h6v-6h-2v4ZM15 3v2h4v4h2V3h-6Z"/></svg>`;
const ICON_CLOSE = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41Z"/></svg>`;
const ICON_EXTERNAL = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7ZM19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7Z"/></svg>`;
const ICON_RESET = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7Z"/></svg>`;

let state: GraphState = { source: 'csfloat', range: '1M', metric: 'sales' };
let stateLoaded: Promise<void> | null = null;
let currentItem: GraphItem | null = null;
let graphCurrency: GraphCurrency = { code: 'USD', request: 'USD', factor: 1 };
let inlineView: GraphView | null = null;
let modalView: GraphView | null = null;
let modalRoot: HTMLElement | null = null;
let modalCleanup: (() => void) | null = null;
const dialogOrder = new WeakMap<Element, number>();
let dialogCount = 0;
let addCalls = 0;

const historyCache = new Map<string, Entry<CS2sh.History>>();
const summaryCache = new Map<string, Entry<CS2sh.Summary>>();

function loadState() {
	stateLoaded ??= ExtensionStorage.local
		.getItem<Partial<GraphState>>(STATE_KEY)
		.then((saved) => {
			if (!saved) return;
			state = {
				source: SOURCES.some((s) => s.value === saved.source) ? (saved.source as CS2sh.Source) : state.source,
				range: RANGES.includes(saved.range as CS2sh.Range) ? (saved.range as CS2sh.Range) : state.range,
				metric: METRICS.some((m) => m.value === saved.metric) ? (saved.metric as BandMetric) : state.metric,
			};
		})
		.catch(() => {});
	return stateLoaded;
}

function saveState(patch: Partial<GraphState>) {
	state = { ...state, ...patch };
	ExtensionStorage.local.setItem(STATE_KEY, state).catch(() => {});
}

function cacheKey(...parts: (string | null)[]) {
	return parts.map((part) => part ?? '').join('|');
}

function itemKey(item: GraphItem) {
	return cacheKey(item.name, item.variant);
}

function historyKey(item: GraphItem, source: CS2sh.Source, range: CS2sh.Range) {
	return cacheKey('history', item.name, item.variant, source, range, graphCurrency.request);
}

function summaryKey(item: GraphItem) {
	return cacheKey('summary', item.name, item.variant, graphCurrency.request);
}

function remember<T>(cache: Map<string, Entry<T>>, key: string, entry: Entry<T>) {
	cache.delete(key);
	cache.set(key, entry);
	while (cache.size > CACHE_MAX) {
		const oldest = cache.keys().next().value;
		if (oldest === undefined) break;
		cache.delete(oldest);
	}
}

function peek<T>(cache: Map<string, Entry<T>>, key: string, maxAge: number) {
	const entry = cache.get(key);
	return entry && Date.now() - entry.timestamp < maxAge ? entry : null;
}

async function request<T>(cache: Map<string, Entry<T>>, key: string, send: () => Promise<CS2sh.Result<T>>): Promise<Entry<T>> {
	const result = await send().catch((): CS2sh.Result<T> => ({ data: null, error: 'network_error' }));
	const entry: Entry<T> = { result, timestamp: Date.now() };
	if (result.data || result.error === 'not_found') remember(cache, key, entry);
	return entry;
}

function fetchHistory(item: GraphItem, source: CS2sh.Source, range: CS2sh.Range) {
	const currency = graphCurrency.request;
	return request(historyCache, historyKey(item, source, range), () => fetchCS2shHistory({ name: item.name, variant: item.variant, source, range, currency }));
}

function fetchSummary(item: GraphItem) {
	const currency = graphCurrency.request;
	return request(summaryCache, summaryKey(item), () => fetchCS2shSummary({ name: item.name, variant: item.variant, currency }));
}

function pickDataRange(item: GraphItem, source: CS2sh.Source, range: CS2sh.Range, drawnRange: CS2sh.Range | null): CS2sh.Range {
	const superset = SUPERSET[range];
	if (drawnRange && (drawnRange === range || drawnRange === superset)) return drawnRange;
	const candidates = superset ? [superset, range] : [range];
	for (const maxAge of [FRESH_MS, STALE_MS]) {
		for (const candidate of candidates) {
			if (peek(historyCache, historyKey(item, source, candidate), maxAge)?.result.data) return candidate;
		}
	}
	return range;
}

function prefetch(source: CS2sh.Source, range: CS2sh.Range, drawnRange: CS2sh.Range | null = null) {
	const item = currentItem;
	if (!item) return;
	const dataRange = pickDataRange(item, source, range, drawnRange);
	const warm = (warmRange: CS2sh.Range) => {
		if (warmRange !== drawnRange && !peek(historyCache, historyKey(item, source, warmRange), FRESH_MS)) void fetchHistory(item, source, warmRange);
	};
	warm(dataRange);
	if (source === 'csfloat' && DAILY_RANGES.includes(dataRange)) warm('3M');
	if (source === 'aggregate' && !peek(summaryCache, summaryKey(item), FRESH_MS)) void fetchSummary(item);
}

function onIntent(element: HTMLElement, warm: () => void, { focus = false } = {}) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	element.addEventListener('pointerenter', () => {
		clearTimeout(timer);
		timer = setTimeout(warm, INTENT_DELAY_MS);
	});
	element.addEventListener('pointerleave', () => clearTimeout(timer));
	element.addEventListener('pointerdown', warm);
	if (focus) element.addEventListener('focus', warm);
}

function increasingRows(rows: CS2sh.PriceRow[]) {
	const result: CS2sh.PriceRow[] = [];
	for (const row of rows) {
		const last = result.at(-1);
		if (last && Math.floor(row[0] / 1000) <= Math.floor(last[0] / 1000)) result[result.length - 1] = row;
		else result.push(row);
	}
	return result;
}

function reducedMotion() {
	return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function toChartTime(ms: number) {
	return Math.floor(ms / 1000) as UTCTimestamp;
}

function createElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, html = '') {
	const element = document.createElement(tag);
	element.className = className;
	if (html) element.innerHTML = html;
	return element;
}

function describeError(error: CS2sh.ErrorCode) {
	if (error === 'not_found') {
		return { title: 'No price history', detail: 'cs2.sh does not track this item.', retry: false };
	}
	if (error === 'rate_limited') {
		return { title: 'Too many requests', detail: 'Please try again in a moment.', retry: true };
	}
	if (error === 'service_unavailable' || error === 'forbidden') {
		return { title: 'Price history unavailable', detail: 'Price history is temporarily unavailable.', retry: false };
	}
	return { title: 'Price history unavailable', detail: 'We had issues contacting cs2.sh.', retry: true };
}

function createGraphView(root: HTMLElement, { expanded }: { expanded: boolean }): GraphView {
	root.innerHTML = `
		<div class="bf-pg-container${expanded ? ' bf-pg-expanded' : ''}">
			<div class="bf-pg-loading-bar" hidden></div>
			<div class="bf-pg-chart-container">
				<div class="bf-pg-chart-wrapper">
					<div class="bf-pg-chart"></div>
					<div class="bf-pg-changes"></div>
					<div class="bf-pg-overlay-actions">
						<button type="button" class="bf-pg-overlay-button bf-pg-reset" aria-label="Reset zoom" title="Reset zoom" hidden>${ICON_RESET}</button>
						${expanded ? '' : `<a class="bf-pg-cs2sh" target="_blank" rel="noopener noreferrer" aria-label="View on cs2.sh" title="View on cs2.sh"><img src="${ICON_CS2SH}" alt="" /><span>View on cs2.sh</span>${ICON_EXTERNAL}</a><button type="button" class="bf-pg-overlay-button bf-pg-expand" aria-label="Expand chart" title="Expand chart">${ICON_EXPAND}</button>`}
					</div>
					<div class="bf-pg-tooltip" hidden><span class="bf-pg-tooltip-price"></span><span class="bf-pg-tooltip-qty"></span><span class="bf-pg-tooltip-date"></span></div>
					<div class="bf-pg-message" hidden><span class="bf-pg-message-title"></span><span class="bf-pg-message-detail"></span><button type="button" class="bf-pg-retry">Try again</button></div>
				</div>
				<div class="bf-pg-footer">
					<div class="bf-pg-minmax" hidden>
						<span><img src="${ICON_ARROWDOWN}" alt="Min" /><span class="bf-pg-min"></span></span>
						<span><img src="${ICON_ARROWUP2}" alt="Max" /><span class="bf-pg-max"></span></span>
					</div>
					<div class="bf-pg-controls">
						<div class="bf-pg-toggle-group" role="radiogroup" aria-label="Market">
							${SOURCES.map((s) => `<button type="button" role="radio" class="bf-pg-toggle" data-source="${s.value}" title="${s.title}">${s.label}</button>`).join('')}
						</div>
						<div class="bf-pg-toggle-group bf-pg-metric" role="radiogroup" aria-label="Volume">
							${METRICS.map((m) => `<button type="button" role="radio" class="bf-pg-toggle" data-metric="${m.value}">${m.label}</button>`).join('')}
						</div>
						<div class="bf-pg-toggle-group" role="radiogroup" aria-label="Range">
							${RANGES.map((r) => `<button type="button" role="radio" class="bf-pg-toggle" data-range="${r}">${r}</button>`).join('')}
						</div>
					</div>
				</div>
			</div>
		</div>
	`;

	const q = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
	const container = q<HTMLDivElement>('.bf-pg-container');
	const chartElement = q<HTMLDivElement>('.bf-pg-chart');
	const chartWrapper = q<HTMLDivElement>('.bf-pg-chart-wrapper');
	const loadingBar = q<HTMLDivElement>('.bf-pg-loading-bar');
	const changesElement = q<HTMLDivElement>('.bf-pg-changes');
	const overlayActions = q<HTMLDivElement>('.bf-pg-overlay-actions');
	const resetButton = q<HTMLButtonElement>('.bf-pg-reset');
	const cs2shLink = root.querySelector<HTMLAnchorElement>('.bf-pg-cs2sh');
	const tooltip = q<HTMLDivElement>('.bf-pg-tooltip');
	const message = q<HTMLDivElement>('.bf-pg-message');
	const minMax = q<HTMLDivElement>('.bf-pg-minmax');
	const metricGroup = q<HTMLDivElement>('.bf-pg-metric');

	const bodyStyle = getComputedStyle(document.body);
	const chart: IChartApi = createChart(chartElement, {
		autoSize: true,
		layout: {
			background: { type: ColorType.Solid, color: 'transparent' },
			textColor: bodyStyle.getPropertyValue('--subtext-color').trim() || '#9ea7b1',
			fontFamily: bodyStyle.getPropertyValue('font-family').trim() || 'Roboto, sans-serif',
			fontSize: 11,
		},
		grid: {
			vertLines: { color: bodyStyle.getPropertyValue('--highlight-background').trim() || 'rgba(193, 206, 255, .07)' },
			horzLines: { color: bodyStyle.getPropertyValue('--highlight-background').trim() || 'rgba(193, 206, 255, .07)' },
		},
		crosshair: {
			mode: CrosshairMode.Magnet,
			vertLine: { labelVisible: false },
			horzLine: { labelVisible: false },
		},
		rightPriceScale: { borderVisible: false, entireTextOnly: true },
		timeScale: { fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
		handleScroll: expanded,
		handleScale: expanded,
	});

	let formatter = CurrencyFormatter(graphCurrency.code, 2, 2);
	const priceSeries: ISeriesApi<'Area'> = chart.addSeries(AreaSeries, {
		lineColor: LINE_COLOR,
		topColor: AREA_TOP,
		bottomColor: AREA_BOTTOM,
		lineWidth: 2,
		priceFormat: { type: 'custom', minMove: 0.01, formatter: (value: number) => (value > 0 ? formatter.format(value) : '') },
		priceLineVisible: false,
	});
	const band = new VolumeBand();
	priceSeries.attachPrimitive(band);
	let available: Record<BandMetric, boolean> = { sales: false, listings: false };
	let known = false;
	const offered = (metric: BandMetric) => !known || available[metric];
	const shownMetric = (): BandMetric => (offered(state.metric) ? state.metric : offered('listings') ? 'listings' : 'sales');

	let rowsByTime = new Map<number, { listings: number | null; t: number; live: boolean }>();
	let soldByDay = new Map<number, number>();
	let interval: CS2sh.History['interval'] = '4h';
	let times: number[] = [];
	let values: number[] = [];
	let shown: Shown | null = null;
	let windowSlots: Slots | null = null;
	let pillsHtml = '';
	let loadToken = 0;
	let animationFrame = 0;
	let pendingTimer: ReturnType<typeof setTimeout> | undefined;

	const placeOverlays = () => {
		overlayActions.style.right = `${chart.priceScale('right').width() + 8}px`;
		const pills = [...changesElement.querySelectorAll<HTMLElement>('.bf-pg-change')];
		for (const pill of pills) pill.hidden = false;
		const plotRight = chartElement.offsetLeft + chartElement.clientWidth - chart.priceScale('right').width();
		const limit = (overlayActions.offsetWidth > 0 ? overlayActions.offsetLeft : plotRight) - 6;
		for (const label of ['30D', '24H', '7D']) {
			if (changesElement.offsetLeft + changesElement.offsetWidth <= limit) break;
			const pill = pills.find((p) => p.dataset.window === label);
			if (pill) pill.hidden = true;
		}
		const overlayHeight = Math.max(changesElement.offsetHeight, overlayActions.offsetHeight) + 10;
		const height = chartElement.clientHeight;
		const top = height > 0 ? Math.min(0.3, Math.max(0.05, overlayHeight / height)) : 0.15;
		const bandHeight = band.bandHeight(height);
		const bottom = bandHeight > 0 && height > 0 ? Math.min(0.4, (bandHeight + 12) / height) : 0.05;
		priceSeries.priceScale().applyOptions({ scaleMargins: { top, bottom } });
	};

	const hideTooltip = () => {
		tooltip.hidden = true;
	};

	const onCrosshairMove = (param: MouseEventParams<Time>) => {
		if (!param.time || !param.point || param.point.x < 0 || param.point.y < 0) {
			hideTooltip();
			return;
		}
		const point = param.seriesData.get(priceSeries);
		if (!point || !('value' in point)) {
			hideTooltip();
			return;
		}
		const meta = rowsByTime.get(param.time as number);
		q<HTMLSpanElement>('.bf-pg-tooltip-price').textContent = formatter.format(point.value);
		let count = '';
		if (meta && shownMetric() === 'sales') {
			const day = Math.floor(meta.t / DAY) * DAY;
			const sold = soldByDay.get(day);
			if (sold !== undefined) count = `${sold.toLocaleString()} Sold`;
			else if (day < Math.floor(Date.now() / DAY) * DAY) count = 'No sales recorded';
		} else if (meta?.listings != null) {
			count = `${meta.listings.toLocaleString()} Listings`;
		}
		const qty = q<HTMLSpanElement>('.bf-pg-tooltip-qty');
		qty.textContent = count;
		qty.hidden = count === '';
		q<HTMLSpanElement>('.bf-pg-tooltip-date').textContent = meta ? formatRowTime(meta.t, meta.live && Date.now() - meta.t < LIVE_MS, interval) : '';
		tooltip.hidden = false;

		const width = tooltip.offsetWidth || 140;
		const height = tooltip.offsetHeight || 70;
		const { x, y } = param.point;
		const left = x + 15 + width > chartElement.clientWidth ? Math.max(0, x - width - 8) : x + 15;
		const top = y + height + 12 > chartElement.clientHeight ? Math.max(0, y - height - 12) : y;
		tooltip.style.left = `${left}px`;
		tooltip.style.top = `${top}px`;
	};
	chart.subscribeCrosshairMove(onCrosshairMove);
	chartWrapper.addEventListener('mouseleave', hideTooltip);
	if (IS_TOUCH) {
		chart.subscribeClick((param) => {
			onCrosshairMove(param);
			const point = param.time ? param.seriesData.get(priceSeries) : undefined;
			if (param.time && point && 'value' in point && typeof point.value === 'number') chart.setCrosshairPosition(point.value, param.time, priceSeries);
		});
	}

	const slotAt = (ms: number) => {
		const index = lowerBound(times, ms);
		if (index <= 0) return 0;
		if (index >= times.length) return times.length - 1;
		const before = times[index - 1]!;
		const after = times[index]!;
		return index - 1 + (ms - before) / (after - before);
	};
	const timeAt = (slot: number) => {
		const clamped = Math.min(Math.max(slot, 0), times.length - 1);
		const index = Math.floor(clamped);
		const before = times[index]!;
		const after = times[Math.min(index + 1, times.length - 1)]!;
		return before + (after - before) * (clamped - index);
	};
	const windowFor = (range: CS2sh.Range): Slots | null => {
		const last = times.length - 1;
		const days = RANGE_DAYS[range];
		const from = days === null ? 0 : lowerBound(times, Date.now() - days * DAY);
		return last < 0 || from > last ? null : { from, to: last };
	};
	const priceRangeIn = ({ from, to }: Slots) => {
		let min = Number.POSITIVE_INFINITY;
		let max = Number.NEGATIVE_INFINITY;
		for (let index = Math.max(0, Math.floor(from)); index <= Math.min(values.length - 1, Math.ceil(to)); index++) {
			const value = values[index]!;
			if (value < min) min = value;
			if (value > max) max = value;
		}
		return Number.isFinite(min) ? { min, max } : null;
	};

	const isZoomed = () => {
		const range = chart.timeScale().getVisibleLogicalRange();
		return !!range && !!windowSlots && (Math.abs(range.from - windowSlots.from) > 0.5 || Math.abs(range.to - windowSlots.to) > 1.5);
	};
	const onVisibleRangeChange = () => {
		if (!expanded || animationFrame) return;
		resetButton.hidden = !isZoomed();
	};
	chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleRangeChange);
	chart.timeScale().subscribeSizeChange(() => placeOverlays());

	const stopAnimation = () => {
		if (!animationFrame) return;
		cancelAnimationFrame(animationFrame);
		animationFrame = 0;
		priceSeries.applyOptions({ autoscaleInfoProvider: undefined });
	};
	const animateTo = (target: Slots, startAt?: Slots) => {
		stopAnimation();
		const timeScale = chart.timeScale();
		const start = startAt ?? timeScale.getVisibleLogicalRange();
		if (!start || reducedMotion()) {
			timeScale.setVisibleLogicalRange(target);
			return;
		}
		const from: Slots = { from: start.from, to: start.to };
		const startPrices = priceRangeIn(from);
		const endPrices = priceRangeIn(target);
		const began = performance.now();
		const step = (now: number) => {
			const progress = Math.min((now - began) / RANGE_ANIMATION_MS, 1);
			const eased = 1 - (1 - progress) ** 3;
			const lerp = (a: number, b: number) => a + (b - a) * eased;
			if (progress < 1) {
				if (startPrices && endPrices) {
					const priceRange = { minValue: lerp(startPrices.min, endPrices.min), maxValue: lerp(startPrices.max, endPrices.max) };
					priceSeries.applyOptions({ autoscaleInfoProvider: () => ({ priceRange }) });
				}
				timeScale.setVisibleLogicalRange({ from: lerp(from.from, target.from), to: lerp(from.to, target.to) });
				animationFrame = requestAnimationFrame(step);
				return;
			}
			animationFrame = 0;
			priceSeries.applyOptions({ autoscaleInfoProvider: undefined });
			timeScale.setVisibleLogicalRange(target);
		};
		animationFrame = requestAnimationFrame(step);
	};
	const resetWindow = () => {
		if (windowSlots) animateTo(windowSlots);
	};
	resetButton.addEventListener('click', resetWindow);
	chartElement.addEventListener('dblclick', resetWindow);
	chartElement.addEventListener('wheel', stopAnimation, { passive: true });
	chartElement.addEventListener('pointerdown', stopAnimation);

	const fade = (className: 'bf-pg-fade-in' | 'bf-pg-swap') => {
		if (reducedMotion()) return;
		chartWrapper.classList.remove('bf-pg-fade-in', 'bf-pg-swap');
		void chartWrapper.offsetWidth;
		chartWrapper.classList.add(className);
	};

	const startPending = (token: number) => {
		clearTimeout(pendingTimer);
		pendingTimer = setTimeout(() => {
			if (token !== loadToken) return;
			loadingBar.hidden = false;
			container.classList.add('bf-pg-pending');
			hideTooltip();
		}, LOADING_DELAY_MS);
	};
	const stopPending = () => {
		clearTimeout(pendingTimer);
		loadingBar.hidden = true;
		container.classList.remove('bf-pg-pending');
	};

	const clearChart = () => {
		stopAnimation();
		chartElement.style.visibility = 'hidden';
		changesElement.replaceChildren();
		pillsHtml = '';
		minMax.hidden = true;
		resetButton.hidden = true;
		shown = null;
	};

	const showMessage = (title: string, detail: string, retry: boolean) => {
		clearChart();
		q<HTMLSpanElement>('.bf-pg-message-title').textContent = title;
		q<HTMLSpanElement>('.bf-pg-message-detail').textContent = detail;
		q<HTMLButtonElement>('.bf-pg-retry').hidden = !retry;
		message.hidden = false;
	};

	const syncControls = () => {
		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-source]')) {
			const checked = button.dataset.source === state.source;
			button.classList.toggle('bf-pg-toggle-checked', checked);
			button.setAttribute('aria-checked', String(checked));
		}
		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-range]')) {
			const checked = button.dataset.range === state.range;
			button.classList.toggle('bf-pg-toggle-checked', checked);
			button.setAttribute('aria-checked', String(checked));
		}
		const metric = shownMetric();
		for (const button of root.querySelectorAll<HTMLButtonElement>('[data-metric]')) {
			const option = METRICS.find((m) => m.value === button.dataset.metric);
			if (!option) continue;
			const checked = option.value === metric;
			const disabled = option.value === 'sales' && !offered('sales');
			button.classList.toggle('bf-pg-toggle-checked', checked);
			button.setAttribute('aria-checked', String(checked));
			button.disabled = disabled;
			button.hidden = option.value === 'listings' && !offered('listings');
			button.title = disabled ? 'No sales data for this item' : option.title[state.source];
		}
		metricGroup.hidden = !offered('sales') && !offered('listings');
		band.setMetric(metric);
		placeOverlays();
		if (cs2shLink && currentItem) {
			cs2shLink.href = currentItem.cs2shUrl;
		}
	};

	const renderChanges = (rows: CS2sh.PriceRow[], summary: CS2sh.Summary | null, source: CS2sh.Source) => {
		const html = CHANGE_WINDOWS.map(({ label, key, ms }) => {
			const change = source === 'aggregate' && summary ? summary.change[key] : computeChange(rows, ms);
			if (change === null) return '';
			return `<span class="bf-pg-change bf-pg-change-${changeTrend(change)}" data-window="${label}"><span class="bf-pg-change-value">${formatPercentChange(change)}</span><span class="bf-pg-change-label">${label}</span></span>`;
		}).join('');
		if (html === pillsHtml) return;
		pillsHtml = html;
		changesElement.innerHTML = html;
		placeOverlays();
	};

	const setSeries = (history: CS2sh.History, rows: CS2sh.PriceRow[]) => {
		interval = history.interval;
		const factor = graphCurrency.factor;
		const daily = history.daily.rows;
		soldByDay = new Map(daily.filter((row) => row[1] !== null).map(([t, sold]) => [t, sold as number]));
		available = band.setData(rows, daily);
		known = true;
		rowsByTime = new Map();
		times = rows.map(([t]) => t);
		values = rows.map(([, price]) => price * factor);
		const priceData = rows.map(([t, , listings], index) => {
			const time = toChartTime(t);
			rowsByTime.set(time, { listings, t, live: history.prices.last_is_live && index === rows.length - 1 });
			return { time, value: values[index]! };
		});
		priceSeries.setData(priceData);
		syncControls();
	};

	type Want = Omit<Shown, 'dataRange' | 'history' | 'fetchedAt'>;

	const draw = (want: Want, dataRange: CS2sh.Range, history: CS2sh.History, changeRows: CS2sh.PriceRow[], summary: CS2sh.Summary | null, fetchedAt: number, motion: boolean) => {
		const kind = !shown || shown.item !== want.item || shown.currency !== want.currency ? 'enter' : shown.source !== want.source ? 'swap' : shown.range !== want.range ? 'zoom' : 'same';
		const timeScale = chart.timeScale();
		const before = times.length ? timeScale.getVisibleLogicalRange() : null;
		const beforeTimes = before ? { from: timeAt(before.from), to: timeAt(before.to) } : null;
		const keepZoom = kind === 'same' && expanded && isZoomed();
		const animating = animationFrame !== 0;
		const dataChanged = !shown || shown.history !== history;

		const rows = dataChanged ? increasingRows(history.prices.rows) : null;
		if (rows?.length) setSeries(history, rows);
		const target = rows?.length === 0 ? null : windowFor(want.range);
		if (!target) {
			showMessage('No price history', `cs2.sh has no ${want.source === 'csfloat' ? 'CSFloat ' : ''}listings for this item in this range.`, false);
			return;
		}
		message.hidden = true;
		chartElement.style.visibility = 'visible';

		const converted = beforeTimes && dataChanged ? { from: slotAt(beforeTimes.from), to: slotAt(beforeTimes.to) } : null;
		const held = converted && converted.to > converted.from ? converted : undefined;
		if (held && (kind === 'zoom' || keepZoom || animating)) timeScale.setVisibleLogicalRange(held);
		if (motion && before && (kind === 'zoom' || (kind === 'same' && animating))) {
			animateTo(target, held);
		} else if (!keepZoom) {
			stopAnimation();
			timeScale.setVisibleLogicalRange(target);
			if (motion && kind === 'enter') fade('bf-pg-fade-in');
			else if (motion && kind === 'swap') fade('bf-pg-swap');
		}
		windowSlots = target;
		if (!keepZoom) resetButton.hidden = true;

		const prices = priceRangeIn(target);
		if (prices) {
			q<HTMLSpanElement>('.bf-pg-min').textContent = formatter.format(prices.min);
			q<HTMLSpanElement>('.bf-pg-max').textContent = formatter.format(prices.max);
			minMax.hidden = false;
		}
		renderChanges(changeRows, summary, want.source);
		shown = { ...want, dataRange, history, fetchedAt };
		requestAnimationFrame(placeOverlays);
	};

	const load = async ({ refresh = false, motion = true }: LoadOptions = {}) => {
		const item = currentItem;
		if (!item) return;
		const token = ++loadToken;
		formatter = CurrencyFormatter(graphCurrency.code, 2, 2);
		syncControls();
		if (!refresh) hideTooltip();

		const want: Want = { item: itemKey(item), currency: graphCurrency.request, source: state.source, range: state.range };
		const drawn = shown && shown.item === want.item && shown.currency === want.currency && shown.source === want.source ? shown : null;
		const dataRange = pickDataRange(item, want.source, want.range, drawn?.dataRange ?? null);
		const changeRange: CS2sh.Range | null = want.source === 'csfloat' && DAILY_RANGES.includes(dataRange) ? '3M' : null;
		const wantsSummary = want.source === 'aggregate';

		const atHand = (range: CS2sh.Range): Entry<CS2sh.History> | null => {
			const cached = peek(historyCache, historyKey(item, want.source, range), STALE_MS);
			const own = drawn?.dataRange === range ? drawn : null;
			if (own && (!cached || cached.timestamp < own.fetchedAt)) return { result: { data: own.history, error: null }, timestamp: own.fetchedAt };
			return cached;
		};
		const history = atHand(dataRange);
		const changes = changeRange ? atHand(changeRange) : null;
		const summary = wantsSummary ? peek(summaryCache, summaryKey(item), STALE_MS) : null;
		const ready = !!history && (!changeRange || !!changes) && (!wantsSummary || !!summary);
		const oldest = ready ? Math.min(history.timestamp, changes?.timestamp ?? Number.POSITIVE_INFINITY, summary?.timestamp ?? Number.POSITIVE_INFINITY) : 0;

		const render = (historyEntry: Entry<CS2sh.History>, changesEntry: Entry<CS2sh.History> | null, summaryEntry: Entry<CS2sh.Summary> | null) => {
			const data = historyEntry.result.data;
			if (!data) {
				const { title, detail, retry } = describeError(historyEntry.result.error ?? 'internal_error');
				showMessage(title, detail, retry);
				return;
			}
			draw(want, dataRange, data, (changesEntry?.result.data ?? data).prices.rows, summaryEntry?.result.data ?? null, historyEntry.timestamp, motion);
		};

		if (ready) {
			stopPending();
			render(history, changes, summary);
			if (!refresh && Date.now() - oldest < FRESH_MS) return;
		} else {
			startPending(token);
			if (!message.hidden) {
				message.hidden = true;
				loadingBar.hidden = false;
			}
			if (shown && (shown.item !== want.item || shown.currency !== want.currency)) {
				clearChart();
				message.hidden = true;
			}
			if (motion && drawn && drawn.range !== want.range && message.hidden) {
				const target = windowFor(want.range);
				if (target) animateTo(target);
			}
		}

		let historyEntry: Entry<CS2sh.History> | null = null;
		const historyRequest = fetchHistory(item, want.source, dataRange).then((entry) => (historyEntry = entry));
		const secondary = Promise.all([changeRange ? fetchHistory(item, want.source, changeRange) : null, wantsSummary ? fetchSummary(item) : null]);
		const requests = Promise.all([historyRequest, secondary]);
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<null>((resolve) => {
			timer = setTimeout(() => resolve(null), LOAD_TIMEOUT_MS);
		});
		const fetched = await (ready ? requests : Promise.race([requests, timeout]));
		clearTimeout(timer);
		if (token !== loadToken) return;
		stopPending();
		if (!fetched) {
			const late = historyEntry as Entry<CS2sh.History> | null;
			if (!late) {
				const { title, detail, retry } = describeError('network_error');
				showMessage(title, detail, retry);
				return;
			}
			// History is here but the change data is slow: draw now, fill in the change badges once it lands.
			render(late, null, null);
			const data = late.result.data;
			void secondary.then(([changesEntry, summaryEntry]) => {
				if (token !== loadToken || !data || shown?.history !== data) return;
				renderChanges((changesEntry?.result.data ?? data).prices.rows, summaryEntry?.result.data ?? null, want.source);
			});
			return;
		}
		const [loaded, [changesEntry, summaryEntry]] = fetched;
		if (ready && !loaded.result.data && loaded.result.error !== 'not_found') return;
		render(loaded, changesEntry, summaryEntry);
	};

	root.addEventListener('click', (event) => {
		const target = (event.target as HTMLElement).closest<HTMLElement>('button');
		if (!target || !root.contains(target)) return;
		if (target.dataset.source) {
			if (target.dataset.source === state.source) return;
			saveState({ source: target.dataset.source as CS2sh.Source });
			void refreshViews();
		} else if (target.dataset.metric) {
			if (target.dataset.metric === shownMetric()) return;
			saveState({ metric: target.dataset.metric as BandMetric });
			inlineView?.syncControls();
			modalView?.syncControls();
		} else if (target.dataset.range) {
			if (target.dataset.range === state.range) {
				resetWindow();
				return;
			}
			saveState({ range: target.dataset.range as CS2sh.Range });
			void refreshViews();
		} else if (target.classList.contains('bf-pg-expand')) {
			openModal();
		} else if (target.classList.contains('bf-pg-retry')) {
			void load();
		}
	});
	for (const button of root.querySelectorAll<HTMLButtonElement>('[data-source], [data-range]')) {
		onIntent(button, () => {
			const source = (button.dataset.source as CS2sh.Source | undefined) ?? state.source;
			const range = (button.dataset.range as CS2sh.Range | undefined) ?? state.range;
			if (source === state.source && range === state.range) return;
			const drawnRange = shown && currentItem && shown.item === itemKey(currentItem) && shown.source === source ? shown.dataRange : null;
			prefetch(source, range, drawnRange);
		});
	}

	const onReturn = () => {
		if (document.visibilityState !== 'visible' || !shown || !root.isConnected || root.closest('[hidden]')) return;
		if (!expanded && modalView) return;
		if (Date.now() - shown.fetchedAt > REFRESH_AFTER_MS) void load({ refresh: true });
	};
	document.addEventListener('visibilitychange', onReturn);
	window.addEventListener('focus', onReturn);

	const resizeObserver = new ResizeObserver(() => placeOverlays());
	resizeObserver.observe(chartElement);

	return {
		root,
		load,
		syncControls,
		reveal: () => fade('bf-pg-fade-in'),
		destroy: () => {
			loadToken++;
			stopAnimation();
			clearTimeout(pendingTimer);
			document.removeEventListener('visibilitychange', onReturn);
			window.removeEventListener('focus', onReturn);
			resizeObserver.disconnect();
			chart.remove();
			root.replaceChildren();
		},
	};
}

function formatRowTime(t: number, live: boolean, interval: CS2sh.History['interval']) {
	const date = new Date(t);
	if (live) {
		return `Now, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
	}
	if (interval === '1d') {
		return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
	}
	return date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

async function refreshViews() {
	await (modalView ?? inlineView)?.load();
}

function openModal() {
	if (modalRoot || !currentItem) return;

	modalRoot = createElement('div', 'bf-pg-modal-backdrop');
	const dialog = createElement('div', 'bf-pg-modal');
	dialog.setAttribute('role', 'dialog');
	dialog.setAttribute('aria-modal', 'true');
	dialog.setAttribute('aria-label', `Price graph for ${currentItem.title}`);
	dialog.innerHTML = '<div class="bf-pg-modal-body"></div>';
	const image = dialogItemImage();

	const header = createElement(
		'div',
		'bf-pg-modal-header',
		`
		<div class="bf-pg-modal-item">
			${image.src ? '<div class="bf-pg-modal-thumb"><img alt="" /></div>' : ''}
			<div class="bf-pg-modal-title">
				<button type="button" class="bf-pg-modal-name" title="Click to copy item name"><span class="bf-pg-modal-name-text"></span></button>
				<span class="bf-pg-modal-subtitle"></span>
			</div>
		</div>
		<div class="bf-pg-modal-actions">
			<a class="bf-pg-action bf-pg-modal-cs2sh" target="_blank" rel="noopener noreferrer" aria-label="View on cs2.sh" title="View on cs2.sh"><img src="${ICON_CS2SH}" alt="" /><span>View on cs2.sh</span>${ICON_EXTERNAL}</a>
			<button type="button" class="bf-pg-action bf-pg-action-icon bf-pg-close" aria-label="Close" title="Close">${ICON_CLOSE}</button>
		</div>
	`
	);
	const name = header.querySelector<HTMLButtonElement>('.bf-pg-modal-name')!;
	name.querySelector('.bf-pg-modal-name-text')!.textContent = currentItem.title;
	name.setAttribute('aria-label', `${currentItem.title}, click to copy item name`);
	const marketHashName = currentItem.name;
	name.addEventListener('click', () => {
		navigator.clipboard.writeText(marketHashName);
		name.title = 'Copied!';
		name.style.cursor = 'default';
		setTimeout(() => {
			name.title = 'Click to copy item name';
			name.style.cursor = '';
		}, 2000);
	});
	const csfName = inlineView?.root.closest('item-detail')?.querySelector('.item-name');
	if (csfName) name.style.color = getComputedStyle(csfName).color;
	fillSubtitle(header.querySelector<HTMLElement>('.bf-pg-modal-subtitle')!, currentItem);
	header.querySelector<HTMLAnchorElement>('.bf-pg-modal-cs2sh')!.href = currentItem.cs2shUrl;
	const thumb = header.querySelector<HTMLElement>('.bf-pg-modal-thumb');
	if (thumb && image.src) {
		thumb.querySelector('img')!.src = image.src;
		if (image.rarity) {
			thumb.style.setProperty('--bf-pg-rarity-background', image.rarity.background);
			thumb.style.setProperty('--bf-pg-rarity', image.rarity.color);
		}
	}
	modalRoot.appendChild(dialog);
	// CSFloat's item dialog sits in the top layer (CDK overlay popover), so z-index alone cannot cover it.
	modalRoot.setAttribute('popover', 'manual');
	document.body.appendChild(modalRoot);
	modalRoot.showPopover();

	modalView = createGraphView(dialog.querySelector<HTMLElement>('.bf-pg-modal-body')!, { expanded: true });
	modalView.root.querySelector('.bf-pg-chart-container')?.prepend(header);
	void modalView.load({ motion: false });

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.stopImmediatePropagation();
			event.preventDefault();
			closeModal();
		} else if (event.key === 'Tab') {
			const focusable = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')].filter((element) => element.offsetParent !== null);
			const first = focusable[0];
			const last = focusable.at(-1);
			if (!first || !last) return;
			const active = document.activeElement;
			const outside = !(active instanceof Node) || !dialog.contains(active);
			if (event.shiftKey ? outside || active === first : outside || active === last) {
				event.preventDefault();
				(event.shiftKey ? last : first).focus();
			}
		}
	};
	const onBackdropClick = (event: MouseEvent) => {
		if (event.target === modalRoot) closeModal();
	};
	window.addEventListener('keydown', onKeyDown, true);
	window.addEventListener('popstate', closeModal);
	modalRoot.addEventListener('mousedown', onBackdropClick);
	header.querySelector('.bf-pg-close')!.addEventListener('click', closeModal);
	modalCleanup = () => {
		window.removeEventListener('keydown', onKeyDown, true);
		window.removeEventListener('popstate', closeModal);
	};

	modalRoot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
	dialog.animate(
		[
			{ opacity: 0, transform: 'scale(0.97)' },
			{ opacity: 1, transform: 'scale(1)' },
		],
		{ duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
	);
	header.querySelector<HTMLButtonElement>('.bf-pg-close')?.focus({ preventScroll: true });
}

function closeModal() {
	if (!modalRoot) return;
	modalCleanup?.();
	modalCleanup = null;
	modalView?.destroy();
	modalView = null;
	try {
		modalRoot.hidePopover();
	} catch {}
	modalRoot.remove();
	modalRoot = null;
	void inlineView?.load({ motion: false });
	document.querySelector<HTMLButtonElement>('.bf-pg-expand')?.focus({ preventScroll: true });
}

export type PriceGraphItem = Omit<GraphItem, 'cs2shUrl'>;

function qualityName(statTrak?: boolean, souvenir?: boolean, highlight?: boolean) {
	return statTrak ? 'StatTrak™' : souvenir ? 'Souvenir' : highlight ? 'Highlight' : null;
}

function dialogItemImage() {
	const image = inlineView?.root.closest('item-detail')?.querySelector<HTMLImageElement>('img.item-img');
	const frame = image?.closest<HTMLElement>('.container');
	const style = frame ? getComputedStyle(frame) : null;
	return {
		src: image?.currentSrc || image?.src || null,
		rarity: style?.backgroundImage.includes('gradient') ? { background: style.backgroundImage, color: style.borderBottomColor } : null,
	};
}

function fillSubtitle(subtitle: HTMLElement, item: GraphItem) {
	if (item.quality) {
		const quality = createElement('span', 'bf-pg-modal-quality');
		quality.textContent = item.quality;
		quality.style.color = QUALITY_COLORS[item.quality] ?? '';
		subtitle.append(quality, item.details ? ' ' : '');
	}
	subtitle.append(item.details);
	if (item.variant) {
		const variant = createElement('span', 'bf-pg-modal-variant');
		variant.textContent = item.variant;
		const badge = variantBadgeFamily(item.name);
		if (badge) variant.dataset.badge = badge;
		else variant.style.color = (item.name.includes('Gamma Doppler') ? GAMMA_DOPPLER_COLORS : DOPPLER_COLORS)[item.variant as DopplerPhase] ?? '';
		subtitle.append(item.details || item.quality ? ' (' : '(', variant, ')');
	}
}

export function priceGraphItemFromListing(listing: CSFloat.ListingData): PriceGraphItem | null {
	const item = listing.item;
	if (!item?.market_hash_name) return null;
	return {
		name: item.market_hash_name,
		variant: cs2shVariant(item),
		title: item.item_name ?? item.market_hash_name,
		quality: qualityName(item.is_stattrak, item.is_souvenir, item.is_highlight),
		details: item.is_commodity ? `${item.rarity_name} ${item.type_name}` : (item.wear_name ?? ''),
	};
}

export function priceGraphItemFromFloatItem(item: CSFloat.FloatItem, marketHashName: string): PriceGraphItem | null {
	if (variantBadgeFamily(marketHashName)) return null;
	return {
		name: marketHashName,
		variant: variantFromStyle(item.style),
		title: item.name,
		quality: qualityName(item.isStatTrak, item.isSouvenir, item.isHighlight),
		details: item.condition ?? item.quality,
	};
}

function setActive(historyGrid: HTMLElement, active: boolean) {
	const wasActive = historyGrid.classList.contains('bf-pricegraph-active');
	historyGrid.classList.toggle('bf-pricegraph-active', active);
	const toggle = historyGrid.querySelector<HTMLElement>('.bf-pricegraph-toggle');
	toggle?.classList.toggle('mat-button-toggle-checked', active);
	toggle?.querySelector('button')?.setAttribute('aria-checked', String(active));
	for (const host of historyGrid.querySelectorAll<HTMLElement>('.header mat-button-toggle:not(.bf-pricegraph-toggle)')) {
		host.querySelector('button')?.setAttribute('aria-checked', String(!active && host.classList.contains('mat-button-toggle-checked')));
	}
	const panel = historyGrid.querySelector<HTMLElement>('.bf-pg');
	if (panel) panel.hidden = !active;
	if (active) {
		if (!wasActive) inlineView?.reveal();
		void inlineView?.load();
	}
}

const watchedGrids = new WeakSet<HTMLElement>();

function watchHeader(historyGrid: HTMLElement) {
	const header = historyGrid.querySelector<HTMLElement>('.header');
	if (!header || watchedGrids.has(historyGrid)) return;
	watchedGrids.add(historyGrid);
	const observer = new MutationObserver((records) => {
		if (!historyGrid.querySelector('.header .bf-pricegraph-toggle')) {
			if (injectTab(historyGrid)) setActive(historyGrid, historyGrid.classList.contains('bf-pricegraph-active'));
			return;
		}
		if (!historyGrid.classList.contains('bf-pricegraph-active')) return;
		const picked = records.some(
			(record) =>
				record.type === 'attributes' &&
				record.target instanceof HTMLElement &&
				record.target.matches('mat-button-toggle:not(.bf-pricegraph-toggle)') &&
				record.target.classList.contains('mat-button-toggle-checked') &&
				!(record.oldValue ?? '').includes('mat-button-toggle-checked')
		);
		if (picked) {
			setActive(historyGrid, false);
		}
	});
	observer.observe(historyGrid, { childList: true, subtree: false });
	observer.observe(header, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
}

function injectTab(historyGrid: HTMLElement) {
	const group = historyGrid.querySelector<HTMLElement>('.header mat-button-toggle-group');
	const template = group?.querySelector<HTMLElement>('mat-button-toggle:not(.bf-pricegraph-toggle)');
	if (!group || !template) return false;
	if (group.querySelector('.bf-pricegraph-toggle')) return true;

	const toggle = template.cloneNode(true) as HTMLElement;
	toggle.removeAttribute('id');
	toggle.classList.remove('mat-button-toggle-checked');
	toggle.classList.add('bf-pricegraph-toggle');
	const button = toggle.querySelector('button');
	if (!button) return false;
	button.removeAttribute('id');
	button.removeAttribute('name');
	button.setAttribute('aria-checked', 'false');
	button.setAttribute('tabindex', '0');
	const label = toggle.querySelector('.mat-button-toggle-label-content');
	if (label) label.textContent = 'Price Graph';
	// An extra tab after CSFloat's own: it is never selected when a dialog opens.
	group.appendChild(toggle);

	button.addEventListener('click', (event) => {
		event.stopPropagation();
		setActive(historyGrid, true);
	});
	onIntent(button, () => prefetch(state.source, state.range), { focus: true });
	group.addEventListener('click', (event) => {
		const clicked = (event.target as HTMLElement).closest('mat-button-toggle');
		if (clicked && clicked !== toggle && historyGrid.classList.contains('bf-pricegraph-active')) {
			setActive(historyGrid, false);
		}
	});
	return true;
}

async function waitForHistoryGrid(detail: Element) {
	for (let tries = 0; tries < 25 && detail.isConnected; tries++) {
		if (detail.querySelector('.grid-history .header mat-button-toggle')) {
			return detail.querySelector<HTMLElement>('.grid-history');
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	return null;
}

export async function addPriceGraph(container: Element, item: PriceGraphItem | null) {
	if (!getCSFloatSettings()['csf-pricegraph']) return;
	if (!item?.name) return;

	const detail = container.closest('item-detail') ?? container.querySelector('item-detail');
	if (!detail) return;
	if (!dialogOrder.has(detail)) dialogOrder.set(detail, ++dialogCount);
	// Bail before claiming a call slot: an older dialog must not cancel the newest dialog's pending call.
	if (dialogOrder.get(detail) !== dialogCount) return;
	const call = ++addCalls;
	const superseded = () => call !== addCalls || !detail.isConnected || dialogOrder.get(detail) !== dialogCount;
	if (superseded()) return;
	const historyGrid = await waitForHistoryGrid(detail);
	if (!historyGrid || superseded()) return;

	await loadState();
	const { userCurrency, currencyRate } = await getCurrencyRate();
	if (superseded()) return;
	const resolved = resolveCS2shCurrency(userCurrency, currencyRate);
	graphCurrency = { code: resolved.currency === 'USD' && resolved.factor !== 1 ? userCurrency : resolved.currency, request: resolved.currency, factor: resolved.factor };
	currentItem = { ...item, cs2shUrl: getCS2shURL(item.name, item.variant) };

	if (!injectTab(historyGrid)) return;
	watchHeader(historyGrid);

	let panel = historyGrid.querySelector<HTMLElement>('.bf-pg');
	if (!panel || inlineView?.root !== panel) {
		inlineView?.destroy();
		panel?.remove();
		panel = createElement('div', 'bf-pg');
		panel.hidden = true;
		historyGrid.appendChild(panel);
		inlineView = createGraphView(panel, { expanded: false });
	}

	// Keep the current dialog's selection on re-entry; a fresh dialog starts on CSFloat's own tab.
	setActive(historyGrid, historyGrid.classList.contains('bf-pricegraph-active'));
}
