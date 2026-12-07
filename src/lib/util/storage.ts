import { Storage } from '@plasmohq/storage';
import { SecureStorage } from '@plasmohq/storage/secure';
import type { Steam } from '~lib/@typings/SteamTypes';

export const ExtensionStorage = {
	local: new Storage({
		area: 'local',
	}),
	sync: new Storage({
		area: 'sync',
	}),
};

export async function getSecureStorage() {
	const storage = new SecureStorage({
		area: 'local',
	});
	await storage.setPassword(process.env.PLASMO_PUBLIC_CRYPTO!);
	return storage;
}

export async function getSetting<T>(key: keyof IStorage) {
	const setting = await ExtensionStorage.sync.get(key);
	if (typeof setting === 'string' && (setting.startsWith('"') || setting.startsWith('{') || setting.startsWith('['))) {
		return JSON.parse(setting) as T;
	}
	return setting as T;
}

function isNumeric(value: string) {
	return /^-?\d+$/.test(value);
}

export async function getAllSettings() {
	const settings = (await ExtensionStorage.sync.getAll()) as unknown as IStorage;
	const mutableSettings = settings as unknown as Record<keyof IStorage, unknown>;
	// iterate through settings and parse JSON strings correctly
	for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof IStorage>) {
		const rawSetting = mutableSettings[key];
		if (typeof rawSetting === 'string') {
			let result: string | number | boolean | null = null;
			try {
				result = JSON.parse(rawSetting);
			} catch {
				result = rawSetting;
			}
			if (typeof result === 'string') {
				if (isNumeric(result)) {
					// exception for csf-listingage
					if (key === 'csf-listingage') {
						result = true;
						ExtensionStorage.sync.setItem('csf-listingage', true);
					} else {
						result = Number(result);
					}
				} else if (result.startsWith('"') || result.startsWith("'")) {
					result = result.substring(1, result.length - 1);
					ExtensionStorage.sync.setItem(key, result);
				}
			}
			mutableSettings[key] = result;
		}
	}
	if (!settings['user']) {
		settings['user'] = { steam: { isLoggedIn: false }, plan: { type: 'free' } } as SettingsUser;
	}
	return settings;
}

export const CSF_DEFAULT_ACTIONS = {
	'inspect-in-game': true,
	description: true,
	'in-game-screenshot': true,
	'test-in-server': true,
	'gen-code': false,
};

export type CSFActionType = keyof typeof CSF_DEFAULT_ACTIONS;

export const DEFAULT_SETTINGS = {
	'csf-enable': true,
	'csf-altmarket': 'none',
	'csf-autorefresh': true,
	'csf-stickerprices': true,
	'csf-csbluegem': true,
	'csf-marketcomparison': true,
	'csf-pricegraph': true,
	// Tab shown when an item dialog opens: 0 = CSFloat's Sales Graph, 1 = Price Graph, 2 = last opened.
	'csf-pricegraphdefault': 0,
	'csf-sellpricing': true,
	'csf-pricingsource': 'buff',
	'csf-steamsupplement': true,
	'csf-pricereference': 0,
	'csf-refreshinterval': 0,
	'csf-floatappraiser': false,
	'csf-steamlink': true,
	'csf-buffdifference': true,
	'csf-buffdifferencepercent': true,
	'csf-showingamess': false,
	'csf-listingage': true,
	'csf-topbutton': true,
	'csf-quickmenu': false,
	'csf-floatcoloring': true,
	'csf-removeclustering': false,
	'csf-showbargainprice': true,
	'csf-sellerstatistics': true,
	'csf-buyorderpercentage': true,
	'csf-profitpercentage': 100,
	'csf-actions': CSF_DEFAULT_ACTIONS,
	'sp-enable': true,
	'sp-stickerprices': true,
	'sp-csbluegem': true,
	'sp-pricingsource': 'buff',
	'sp-altmarket': 'none',
	'sp-pricereference': 0,
	'sp-currencyrates': 0,
	'sp-steamprices': false,
	'sp-buffdifference': true,
	'sp-buffdifferencepercent': true,
	'sp-displayconvertedprice': false,
	'sp-autoclosepopup': true,
	'sp-floatcoloring': true,
	'skb-enable': true,
	'skb-autorefresh': true,
	'skb-pricingsource': 'buff',
	'skb-altmarket': 'none',
	'skb-pricereference': 0,
	'skb-buffdifference': true,
	'skb-buffdifferencepercent': true,
	'skb-listingage': true,
	'skb-stickerprices': true,
	'csf-color-profit': '#008000',
	'csf-color-loss': '#ce0000',
	'csf-color-neutral': '#708090',
	'sp-color-profit': '#008000',
	'sp-color-loss': '#ce0000',
	'sp-color-neutral': '#000000',
	'skb-color-profit': '#0cb083',
	'skb-color-loss': '#ce0000',
	'skb-color-neutral': '#FFFFFF',
	'bm-enable': true,
	'bm-pricingsource': 'buff',
	'bm-altmarket': 'none',
	'bm-pricereference': 0,
	'bm-buffdifference': true,
	'bm-buffdifferencepercent': true,
	'bm-profitpercentage': 100,
	'bm-listingage': true,
	'bm-stickerprices': true,
	'lis-enable': true,
	'lis-autorefresh': true,
	'lis-marketcomparison': true,
	'lis-pricingsource': 'buff',
	'lis-altmarket': 'none',
	'lis-pricereference': 0,
	'lis-buffdifference': true,
	'lis-buffdifferencepercent': true,
	'lis-listingage': true,
	'lis-stickerprices': true,
	'csm-enable': true,
	'csm-autorefresh': true,
	'csm-stickerprices': true,
	'csm-pricingsource': 'buff',
	'csm-altmarket': 'none',
	'csm-pricereference': 0,
	'csm-buffdifference': true,
	'csm-buffdifferencepercent': true,
	'csm-listingage': true,
	'dm-enable': true,
	'dm-autorefresh': true,
	'dm-marketcomparison': true,
	'dm-csbluegem': true,
	'dm-pricingsource': 'buff',
	'dm-altmarket': 'none',
	'dm-pricereference': 0,
	'dm-buffdifference': true,
	'dm-buffdifferencepercent': true,
	'dm-listingage': true,
	'baron-enable': true,
	'baron-pricingsource': 'buff',
	'baron-altmarket': 'none',
	'baron-pricereference': 0,
	'baron-buffdifference': true,
	'baron-buffdifferencepercent': true,
	'baron-listingage': true,
	'bs-enable': true,
	'bs-csbluegem': true,
	'bs-stickerprices': true,
	'bs-pricingsource': 'buff',
	'bs-altmarket': 'none',
	'bs-pricereference': 0,
	'bs-buffdifference': true,
	'bs-buffdifferencepercent': true,
	'bs-listingage': true,
	'shp-enable': true,
	'shp-pricingsource': 'buff',
	'shp-altmarket': 'none',
	'shp-pricereference': 0,
	'shp-buffdifference': true,
	'shp-buffdifferencepercent': true,
	'shp-listingage': true,
	'wp-enable': true,
	'wp-pricingsource': 'buff',
	'wp-altmarket': 'none',
	'wp-pricereference': 0,
	'wp-buffdifference': true,
	'wp-buffdifferencepercent': true,
	'wp-listingage': true,
	'tradeit-enable': true,
	'tradeit-pricingsource': 'buff',
	'tradeit-altmarket': 'none',
	'tradeit-pricereference': 0,
	'tradeit-buffdifference': true,
	'tradeit-buffdifferencepercent': true,
	'display-updatepopup': true,
	'mcsgo-enable': true,
	'mcsgo-pricingsource': 'buff',
	'mcsgo-altmarket': 'none',
	'mcsgo-pricereference': 0,
	'mcsgo-buffdifference': true,
	'mcsgo-buffdifferencepercent': true,
	'mcsgo-listingage': true,
	'swp-enable': true,
	'swp-pricingsource': 'buff',
	'swp-altmarket': 'none',
	'swp-pricereference': 0,
	'swp-buffdifference': true,
	'swp-buffdifferencepercent': true,
	'swp-listingage': true,
	'wm-enable': true,
	'wm-pricingsource': 'buff',
	'wm-altmarket': 'none',
	'wm-pricereference': 0,
	'wm-buffdifference': true,
	'wm-buffdifferencepercent': true,
	'wm-listingage': true,
	'av-enable': true,
	'av-pricingsource': 'buff',
	'av-altmarket': 'none',
	'av-pricereference': 0,
	'av-buffdifference': true,
	'av-buffdifferencepercent': true,
	'av-listingage': true,
	'sm-enable': true,
	'sm-pricingsource': 'buff',
	'sm-altmarket': 'none',
	'sm-pricereference': 0,
	'sm-buffdifference': true,
	'sm-buffdifferencepercent': true,
	'sm-listingage': true,
	'so-enable': true,
	'so-pricingsource': 'buff',
	'so-altmarket': 'none',
	'so-pricereference': 0,
	'so-buffdifference': true,
	'so-buffdifferencepercent': true,
	'so-listingage': true,
	'gp-enable': true,
	'gp-autorefresh': true,
	'gp-refreshinterval': 0,
	'gp-stickerprices': true,
	'gp-pricingsource': 'buff',
	'gp-altmarket': 'none',
	'gp-pricereference': 0,
	'gp-buffdifference': true,
	'gp-buffdifferencepercent': true,
	'gp-removereferenceprice': true,
	'gp-listingage': true,
	'splace-enable': true,
	'splace-pricingsource': 'buff',
	'splace-altmarket': 'none',
	'splace-pricereference': 0,
	'splace-buffdifference': true,
	'splace-buffdifferencepercent': true,
	'ss-enable': true,
	'ss-pricingsource': 'buff',
	'ss-altmarket': 'none',
	'ss-pricereference': 0,
	'ss-buffdifference': true,
	'ss-buffdifferencepercent': true,
	'sf-enable': true,
	'sf-pricingsource': 'buff',
	'sf-altmarket': 'none',
	'sf-pricereference': 0,
	'sf-buffdifference': true,
	'sf-buffdifferencepercent': true,
	'hs-enable': true,
	'hs-pricingsource': 'buff',
	'hs-altmarket': 'none',
	'hs-pricereference': 0,
	'hs-buffdifference': true,
	'hs-buffdifferencepercent': true,
	'rs-enable': true,
	'rs-pricingsource': 'buff',
	'rs-altmarket': 'none',
	'rs-pricereference': 0,
	'rs-buffdifference': true,
	'rs-buffdifferencepercent': true,
	'uu-enable': true,
	user: { steam: { isLoggedIn: false }, plan: { type: 'free' } } as SettingsUser,
};

export const DEFAULT_FILTER = {
	priceLow: 0,
	priceHigh: 999999,
	percentage: 0,
	name: '',
	types: {
		knife: true,
		gloves: true,
		agent: true,
		weapon: true,
		collectible: true,
		container: true,
		sticker: true,
		equipment: true,
		pass: true,
		charm: true,
		graffiti: true,
		patch: true,
		'music-kit': true,
	},
	new: false,
};

export type SettingsUser = {
	steam: Partial<Steam.UserInfo> & {
		avatar_url?: string;
		display_name?: string;
	};
	plan: {
		type: 'free' | 'pro';
		expiry?: number;
		jwt?: string;
		customerId?: string;
		provider?: 'stripe' | 'crypto' | 'custom';
		endDate?: number;
	};
};

export type IStorage = typeof DEFAULT_SETTINGS;
export type EStorage = { key: keyof IStorage; value: IStorage[keyof IStorage] }[];
export type SPFilter = typeof DEFAULT_FILTER;
