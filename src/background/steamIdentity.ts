import { clearStoredToken, resyncPlanForUser } from '~lib/util/jwt';
import { getSteamLogin } from '~lib/util/steam';
import { ExtensionStorage, type IStorage } from '~lib/util/storage';
import { clearMarketComparisonCache } from './messages/getMarketComparison';

const LAST_CHECK_KEY = 'lastSteamIdentityCheck';
const CHECK_INTERVAL = 4 * 60 * 60 * 1000;

/**
 * Re-reads the Steam account that is logged in on steamcommunity.com and follows account switches,
 * so the stored SteamID (which decides whose plan the extension fetches) can't silently drift away
 * from the account actually used in this browser.
 *
 * Only a successful read changes anything: on network or Steam errors the current state is kept.
 * If Steam reports no logged-in account, the current state is kept as well. Logging out of Steam is
 * common (e.g. cleared cookies) and shouldn't cost a paying user their Pro features, at the price that
 * a stored SteamID can't be re-checked while the browser is logged out of Steam.
 *
 * Users who never signed in to the extension are left alone, signing in stays their choice.
 *
 * @returns whether the account changed
 */
export async function checkSteamIdentity(): Promise<boolean> {
	const user = await ExtensionStorage.sync.getItem<IStorage['user']>('user');
	const storedSteamId = user?.steam?.steamid;
	if (!user || !storedSteamId) return false;

	let steam: Awaited<ReturnType<typeof getSteamLogin>>;
	try {
		steam = await getSteamLogin();
	} catch (error) {
		console.debug('[BetterFloat] Could not check the Steam login, keeping the current account:', error);
		return false;
	}
	if (!steam?.steamid || steam.steamid === storedSteamId) return false;

	console.log('[BetterFloat] Steam account changed, syncing the plan of the new account.');
	await clearStoredToken();
	clearMarketComparisonCache();
	const newUser: IStorage['user'] = { ...user, steam, plan: { type: 'free' } };
	await ExtensionStorage.sync.setItem('user', newUser);
	try {
		await resyncPlanForUser(newUser);
	} catch (error) {
		console.error('[BetterFloat] Failed to sync the plan of the new Steam account:', error);
	}
	return true;
}

// resolves to whether the running call actually checked the Steam account
let running: Promise<boolean> | null = null;

async function checkIfDue(force: boolean): Promise<boolean> {
	const { [LAST_CHECK_KEY]: lastCheck } = await chrome.storage.local.get<Record<string, number | undefined>>(LAST_CHECK_KEY);
	if (!force && lastCheck && Date.now() - lastCheck < CHECK_INTERVAL) return false;
	await chrome.storage.local.set({ [LAST_CHECK_KEY]: Date.now() });
	await checkSteamIdentity();
	return true;
}

/** Runs the check unless one ran within CHECK_INTERVAL; `force` (browser start) skips that wait. */
async function runSteamIdentityCheck(force = false) {
	if (running) {
		// a forced check still runs after a concurrent call that skipped because of the timestamp
		const checked = await running;
		if (checked || !force) return;
	}
	running = checkIfDue(force).catch((error) => {
		console.error('[BetterFloat] Steam account check failed:', error);
		return true;
	});
	try {
		await running;
	} finally {
		running = null;
	}
}

/**
 * Runs the check at browser start and, while the browser is in use, at most every few hours.
 * The service worker starts again on most browsing activity, so checking a timestamp on each start
 * covers active use without an alarm (and its permission). An idle browser isn't checked, but it
 * also makes no requests that could use a wrong account.
 */
export function registerSteamIdentityCheck() {
	chrome.runtime.onStartup.addListener(() => {
		void runSteamIdentityCheck(true);
	});

	void runSteamIdentityCheck();
}
