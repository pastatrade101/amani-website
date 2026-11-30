/**
 * Turns an article from the old WordPress site (built with Elementor) into the
 * body copy the CMS stores: headings, paragraphs, lists, quotes and links.
 *
 * An old post is a whole page, not just an article: besides the text it holds
 * a banner title, an author box, "Discover more" lists, tour cards with prices,
 * buttons, a contact form and photos. Only the article is kept:
 *   - heading and text widgets, and FAQ accordions (question + answer);
 *   - a column that holds one of the page's own blocks (author box, tour cards,
 *     "Discover more", the contents list, the enquiry form) is left out whole;
 *   - headings before the first paragraph are the page banner, not the article;
 *   - images, buttons, dividers and forms are left out (the CMS stores no
 *     images in body copy; the article's photo is its featured image).
 * The result still goes through the CMS's own sanitiser before it is stored.
 */

export type HtmlNode = { tag: string; attrs: Record<string, string>; kids: Array<HtmlNode | string> };

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// Tags whose content is never article text.
const DROPPED = new Set(['script', 'style', 'svg', 'noscript', 'textarea', 'iframe', 'template', 'form', 'select', 'button', 'figure', 'picture', 'video', 'audio', 'canvas']);

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

const parseAttrs = (source: string): Record<string, string> => {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTR)) attrs[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
  return attrs;
};

/** A forgiving tree, like a browser's: unknown closers are ignored and open tags close with their parent. */
export function parseHtml(html: string): HtmlNode {
  const root: HtmlNode = { tag: '#root', attrs: {}, kids: [] };
  const stack: HtmlNode[] = [root];
  let cursor = 0;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
    if (match.index > cursor) stack[stack.length - 1].kids.push(html.slice(cursor, match.index));
    cursor = TOKEN.lastIndex;
    const [, closing, opening, attrSource = ''] = match;
    if (closing) {
      const tag = closing.toLowerCase();
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (!opening) continue; // comment or doctype
    const tag = opening.toLowerCase();
    if (DROPPED.has(tag)) {
      if (/\/\s*$/.test(attrSource)) continue;
      // Skip to the matching closer, nested ones included.
      const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
      pattern.lastIndex = cursor;
      let depth = 1;
      for (let inner = pattern.exec(html); inner; inner = pattern.exec(html)) {
        depth += inner[1] ? -1 : 1;
        if (depth === 0) break;
      }
      cursor = depth === 0 ? pattern.lastIndex : html.length;
      TOKEN.lastIndex = cursor;
      continue;
    }
    const node: HtmlNode = { tag, attrs: parseAttrs(attrSource), kids: [] };
    stack[stack.length - 1].kids.push(node);
    if (!VOID.has(tag) && !/\/\s*$/.test(attrSource)) stack.push(node);
  }
  if (cursor < html.length) stack[stack.length - 1].kids.push(html.slice(cursor));
  return root;
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', bull: '•',
  copy: '©', reg: '®', trade: '™', deg: '°', times: '×', eacute: 'é', egrave: 'è', aacute: 'á', uuml: 'ü'
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED[entity.toLowerCase()] ?? match;
  });
}

const escapeText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (value: string) => escapeText(value).replace(/"/g, '&quot;');

/** Visible text of a node, whitespace collapsed. */
export function textOf(node: HtmlNode | string): string {
  if (typeof node === 'string') return decodeEntities(node);
  if (node.tag === 'br') return ' ';
  return node.kids.map(textOf).join('');
}
export const plain = (node: HtmlNode | string) => textOf(node).replace(/[\s ]+/g, ' ').trim();

// Emoji the old posts used as icons. ©, ® and ™ count as pictographs in Unicode but are text.
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}\u{20E3}]/gu;
const EMOJI_TEXT = new Set(['©', '®', '™']);
// Zero-width spaces and joiners WordPress editors leave in titles and text.
const INVISIBLE = /[\u200B\u200C\u2060\uFEFF]/g;
export const stripEmoji = (value: string): string => value.replace(EMOJI, (char) => (EMOJI_TEXT.has(char) ? char : '')).replace(INVISIBLE, '');

/** A title as people should read it: entities decoded, no emoji or stray spaces, first letter capital. */
export function tidyTitle(value: string): string {
  const text = stripEmoji(decodeEntities(value)).replace(/[\s\u00a0]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ── Body copy ─────────────────────────────────────────────────────────────────

/** Maps a link on the old site to its new address; returns null to drop the link and keep its text. */
export type LinkRewriter = (href: string) => string | null;

const INLINE: Record<string, string> = { strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u' };
// Old heading sizes inside text blocks, mapped to the article's outline.
const TEXT_HEADING: Record<string, string> = { h1: 'h2', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h4', h6: 'h4' };
const BLOCK_BREAKS = new Set(['div', 'section', 'article', 'header', 'footer', 'aside', 'table', 'thead', 'tbody', 'tr', 'dl', 'dt', 'dd', 'pre', 'address', 'center', 'main', 'nav']);

/** Serialises a text block's children into allowed markup. Open paragraphs wrap loose inline text. */
function renderFlow(nodes: Array<HtmlNode | string>, rewrite: LinkRewriter): string {
  const out: string[] = [];
  let inline: string[] = [];
  const flush = () => {
    const html = inline.join('').replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '');
    if (html.replace(/<[^>]+>/g, '').trim()) out.push(`<p>${html}</p>`);
    inline = [];
  };
  const walk = (list: Array<HtmlNode | string>) => {
    for (const node of list) {
      if (typeof node === 'string') {
        inline.push(escapeText(decodeEntities(node).replace(/[\s ]+/g, ' ')));
        continue;
      }
      const tag = node.tag;
      if (tag === 'p') {
        flush();
        inline.push(renderInline(node.kids, rewrite));
        flush();
      } else if (TEXT_HEADING[tag]) {
        flush();
        const text = plain(node);
        if (text) out.push(`<${TEXT_HEADING[tag]}>${escapeText(text)}</${TEXT_HEADING[tag]}>`);
      } else if (tag === 'ul' || tag === 'ol') {
        flush();
        const items = node.kids
          .filter((kid): kid is HtmlNode => typeof kid !== 'string' && kid.tag === 'li')
          .map((li) => renderInline(li.kids, rewrite).replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, ''))
          .filter((item) => item.replace(/<[^>]+>/g, '').trim());
        if (items.length) out.push(`<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>`);
      } else if (tag === 'blockquote') {
        flush();
        const inner = renderFlow(node.kids, rewrite);
        if (inner) out.push(`<blockquote>${inner}</blockquote>`);
      } else if (tag === 'td' || tag === 'th') {
        // A table row becomes one paragraph: its cells joined by a dash.
        if (inline.length && inline.join('').trim()) inline.push(' – ');
        inline.push(renderInline(node.kids, rewrite));
      } else if (BLOCK_BREAKS.has(tag)) {
        flush();
        walk(node.kids);
        flush();
      } else if (tag === 'li') {
        flush();
        inline.push(renderInline(node.kids, rewrite));
        flush();
      } else {
        inline.push(renderInline([node], rewrite));
      }
    }
  };
  walk(nodes);
  flush();
  return out.join('\n');
}

function renderInline(nodes: Array<HtmlNode | string>, rewrite: LinkRewriter): string {
  return nodes
    .map((node) => {
      if (typeof node === 'string') return escapeText(decodeEntities(node).replace(/[\s ]+/g, ' '));
      if (node.tag === 'br') return '<br>';
      if (node.tag === 'img' || node.tag === 'hr' || node.tag === 'input') return '';
      const inner = renderInline(node.kids, rewrite);
      if (!inner.replace(/<[^>]+>/g, '').trim()) return node.kids.length ? inner : '';
      const mark = INLINE[node.tag];
      if (mark) return `<${mark}>${inner}</${mark}>`;
      if (node.tag === 'a') {
        const href = node.attrs.href ? rewrite(node.attrs.href.trim()) : null;
        return href ? `<a href="${escapeAttr(href)}">${inner}</a>` : inner;
      }
      return inner; // span and friends: keep the text, drop the tag
    })
    .join('');
}

// ── Page layout ───────────────────────────────────────────────────────────────

type Widget = { index: number; path: string[]; type: string; node: HtmlNode };

function collectWidgets(node: HtmlNode, path: string[] = [], out: Widget[] = []): Widget[] {
  for (const kid of node.kids) {
    if (typeof kid === 'string') continue;
    const type = kid.attrs['data-widget_type'];
    const element = kid.attrs['data-element_type'];
    const next = element === 'section' || element === 'column' || element === 'container' ? [...path, kid.attrs['data-id'] ?? element] : path;
    // The post-grid plugin's section title is a heading like any other.
    const name = type?.replace(/\.default$/, '');
    if (name) out.push({ index: out.length, path: next, type: name === 'tpg-section-title' ? 'heading' : name, node: kid });
    else collectWidgets(kid, next, out);
  }
  return out;
}

/** Headings that open one of the page's own blocks rather than part of an article. */
const PAGE_BLOCKS = new Set([
  'about the author',
  'discover more post',
  'discover more',
  'content',
  'more travel blog from key2africa',
  'tanzania safari tours',
  'want to plan a memorable tanzanian adventure?',
  "have a question? we're here to help plan your trip",
  'starting from',
  'per person',
  'located in tanzania',
  'online'
]);

const FLAT_PAGE_BLOCK = /request free quote|located in tanzania|about the author|discover more post|starting from\s*\$/i;
const within = (path: string[], scope: string[]) => scope.length <= path.length && scope.every((id, i) => path[i] === id);
const headingTag = (node: HtmlNode): string => {
  for (const kid of node.kids) {
    if (typeof kid === 'string') continue;
    if (/^h[1-6]$/.test(kid.tag)) return kid.tag;
    const inner = headingTag(kid);
    if (inner) return inner;
  }
  return '';
};
const hasClass = (node: HtmlNode, name: string) => (node.attrs.class ?? '').split(/\s+/).includes(name);
function findAll(node: HtmlNode, test: (node: HtmlNode) => boolean, out: HtmlNode[] = []): HtmlNode[] {
  for (const kid of node.kids) {
    if (typeof kid === 'string') continue;
    if (test(kid)) out.push(kid);
    else findAll(kid, test, out);
  }
  return out;
}
const comparable = (value: string) => tidyTitle(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export type CleanedArticle = { html: string; headings: number; dropped: string[]; image: { src: string; alt: string } | null };

/**
 * The article inside an old Elementor page, as allowed markup.
 * `title` is the post's title: a first heading repeating it is left out, since
 * the page shows the title already.
 */
export function cleanElementorArticle(html: string, title: string, rewrite: LinkRewriter): CleanedArticle {
  const root = parseHtml(html);
  const widgets = collectWidgets(root);
  const dropped: string[] = [];

  // A page without Elementor widgets is plain WordPress content.
  // (Some were saved flat from an Elementor page, with the page's blocks pasted
  // in after the article: the article ends where the first of them starts.)
  if (!widgets.length) {
    const blocks = renderFlow(root.kids, rewrite).split('\n');
    const end = blocks.findIndex((block) => FLAT_PAGE_BLOCK.test(decodeEntities(block.replace(/<[^>]+>/g, ' '))));
    if (end >= 0) {
      dropped.push(`page blocks from: ${decodeEntities(blocks[end].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 80)}`);
      blocks.length = end;
    }
    return finish(blocks.join('\n'), title, dropped, firstImage(root));
  }

  // The page's own blocks: the column holding one is left out whole, unless the
  // article itself runs in that column; then only the block and what follows it.
  const isArticleText = (w: Widget) => (w.type === 'text-editor' || w.type === 'eael-adv-accordion') && plain(w.node).length > 300;
  const skip = new Set<number>();
  for (const widget of widgets) {
    if (widget.type !== 'heading' || !PAGE_BLOCKS.has(plain(widget.node).toLowerCase())) continue;
    const column = widget.path;
    const articleBefore = widgets.some((w) => w.index < widget.index && within(w.path, column) && w.path.length === column.length && isArticleText(w));
    for (const w of widgets) if (within(w.path, column) && (!articleBefore || w.index >= widget.index)) skip.add(w.index);
    dropped.push(plain(widget.node));
  }

  const kept = widgets.filter((w) => !skip.has(w.index) && ['heading', 'text-editor', 'eael-adv-accordion'].includes(w.type));
  const photo = widgets.filter((w) => !skip.has(w.index) && w.type === 'image').map((w) => firstImage(w.node)).find(Boolean) ?? null;
  const firstBody = kept.findIndex((w) => w.type !== 'heading');
  const parts: string[] = [];
  // Old heading tags were picked for size. A heading block is a section (h2),
  // except h3 blocks that follow an h2 directly: there the page had a real outline.
  let subsections = false;
  kept.forEach((widget, i) => {
    if (i < firstBody) {
      dropped.push(`banner: ${plain(widget.node)}`);
      return;
    }
    if (widget.type === 'heading') {
      const text = plain(widget.node);
      if (!text) return;
      const tag = headingTag(widget.node);
      const previous = kept[i - 1];
      if (tag === 'h3' && previous?.type === 'heading' && headingTag(previous.node) !== 'h3') subsections = true;
      if (tag !== 'h3') subsections = false;
      const level = tag === 'h3' && subsections ? 'h3' : 'h2';
      parts.push(`<${level}>${escapeText(text)}</${level}>`);
      return;
    }
    if (widget.type === 'eael-adv-accordion') {
      // Each FAQ item is a question (tab title) and its answer (content), in pairs.
      for (const pair of findAll(widget.node, (n) => hasClass(n, 'eael-accordion-list'))) {
        const [title] = findAll(pair, (n) => hasClass(n, 'eael-accordion-tab-title'));
        const [answer] = findAll(pair, (n) => hasClass(n, 'eael-accordion-content'));
        const question = title ? plain(title) : '';
        const reply = answer ? renderFlow(answer.kids, rewrite) : '';
        if (question && reply) parts.push(`<h3>${escapeText(question)}</h3>`, reply);
      }
      return;
    }
    const container = findAll(widget.node, (n) => hasClass(n, 'elementor-widget-container'))[0] ?? widget.node;
    parts.push(renderFlow(container.kids, rewrite));
  });

  return finish(parts.filter(Boolean).join('\n'), title, dropped, photo);
}

/** The first photo in a node: its full-size address (WordPress adds -1024x683 to sized copies) and alt text. */
function firstImage(node: HtmlNode): { src: string; alt: string } | null {
  const [img] = findAll(node, (n) => n.tag === 'img' && Boolean(n.attrs['data-src'] || n.attrs['data-lazy-src'] || n.attrs.src));
  if (!img) return null;
  const src = (img.attrs['data-lazy-src'] || img.attrs['data-src'] || img.attrs.src).trim();
  if (!/^https?:\/\//.test(src)) return null;
  return { src: src.replace(/-\d{2,4}x\d{2,4}(?=\.[a-z]+$)/i, ''), alt: decodeEntities(img.attrs.alt ?? '').trim() };
}

function finish(body: string, title: string, dropped: string[], image: CleanedArticle['image']): CleanedArticle {
  // Emoji icons go; so do the spaces they leave and any block left empty.
  let html = stripEmoji(body)
    .replace(/(<(?:p|li|h[2-4])>)\s+/g, '$1')
    .replace(/\s+(<\/(?:p|li|h[2-4])>)/g, '$1')
    .replace(/ {2,}/g, ' ')
    .replace(/<(p|li|h[2-4])><\/\1>\n?/g, '')
    .replace(/<(ul|ol)><\/\1>\n?/g, '')
    .trim();
  // A first heading that repeats the title.
  const lead = /^<h[2-4]>([\s\S]*?)<\/h[2-4]>\s*/.exec(html);
  if (lead && comparable(lead[1]) === comparable(title)) {
    dropped.push(`repeated title: ${decodeEntities(lead[1])}`);
    html = html.slice(lead[0].length);
  }
  // The outline without gaps: the highest level used becomes h2 (some articles
  // use h3 for every section), the next h3, and so on.
  const used = [...new Set([...html.matchAll(/<h([2-4])>/g)].map((m) => Number(m[1])))].sort();
  html = html.replace(/<(\/?)h([2-4])>/g, (_, slash: string, level: string) => `<${slash}h${2 + used.indexOf(Number(level))}>`);
  // Then each heading at most one level below the one before it (a stray h3
  // before the first section opens a section; an h4 straight under an h2 is an
  // h3), and no deeper than h3, the CMS editor's smallest heading.
  let previous = 1;
  html = html.replace(/<h([2-4])>([\s\S]*?)<\/h\1>/g, (_, level: string, text: string) => {
    previous = Math.min(Number(level), previous + 1, 3);
    return `<h${previous}>${text}</h${previous}>`;
  });
  // Old headings were sometimes typed in lower case.
  html = html.replace(/<(h[2-4])>(\p{Ll})/gu, (_, tag: string, letter: string) => `<${tag}>${letter.toUpperCase()}`);
  // A heading with nothing under it before the next heading of its level or higher.
  const blocks = html.split(/\n(?=<)/);
  const kept: string[] = [];
  blocks.forEach((block, i) => {
    const level = /^<h([2-4])>/.exec(block)?.[1];
    if (level) {
      const next = blocks.slice(i + 1).find((b) => b.trim());
      const nextLevel = next ? /^<h([2-4])>/.exec(next)?.[1] : '0';
      if (nextLevel && Number(nextLevel) <= Number(level)) {
        dropped.push(`empty section: ${decodeEntities(block.replace(/<[^>]+>/g, '').trim())}`);
        return;
      }
    }
    kept.push(block);
  });
  html = kept.join('\n').trim();
  return { html, headings: (html.match(/<h2>/g) ?? []).length, dropped, image };
}

/** A short summary from the article's first paragraph, cut at a word. */
export function excerptFrom(html: string, max = 200): string {
  const first = /<p>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? '';
  const text = decodeEntities(first.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentence = cut.lastIndexOf('. ');
  if (sentence > max * 0.6) return cut.slice(0, sentence + 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:–—-]+$/, '')}…`;
}
