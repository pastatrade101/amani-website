/**
 * IndexNow (Bing, Yandex, Seznam, Naver…): after a CMS save that changes
 * public pages, the site tells the search engines which addresses changed, so
 * they recrawl them within minutes instead of on their own schedule.
 *
 * Only the live website sends (INDEXNOW_HOST); development, previews and any
 * other host never do. The key is public by design: it is served at
 * /{INDEXNOW_KEY}.txt (static/) so the engines can check the site owns it.
 *
 * The parts here are pure; lib/server/indexnow.ts sends.
 */
import { changesLinkedContent } from './cms-writes';

export const INDEXNOW_KEY = '8a15f7c12a3d0a5b0e58ec5a51cf6c4f';
export const INDEXNOW_HOST = 'www.key2africasafaris.com';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
/** At most this many addresses per request, and one request per interval. */
export const INDEXNOW_MAX_URLS = 100;
export const INDEXNOW_INTERVAL_MS = 60_000;

/** True only for the live website's own host. */
export const isIndexNowHost = (hostname: string): boolean => hostname.trim().toLowerCase().replace(/\.$/, '') === INDEXNOW_HOST;

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * The listing pages each CMS route feeds. A save names a record by its id, and
 * a page's address is its slug, so the listing is what can always be named.
 */
const HUBS: Record<string, string[]> = {
	tours: ['/tours'],
	itineraries: ['/tours'],
	'itinerary-import': ['/tours'],
	'pricing-options': ['/tours'],
	'tour-inclusions': ['/tours'],
	'trip-points': ['/tours'],
	specialists: ['/tours'],
	categories: ['/tours'],
	destinations: ['/destinations'],
	countries: ['/destinations'],
	blog: ['/blog'],
	'blog-categories': ['/blog'],
	import: ['/tours', '/destinations', '/blog'],
	// Stays are not cached for links (cms-writes), but their pages are public.
	lodges: ['/stays']
};

const segments = (path: string) => path.replace(/^\/+/, '').split(/[?#]/, 1)[0].split('/').filter(Boolean);

/** True when a write to this API path (the part after /api/) changes public pages worth resubmitting. */
export function changesIndexedPages(method: string, path: string): boolean {
	if (!WRITE_METHODS.has(method.toUpperCase())) return false;
	const route = (segments(path)[0] ?? '').toLowerCase();
	return Object.hasOwn(HUBS, route) && (changesLinkedContent(method, path) || route === 'lodges' || route === 'countries');
}

type SavedRecord = {
	slug?: unknown;
	status?: unknown;
	indexable?: unknown;
	category_id?: unknown;
	blog_categories?: { slug?: unknown } | null;
};

const slugOf = (value: unknown) => (typeof value === 'string' && value.trim() ? encodeURIComponent(value.trim()) : null);

/**
 * The page a saved record lives on, read from the API's answer to a create or
 * edit of the record itself (POST /tours, PUT /tours/{id}), when it is
 * published. Anything else (a sub-resource, a delete, a draft) gives null.
 */
function recordPage(route: string, parts: string[], method: string, answer: unknown): string | null {
	if (!['POST', 'PUT', 'PATCH'].includes(method.toUpperCase()) || parts.length > 2) return null;
	if (method.toUpperCase() === 'POST' && parts.length !== 1) return null;
	const data = (answer as { data?: unknown } | null)?.data;
	if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
	const record = data as SavedRecord;
	const slug = slugOf(record.slug);
	if (!slug || record.status !== 'published') return null;
	if (route === 'tours') return `/tours/${slug}`;
	if (route === 'destinations') return `/destinations/${slug}`;
	if (route === 'lodges') return record.indexable === false ? null : `/stays/${slug}`;
	if (route === 'blog') {
		const topic = slugOf(record.blog_categories?.slug);
		if (topic) return `/blog/${topic}/${slug}`;
		// Without the topic in the answer the address can only be known for an article that has none.
		return record.category_id == null && !record.blog_categories ? `/blog/${slug}` : null;
	}
	return null;
}

/**
 * The site paths to submit after a successful write: the record's own page
 * when the answer names it, and the listing pages of that kind.
 */
export function indexNowPaths(method: string, path: string, answer?: unknown): string[] {
	if (!changesIndexedPages(method, path)) return [];
	const parts = segments(path);
	const route = parts[0].toLowerCase();
	const own = recordPage(route, parts, method, answer);
	return [...new Set([...(own ? [own] : []), ...HUBS[route]])];
}

export const indexNowUrl = (path: string) => `https://${INDEXNOW_HOST}${path.startsWith('/') ? path : `/${path}`}`;

export function indexNowPayload(urls: string[]) {
	return {
		host: INDEXNOW_HOST,
		key: INDEXNOW_KEY,
		keyLocation: `https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`,
		urlList: urls.slice(0, INDEXNOW_MAX_URLS)
	};
}

type QueueOptions = {
	/** How long to collect before the first send. */
	delayMs?: number;
	/** The least time between two sends. */
	intervalMs?: number;
	max?: number;
	now?: () => number;
	setTimer?: (run: () => void, ms: number) => void;
};

/** Addresses waiting are capped, so a runaway import cannot grow memory. */
const MAX_PENDING = 1000;

/**
 * Collects addresses and sends them in batches: the first add waits
 * `delayMs` (other saves in the same edit join it), each send takes at most
 * `max` addresses, and sends are at least `intervalMs` apart. `send` may
 * fail or throw; the queue carries on and never throws to its caller.
 */
export function createIndexNowQueue(send: (urls: string[]) => Promise<unknown> | unknown, options: QueueOptions = {}) {
	const { delayMs = INDEXNOW_INTERVAL_MS, intervalMs = INDEXNOW_INTERVAL_MS, max = INDEXNOW_MAX_URLS, now = Date.now, setTimer = (run, ms) => void setTimeout(run, ms) } = options;
	const pending = new Set<string>();
	let scheduled = false;
	let lastSent = Number.NEGATIVE_INFINITY;

	const schedule = (wait: number) => {
		if (scheduled || !pending.size) return;
		scheduled = true;
		setTimer(flush, Math.max(0, wait));
	};

	function flush() {
		scheduled = false;
		const batch = [...pending].slice(0, max);
		for (const url of batch) pending.delete(url);
		if (batch.length) {
			lastSent = now();
			try {
				void Promise.resolve(send(batch)).catch(() => undefined);
			} catch {
				// A failed send is dropped; the next save submits its pages again.
			}
		}
		schedule(intervalMs);
	}

	return {
		add(urls: string[]) {
			for (const url of urls) if (pending.size < MAX_PENDING) pending.add(url);
			schedule(Math.max(delayMs, lastSent + intervalMs - now()));
		},
		/** How many addresses are waiting. */
		get size() {
			return pending.size;
		}
	};
}
