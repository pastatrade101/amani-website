import { robotsTxt } from '$lib/robots';
import type { RequestHandler } from './$types';

/** Crawler rules by purpose (lib/robots.ts); the CMS and the API proxy stay closed. */
export const GET: RequestHandler = ({ url }) =>
	new Response(robotsTxt(url.origin), {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' }
	});
