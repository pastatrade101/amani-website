/**
 * The travel journal (/blog): topics, article addresses, the sections an
 * article is read in and its reading time. Everything comes from the CMS's
 * blog posts and blog categories; nothing about an article is written here.
 */
import { sanitizeRichText, toMetaText } from './admin/richText';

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
