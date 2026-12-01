#!/usr/bin/env node
/**
 * SEO audit: crawls every URL in the sitemap (an index or a plain urlset) and
 * checks what search engines read from the raw HTML, without running JavaScript.
 *
 *   npm run seo:audit -- https://www.key2africasafaris.com
 *   npm run seo:audit -- https://www.key2africasafaris.com --json report.json
 *
 * Per page: status, title (≤ 60 chars), description (70–160), a canonical that
 * points to the page itself, exactly one h1, images without alt, JSON-LD that
 * parses, noindex pages listed in a sitemap, and duplicate titles/descriptions.
 * Exits 1 when anything fails, so it can guard a deploy.
 */
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:\/\//.test(a)) ?? 'https://www.key2africasafaris.com').replace(/\/$/, '');
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const CONCURRENCY = 4;
const UA = 'Key2africaSEOAudit/1.0 (+site owner check)';

const get = async (url) => {
	const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'manual' });
	return { status: res.status, headers: res.headers, text: res.status === 200 ? await res.text() : '' };
};

const decode = (s) =>
	s
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&#x27;/g, "'")
		.replace(/&nbsp;/g, ' ')
		.trim();

const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decode(m[1]));

async function sitemapUrls() {
	const root = await get(`${base}/sitemap.xml`);
	if (root.status !== 200) throw new Error(`sitemap.xml answered ${root.status}`);
	if (!/<sitemapindex/i.test(root.text)) return { files: ['/sitemap.xml'], urls: locs(root.text) };
	const files = locs(root.text);
	const urls = [];
	for (const f of files) {
		const child = await get(f);
		if (child.status !== 200) throw new Error(`${f} answered ${child.status}`);
		urls.push(...locs(child.text));
	}
	return { files, urls };
}

const attr = (tag, name) => {
	const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
	return m ? decode(m[2] ?? m[3] ?? '') : null;
};
const metaContent = (html, key, val) => {
	for (const m of html.matchAll(/<meta\b[^>]*>/gi)) if ((attr(m[0], key) ?? '').toLowerCase() === val) return attr(m[0], 'content');
	return null;
};

function inspect(url, page) {
	const issues = [];
	const html = page.text;
	const head = html.split(/<\/head>/i)[0] ?? '';
	const title = decode((head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' '));
	const description = (metaContent(head, 'name', 'description') ?? '').replace(/\s+/g, ' ');
	const robots = (metaContent(head, 'name', 'robots') ?? '') + ' ' + (page.headers.get('x-robots-tag') ?? '');
	const canonicalTag = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => (attr(t, 'rel') ?? '').toLowerCase() === 'canonical');
	const canonical = canonicalTag.length ? attr(canonicalTag[0], 'href') : null;
	const body = html.slice(head.length);
	const h1 = (body.match(/<h1\b/gi) ?? []).length;
	const noAlt = [...body.matchAll(/<img\b[^>]*>/gi)].filter((m) => attr(m[0], 'alt') === null).length;
	const ld = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
	let ldErrors = 0;
	const ldTypes = [];
	for (const m of ld) {
		try {
			const o = JSON.parse(m[1]);
			for (const x of [o, ...(o['@graph'] ?? [])].flat()) if (x?.['@type']) ldTypes.push([].concat(x['@type']).join('+'));
		} catch {
			ldErrors++;
		}
	}
	const self = url.replace(/\/$/, '') || url;

	if (page.status !== 200) issues.push(`status ${page.status}`);
	else {
		if (!title) issues.push('no title');
		else if (title.length > 60) issues.push(`title ${title.length} chars`);
		if (!description) issues.push('no description');
		else if (description.length < 70 || description.length > 160) issues.push(`description ${description.length} chars`);
		if (!canonical) issues.push('no canonical');
		else if (canonical.replace(/\/$/, '') !== self.replace(/\/$/, '')) issues.push(`canonical → ${canonical}`);
		if (canonicalTag.length > 1) issues.push(`${canonicalTag.length} canonicals`);
		if (h1 !== 1) issues.push(`${h1} h1`);
		if (noAlt) issues.push(`${noAlt} img without alt`);
		if (ldErrors) issues.push(`${ldErrors} JSON-LD parse errors`);
		if (/noindex/i.test(robots)) issues.push('noindex but in sitemap');
	}
	return { url, status: page.status, title, description, canonical, h1, noAlt, ldTypes, issues };
}

const { files, urls } = await sitemapUrls();
console.log(`${base}: ${files.length} sitemap file(s), ${urls.length} URLs\n`);

const results = [];
let next = 0;
await Promise.all(
	Array.from({ length: CONCURRENCY }, async () => {
		while (next < urls.length) {
			const url = urls[next++];
			try {
				results.push(inspect(url, await get(url)));
			} catch (e) {
				results.push({ url, status: 0, issues: [`fetch failed: ${e.message}`] });
			}
		}
	})
);
results.sort((a, b) => a.url.localeCompare(b.url));

const dupes = (key) => {
	const seen = new Map();
	for (const r of results) if (r[key]) seen.set(r[key], [...(seen.get(r[key]) ?? []), r.url]);
	return [...seen.entries()].filter(([, v]) => v.length > 1);
};
for (const [key, label] of [
	['title', 'duplicate title'],
	['description', 'duplicate description']
])
	for (const [, list] of dupes(key)) for (const u of list) results.find((r) => r.url === u).issues.push(`${label} (${list.length} pages)`);

const failing = results.filter((r) => r.issues.length);
const tally = new Map();
for (const r of failing) for (const i of r.issues) {
	const k = i.replace(/\d+/g, 'N').replace(/→ .*/, '→ other');
	tally.set(k, (tally.get(k) ?? 0) + 1);
}
for (const r of failing) console.log(`✗ ${r.url.replace(base, '') || '/'}  ${r.issues.join(' · ')}`);
console.log(`\n${results.length - failing.length}/${results.length} pages pass.`);
if (tally.size) {
	console.log('\nBy issue:');
	for (const [k, n] of [...tally.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${k}`);
}
const types = new Map();
for (const r of results) for (const t of r.ldTypes ?? []) types.set(t, (types.get(t) ?? 0) + 1);
console.log('\nStructured data types:', [...types.entries()].map(([t, n]) => `${t} ${n}`).join(', ') || 'none');
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));
process.exit(failing.length ? 1 : 0);
