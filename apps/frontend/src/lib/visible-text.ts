import { sanitizeRichText } from './tour-html.js';

/**
 * Text for JSON-LD that must read exactly as the page shows it. Fields a page
 * prints through RichText ({@html sanitizeRichText(…)}) are read the way a
 * browser reads them, entities decoded; fields printed as plain text should
 * keep using textContent, since the page shows those characters literally.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };
const INLINE = /^(?:a|strong|em|b|i|span|u|small|sub|sup)$/i;

/**
 * The words a browser shows for sanitised CMS HTML: inline tags join their
 * neighbours ("<strong>Wi</strong>-Fi" reads "Wi-Fi"), block tags and line
 * breaks separate words, and entities read as their characters.
 */
export function visibleText(html: string): string {
	return html
		.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/g, (_tag, name: string) => (INLINE.test(name) ? '' : ' '))
		.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
			if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? match;
			const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
		})
		.replace(/\s+/g, ' ')
		.trim();
}

/** CMS rich text as RichText shows it: sanitised, then read as a browser would, punctuation back on its word. */
export const richTextWords = (html?: string | null): string => visibleText(sanitizeRichText(html)).replace(/\s+([.,;:!?])/g, '$1');
