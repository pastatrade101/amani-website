import { error, redirect } from '@sveltejs/kit';
import { journalTopics, postHref, relatedPosts } from '$lib/journal';
import { loadJournalCopy, loadJournalIndex, loadJournalPost } from '$lib/server/journal';
import { loadSiteChrome } from '$lib/server/site-chrome';
import type { PageServerLoad } from './$types';

/**
 * /blog/{slug} is a topic page (/blog/safari-planning). An article lives under
 * its topic; one reached here is sent there permanently, and one without a
 * topic is read here.
 */
export const load: PageServerLoad = async ({ fetch, params, url }) => {
	const [chrome, journal, copy] = await Promise.all([loadSiteChrome(fetch), loadJournalIndex(fetch), loadJournalCopy(fetch)]);
	const topics = journalTopics(journal.categories, journal.posts);
	const topic = topics.find((item) => item.slug === params.slug);
	if (topic) {
		return { kind: 'topic' as const, siteOrigin: url.origin, chrome, copy, topic, others: topics.filter((item) => item.id !== topic.id) };
	}
	// A published topic with nothing in it yet is not a page.
	if (journal.categories.some((category) => category.slug === params.slug)) error(404, 'This topic has no articles yet.');

	const post = await loadJournalPost(params.slug, fetch);
	if (!post) error(404, 'Article not found');
	const canonical = postHref(post);
	if (canonical !== `/blog/${params.slug}`) redirect(301, `${canonical}${url.search}`);
	return { kind: 'article' as const, siteOrigin: url.origin, chrome, copy, post, related: relatedPosts(post, journal.posts) };
};
