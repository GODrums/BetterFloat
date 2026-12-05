import type { CS2sh } from '~lib/@typings/CS2shTypes';

const CS2SH_API = 'https://cs2.sh';

const PATHS = {
	summary: '/betterfloat/v1/summary',
	history: '/betterfloat/v1/history',
} as const;

type CS2shKind = keyof typeof PATHS;

const CACHE_TTL = 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const REQUEST_TIMEOUT = 20 * 1000;
const MAX_RETRIES = 2;
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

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
		return Math.min(retryAfter, 10) * 1000;
	}
	return 1000 * 3 ** attempt;
}

async function readErrorCode(response: Response): Promise<CS2sh.ErrorCode> {
	try {
		const body = (await response.json()) as { error?: CS2sh.ErrorCode };
		return body.error ?? 'internal_error';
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
	return `${CS2SH_API}${PATHS[kind]}?${params}`;
}

async function requestCS2sh<T>(url: string): Promise<CS2sh.Result<T>> {
	let lastError: CS2sh.ErrorCode = 'network_error';

	for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
		let response: Response | null = null;
		try {
			// No headers: any header outside the CORS safelist would add a preflight to every request.
			response = await fetch(url, {
				credentials: 'omit',
				signal: AbortSignal.timeout(REQUEST_TIMEOUT),
			});
		} catch {
			lastError = 'network_error';
		}

		if (response?.ok) {
			try {
				return { data: (await response.json()) as T, error: null };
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

	const promise = requestCS2sh<T>(key)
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
