import type { CS2sh } from '~lib/@typings/CS2shTypes';
import { isCS2shErrorCode, parseCS2shHistory, parseCS2shSummary } from '~lib/util/cs2sh';

// cs2.sh data is proxied, validated and cached by our own API, so user requests never reach cs2.sh directly.
const PATHS = {
	summary: '/v1/cs2sh/summary',
	history: '/v1/cs2sh/history',
} as const;

type CS2shKind = keyof typeof PATHS;

const PARSERS: Record<CS2shKind, (raw: unknown) => unknown> = {
	summary: parseCS2shSummary,
	history: parseCS2shHistory,
};

const CACHE_TTL = 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
// Keep the worst case (2 × timeout + capped back-off) under the graph's LOAD_TIMEOUT_MS.
const REQUEST_TIMEOUT = 6 * 1000;
const MAX_RETRY_DELAY = 3 * 1000;
const MAX_RETRIES = 1;
// 503 is left out: the API answers it when cs2.sh is down (after its own stale fallback) or the proxy is switched off.
const RETRYABLE_STATUS = new Set([429, 500, 502, 504]);

const cache = new Map<string, { data: unknown; timestamp: number }>();
const inflight = new Map<string, Promise<CS2sh.Result<unknown>>>();

function rememberResponse(key: string, data: unknown) {
	cache.delete(key);
	cache.set(key, { data, timestamp: Date.now() });
	if (cache.size > CACHE_MAX_ENTRIES) {
		const oldestKey = cache.keys().next().value;
		if (oldestKey !== undefined) cache.delete(oldestKey);
	}
}

function retryDelay(response: Response | null, attempt: number) {
	const retryAfter = Number(response?.headers.get('Retry-After'));
	if (Number.isFinite(retryAfter) && retryAfter > 0) {
		return Math.min(retryAfter * 1000, MAX_RETRY_DELAY);
	}
	return Math.min(1000 * 3 ** attempt, MAX_RETRY_DELAY);
}

async function readErrorCode(response: Response): Promise<CS2sh.ErrorCode> {
	try {
		const body = (await response.json()) as { error?: unknown };
		return isCS2shErrorCode(body.error) ? body.error : 'internal_error';
	} catch {
		return response.status === 404 ? 'not_found' : 'network_error';
	}
}

function buildUrl(kind: CS2shKind, request: CS2sh.SummaryRequest | CS2sh.HistoryRequest) {
	const params = new URLSearchParams();
	params.append('name', request.name);
	if (request.variant) params.append('variant', request.variant);
	if (kind === 'history') {
		const { source, range } = request as CS2sh.HistoryRequest;
		params.append('source', source);
		params.append('range', range);
	}
	params.append('currency', request.currency || 'USD');
	return `${process.env.PLASMO_PUBLIC_BETTERFLOATAPI}${PATHS[kind]}?${params}`;
}

async function requestCS2sh<T>(kind: CS2shKind, url: string): Promise<CS2sh.Result<T>> {
	let lastError: CS2sh.ErrorCode = 'network_error';

	for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
		let response: Response | null = null;
		try {
			response = await fetch(url, {
				credentials: 'omit',
				headers: { 'x-via': `BetterFloat/${chrome.runtime.getManifest().version}` },
				signal: AbortSignal.timeout(REQUEST_TIMEOUT),
			});
		} catch {
			lastError = 'network_error';
		}

		if (response?.ok) {
			try {
				// Validate even though the API already does: never trust the shape of a network response.
				const data = PARSERS[kind](await response.json());
				return data === null ? { data: null, error: 'internal_error' } : { data: data as T, error: null };
			} catch {
				return { data: null, error: 'network_error' };
			}
		}

		if (response) {
			lastError = await readErrorCode(response);
			if (!RETRYABLE_STATUS.has(response.status)) {
				return { data: null, error: lastError };
			}
		}

		if (attempt < MAX_RETRIES) {
			await new Promise((resolve) => setTimeout(resolve, retryDelay(response, attempt)));
		}
	}

	return { data: null, error: lastError };
}

export async function fetchCS2sh<T>(kind: CS2shKind, request: CS2sh.SummaryRequest | CS2sh.HistoryRequest): Promise<CS2sh.Result<T>> {
	const key = buildUrl(kind, request);

	const cached = cache.get(key);
	if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
		return { data: cached.data as T, error: null };
	}

	const pending = inflight.get(key);
	if (pending) {
		return pending as Promise<CS2sh.Result<T>>;
	}

	const promise = requestCS2sh<T>(kind, key)
		.then((result) => {
			if (result.data !== null) rememberResponse(key, result.data);
			return result;
		})
		.finally(() => inflight.delete(key));

	inflight.set(key, promise as Promise<CS2sh.Result<unknown>>);
	return promise;
}

export function isValidCS2shRequest(request: Partial<CS2sh.SummaryRequest> | undefined): request is CS2sh.SummaryRequest {
	return !!request && typeof request.name === 'string' && request.name.trim().length > 0 && request.name.length <= 256;
}
