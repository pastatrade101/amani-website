import { error } from '@sveltejs/kit';
import { apiGet, ApiError } from '$lib/server/api';
import { allPublishedTours } from '$lib/server/tours';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { enquire } from '$lib/server/enquiry';
import { allFacts, isIndexable, lengthFromSlug, lengthLinks, lengthList, otherStyleLinks, placeLinks, styleLinks, styleList, summarize } from '$lib/safari-collections';
import { styleGuide, type CategoryRecord, type StyleGuide } from '$lib/safari-style';
import type { FaqItem } from '$lib/components/faq/faq-list.svelte';
import type { Paginated } from '$lib/types/api';
import type { Actions, PageServerLoad } from './$types';

/**
 * The published style with this slug, with the questions placed on it, or
 * null when there is none (a draft or archived style has no page). Throws when
 * the API cannot say. Only the guide's own fields leave the server: the
 * category's machine-written landing copy is dropped by styleGuide.
 */
async function loadStyle(slug: string, fetch: typeof globalThis.fetch): Promise<{ guide: StyleGuide; faqs: FaqItem[] } | null> {
	let record: CategoryRecord;
	try {
		record = await apiGet<CategoryRecord>(`categories/${encodeURIComponent(slug)}`, fetch);
	} catch (e) {
		if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
		throw e;
	}
	if (record.status !== 'published' || record.slug !== slug) return null;
	const faqs = await apiGet<Paginated<FaqItem>>(`faqs?placement=category&target_id=${encodeURIComponent(record.id)}&limit=50`, fetch)
		.then((page) => page.items.filter((faq) => faq?.question?.trim() && faq?.answer?.trim()))
		.catch(() => [] as FaqItem[]);
	return { guide: styleGuide(record), faqs };
}

/**
 * /safaris/{slug}: a safari style's page (/safaris/great-migration-safaris)
 * or a length's (/safaris/7-days, /safaris/1-day). A published style wins
 * when both could match. A length with no safari is not a page (404); a style
 * is, since it carries its own guide, and below COLLECTION_MIN_TOURS safaris
 * either page is noindex (the page decides that from the count).
 */
export const load: PageServerLoad = async ({ fetch, params, url, setHeaders, isDataRequest }) => {
	// Always fresh: the page itself through lib/page-cache (which also lets Back
	// and Forward restore it), its data for in-app navigation here.
	if (isDataRequest) setHeaders({ 'cache-control': 'no-store' });
	const slug = params.slug;
	const days = lengthFromSlug(slug);
	const unavailable = () => 'unavailable' as const;
	const [chrome, tours, found] = await Promise.all([
		loadSiteChrome(fetch),
		allPublishedTours(fetch),
		// A length's address is asked about as a style only when a published style has it (below).
		days === null ? loadStyle(slug, fetch).catch(unavailable) : Promise.resolve(null)
	]);
	const style = days !== null && chrome.categories.some((category) => category.slug === slug) ? await loadStyle(slug, fetch).catch(unavailable) : found;
	if (style === 'unavailable') error(503, 'We couldn’t load this safari style. Please try again shortly.');

	if (!style) {
		if (days === null) error(404, 'We can’t find that safari style.');
		if (tours === null) error(503, 'We couldn’t load these safaris. Please try again shortly.');
		const facts = allFacts(tours);
		const list = lengthList(facts, days);
		if (!list.length) error(404, `We have no ${days}-day safaris at the moment.`);
		const summary = summarize(list);
		return {
			kind: 'length' as const,
			// Too few safaris to index (the layout also leaves out language alternates).
			noindex: !isIndexable(list.length),
			chrome,
			siteOrigin: url.origin,
			days,
			tours: list.map((item) => item.tour),
			summary,
			places: placeLinks(summary.places, chrome.destinations, facts),
			styles: styleLinks(list, chrome.categories),
			lengths: lengthLinks(facts, days)
		};
	}

	if (tours === null) error(503, 'We couldn’t load these safaris. Please try again shortly.');
	const facts = allFacts(tours);
	const list = styleList(facts, style.guide.id);
	const summary = summarize(list);
	return {
		kind: 'style' as const,
		noindex: !isIndexable(list.length),
		chrome,
		siteOrigin: url.origin,
		guide: style.guide,
		faqs: style.faqs,
		tours: list.map((item) => item.tour),
		summary,
		places: placeLinks(summary.places, chrome.destinations, facts),
		styles: otherStyleLinks(chrome.categories, style.guide.slug),
		lengths: lengthLinks(facts)
	};
};

export const actions: Actions = { enquire };
