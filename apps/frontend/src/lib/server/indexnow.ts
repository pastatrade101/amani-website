import { dev } from '$app/environment';
import { changesIndexedPages, createIndexNowQueue, INDEXNOW_ENDPOINT, indexNowPayload, indexNowPaths, indexNowUrl, isIndexNowHost } from '$lib/indexnow';

/**
 * Sends IndexNow submissions for the live website (lib/indexnow.ts): batched,
 * at most one request a minute, in the background. A failure is logged in
 * one line and dropped; it never reaches the CMS save that caused it.
 */
const queue = createIndexNowQueue(
	async (urls) => {
		try {
			const response = await fetch(INDEXNOW_ENDPOINT, {
				method: 'POST',
				headers: { 'content-type': 'application/json; charset=utf-8' },
				body: JSON.stringify(indexNowPayload(urls)),
				signal: AbortSignal.timeout(10_000)
			});
			if (!response.ok) console.warn(`IndexNow: ${response.status} for ${urls.length} address(es)`);
		} catch (error) {
			console.warn(`IndexNow: not sent (${error instanceof Error ? error.name : 'error'})`);
		}
	},
	{
		setTimer: (run, ms) => {
			// The timer must not keep the server alive on shutdown.
			setTimeout(run, ms).unref?.();
		}
	}
);

/** True when a write through the /api proxy at this address should be submitted: live host, production build, a public-content route. */
export const wantsIndexNow = (requestUrl: URL, method: string, apiPath: string): boolean =>
	!dev && isIndexNowHost(requestUrl.hostname) && changesIndexedPages(method, apiPath);

/** Queues the pages a successful CMS write changed. Never throws, never waits. */
export function notifyIndexNow(method: string, apiPath: string, answer: ArrayBuffer | null): void {
	try {
		let parsed: unknown = null;
		if (answer && answer.byteLength && answer.byteLength < 2_000_000) {
			try {
				parsed = JSON.parse(new TextDecoder().decode(answer));
			} catch {
				parsed = null;
			}
		}
		const paths = indexNowPaths(method, apiPath, parsed);
		if (paths.length) queue.add(paths.map(indexNowUrl));
	} catch {
		// Submitting is a courtesy to the search engines; a save never fails over it.
	}
}
