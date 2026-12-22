import { decodeJwt, type JWTPayload } from 'jose';
import { ExtensionStorage, getSecureStorage, getSetting, type IStorage } from './storage';

interface CustomerClaims extends JWTPayload {
	/** No longer filled since 3.7.2, see `provider` */
	customerId?: string;
	provider?: 'stripe' | 'crypto' | 'custom';
	plan: {
		currentPeriodStart: number;
		currentPeriodEnd: number;
		cancelAtPeriodEnd: boolean;
	};
	status: string;
}

function checkJwtClaims(decodedJwt: CustomerClaims & JWTPayload, steamId: string | undefined) {
	if (!decodedJwt.exp || !decodedJwt.sub) {
		throw new Error('Invalid JWT decodedJwt');
	}

	if (!decodedJwt.plan || decodedJwt.plan.currentPeriodStart === undefined || decodedJwt.plan.currentPeriodEnd === undefined || decodedJwt.plan.cancelAtPeriodEnd === undefined) {
		throw new Error('Invalid JWT plan decodedJwt');
	}

	if (decodedJwt.iss !== 'betterfloat') {
		throw new Error('Invalid JWT issuer');
	}

	if (!steamId || decodedJwt.sub !== steamId) {
		throw new Error('Invalid JWT subject');
	}

	if (new Date(decodedJwt.exp * 1000) < new Date()) {
		throw new Error('JWT expired');
	}
}

// secure storage keys: the raw token (sent to the API as proof of Pro) and its decoded claims
const TOKEN_KEY = 'planToken';
const DECODED_JWT_KEY = 'decodedJwt';
// how long Pro survives past the token's expiry while the server can't be reached
const OFFLINE_GRACE = 3 * 24 * 60 * 60 * 1000;

export async function synchronizePlanWithStorage(expired = false): Promise<IStorage['user']> {
	const secureStorage = await getSecureStorage();
	let decodedJwt = await secureStorage.getItem<CustomerClaims & JWTPayload>(DECODED_JWT_KEY);
	// installs from before 3.7.2 only stored the decoded claims, fetch the raw token once
	const hasRawToken = !!(await secureStorage.getItem<string>(TOKEN_KEY));

	let newPlan: IStorage['user']['plan'] = { type: 'free' };

	const user = await getSetting<IStorage['user']>('user');

	if (decodedJwt && user?.steam?.steamid) {
		// check if token or plan is expired and refresh
		if (expired || !hasRawToken || (decodedJwt.exp && decodedJwt.exp * 1000 < Date.now())) {
			const newToken = await refreshToken(user!.steam!.steamid!);
			if (!newToken) {
				// server unreachable or erroring: that says nothing about the plan, so keep it for a while
				const stillValid = (decodedJwt.exp ?? 0) * 1000 + OFFLINE_GRACE > Date.now() && decodedJwt.plan.currentPeriodEnd > Date.now();
				if (stillValid) return user;
				const freeUser: IStorage['user'] = { ...user, plan: { type: 'free' } };
				await storeUser(freeUser, user);
				return freeUser;
			}

			if (newToken.token) {
				newPlan = await applyToken(newToken.token, user);
				decodedJwt = undefined;
			} else {
				// e.g. 'No subscription found': drop the old token so it isn't sent anymore
				await clearStoredToken();
				decodedJwt = undefined;
			}
		}
		// verify token contents
		if (decodedJwt) {
			newPlan = await verifyPlan(decodedJwt, user);
		}
	}

	const newUser = { ...user, plan: newPlan };

	await storeUser(newUser, user);

	return newUser;
}

/**
 * Fetches a fresh token for the given account and stores the resulting plan.
 * Used when the account changed and there is no stored token to refresh yet.
 */
export async function resyncPlanForUser(user: IStorage['user']): Promise<IStorage['user']> {
	let plan: IStorage['user']['plan'] = { type: 'free' };
	const steamId = user?.steam?.steamid;
	if (steamId) {
		const response = await refreshToken(steamId);
		if (response?.token) {
			plan = await applyToken(response.token, user);
		}
	}
	const newUser = { ...user, plan };
	await storeUser(newUser);
	return newUser;
}

/**
 * Writes the user to sync storage, unless it is stored like this already.
 * Sync storage allows only 120 writes per minute for the whole extension, and most plan checks change nothing.
 */
async function storeUser(newUser: IStorage['user'], storedUser?: IStorage['user']) {
	storedUser ??= await getSetting<IStorage['user']>('user');
	if (JSON.stringify(storedUser) === JSON.stringify(newUser)) return;
	await ExtensionStorage.sync.setItem('user', newUser);
}

/** Verifies a freshly issued token against the user and stores it if it grants Pro. */
export async function applyToken(token: string, user: IStorage['user']): Promise<IStorage['user']['plan']> {
	const plan = await verifyPlan(decodeJWT(token), user);
	if (plan.type === 'pro') {
		const secureStorage = await getSecureStorage();
		await secureStorage.setItem(TOKEN_KEY, token);
	} else {
		await clearStoredToken();
	}
	return plan;
}

/** The stored Pro token, if its plan is still running. Sent to the API to unlock Pro data. */
export async function getProToken(): Promise<string | null> {
	const secureStorage = await getSecureStorage();
	const token = await secureStorage.getItem<string>(TOKEN_KEY);
	if (!token) return null;
	try {
		const claims = decodeJWT(token);
		if ((claims.exp ?? 0) * 1000 < Date.now() || claims.plan.currentPeriodEnd < Date.now()) return null;
	} catch {
		return null;
	}
	return token;
}

export async function clearStoredToken() {
	const secureStorage = await getSecureStorage();
	await secureStorage.removeItems([TOKEN_KEY, DECODED_JWT_KEY]);
}

export function decodeJWT(jwt: string) {
	return decodeJwt<CustomerClaims>(jwt);
}

export async function verifyPlan(decodedJwt: CustomerClaims & JWTPayload, user: IStorage['user']): Promise<IStorage['user']['plan']> {
	const secureStorage = await getSecureStorage();
	try {
		checkJwtClaims(decodedJwt, user.steam.steamid);
	} catch (e) {
		console.error(e);
		return { type: 'free' };
	}
	const endDate = new Date(decodedJwt.plan.currentPeriodEnd);
	if (endDate.getTime() < Date.now()) {
		console.error('Subscription expired');
		return { type: 'free' };
	}

	await secureStorage.setItem(DECODED_JWT_KEY, decodedJwt);

	return {
		type: 'pro',
		expiry: Math.min(decodedJwt.exp! * 1000, decodedJwt.plan.currentPeriodEnd),
		provider: decodedJwt.provider ?? (decodedJwt.customerId ? 'stripe' : 'crypto'),
		endDate: decodedJwt.plan.currentPeriodEnd,
	};
}

interface TokenResponse {
	message?: string;
	token: string;
}

export async function refreshToken(steamid: string, maxRetries = 3): Promise<TokenResponse | null> {
	let lastError: Error | null = null;

	for (let attempt = 0; attempt < maxRetries; attempt++) {
		try {
			const response = await fetch(`${process.env.PLASMO_PUBLIC_BETTERFLOATAPI}/subscription/${steamid}`);

			if (response.status === 429) {
				// rate limited: retrying only makes it worse
				return null;
			}

			if (!response.ok) {
				const error = new Error(`HTTP ${response.status} ${response.statusText}`);
				console.error(`Failed to refresh token (attempt ${attempt + 1}/${maxRetries}):`, error.message);
				lastError = error;

				// Wait before retrying (exponential backoff)
				if (attempt < maxRetries - 1) {
					await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
				}
				continue;
			}

			return (await response.json()) as TokenResponse;
		} catch (error) {
			console.error(`Failed to refresh token (attempt ${attempt + 1}/${maxRetries}):`, error);
			lastError = error as Error;

			// Wait before retrying (exponential backoff)
			if (attempt < maxRetries - 1) {
				await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
			}
		}
	}

	console.error(`Failed to refresh token after ${maxRetries} attempts. Last error:`, lastError);
	return null;
}
