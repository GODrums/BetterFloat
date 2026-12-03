export namespace CS2sh {
	export type Currency = 'AUD' | 'CAD' | 'CHF' | 'CNY' | 'EUR' | 'GBP' | 'JPY' | 'NZD' | 'SGD' | 'USD';

	export type Source = 'aggregate' | 'csfloat';

	export type Range = '1M' | '3M' | '1Y' | 'ALL';

	export type SummaryRequest = {
		name: string;
		variant?: string | null;
		currency?: Currency | null;
	};

	export type HistoryRequest = SummaryRequest & {
		source: Source;
		range: Range;
	};

	export type Summary = {
		name: string;
		variant: string | null;
		url: string;
		currency: Currency;
		as_of: number;
		price: number | null;
		listings: number | null;
		price_at: number | null;
		change: { '24h': number | null; '7d': number | null; '30d': number | null };
		sparkline_7d: number[];
	};

	export type PriceRow = [t: number, price: number, listings: number | null];

	export type DailyRow = [t: number, sale_volume: number | null, supply: number | null];

	export type History = {
		name: string;
		variant: string | null;
		source: Source;
		range: Range;
		interval: '4h' | '1d';
		currency: Currency;
		url: string;
		as_of: number;
		prices: {
			columns: ['t', 'price', 'listings'];
			rows: PriceRow[];
			last_is_live: boolean;
		};
		daily: {
			columns: ['t', 'sale_volume', 'supply'];
			rows: DailyRow[];
		};
	};

	export type ErrorCode =
		| 'invalid_request'
		| 'invalid_source'
		| 'invalid_range'
		| 'invalid_currency'
		| 'not_found'
		| 'method_not_allowed'
		| 'rate_limited'
		| 'internal_error'
		| 'service_unavailable'
		| 'network_error';

	export type Result<T> = { data: T; error: null } | { data: null; error: ErrorCode };
}
