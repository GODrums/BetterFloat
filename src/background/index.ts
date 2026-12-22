import type { Extension } from '~lib/@typings/ExtensionTypes';
import { EVENT_URL_CHANGED } from '~lib/util/globals';
import { resyncPlanForUser, synchronizePlanWithStorage } from '~lib/util/jwt';
import type { IStorage, SettingsUser } from '~lib/util/storage';
import { DEFAULT_SETTINGS, ExtensionStorage } from '~lib/util/storage';
import { executeInjection, isInjectionDomain } from './scripting/injectionhandler';
import { registerSteamIdentityCheck } from './steamIdentity';
import './omnibox';

// Check whether new version is installed
chrome.runtime.onInstalled.addListener(async (details) => {
	if (details.reason === 'install') {
		console.log('[BetterFloat] First install of BetterFloat, enjoy the extension!');

		// set default settings
		ExtensionStorage.sync.setItems(DEFAULT_SETTINGS);

		if (!chrome.runtime.getManifest().name.includes('DEV')) {
			const onboardingUrl = chrome.runtime.getURL('/onboarding.html');
			await chrome.tabs.create({ url: onboardingUrl });
		}
	} else if (details.reason === 'update') {
		const thisVersion = chrome.runtime.getManifest().version;
		console.log('[BetterFloat] Updated from version ' + details.previousVersion + ' to ' + thisVersion + '!');

		// set default settings
		await initializeSettings();
	}
});

async function initializeSettings() {
	const data = await ExtensionStorage.sync.getAll();
	if (!data) {
		console.log('[BetterFloat] No settings found, setting default settings.');
		for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof IStorage>) {
			ExtensionStorage.sync.setItem(key, DEFAULT_SETTINGS[key]);
		}
		return;
	}

	const storedSettings = data as unknown as IStorage;
	console.debug('[BetterFloat] Loaded settings: ', storedSettings);

	// settings that were removed from the extension
	const obsoleteKeys = ['csf-showingamess'].filter((key) => Object.hasOwn(storedSettings, key));
	if (obsoleteKeys.length > 0) {
		await ExtensionStorage.sync.removeItems(obsoleteKeys);
	}

	for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof IStorage>) {
		if (!Object.hasOwn(storedSettings, key)) {
			// add missing settings
			console.log('[BetterFloat] Adding missing setting: ', key);
			ExtensionStorage.sync.setItem(key, DEFAULT_SETTINGS[key]);
		}
	}
}

const urlsToListenFor = ['https://csfloat.com', 'https://skinport.com', 'https://skinbid.com'];

// prevent spamming the same URL
// url -> timestamp
const lastSentMessage: Record<string, number> = {};
const injectedTabs: Record<number, { hostname: string; time: number }> = {};

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
	if (!tab.url) {
		return;
	}
	console.log('[BetterFloat] Tab updated:', changeInfo, tab);

	// if (tab.status === 'loading' || !tab.title) {
	// 	return;
	// }

	// Handle script injection for supported trading sites
	const hostname = new URL(tab.url).hostname;
	if (hostname !== 'cdn.swap.gg' && isInjectionDomain(hostname)) {
		// if within last 1 second, don't inject
		const previousInjection = injectedTabs[tabId];
		if (!previousInjection || previousInjection.hostname !== hostname || Date.now() - previousInjection.time > 1000) {
			injectedTabs[tabId] = { hostname, time: Date.now() };
			const delay = hostname === 'bitskins.com' ? 1000 : 0;
			setTimeout(() => executeInjection(tabId, tab.url!), delay);
			if (hostname === 'csfloat.com') {
				setTimeout(() => executeInjection(tabId, tab.url!), 200);
			}
		}
	}

	// Handle URL change messages for specific sites
	if (urlsToListenFor.some((url) => tab.url!.startsWith(url))) {
		const previousMessage = lastSentMessage[tab.url];
		if (previousMessage !== undefined && Date.now() - previousMessage < 200) {
			console.debug('[BetterFloat] URL changed to: ', tab.url, ' but not sending message because it was sent less than 200ms ago');
			return;
		}
		const url = new URL(tab.url);
		const state: Extension.URLState = {
			site: url.hostname,
			path: url.pathname,
			search: url.search,
			hash: url.hash,
		};
		console.debug('[BetterFloat] URL changed to: ', state);

		// retry sending the message if no receiver is found
		const sendMessageWithRetry = async (retryCount = 0) => {
			lastSentMessage[tab.url!] = Date.now();
			try {
				await chrome.tabs.sendMessage(tabId, {
					type: EVENT_URL_CHANGED,
					state,
				});
			} catch (error) {
				// Retry up to 3 times
				if (retryCount < 3) {
					console.debug(`[BetterFloat] Message send failed, retrying (${retryCount + 1}/3)...`);
					setTimeout(() => sendMessageWithRetry(retryCount + 1), 1000); // Retry after 1 second
				} else {
					console.error('[BetterFloat] Failed to send message after 3 retries:', error);
				}
			}
		};

		sendMessageWithRetry();
	}
});

// the service worker restarts often, only refresh the plan every so often
const PRO_PLAN_CHECK_INTERVAL = 30 * 60 * 1000;
// signed-in free users are rechecked too, so a purchase (or a wrong downgrade) is picked up without a manual sync
const FREE_PLAN_CHECK_INTERVAL = 6 * 60 * 60 * 1000;

async function checkUserPlan() {
	try {
		const user = await ExtensionStorage.sync.getItem<SettingsUser>('user');
		if (!user?.steam?.steamid) return;

		const interval = user.plan?.type === 'pro' ? PRO_PLAN_CHECK_INTERVAL : FREE_PLAN_CHECK_INTERVAL;
		const { lastPlanCheck } = await chrome.storage.session.get<{ lastPlanCheck?: number }>('lastPlanCheck');
		if (lastPlanCheck && Date.now() - lastPlanCheck < interval) return;
		await chrome.storage.session.set({ lastPlanCheck: Date.now() });

		if (user.plan?.type === 'pro') {
			await synchronizePlanWithStorage(true);
		} else {
			await resyncPlanForUser(user);
		}
	} catch (error) {
		console.error('[BetterFloat] Failed to check/synchronize user plan:', error);
	}
}

checkUserPlan();
registerSteamIdentityCheck();

chrome.tabs.onRemoved.addListener((tabId) => {
	delete injectedTabs[tabId];
});
