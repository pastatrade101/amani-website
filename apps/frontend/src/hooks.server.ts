import type { Handle, HandleFetch } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { findLegacyRedirect, GONE_PAGE, isSafeInternalPath } from '$lib/legacy-redirects';
import { keepPageFresh } from '$lib/page-cache';
import { proxyTranslation } from '$lib/server/gtranslate';
import { translationRoute } from '$lib/translation-proxy';

const READS = new Set(['GET', 'HEAD']);
const apiBase = () => (env.API_BASE_URL || 'http://127.0.0.1:5000/api').replace(/\/+$/, '');

/** The visitor's address, or '' where there is none (some development requests). */
function visitorAddress(event: { getClientAddress: () => string }): string {
	try {
		return event.getClientAddress();
	} catch {
		return '';
	}
}

/**
 * Every API call made while a page renders names the visitor it is for. The API
 * limits requests per address, and without this every render came from the web
 * server's one address, so the whole site shared a single visitor's limit (on
 * the first day of the live domain the journal answered 503 and pages fell back
 * to built-in content). The browser's own calls go through /api, which already
 * forwards the address.
 */
export const handleFetch: HandleFetch = async ({ event, request, fetch }) => {
	if (new URL(request.url).origin === new URL(apiBase()).origin) {
		const add: Record<string, string> = {};
		const address = request.headers.has('x-forwarded-for') ? '' : visitorAddress(event);
		if (address) add['x-forwarded-for'] = address;
		// The render's reads skip the API's global per-address limit (SSR_READ_KEY,
		// shared with the API). The browser's own /api calls never pass through
		// here, so they never carry it.
		const key = env.SSR_READ_KEY;
		if (key && READS.has(request.method)) add['x-ssr-key'] = key;
		if (Object.keys(add).length) {
			try {
				for (const [name, value] of Object.entries(add)) request.headers.set(name, value);
			} catch {
				const headers = new Headers(request.headers);
				for (const [name, value] of Object.entries(add)) headers.set(name, value);
				request = new Request(request, { headers });
			}
		}
	}
	return fetch(request);
};

// Bot probes and framework files: no redirect lookup and no log line.
const IGNORED = /^\/(?:_app|api|admin|wp-admin|wp-includes|wp-login|xmlrpc|\.well-known)(?:[/.]|$)|\.(?:php|env|asp|aspx|cgi|ini|sql|bak)$/i;

type CmsRedirect = { location: string; status: number };
// A 404 asks the CMS once; the answer (including "none") is remembered briefly.
const cmsAnswers = new Map<string, { value: CmsRedirect | null; until: number }>();
const CMS_ANSWER_TTL = 10 * 60 * 1000;

async function cmsRedirect(path: string, host: string, address: string): Promise<CmsRedirect | null> {
	const cached = cmsAnswers.get(path);
	if (cached && cached.until > Date.now()) return cached.value;
	let value: CmsRedirect | null = null;
	try {
		const base = apiBase();
		const headers: Record<string, string> = { accept: 'application/json' };
		if (address) headers['x-forwarded-for'] = address;
		if (env.SSR_READ_KEY) headers['x-ssr-key'] = env.SSR_READ_KEY;
		// Editors may have typed the old path with or without its trailing slash.
		const variants = [...new Set([path, path.endsWith('/') ? path.slice(0, -1) : `${path}/`])].filter(Boolean);
		for (const variant of variants) {
			const response = await fetch(`${base}/redirects/resolve?path=${encodeURIComponent(variant)}`, {
				headers,
				signal: AbortSignal.timeout(1500)
			});
			if (!response.ok) break;
			const payload = (await response.json()) as { data?: { match?: boolean; to_path?: string; status_code?: number } };
			const target = payload.data?.match ? payload.data.to_path?.trim() ?? '' : '';
			if (!target) continue;
			const status = [301, 302, 307, 308].includes(Number(payload.data?.status_code)) ? Number(payload.data?.status_code) : 301;
			let safe = isSafeInternalPath(target) ? target : '';
			if (!safe) {
				try {
					const url = new URL(target);
					if (url.protocol === 'https:' || url.protocol === 'http:') safe = url.host === host ? `${url.pathname}${url.search}` : url.href;
				} catch {
					// Not a URL: ignore the row.
				}
			}
			if (safe && safe !== path) value = { location: safe, status };
			break;
		}
	} catch {
		// The CMS being slow or down must never turn a 404 into an error.
	}
	if (cmsAnswers.size > 500) cmsAnswers.clear();
	cmsAnswers.set(path, { value, until: Date.now() + CMS_ANSWER_TTL });
	return value;
}

/**
 * On every response: no MIME sniffing and only the origin sent onward as the
 * referrer. The CMS is never indexed, whatever links to it.
 */
function setSafetyHeaders(headers: Headers, pathname: string, status = 200) {
	try {
		if (!headers.has('x-content-type-options')) headers.set('x-content-type-options', 'nosniff');
		if (!headers.has('referrer-policy')) headers.set('referrer-policy', 'strict-origin-when-cross-origin');
		// HTTPS only from now on (this host; subdomains are left alone), no framing
		// by other sites, and no camera, microphone or location for any embed.
		if (!headers.has('strict-transport-security')) headers.set('strict-transport-security', 'max-age=31536000');
		if (!headers.has('x-frame-options')) headers.set('x-frame-options', 'SAMEORIGIN');
		if (!headers.has('permissions-policy')) headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
		// A page that could not load for a moment: tell crawlers when to come back.
		if (status === 503 && !headers.has('retry-after')) headers.set('retry-after', '120');
		if (/^\/admin(\/|$)/.test(pathname)) headers.set('x-robots-tag', 'noindex, nofollow');
	} catch {
		// Some responses (redirects from fetch) carry immutable headers.
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	const { url, request } = event;
	const read = READS.has(request.method);

	// /fr/…, /de/…: the page translated by GTranslate (lib/server/gtranslate).
	// Decided on the address as requested: SvelteKit has already taken
	// /__data.json and its own query keys off event.url, and GTranslate must
	// get the same request Caddy used to pass on.
	const raw = new URL(request.url);
	const translation = translationRoute(raw.pathname);
	if (translation) {
		if ('redirect' in translation) return new Response(null, { status: 301, headers: { location: `${translation.redirect}${raw.search}` } });
		const translated = await proxyTranslation(request, url, translation.code, translation.path, raw.search, visitorAddress(event));
		keepPageFresh(translated.headers);
		setSafetyHeaders(translated.headers, url.pathname);
		return translated;
	}

	if (read && !IGNORED.test(url.pathname)) {
		const legacy = findLegacyRedirect(url.pathname, url.search);
		if (legacy?.kind === 'redirect') {
			return new Response(null, { status: 301, headers: { location: legacy.location, 'cache-control': 'public, max-age=86400' } });
		}
		if (legacy?.kind === 'gone') {
			return new Response(request.method === 'HEAD' ? null : GONE_PAGE, {
				status: 410,
				headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=86400' }
			});
		}
	}

	const response = await resolve(event);
	// Translated copies must not outlive a deploy (lib/page-cache).
	keepPageFresh(response.headers, request);
	setSafetyHeaders(response.headers, url.pathname, response.status);
	if (!read || response.status !== 404 || IGNORED.test(url.pathname)) return response;

	const cms = await cmsRedirect(url.pathname, url.host, visitorAddress(event));
	if (cms) return new Response(null, { status: cms.status, headers: { location: cms.location } });

	// Missed addresses show up in the container log, so the map can grow.
	console.warn('[404]', `${url.pathname}${url.search}`, `ref=${request.headers.get('referer') ?? '-'}`);
	return response;
};
