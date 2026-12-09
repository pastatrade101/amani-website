import sanitizeHtml from 'sanitize-html';

/*
 * Email HTML is someone else's code. Before it is stored, and again before it
 * is served, it goes through an allow-list:
 *
 *   - no scripts, event handlers, forms, frames, objects, SVG, <style>,
 *     <link>, <meta> or <base>: anything not listed is dropped;
 *   - links only to http(s), mailto and tel, opened in a new tab without the
 *     opener or referrer;
 *   - inline styles only for layout and colour, and never url(), expression()
 *     or imports, so a style cannot fetch anything;
 *   - remote images are parked (src moved to data-zm-src) and only put back
 *     when the reader asks to see them; cid: pictures come from the message.
 *
 * The admin also shows the result in a sandboxed iframe with a strict content
 * security policy, so this is one of two independent walls.
 */

const STYLE_VALUE = /^(?!.*(?:url\s*\(|expression|javascript|vbscript|@import|behavior|-moz-binding|\\|\/\*)).{0,300}$/i;
const STYLE_PROPS = [
  'color', 'background-color', 'font', 'font-size', 'font-weight', 'font-style', 'font-family', 'font-variant',
  'text-align', 'text-decoration', 'text-transform', 'text-indent', 'letter-spacing', 'line-height', 'white-space', 'word-break',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color', 'border-style', 'border-width',
  'border-collapse', 'border-spacing', 'border-radius',
  'width', 'height', 'max-width', 'min-width', 'max-height', 'vertical-align', 'display', 'direction', 'list-style-type', 'table-layout',
];
const allowedStyles = Object.fromEntries(STYLE_PROPS.map((p) => [p, [STYLE_VALUE]]));
// display: none is fine (hides a preheader); but no positioning or overlays anywhere.
allowedStyles.display = [/^(block|inline|inline-block|none|table|table-cell|table-row|list-item)$/i];

const TAGS = [
  'a', 'abbr', 'address', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup',
  'dd', 'del', 'dfn', 'div', 'dl', 'dt', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd',
  'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'wbr',
];

const CELL = ['align', 'valign', 'width', 'height', 'bgcolor', 'colspan', 'rowspan', 'nowrap'];

function options(remoteImages: boolean): sanitizeHtml.IOptions {
  return {
    allowedTags: TAGS,
    disallowedTagsMode: 'discard',
    nonTextTags: ['style', 'script', 'textarea', 'option', 'noscript', 'title', 'head', 'xml', 'template', 'svg', 'math', 'iframe', 'object'],
    allowedAttributes: {
      '*': ['style', 'align', 'dir', 'lang', 'title'],
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'data-zm-src', 'data-zm-cid', 'border'],
      font: ['color', 'face', 'size'],
      table: ['width', 'height', 'border', 'cellpadding', 'cellspacing', 'align', 'bgcolor', 'role'],
      td: CELL,
      th: CELL,
      tr: ['align', 'valign', 'bgcolor', 'height'],
      col: ['width', 'span'],
      colgroup: ['width', 'span'],
      ol: ['start', 'type'],
      li: ['value'],
      blockquote: ['type', 'cite'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'cid', 'data'] },
    allowedSchemesAppliedToAttributes: ['href', 'src', 'cite'],
    allowProtocolRelative: false,
    allowedStyles: { '*': allowedStyles },
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ?? '';
        return {
          tagName,
          attribs: {
            ...(href ? { href } : {}),
            ...(attribs.name ? { name: attribs.name } : {}),
            ...(attribs.title ? { title: attribs.title } : {}),
            ...(attribs.style ? { style: attribs.style } : {}),
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
          },
        };
      },
      img: (tagName, attribs) => {
        const out: Record<string, string> = {};
        for (const k of ['alt', 'width', 'height', 'style', 'border', 'title']) if (attribs[k]) out[k] = attribs[k]!;
        const src = (attribs.src ?? '').trim();
        const parked = (attribs['data-zm-src'] ?? '').trim();
        const remote = /^https?:\/\//i.test(src) ? src : /^https?:\/\//i.test(parked) ? parked : '';
        if (/^cid:/i.test(src)) out['data-zm-cid'] = src.slice(4).replace(/^<|>$/g, '');
        else if (attribs['data-zm-cid']) out['data-zm-cid'] = attribs['data-zm-cid'];
        else if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(src) && src.length < 700_000) out.src = src;
        if (remote) {
          if (remoteImages) out.src = remote;
          else out['data-zm-src'] = remote;
        }
        return { tagName, attribs: out };
      },
    },
    // Images with neither a picture nor a parked address are dropped.
    exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src && !frame.attribs['data-zm-src'] && !frame.attribs['data-zm-cid'],
  };
}

const MAX_HTML = 1_500_000;

/** For storage: everything unsafe removed and remote images parked. */
export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html.slice(0, MAX_HTML), options(false));
}

export interface ServeOptions {
  remoteImages: boolean;
  /** content-id → data: URI of a picture stored with the message. */
  inline?: Map<string, string>;
}

/** For the reader: sanitised again, remote images on only if asked, cid: pictures filled in. */
export function renderEmailHtml(stored: string, o: ServeOptions): { html: string; remoteImages: number } {
  let remote = 0;
  const base = options(o.remoteImages);
  const html = sanitizeHtml(stored, {
    ...base,
    transformTags: {
      ...base.transformTags,
      img: (tagName, attribs) => {
        const t = (base.transformTags!.img as sanitizeHtml.Transformer)(tagName, attribs);
        const a = t.attribs;
        if (a['data-zm-src'] || (o.remoteImages && /^https?:/i.test(a.src ?? ''))) remote++;
        const cid = a['data-zm-cid'];
        if (cid && o.inline?.has(cid)) {
          a.src = o.inline.get(cid)!;
          delete a['data-zm-cid'];
        }
        return t;
      },
    },
    allowedSchemesByTag: { img: o.remoteImages ? ['http', 'https', 'data'] : ['data'] },
  });
  return { html, remoteImages: remote };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** Plain text from HTML, for the snippet, search and replies. */
export function htmlToText(html: string): string {
  const blocks = html
    .slice(0, MAX_HTML)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|tr|li|h[1-6]|blockquote|table|pre)\s*>/gi, '\n')
    .replace(/<\s*(td|th)[^>]*>/gi, ' ');
  const text = sanitizeHtml(blocks, { allowedTags: [], allowedAttributes: {}, nonTextTags: ['style', 'script', 'head', 'title', 'xml', 'template'] });
  return text
    .replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e.toLowerCase()] ?? (e.startsWith('#') ? safeChar(e) : m))
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function safeChar(e: string): string {
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
}

/** Plain text as safe HTML (for a reply that was typed as text). */
export function textToHtml(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return esc
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}
