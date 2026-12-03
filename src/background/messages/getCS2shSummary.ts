import type { CS2sh } from '~lib/@typings/CS2shTypes';
import { defineBackgroundHandler } from '~lib/messaging/background';
import { fetchCS2sh, isValidCS2shRequest } from '../cs2sh';

export type GetCS2shSummaryRequest = CS2sh.SummaryRequest;

export type GetCS2shSummaryResponse = CS2sh.Result<CS2sh.Summary>;

declare module '~lib/messaging/background' {
	interface BackgroundProtocol {
		getCS2shSummary: (data: GetCS2shSummaryRequest) => GetCS2shSummaryResponse;
	}
}

defineBackgroundHandler('getCS2shSummary', async (data) => {
	if (!isValidCS2shRequest(data)) {
		return { data: null, error: 'invalid_request' };
	}

	return fetchCS2sh<CS2sh.Summary>('summary', data);
});
