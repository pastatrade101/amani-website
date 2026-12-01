import { buildLlmsFullTxt, buildLlmsTxt, LLMS_HEADERS, type LlmsLists } from '$lib/llms';
import { publishedLists } from '$lib/server/sitemap-data';

/**
 * /llms.txt and /llms-full.txt from the same published lists as the sitemaps
 * (kept ten minutes). When the API cannot give every list the answer is a 503
 * to retry, never a map with sections missing.
 */
export async function llmsResponse(fetch: typeof globalThis.fetch, origin: string, full: boolean): Promise<Response> {
	const { lists, failed } = await publishedLists(fetch);
	if (failed) {
		return new Response('The site map is unavailable right now. Please try again shortly.\n', {
			status: 503,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '120' }
		});
	}
	// The list endpoints send whole records; SitePageLists names only what the sitemap reads.
	const records = lists as LlmsLists;
	return new Response(full ? buildLlmsFullTxt(origin, records) : buildLlmsTxt(origin, records), { headers: LLMS_HEADERS });
}
