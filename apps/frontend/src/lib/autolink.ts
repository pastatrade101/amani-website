/**
 * First-mention links inside CMS text: the first time a page's text names a
 * published place or a safari style with a page worth indexing, that name
 * links to its page. Pure string work on already sanitised HTML, so it runs
 * the same during SSR and in the browser (no DOM).
 *
 * The rules, so a link never surprises the reader:
 * - only text, never inside a link, a heading or an attribute;
 * - the first mention on the whole page only (a shared `used` set), never the
 *   page's own address, never twice to one page;
 * - whole words only, longest name first, so "Lake Manyara National Park" is
 *   one link and the "Serengeti" inside "Northern Serengeti" is not another;
 * - a place is skipped where the name is part of something else: an airport,
 *   region or district ("Kilimanjaro International Airport", "Arusha region"),
 *   or a longer proper name ("Arusha National Park", "Zanzibar Beach").
 */
import { isIndexable, styleHref, type CatalogueCounts } from './safari-collections';

/**
 * What a page knows for linking first mentions in its CMS text: the published
 * places and styles, the catalogue counts (only pages worth indexing are
 * linked) and the page's own path (never linked to itself).
 */
export type AutolinkSource = {
	destinations: { id?: string; name: string; slug: string }[];
	categories: { id: string; name: string; slug?: string | null }[];
	counts: CatalogueCounts | null;
	selfPath: string;
};

/**
 * A page CMS text may link to and the names that mean it, the full name
 * first. Place names match case for case; style names in any case.
 */
export type AutolinkTarget = { kind: 'place' | 'style'; href: string; names: string[] };

// ---------------------------------------------------------------------------
// Names.

const MIN_SHORT_NAME = 5;
const PLACE_SUFFIXES = [' National Park', ' National Reserve', ' Game Reserve', ' Conservation Area'];

const tidy = (value: string) => value.replace(/\s+/g, ' ').trim();

/**
 * The ways a text names a place. "Serengeti National Park" is also
 * "Serengeti"; "Northern Serengeti (Kogatende)" is also each half; "Mount
 * Kilimanjaro" is also "Mt Kilimanjaro", "Mt. Kilimanjaro" and "Kilimanjaro";
 * "Maasai Mara" is also spelled "Masai Mara". A short form needs at least five
 * letters, and a name without one of those suffixes is never shortened (town
 * names like Arusha or Karatu stay whole).
 */
export function placeAliases(name: string): string[] {
	const full = tidy(name ?? '');
	if (!full) return [];
	const found = new Set([full]);
	const queue = [full];
	const add = (form: string) => {
		const value = tidy(form);
		if (value.length < MIN_SHORT_NAME || found.has(value)) return;
		found.add(value);
		queue.push(value);
	};
	for (let form = queue.shift(); form !== undefined; form = queue.shift()) {
		const suffix = PLACE_SUFFIXES.find((ending) => form.endsWith(ending));
		if (suffix) add(form.slice(0, -suffix.length));
		const halves = /^(.+?)\s*\(([^()]+)\)$/.exec(form);
		if (halves) {
			add(halves[1]);
			add(halves[2]);
		}
		const mount = /^Mount (.+)$/.exec(form);
		if (mount) {
			add(`Mt ${mount[1]}`);
			add(`Mt. ${mount[1]}`);
			add(mount[1]);
		}
		if (form.includes('Maasai Mara')) add(form.replace('Maasai Mara', 'Masai Mara'));
	}
	return [...found];
}

const singular = (word: string) => {
	if (/[^aeiou]ies$/i.test(word)) return `${word.slice(0, -3)}y`;
	if (/(?:ches|shes|sses|xes|zes)$/i.test(word)) return word.slice(0, -2);
	if (/[^s]s$/i.test(word)) return word.slice(0, -1);
	return word;
};

const plural = (word: string) => {
	if (/s$/i.test(word)) return word;
	if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
	if (/(?:x|z|ch|sh)$/i.test(word)) return `${word}es`;
	return `${word}s`;
};

/**
 * The ways a text names a safari style: the whole phrase with its last word
 * singular or plural ("Family Safaris": "family safari", "family safaris").
 * A one-word style ("Luxury") is too common a word to link, so it has none.
 */
export function styleAliases(name: string): string[] {
	const full = tidy(name ?? '');
	const words = full.split(' ');
	if (words.length < 2) return [];
	const head = words.slice(0, -1).join(' ');
	const last = words[words.length - 1];
	const forms = [full, `${head} ${singular(last)}`, `${head} ${plural(last)}`];
	return forms.filter((form, i) => forms.findIndex((other) => other.toLowerCase() === form.toLowerCase()) === i);
}

/** A place's guide: the same address as destinationHref. */
const placeHref = (slug: string) => `/destinations/${encodeURIComponent(slug)}`;

/**
 * Every page CMS text may link to: each published place's guide, and each
 * published style's page once it has enough safaris to be indexed. Without
 * the counts (the API is down) styles are left out.
 */
export function autolinkTargets(source: AutolinkSource): AutolinkTarget[] {
	const targets: AutolinkTarget[] = [];
	const seen = new Set<string>();
	const push = (target: AutolinkTarget) => {
		if (!target.names.length || seen.has(target.href)) return;
		seen.add(target.href);
		targets.push(target);
	};
	for (const place of source.destinations ?? []) {
		const slug = place.slug?.trim();
		if (slug) push({ kind: 'place', href: placeHref(slug), names: placeAliases(place.name) });
	}
	const counts = source.counts;
	if (counts) {
		for (const style of source.categories ?? []) {
			const slug = style.slug?.trim();
			if (slug && isIndexable(counts.styles[style.id] ?? 0)) push({ kind: 'style', href: styleHref(slug), names: styleAliases(style.name) });
		}
	}
	return targets;
}

// ---------------------------------------------------------------------------
// Matching. Text in sanitised HTML is entity-escaped, so names are matched in
// their escaped form, with the spellings an editor's spaces and apostrophes
// take there.

const SPACE = '(?:[ \\t\\r\\n\\u00a0]|&nbsp;|&#160;|&#xa0;)+';
const APOSTROPHE = "(?:'|’|&#39;|&#x27;|&apos;|&rsquo;|&#8217;)";
const WORD_BEFORE = '(?<![\\p{L}\\p{N}])';
const WORD_AFTER = '(?![\\p{L}\\p{N}])';

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as a pattern over escaped text. */
function namePattern(name: string): string {
	return escapeHtml(name)
		.split(/( |'|’)/)
		.map((part) => (part === ' ' ? SPACE : part === "'" || part === '’' ? APOSTROPHE : escapeRegExp(part)))
		.join('');
}

const ANY_SPACE = new RegExp(SPACE, 'g');
const ANY_APOSTROPHE = new RegExp(APOSTROPHE, 'g');

/** Matched text or a name, reduced to one spelling so either finds its target. */
function nameKey(text: string, anyCase: boolean): string {
	const key = text
		.replace(ANY_SPACE, ' ')
		.replace(ANY_APOSTROPHE, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&');
	return anyCase ? key.toLowerCase() : key;
}

type Matcher = { regex: RegExp; byName: Map<string, AutolinkTarget>; anyCase: boolean };
type Compiled = { matchers: Matcher[]; hrefs: string[] };

/**
 * One regular expression per kind, longest name first. A short form two
 * targets share ("Serengeti" for two parks) is left out rather than guessed,
 * unless it is one of them's full name.
 */
function matcherFor(targets: AutolinkTarget[], anyCase: boolean): Matcher | null {
	const owners = new Map<string, { target: AutolinkTarget; name: string; full: boolean } | null>();
	for (const target of targets) {
		target.names.forEach((name, i) => {
			const mine = { target, name: tidy(name), full: i === 0 };
			const key = nameKey(mine.name, anyCase);
			if (!key) return;
			const current = owners.get(key);
			if (current === undefined) owners.set(key, mine);
			else if (current?.target === target || current?.full) return;
			else owners.set(key, mine.full ? mine : null);
		});
	}
	const byName = new Map<string, AutolinkTarget>();
	const names: string[] = [];
	for (const [key, owner] of owners) {
		if (!owner) continue;
		byName.set(key, owner.target);
		names.push(owner.name);
	}
	if (!names.length) return null;
	names.sort((a, b) => b.length - a.length || a.localeCompare(b));
	const regex = new RegExp(`${WORD_BEFORE}(?:${names.map(namePattern).join('|')})${WORD_AFTER}`, anyCase ? 'giu' : 'gu');
	return { regex, byName, anyCase };
}

// Compiled once per target list (the page keeps its list while it is shown);
// a WeakMap holds nothing about any request once the list is dropped.
const compiledLists = new WeakMap<AutolinkTarget[], Compiled>();

function compile(targets: AutolinkTarget[]): Compiled {
	let compiled = compiledLists.get(targets);
	if (!compiled) {
		const matchers = [
			matcherFor(targets.filter((target) => target.kind === 'place'), false),
			matcherFor(targets.filter((target) => target.kind === 'style'), true)
		].filter((matcher): matcher is Matcher => matcher !== null);
		compiled = { matchers, hrefs: targets.map((target) => target.href) };
		compiledLists.set(targets, compiled);
	}
	return compiled;
}

// ---------------------------------------------------------------------------
// Walking the HTML.

// Comments and doctypes, then tags (quoted attribute values may hold ">").
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>?|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
// Nothing is linked inside these.
const SKIPPED = new Set(['a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'code', 'pre', 'script', 'style', 'textarea', 'title', 'select', 'option']);
// Tags inside a run of text; any other tag ends it, for the look-ahead below.
const INLINE = new Set(['a', 'strong', 'em', 'b', 'i', 'u', 's', 'span', 'small', 'mark', 'sub', 'sup', 'abbr', 'cite', 'q', 'time']);
const BREAK = '\u0000';
// A paragraph that is bold and nothing else: how the tour text's allow-list
// keeps a heading (lib/tour-html turns <h3> into <p><strong>), so it is left
// alone like one. Bold the editor put in the heading arrives as a strong inside
// that strong ("<h3>Day 1: <strong>Arusha</strong></h3>"), so a bold run one
// level down still makes a bold line; a paragraph that only starts in bold
// ("<p><strong>Day 1:</strong> Arrival in Arusha</p>") does not. Every piece of
// the line starts differently (a character that is not "<", a tag that is not
// p or strong, a whole inner strong), so a line that fails is given up in one
// pass and never retried another way.
const LINE_PIECE = '(?:[^<]|<(?!\\/?(?:p|strong)[\\s>/]))';
const STRONG_OPEN = '<strong(?:\\s[^>]*)?>';
const BOLD_LINE = new RegExp(`<p(?:\\s[^>]*)?>\\s*${STRONG_OPEN}(?:${LINE_PIECE}|${STRONG_OPEN}${LINE_PIECE}*<\\/strong>)*<\\/strong>\\s*<\\/p>`, 'gi');

const NEXT_WORD_CAPITALISED = new RegExp(`^${SPACE}\\p{Lu}`, 'u');
const PART_OF_SOMETHING_ELSE = /^[\s\S]{0,24}?(?<![\p{L}\p{N}])(?:airport|international|region|district)(?![\p{L}\p{N}])/iu;
const CLAUSE_END = /\u0000|[.!?](?=\s|\u0000|$)/;

/**
 * Whether the words after a place name show it is part of something else:
 * airport, international, region or district within about 24 characters, in
 * the same sentence ("Kilimanjaro International Airport", "Arusha region").
 * `after` is the text that follows the name (a NUL marks a block's end). The
 * journal's search for articles about a place reads names by the same rule.
 */
export function partOfSomethingElse(after: string): boolean {
	return PART_OF_SOMETHING_ELSE.test(after.slice(0, 64).split(CLAUSE_END)[0]);
}

/**
 * Whether a place name ending at `end` of the page's running text stands for
 * the place: not part of something else (above), and not followed by another
 * capitalised word (then it is part of a longer proper name).
 */
function placeFits(plain: string, end: number): boolean {
	const after = plain.slice(end, end + 64);
	return !NEXT_WORD_CAPITALISED.test(after) && !partOfSomethingElse(after);
}

const normalisePath = (path: string) => (path || '').replace(/[?#].*$/, '').replace(/\/+$/, '') || '/';

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The site path an existing link points to, or '' for any other link. */
function linkedPath(attributes: string): string {
	const found = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes);
	const href = (found?.[1] ?? found?.[2] ?? found?.[3] ?? '').replace(/&amp;/g, '&').trim();
	return href.startsWith('/') && !href.startsWith('//') ? normalisePath(href) : '';
}

type Part = { text: string; at: number; from: number } | { tag: string; closing: boolean; raw: string; attributes: string };

/**
 * `html` (already sanitised) with the first mention of each target linked.
 * `used` is shared by every call on one page and gains each address linked
 * here, and every site address the text already links to; `selfPath` is the
 * page's own address, never linked.
 */
export function autolinkHtml(html: string, targets: AutolinkTarget[], used: Set<string>, selfPath: string): string {
	if (!html || !targets.length) return html;
	const { matchers, hrefs } = compile(targets);
	const self = normalisePath(selfPath);
	if (!matchers.length || hrefs.every((href) => used.has(href) || href === self)) return html;

	// The text runs and tags, and the text as read (block ends as breaks) for
	// looking past a name across inline tags: "<strong>Arusha</strong> National Park".
	const parts: Part[] = [];
	let plain = '';
	let cursor = 0;
	const addText = (from: number, to: number) => {
		if (to <= from) return;
		const text = html.slice(from, to);
		parts.push({ text, at: plain.length, from });
		plain += text;
	};
	TOKEN.lastIndex = 0;
	for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
		addText(cursor, match.index);
		cursor = TOKEN.lastIndex;
		const name = (match[2] ?? '').toLowerCase();
		parts.push({ tag: name, closing: match[1] === '/', raw: match[0], attributes: match[3] ?? '' });
		if (!INLINE.has(name)) plain += BREAK;
	}
	addText(cursor, html.length);
	const boldLines = [...html.matchAll(BOLD_LINE)].map((line) => [line.index ?? 0, (line.index ?? 0) + line[0].length]);
	const inBoldLine = (from: number) => boldLines.some(([start, end]) => from >= start && from < end);

	// A place the editor already linked is not linked again.
	for (const part of parts) {
		if ('tag' in part && part.tag === 'a' && !part.closing) {
			const path = linkedPath(part.attributes);
			if (path) used.add(path);
		}
	}

	const linkText = (text: string, at: number) => {
		let out = '';
		let pos = 0;
		for (;;) {
			let best: { index: number; text: string; target: AutolinkTarget | undefined } | null = null;
			for (const matcher of matchers) {
				matcher.regex.lastIndex = pos;
				const found = matcher.regex.exec(text);
				if (!found || !found[0]) continue;
				// The earliest name wins; at the same place the longer one; a tie keeps the place.
				if (best && (found.index > best.index || (found.index === best.index && found[0].length <= best.text.length))) continue;
				best = { index: found.index, text: found[0], target: matcher.byName.get(nameKey(found[0], matcher.anyCase)) };
			}
			if (!best) break;
			const end = best.index + best.text.length;
			const target = best.target;
			const link = target && !used.has(target.href) && target.href !== self && (target.kind === 'style' || placeFits(plain, at + end));
			out += text.slice(pos, best.index);
			if (link) {
				used.add(target.href);
				out += `<a href="${escapeAttribute(target.href)}">${best.text}</a>`;
			} else {
				// A name that is not linked is passed over whole, so a shorter name inside it is not linked either.
				out += best.text;
			}
			pos = end;
		}
		return out + text.slice(pos);
	};

	let skipped = 0;
	let out = '';
	for (const part of parts) {
		if ('tag' in part) {
			if (SKIPPED.has(part.tag) && !/\/\s*$/.test(part.attributes)) skipped = Math.max(0, skipped + (part.closing ? -1 : 1));
			out += part.raw;
		} else {
			out += skipped || inBoldLine(part.from) ? part.text : linkText(part.text, part.at);
		}
	}
	return out;
}

/**
 * One page's linker. `link` gives a text block's html with first mentions
 * linked; a block is one component on the page (`slot`, an object the
 * component makes once) and, for a component that shows several texts, which
 * one (`part`). `release` is called when that component goes away.
 */
export type PageLinker = {
	link: (html: string, source: AutolinkSource, slot: object, part?: string | number) => string;
	release: (slot: object) => void;
};

/**
 * The page's linker: the targets worked out from the page's source, the
 * addresses already linked and each block's result. Asked again by the same
 * block for the same text it answers the same, so a re-render, and the
 * server's and the browser's render of one page, keep identical links.
 * Another block with the same words (two itinerary days alike, one FAQ answer
 * given twice) is linked against the page's used addresses like any other
 * text, so the link is not repeated. A block that goes away (a closed
 * accordion answer) leaves its results to the next block that shows the same
 * text (the answer opened again), so its links come back rather than counting
 * as used. It starts afresh when the page's places, styles, counts or address
 * change, so moving to another page links that page's first mentions.
 */
export function createPageLinker(): PageLinker {
	type Result = { html: string; linked: string };
	let state: {
		refs: unknown[];
		selfPath: string;
		key: string;
		targets: AutolinkTarget[];
		used: Set<string>;
		// Per block: its results by part and text. A WeakMap, so a block that
		// is never released (a server render) holds nothing once it is dropped.
		blocks: WeakMap<object, Map<string, Result>>;
		// Results of blocks that went away, by text, waiting for the next block to show it.
		released: Map<string, string[]>;
	} | null = null;

	const link: PageLinker['link'] = (html, source, slot, part = '') => {
		if (!html) return html;
		const refs = [source.destinations, source.categories, source.counts];
		const selfPath = normalisePath(source.selfPath);
		if (!state || state.selfPath !== selfPath || refs.some((ref, i) => ref !== state?.refs[i])) {
			const targets = autolinkTargets(source);
			// A getter that rebuilds equal lists on every read keeps the page's links.
			const key = targets.map((target) => `${target.href}=${target.names.join('|')}`).join('\n');
			state =
				state && state.selfPath === selfPath && state.key === key
					? { ...state, refs }
					: { refs, selfPath, key, targets, used: new Set(), blocks: new WeakMap(), released: new Map() };
		}
		let mine = state.blocks.get(slot);
		if (!mine) state.blocks.set(slot, (mine = new Map()));
		const key = `${part}\u0000${html}`;
		const known = mine.get(key);
		if (known) return known.linked;
		const waiting = state.released.get(html);
		const linked = waiting?.shift() ?? autolinkHtml(html, state.targets, state.used, state.selfPath);
		if (waiting && !waiting.length) state.released.delete(html);
		mine.set(key, { html, linked });
		return linked;
	};

	const release: PageLinker['release'] = (slot) => {
		const mine = state?.blocks.get(slot);
		if (!state || !mine) return;
		state.blocks.delete(slot);
		for (const { html, linked } of mine.values()) {
			const waiting = state.released.get(html);
			if (waiting) waiting.push(linked);
			else state.released.set(html, [linked]);
		}
	};

	return { link, release };
}
