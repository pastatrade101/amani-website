import { stripLanguage } from './languages';

/** What kind of public page an address is (/fr/tours/x → 'tour'), for analytics filters. */
export function pageType(pathname: string): string {
	const [section = '', slug = ''] = stripLanguage(pathname).split('/').filter(Boolean);
	if (!section) return 'home';
	if (section === 'tours') return slug ? 'tour' : 'tours';
	if (section === 'stays') return slug ? 'stay' : 'stays';
	if (section === 'destinations') return slug ? 'destination' : 'destinations';
	if (section === 'blog') return slug ? 'article' : 'blog';
	if (section === 'plan-my-trip') return 'planner';
	return section;
}

/** The page's own slug on a tour, stay or destination page, else ''. */
export function pageSlug(pathname: string): string {
	if (!['tour', 'stay', 'destination'].includes(pageType(pathname))) return '';
	const slug = stripLanguage(pathname).split('/').filter(Boolean).at(-1) ?? '';
	return /^[a-z0-9-]{1,80}$/.test(slug) ? slug : '';
}
