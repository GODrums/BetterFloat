import type { IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';

import type { CS2sh } from '~lib/@typings/CS2shTypes';

export type BandMetric = 'sales' | 'listings';

type DrawTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];
type BitmapScope = Parameters<Parameters<DrawTarget['useBitmapCoordinateSpace']>[0]>[0];

type Bucket = { from: number; to: number; volume: number; t: number };

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const FIRST_MONDAY = Date.UTC(1970, 0, 5);
const MIN_BAR_WIDTH = 3;
const MIN_DISTINCT_VALUES = 5;

const BAR_COLOR = 'rgba(62, 152, 255, 0.2)';
const LINE_COLOR = 'rgba(62, 152, 255, 0.55)';
const LINE_FILL_TOP = 'rgba(62, 152, 255, 0.16)';
const LINE_FILL_BOTTOM = 'rgba(62, 152, 255, 0.02)';
const LINE_WIDTH = 1.5;
const BAND_RATIO = 0.22;
const BAND_MAX_HEIGHT = 120;

export function lowerBound(times: number[], value: number) {
	let low = 0;
	let high = times.length;
	while (low < high) {
		const mid = (low + high) >> 1;
		if ((times[mid] ?? Number.POSITIVE_INFINITY) < value) low = mid + 1;
		else high = mid;
	}
	return low;
}

function groupBuckets(days: Bucket[], keyOf: (t: number) => number) {
	const grouped: Bucket[] = [];
	let currentKey: number | null = null;
	for (const day of days) {
		const key = keyOf(day.t);
		const last = grouped.at(-1);
		if (last && key === currentKey) {
			last.to = day.to;
			last.volume += day.volume;
		} else {
			grouped.push({ ...day });
			currentKey = key;
		}
	}
	return grouped;
}

function variesEnough(values: Iterable<number>) {
	return new Set(values).size >= MIN_DISTINCT_VALUES;
}

export class VolumeBand implements ISeriesPrimitive<Time> {
	private chart: IChartApiBase<Time> | null = null;
	private requestUpdate: (() => void) | null = null;
	private metric: BandMetric = 'sales';
	private levels: [Bucket[], Bucket[], Bucket[]] = [[], [], []];
	private listings: (number | null)[] = [];
	private drawable: Record<BandMetric, boolean> = { sales: false, listings: false };

	private readonly view: IPrimitivePaneView = {
		zOrder: () => 'bottom',
		renderer: () => (this.isShown() ? { draw: (target: DrawTarget) => this.draw(target) } : null),
	};

	attached({ chart, requestUpdate }: SeriesAttachedParameter<Time>) {
		this.chart = chart;
		this.requestUpdate = requestUpdate;
	}

	detached() {
		this.chart = null;
		this.requestUpdate = null;
	}

	paneViews() {
		return [this.view];
	}

	setData(priceRows: CS2sh.PriceRow[], daily: CS2sh.DailyRow[]): Record<BandMetric, boolean> {
		const priceTimes = priceRows.map(([t]) => t);
		const days: Bucket[] = [];
		for (const [t, volume] of daily) {
			if (volume === null) continue;
			const from = lowerBound(priceTimes, t);
			const to = lowerBound(priceTimes, t + DAY);
			if (to > from) days.push({ from, to, volume, t });
		}
		this.levels = [
			days,
			groupBuckets(days, (t) => Math.floor((t - FIRST_MONDAY) / WEEK)),
			groupBuckets(days, (t) => {
				const date = new Date(t);
				return date.getUTCFullYear() * 12 + date.getUTCMonth();
			}),
		];
		this.listings = priceRows.map(([, , listings]) => listings);
		const listed = this.listings.filter((value): value is number => value !== null);

		this.drawable = {
			sales: days.some((day) => day.volume > 0) && variesEnough(days.map((day) => day.volume)),
			listings: variesEnough(listed),
		};
		this.requestUpdate?.();
		return { sales: days.length > 0, listings: listed.length > 0 };
	}

	setMetric(metric: BandMetric) {
		if (metric === this.metric) return;
		this.metric = metric;
		this.requestUpdate?.();
	}

	isShown() {
		return this.drawable[this.metric];
	}

	bandHeight(paneHeight: number) {
		return this.isShown() ? Math.min(BAND_MAX_HEIGHT, Math.round(paneHeight * BAND_RATIO)) : 0;
	}

	private draw(target: DrawTarget) {
		// biome-ignore lint/correctness/useHookAtTopLevel: fancy-canvas drawing API, not a React hook
		target.useBitmapCoordinateSpace((scope) => (this.metric === 'sales' ? this.drawBars(scope) : this.drawLine(scope)));
	}

	/** Slot geometry. logicalToCoordinate gives a slot's center and only takes whole slots (anything else maps to 0). */
	private slots() {
		const timeScale = this.chart?.timeScale();
		if (!timeScale) return null;
		const zero = timeScale.logicalToCoordinate(0 as Logical);
		const one = timeScale.logicalToCoordinate(1 as Logical);
		if (zero === null || one === null) return null;
		return { timeScale, slotWidth: one - zero };
	}

	private drawBars({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }: BitmapScope) {
		const geometry = this.slots();
		if (!geometry) return;
		const { timeScale, slotWidth } = geometry;
		// a slot's left edge is its center minus half a slot
		const leftEdge = (slot: number) => {
			const center = timeScale.logicalToCoordinate(slot as Logical);
			return center === null ? null : center - slotWidth / 2;
		};

		const dayWidth = this.levels[0].length ? this.averageSlots(this.levels[0]) * slotWidth : 0;
		const level = dayWidth >= MIN_BAR_WIDTH ? 0 : dayWidth * 7 >= MIN_BAR_WIDTH ? 1 : 2;
		const buckets = this.levels[level];
		const range = timeScale.getVisibleLogicalRange();
		const inView = (bucket: Bucket) => !range || (bucket.to > range.from && bucket.from <= range.to);

		let max = 0;
		for (const bucket of buckets) {
			if (inView(bucket)) max = Math.max(max, bucket.volume);
		}
		if (max <= 0) return;

		const band = this.bandHeight(bitmapSize.height / verticalPixelRatio) * verticalPixelRatio;
		const gap = Math.max(1, Math.round(horizontalPixelRatio));
		context.fillStyle = BAR_COLOR;
		for (const bucket of buckets) {
			if (bucket.volume <= 0 || !inView(bucket)) continue;
			const x0 = leftEdge(bucket.from);
			const x1 = leftEdge(bucket.to);
			if (x0 === null || x1 === null) continue;
			const left = Math.round(x0 * horizontalPixelRatio);
			const right = Math.round(x1 * horizontalPixelRatio);
			const width = Math.max(1, right - left - (right - left >= 4 * gap ? gap : 0));
			const height = Math.max(Math.round(verticalPixelRatio), Math.round((bucket.volume / max) * band));
			context.fillRect(left, bitmapSize.height - height, width, height);
		}
	}

	private drawLine({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }: BitmapScope) {
		const geometry = this.slots();
		if (!geometry) return;
		const { timeScale } = geometry;
		const range = timeScale.getVisibleLogicalRange();
		const first = Math.max(0, range ? Math.floor(range.from) : 0);
		const last = Math.min(this.listings.length - 1, range ? Math.ceil(range.to) : this.listings.length - 1);

		let low = Number.POSITIVE_INFINITY;
		let high = Number.NEGATIVE_INFINITY;
		for (let slot = first; slot <= last; slot++) {
			const value = this.listings[slot];
			if (value === null || value === undefined) continue;
			low = Math.min(low, value);
			high = Math.max(high, value);
		}
		if (!Number.isFinite(low)) return;

		const band = this.bandHeight(bitmapSize.height / verticalPixelRatio) * verticalPixelRatio;
		const bottom = bitmapSize.height;
		const inset = Math.round(4 * verticalPixelRatio);
		const span = high - low;
		const y = (value: number) => (span > 0 ? bottom - inset - ((value - low) / span) * (band - 2 * inset) : bottom - band / 2);
		const x = (slot: number) => {
			const coordinate = timeScale.logicalToCoordinate(slot as Logical);
			return coordinate === null ? null : coordinate * horizontalPixelRatio;
		};

		const runs: { x: number; y: number }[][] = [];
		let run: { x: number; y: number }[] = [];
		for (let slot = first; slot <= last; slot++) {
			const value = this.listings[slot];
			const px = x(slot);
			if (value === null || value === undefined || px === null) {
				if (run.length) runs.push(run);
				run = [];
				continue;
			}
			run.push({ x: px, y: y(value) });
		}
		if (run.length) runs.push(run);

		const fill = context.createLinearGradient(0, bottom - band, 0, bottom);
		fill.addColorStop(0, LINE_FILL_TOP);
		fill.addColorStop(1, LINE_FILL_BOTTOM);
		context.lineWidth = LINE_WIDTH * verticalPixelRatio;
		context.lineJoin = 'round';
		context.lineCap = 'round';
		for (const points of runs) {
			const start = points[0];
			const end = points.at(-1);
			if (!start || !end) continue;
			context.beginPath();
			context.moveTo(start.x, bottom);
			for (const point of points) context.lineTo(point.x, point.y);
			context.lineTo(end.x, bottom);
			context.closePath();
			context.fillStyle = fill;
			context.fill();

			context.beginPath();
			context.moveTo(start.x, start.y);
			for (const point of points) context.lineTo(point.x, point.y);
			context.strokeStyle = LINE_COLOR;
			context.stroke();
		}
	}

	private averageSlots(days: Bucket[]) {
		const first = days[0];
		const last = days.at(-1);
		if (!first || !last) return 1;
		return (last.to - first.from) / days.length;
	}
}
