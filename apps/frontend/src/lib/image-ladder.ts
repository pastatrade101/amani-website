/**
 * Smaller copies of the page's photos for any plain <img>.
 *
 * Every upload has a WebP (and AVIF) copy at the standard widths below its own
 * (media/responsive/<file>/<width>.webp), and the API names the widths that
 * exist on each record as `<field>_variants`. Most components only read the
 * URL, so a phone downloaded the 900 KB original of a photo shown 400px wide.
 *
 * `ladder(url, sizes)` gives an <img> the srcset for its URL: the widths the
 * page's own data lists for that file (found anywhere in page.data, including
 * the `imageVariants` a loader adds from lib/server/image-variants), or the
 * built-in photos' widths (lib/media-photos). A URL with neither keeps its
 * single src, since a srcset entry that does not exist breaks the image.
 * WebP only: an <img> srcset has no type fallback, and WebP loads in every
 * browser the site supports.
 */
import { page } from '$app/state';
import { cdnUrl, srcsetFor, variantForUrl, type ImageVariants } from './admin/img';
import { photoSources } from './media-photos';

const SUFFIX = '_variants';
/** Fields that name a picture next to a bare `variants` object. */
const URL_KEYS = ['url', 'src', 'image_url', 'image'];

/** The address a file is known by, whatever host or query it is written with. */
export function ladderKey(url: string): string {
	const delivered = cdnUrl(url).split(/[?#]/)[0];
	try {
		return new URL(delivered).pathname;
	} catch {
		return delivered;
	}
}

/** Every `<field>_variants` (and `variants` beside a url) in a data tree, by file. */
export function collectVariants(data: unknown): Map<string, ImageVariants> {
	const found = new Map<string, ImageVariants>();
	const add = (url: unknown, meta: unknown) => {
		if (typeof url !== 'string' || !url || !meta || typeof meta !== 'object') return;
		const key = ladderKey(url);
		if (found.has(key)) return;
		const variants = variantForUrl(url, meta as Parameters<typeof variantForUrl>[1]);
		if (variants) found.set(key, variants);
	};
	const seen = new Set<object>();
	const stack: unknown[] = [data];
	while (stack.length) {
		const value = stack.pop();
		if (!value || typeof value !== 'object' || seen.has(value)) continue;
		seen.add(value);
		if (Array.isArray(value)) {
			for (const item of value) if (item && typeof item === 'object') stack.push(item);
			continue;
		}
		const record = value as Record<string, unknown>;
		for (const [key, item] of Object.entries(record)) {
			if (key.endsWith(SUFFIX) && key.length > SUFFIX.length) add(record[key.slice(0, -SUFFIX.length)], item);
			else if (key === 'variants') for (const field of URL_KEYS) add(record[field], item);
			// lib/server/image-variants: the media library's answer for photos that came without any.
			else if (key === 'imageVariants' && item && typeof item === 'object' && !Array.isArray(item)) for (const [url, meta] of Object.entries(item)) add(url, meta);
			else if (item && typeof item === 'object') stack.push(item);
		}
	}
	return found;
}

// One walk per page.data object (a navigation or invalidation makes a new one).
const pages = new WeakMap<object, Map<string, ImageVariants>>();

function variantsOnPage(): Map<string, ImageVariants> {
	let data: unknown;
	try {
		data = page.data;
	} catch {
		return new Map();
	}
	if (!data || typeof data !== 'object') return new Map();
	let map = pages.get(data);
	if (!map) pages.set(data, (map = collectVariants(data)));
	return map;
}

export type Ladder = { srcset?: string; sizes?: string };

/** srcset and sizes for an <img> of `url` (spread them on the tag), or {} when no smaller copies are known. */
export function ladderFrom(url: string | null | undefined, sizes: string, known: Map<string, ImageVariants>): Ladder {
	if (!url) return {};
	const photo = photoSources(url, sizes, cdnUrl);
	if (photo?.webp) return { srcset: photo.webp, sizes };
	const srcset = srcsetFor(known.get(ladderKey(url)) ?? null, 'webp');
	return srcset ? { srcset, sizes } : {};
}

/**
 * ladderFrom with the current page's data: call it in a component's markup or $derived.
 * It also returns `src` on the media domain (cdnUrl), so spread it after the tag's own
 * src: the fallback src then loads from PUBLIC_MEDIA_CDN_URL, not a stored r2.dev URL.
 */
export const ladder = (url: string | null | undefined, sizes: string): Ladder & { src?: string } =>
	url ? { src: cdnUrl(url), ...ladderFrom(url, sizes, variantsOnPage()) } : {};
