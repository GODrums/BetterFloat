import type { CS2sh } from '~lib/@typings/CS2shTypes';
import { defineBackgroundHandler } from '~lib/messaging/background';
import { fetchCS2sh, isValidCS2shRequest } from '../cs2sh';

export type GetCS2shHistoryRequest = CS2sh.HistoryRequest;

export type GetCS2shHistoryResponse = CS2sh.Result<CS2sh.History>;

declare module '~lib/messaging/background' {
	interface BackgroundProtocol {
		getCS2shHistory: (data: GetCS2shHistoryRequest) => GetCS2shHistoryResponse;
	}
}

const SOURCES: CS2sh.Source[] = ['aggregate', 'csfloat'];
const RANGES: CS2sh.Range[] = ['1M', '3M', '1Y', 'ALL'];

defineBackgroundHandler('getCS2shHistory', async (data) => {
	if (!isValidCS2shRequest(data) || !SOURCES.includes(data.source) || !RANGES.includes(data.range)) {
		return { data: null, error: 'invalid_request' };
	}

	return fetchCS2sh<CS2sh.History>('history', data);
});
