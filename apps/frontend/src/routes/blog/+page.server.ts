import { error } from '@sveltejs/kit';
import { byNewest, journalTopics, postsOutsideTopics } from '$lib/journal';
import { loadJournalCopy, loadJournalIndex } from '$lib/server/journal';
import { loadSiteChrome } from '$lib/server/site-chrome';
import type { PageServerLoad } from './$types';

/** The travel journal's front page: its topics, the newest articles, then every article by topic. */
export const load: PageServerLoad = async ({ fetch, url }) => {
	const [chrome, journal, copy] = await Promise.all([loadSiteChrome(fetch), loadJournalIndex(fetch), loadJournalCopy(fetch)]);
	const topics = journalTopics(journal.categories, journal.posts);
	if (!topics.length) error(404, 'The travel journal has no articles yet.');
	return {
		siteOrigin: url.origin,
		chrome,
		copy,
		topics,
		latest: byNewest(journal.posts).slice(0, 6),
		// The index lists every topic's articles (topics[].posts) and, last, those outside any topic.
		unfiled: postsOutsideTopics(topics, journal.posts),
		total: journal.posts.length
	};
};
