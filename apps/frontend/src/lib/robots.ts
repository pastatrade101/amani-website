/**
 * robots.txt, one group per kind of crawler. A crawler that matches a named
 * group ignores the `*` group, so every group repeats the closed paths.
 *
 * Everything public stays open to search, AI answer engines, assistants that
 * fetch a page because a person asked, and model training (a business choice:
 * set TRAINING_ALLOWED to false to close training only; it never removes the
 * site from search or AI answers).
 */
export const TRAINING_ALLOWED = true;

export const CRAWLER_GROUPS: ReadonlyArray<{ purpose: string; agents: readonly string[] }> = [
	{ purpose: 'Search engines', agents: ['Googlebot', 'Bingbot', 'Applebot', 'DuckDuckBot', 'YandexBot'] },
	{ purpose: 'AI search and answer engines', agents: ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot'] },
	{ purpose: 'Assistants fetching a page a person asked for', agents: ['ChatGPT-User', 'Claude-User', 'Perplexity-User'] },
	{ purpose: 'Model training', agents: ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Meta-ExternalAgent'] }
];

/**
 * Never crawled: the CMS and the API proxy. The planner's tracking links
 * (/plan-my-trip?from=…) stay open: every site-wide planner link carries one,
 * and crawlers must fetch them to read their canonical, /plan-my-trip.
 */
export const CLOSED_PATHS: readonly string[] = ['/admin', '/api/'];

export function robotsTxt(origin: string): string {
	const base = origin.replace(/\/+$/, '');
	const closed = CLOSED_PATHS.map((path) => `Disallow: ${path}`);
	const groups = CRAWLER_GROUPS.map(({ purpose, agents }) => {
		const open = purpose !== 'Model training' || TRAINING_ALLOWED;
		return [`# ${purpose}`, ...agents.map((a) => `User-agent: ${a}`), ...(open ? ['Allow: /', ...closed] : ['Disallow: /'])].join('\n');
	});
	const everyone = ['# Everyone else', 'User-agent: *', 'Allow: /', ...closed].join('\n');
	return `${[...groups, everyone].join('\n\n')}\n\nSitemap: ${base}/sitemap.xml\n`;
}
