/**
 * The travel journal (/blog): topics, article addresses, the sections an
 * article is read in and its reading time. Everything comes from the CMS's
 * blog posts and blog categories; nothing about an article is written here.
 */
import { sanitizeRichText, toMetaText } from './admin/richText';
import { partOfSomethingElse } from './autolink';

export const JOURNAL_PATH = '/blog';

export type JournalCategory = {
	id: string;
	name: string;
	slug: string;
	description?: string | null;
	sort_order?: number | null;
	updated_at?: string | null;
};

export type JournalPost = {
	id: string;
	title: string;
	slug: string;
	excerpt?: string | null;
	content?: string | null;
	featured_image_url?: string | null;
	author_name?: string | null;
	published_at?: string | null;
	created_at?: string | null;
	updated_at?: string | null;
	meta_title?: string | null;
	meta_description?: string | null;
	og_image_url?: string | null;
	category_id?: string | null;
	blog_categories?: { id: string; name: string; slug: string } | null;
};

/** A topic on the journal's front page: its newest article lends it a photo. */
export type JournalTopic = JournalCategory & { count: number; photo: string | null; posts: JournalPost[] };

/** An article lives under its topic: /blog/{topic}/{slug}. One without a topic stays at /blog/{slug}. */
export const postHref = (post: Pick<JournalPost, 'slug' | 'blog_categories'>): string =>
	post.blog_categories?.slug ? `${JOURNAL_PATH}/${post.blog_categories.slug}/${post.slug}` : `${JOURNAL_PATH}/${post.slug}`;

export const categoryHref = (category: Pick<JournalCategory, 'slug'>): string => `${JOURNAL_PATH}/${category.slug}`;

const time = (post: JournalPost) => Date.parse(post.published_at || post.created_at || '') || 0;
/** Newest first. */
export const byNewest = (posts: JournalPost[]): JournalPost[] => [...posts].sort((a, b) => time(b) - time(a));

/** Topics in the CMS order, each with its articles, newest first; a topic with none is left out. */
export function journalTopics(categories: JournalCategory[], posts: JournalPost[]): JournalTopic[] {
	const sorted = byNewest(posts);
	return [...categories]
		.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
		.map((category) => {
			const own = sorted.filter((post) => post.category_id === category.id || post.blog_categories?.id === category.id);
			return { ...category, count: own.length, photo: own.find((post) => post.featured_image_url)?.featured_image_url ?? null, posts: own };
		})
		.filter((topic) => topic.count > 0);
}

/** Articles that sit in none of `topics` (no topic, or one not published), newest first: the journal index lists them last. */
export function postsOutsideTopics(topics: Pick<JournalTopic, 'posts'>[], posts: JournalPost[]): JournalPost[] {
	const filed = new Set(topics.flatMap((topic) => topic.posts.map((post) => post.id)));
	return byNewest(posts).filter((post) => !filed.has(post.id));
}

/**
 * The articles either side of `post` in its topic, by date: `older` was
 * published before it, `newer` after it. Both are null for an article without
 * a topic, and at the ends of the topic.
 */
export function topicNeighbours(post: Pick<JournalPost, 'id' | 'category_id' | 'blog_categories'>, posts: JournalPost[]): { older: JournalPost | null; newer: JournalPost | null } {
	const topicId = post.category_id || post.blog_categories?.id;
	if (!topicId) return { older: null, newer: null };
	const same = byNewest(posts).filter((item) => (item.category_id || item.blog_categories?.id) === topicId);
	const at = same.findIndex((item) => item.id === post.id);
	if (at < 0) return { older: null, newer: null };
	return { older: same[at + 1] ?? null, newer: at > 0 ? same[at - 1] : null };
}

/** An article another page points to: its title, address, summary and photo (a CMS address; pass it through cdnUrl). */
export type JournalMention = { title: string; href: string; excerpt: string; image: string | null };

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tidyName = (value: string) => (value ?? '').replace(/\s+/g, ' ').trim();

// A protected area written right after a name makes it another place: on the
// town of Arusha's page "Arusha National Park" is the park, not the town.
const PROTECTED_AREA = /^\s+(national\s+park|national\s+reserve|conservation\s+area|game\s+reserve|marine\s+park|marine\s+reserve|nature\s+reserve|forest\s+reserve)(?![\p{L}\p{N}])/iu;

/**
 * Whether one of the names in `text` stands for the place: a mention is
 * passed over when it is part of something else, by the same rule as the
 * links in CMS text ("Julius Nyerere International Airport", "Kilimanjaro
 * International Airport", "the Arusha region"), or when a protected area
 * follows it that is not this place's own name ("Arusha National Park" when
 * the page is the town). The longest name is tried first, so a full name
 * ("Serengeti National Park") is read whole and its suffix is never "after" it.
 */
function namesThePlace(text: string, named: RegExp, own: Set<string>): boolean {
	for (const found of text.matchAll(named)) {
		const after = text.slice((found.index ?? 0) + found[0].length);
		const area = PROTECTED_AREA.exec(after);
		// "Serengeti national park" in lower case is still the place's own name, only spelled differently.
		if (area && !own.has(`${tidyName(found[0])} ${tidyName(area[1])}`.toLowerCase())) continue;
		if (!partOfSomethingElse(after)) return true;
	}
	return false;
}

/**
 * Articles whose title or excerpt names any of `names` as a whole word, case
 * for case ("Serengeti" is not "serengeti" or "Serengetis"), and means the
 * place by it (namesThePlace above), newest first, at most `limit`: for a
 * place or style page's reading from the journal. Each goes to the article's
 * own address, under its topic.
 *
 * `otherPlaces` are the other published places' names. A short form that is
 * another place's full name is dropped, since an article using it is about
 * that place ("Arusha" for Arusha National Park is the town of Arusha); the
 * first name, the place's own, is always kept.
 */
export function articlesMentioning(index: { categories: JournalCategory[]; posts: JournalPost[] }, names: string[], limit = 3, otherPlaces: string[] = []): JournalMention[] {
	const taken = new Set(otherPlaces.map(tidyName).filter(Boolean));
	const tidy = names.map(tidyName);
	const wanted = [...new Set(tidy.filter((name, i) => name && (i === 0 || !taken.has(name))))].sort((a, b) => b.length - a.length);
	if (!wanted.length || limit < 1) return [];
	const named = new RegExp(`(?<![\\p{L}\\p{N}])(?:${wanted.map((name) => escapeRegExp(name).replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
	const own = new Set(wanted.map((name) => name.toLowerCase()));
	const topics = new Map(index.categories.map((category) => [category.id, category]));
	return byNewest(index.posts)
		.filter((post) => post.slug && post.title && (namesThePlace(post.title, named, own) || namesThePlace(toMetaText(post.excerpt ?? '', 100_000), named, own)))
		.slice(0, limit)
		.map((post) => {
			// A card without its topic joined still finds it by id, so the address is the article's own.
			const topic = post.blog_categories ?? (post.category_id ? topics.get(post.category_id) : undefined) ?? null;
			return { title: post.title, href: postHref({ slug: post.slug, blog_categories: topic }), excerpt: summaryOf(post), image: post.featured_image_url || null };
		});
}

/** Onward reading: newer articles from the same topic first, then the newest from the others. */
export function relatedPosts(post: Pick<JournalPost, 'id' | 'category_id'>, posts: JournalPost[], count = 3): JournalPost[] {
	const others = byNewest(posts).filter((item) => item.id !== post.id);
	const same = others.filter((item) => post.category_id && item.category_id === post.category_id);
	return [...same, ...others.filter((item) => !same.includes(item))].slice(0, count);
}

const anchorOf = (title: string, taken: Set<string>): string => {
	const base =
		title
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[̀-ͯ]/g, '')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 60) || 'section';
	let id = base;
	for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
	taken.add(id);
	return id;
};

export type ArticleSection = { id: string; title: string; html: string };
export type ArticleLayout = { lead: string; sections: ArticleSection[] };

/**
 * The article split at its h2 headings, after the same allow-list the CMS
 * stores with: the text before the first heading, then one section per
 * heading, each with an anchor for the "On this page" list.
 */
export function articleLayout(content: string | null | undefined): ArticleLayout {
	const html = sanitizeRichText(content ?? '');
	const marks = [...html.matchAll(/<h2>([\s\S]*?)<\/h2>/g)];
	if (!marks.length) return { lead: html, sections: [] };
	const taken = new Set<string>();
	const sections = marks.map((mark, i) => {
		const start = (mark.index ?? 0) + mark[0].length;
		const end = i + 1 < marks.length ? (marks[i + 1].index ?? html.length) : html.length;
		const title = toMetaText(mark[1], 200);
		return { id: anchorOf(title, taken), title, html: html.slice(start, end).trim() };
	});
	return { lead: html.slice(0, marks[0].index ?? 0).trim(), sections };
}

/** Minutes to read, at 220 words a minute. */
export const readingMinutes = (content: string | null | undefined): number =>
	Math.max(1, Math.ceil((toMetaText(content ?? '', 1_000_000).match(/\S+/g)?.length ?? 0) / 220));

/** "25 October 2026", or '' when there is no valid date. */
export function journalDate(value: string | null | undefined): string {
	const date = value ? new Date(value) : null;
	if (!date || Number.isNaN(date.getTime())) return '';
	return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' }).format(date);
}

/** The summary under a title: the CMS excerpt, or the article's opening words. */
export const summaryOf = (post: Pick<JournalPost, 'excerpt' | 'content' | 'meta_description'>, max = 180): string =>
	toMetaText(post.excerpt || post.meta_description || post.content || '', max);
