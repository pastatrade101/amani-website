import { error, redirect } from '@sveltejs/kit';
import { postHref, relatedPosts, topicNeighbours } from '$lib/journal';
import { loadJournalCopy, loadJournalIndex, loadJournalPost } from '$lib/server/journal';
import type { PageServerLoad } from './$types';

/** /blog/{topic}/{slug}: a journal article. One moved to another topic is sent to its current address. */
export const load: PageServerLoad = async ({ fetch, params, url }) => {
	const [journal, post, copy] = await Promise.all([loadJournalIndex(fetch), loadJournalPost(params.slug, fetch), loadJournalCopy(fetch)]);
	if (!post) error(404, 'Article not found');
	const canonical = postHref(post);
	if (canonical !== `/blog/${params.category}/${params.slug}`) redirect(301, `${canonical}${url.search}`);
	return { siteOrigin: url.origin, copy, post, related: relatedPosts(post, journal.posts), neighbours: topicNeighbours(post, journal.posts) };
};
