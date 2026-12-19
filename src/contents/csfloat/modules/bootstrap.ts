import { initPriceMapping } from '~lib/shared/pricing';
import { checkUserPlanPro } from '~lib/util/helperfunctions';
import { getAllSettings, getSetting, type IStorage } from '~lib/util/storage';

import { activateCSFloatEventHandler } from '../events';
import { activateCSFloatUrlHandler } from '../url';
import { addCartButtonListener } from './cart';
import { adjustItem, adjustSimilarItem, getInsertTypeForItemCard } from './item';
import { startMutationObserver } from './observer';
import { getRefreshTimer, markObserverStarted, setCSFloatSettings, setRefreshTimer } from './runtime';

async function waitForElements(selector: string, tries = 50) {
	let elements = document.querySelectorAll(selector);
	while (elements.length === 0 && tries-- > 0) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		elements = document.querySelectorAll(selector);
	}
	return [...elements];
}

async function firstLaunch() {
	let items = document.querySelectorAll('item-card');
	let tries = 20;
	while (items.length === 0 && tries-- > 0) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		items = document.querySelectorAll('item-card');
	}

	for (const item of items) {
		await adjustItem(item, getInsertTypeForItemCard(item));
	}

	if (items.length < 40) {
		const newItems = document.querySelectorAll('item-card');
		for (const item of newItems) {
			await adjustItem(item, getInsertTypeForItemCard(item));
		}
	}

	if (location.pathname.startsWith('/item/')) {
		// firstLaunch must always finish: the mutation observer only starts afterwards, so an endless wait here left every
		// later dialog without enhancements. CSFloat now renders similar items as app-item-list-card, so don't wait for
		// item-cards there; any that render later are picked up by the observer.
		const popoutItem = (await waitForElements('.grid-item > item-card'))[0];
		if (popoutItem && !popoutItem.querySelector('.betterfloat-buff-a')) {
			await adjustItem(popoutItem, getInsertTypeForItemCard(popoutItem));
		}

		for (const item of document.querySelectorAll('app-similar-items item-card')) {
			await adjustItem(item, getInsertTypeForItemCard(item));
		}
	}

	addCartButtonListener();
}

export async function initCSFloat() {
	console.time('[BetterFloat] CSFloat init timer');

	if (location.host !== 'csfloat.com' && !location.host.endsWith('.csfloat.com')) {
		return;
	}

	activateCSFloatEventHandler();

	const settings = await getAllSettings();
	setCSFloatSettings(settings);

	if (!settings['csf-enable']) return;

	await initPriceMapping(settings, 'csf');

	console.timeEnd('[BetterFloat] CSFloat init timer');

	activateCSFloatUrlHandler();
	await firstLaunch();

	// On a direct /item/ load the similar items can render before the observer starts and would never be adjusted.
	// Snapshot them in the same tick the observer starts, so each one is handled exactly once (here or by the observer).
	const renderedSimilarItems = location.pathname.startsWith('/item/') ? [...document.querySelectorAll('app-similar-items .compact-item')] : [];
	if (markObserverStarted()) {
		startMutationObserver();
		console.log('[BetterFloat] Mutation observer started');
	}
	for (const item of renderedSimilarItems) {
		await adjustSimilarItem(item);
	}

	const hasProPlan = await checkUserPlanPro(settings.user);
	// the sync writes the verified plan to storage, so apply it to the settings this page already loaded
	settings.user = (await getSetting<IStorage['user']>('user')) ?? settings.user;

	if (hasProPlan) {
		setRefreshTimer(
			setInterval(
				async () => {
					console.log('[BetterFloat] Refreshing prices (hourly) ...');
					const refreshTimer = getRefreshTimer();
					if (!refreshTimer) {
						return;
					}

					let manifest: chrome.runtime.Manifest | undefined;
					try {
						manifest = chrome.runtime.getManifest();
					} catch (error) {
						console.error('[BetterFloat] Error getting manifest:', error);
					}
					if (!manifest) {
						clearInterval(refreshTimer);
						setRefreshTimer(null);
						return;
					}

					await initPriceMapping(settings, 'csf');
				},
				1000 * 60 * 61
			)
		);
	}
}
