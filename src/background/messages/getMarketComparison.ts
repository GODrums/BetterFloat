import type { Extension } from '~lib/@typings/ExtensionTypes';
import { defineBackgroundHandler } from '~lib/messaging/background';
import { FreeMarkets } from '~lib/util/globals';
import { getProToken, synchronizePlanWithStorage } from '~lib/util/jwt';
import { ExtensionStorage, type IStorage } from '~lib/util/storage';

export type GetMarketComparisonRequest = {
	buff_name: string;
	isVIP?: boolean;
};

export type GetMarketComparisonResponse = {
	data: Extension.APIMarketResponse;
	fromCache: boolean;
};

declare module '~lib/messaging/background' {
	interface BackgroundProtocol {
		getMarketComparison: (data: GetMarketComparisonRequest) => GetMarketComparisonResponse;
	}
}

// Cache TTL in milliseconds (15 minutes)
const CACHE_TTL = 15 * 60 * 1000;

// In-memory cache to avoid redundant API calls, keyed by access tier and item
let marketComparisonCache: Record<string, { data: Extension.APIMarketResponse; timestamp: number }> = {};

/** Drops cached responses, e.g. when the account behind them changed. */
export function clearMarketComparisonCache() {
	marketComparisonCache = {};
}

const VIP_STEAM_ID = '76561198112185660';

type ProAuth = { authorization: string } | { steamId: string } | null;

// Pro users updating from before 3.7.2 have no stored token yet: fetch one, at most every 10 minutes
const TOKEN_FETCH_INTERVAL = 10 * 60 * 1000;
let lastTokenFetch = 0;

async function getOrFetchProToken() {
	const token = await getProToken();
	if (token || Date.now() - lastTokenFetch < TOKEN_FETCH_INTERVAL) return token;
	lastTokenFetch = Date.now();
	try {
		await synchronizePlanWithStorage();
	} catch (error) {
		console.error('[BetterFloat] Failed to fetch Pro token:', error);
	}
	return getProToken();
}

defineBackgroundHandler('getMarketComparison', async (data) => {
	if (!data || typeof data.buff_name !== 'string' || !data.buff_name) {
		throw new Error('Request body is missing');
	}

	const { buff_name: buffName, isVIP } = data;

	// check user subscription and steamid
	const user = await ExtensionStorage.sync.getItem<IStorage['user']>('user');

	// the API only unlocks Pro markets for a valid Pro token (or the VIP account)
	let auth: ProAuth = null;
	if (isVIP) {
		auth = { steamId: VIP_STEAM_ID };
	} else if (user?.plan?.type === 'pro') {
		const token = await getOrFetchProToken();
		if (token) auth = { authorization: `Bearer ${token}` };
	}

	return fetchMarketComparisonData(buffName, auth);
});

const fetchMarketComparisonData = async (buffName: string, auth: ProAuth) => {
	const manifestVersion = chrome.runtime.getManifest().version;
	const cacheKey = `${auth ? 'pro' : 'free'}:${buffName}`;
	// Check in-memory cache first
	const cached = marketComparisonCache[cacheKey];
	if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
		return {
			data: cached.data,
			fromCache: true,
		};
	}

	try {
		const response = await fetch(`${process.env.PLASMO_PUBLIC_BETTERFLOATAPI}/v1/price/${buffName}`, {
			method: 'GET',
			headers: {
				'Content-Type': 'application/json',
				'x-via': `BetterFloat/${manifestVersion}`,
				...(auth && 'authorization' in auth ? { Authorization: auth.authorization } : {}),
				...(auth && 'steamId' in auth ? { 'x-steamid': auth.steamId } : {}),
			},
		});

		if (!response.ok) {
			const errorData = await response.json();
			throw new Error('Error fetching market comparison data: ' + (errorData.message || 'Unknown error'));
		}

		let data = (await response.json()) as Extension.APIMarketResponse;

		if (!auth) {
			const newData: Partial<Extension.APIMarketResponse> = {};
			for (const market of FreeMarkets) {
				newData[market] = data[market];
			}
			data = newData as Extension.APIMarketResponse;
		}

		// Update both caches
		const cacheEntry = {
			data,
			timestamp: Date.now(),
		};
		marketComparisonCache[cacheKey] = cacheEntry;

		return {
			data,
			fromCache: false,
		};
	} catch (error) {
		console.error('[BetterFloat] Error fetching market comparison data:', error);
		return {
			data: {},
			fromCache: false,
		};
	}
};
