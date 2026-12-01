/**
 * The smaller copies of every uploaded photo a page shows whose record came
 * without `<field>_variants` (itinerary stops, lodge photos, gallery shots).
 * The media library knows them; this asks once per photo and remembers the
 * answer, so lib/image-ladder can give those <img> tags a srcset too.
 *
 * Returns { url: variants } for the page's data under `imageVariants`.
 */
import { apiGet } from './api';
import { collectVariants, ladderKey } from '$lib/image-ladder';
import { MEDIA_HOST } from '$lib/media-photos';

type Meta = { widths?: number[]; hasAvif?: boolean };

const TTL = 30 * 60 * 1000;
const MAX_REMEMBERED = 4000;
const BATCH = 40;
const remembered = new Map<string, { meta: Meta | null; until: number }>();

// An upload as the CMS stores it: media/<file>.<ext>, not a thumbnail or a copy.
const UPLOAD = new RegExp(`^${MEDIA_HOST.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^/?#]+\\.(?:avif|webp|jpe?g|png)$`, 'i');

function uploadsIn(data: unknown): Set<string> {
	const found = new Set<string>();
	const seen = new Set<object>();
	const stack: unknown[] = [data];
	while (stack.length) {
		const value = stack.pop();
		if (typeof value === 'string') {
			if (UPLOAD.test(value)) found.add(value);
			continue;
		}
		if (!value || typeof value !== 'object' || seen.has(value)) continue;
		seen.add(value);
		for (const item of Array.isArray(value) ? value : Object.values(value)) if (item && (typeof item === 'object' || typeof item === 'string')) stack.push(item);
	}
	return found;
}

export async function imageVariantsFor(data: unknown, fetcher: typeof fetch): Promise<Record<string, Meta>> {
	const known = collectVariants(data);
	const now = Date.now();
	const wanted = [...uploadsIn(data)].filter((url) => !known.has(ladderKey(url)));
	const missing = wanted.filter((url) => !((remembered.get(url)?.until ?? 0) > now));
	for (let i = 0; i < missing.length; i += BATCH) {
		const batch = missing.slice(i, i + BATCH);
		try {
			const answer = await apiGet<Record<string, Meta>>(`public/image-variants?urls=${encodeURIComponent(batch.join(','))}`, fetcher);
			if (remembered.size > MAX_REMEMBERED) remembered.clear();
			for (const url of batch) remembered.set(url, { meta: answer?.[url] ?? null, until: now + TTL });
		} catch {
			// No smaller copies this time: those photos keep their single src.
		}
	}
	const result: Record<string, Meta> = {};
	for (const url of wanted) {
		const meta = remembered.get(url)?.meta;
		if (meta?.widths?.length) result[url] = { widths: meta.widths, hasAvif: meta.hasAvif };
	}
	return result;
}
