import { z } from 'zod';
import { textToHtml } from './sanitize';

/**
 * A mailbox's designed signature: the branded card sent under new mail and
 * replies. It is stored as fields, never as HTML, and the HTML is built here
 * with every value escaped, so nothing typed in the CMS can inject markup.
 *
 * Mail clients ignore stylesheets and most layout CSS, so the card is tables
 * with inline styles, images with fixed sizes, and text that still reads when
 * a client blocks images.
 */
const text = (max: number) => z.string().trim().max(max).default('');
const link = z
  .string()
  .trim()
  .max(600)
  .refine((v) => v === '' || /^https?:\/\/[^\s"'<>]+$/i.test(v), 'Use a full link starting with https://')
  .default('');

export const SignatureCard = z.object({
  name: z.string().trim().min(1, 'Enter the name').max(80),
  role: text(120),
  logoUrl: link,
  websiteUrl: link,
  whatsappUrl: link,
  reviewsUrl: link,
  planUrl: link,
  packagesUrl: link,
  countries: text(160),
  bannerText: text(120),
  bannerLinkText: text(30),
  bannerUrl: link,
  officeAddress: text(240),
  directionsUrl: link,
  instagramUrl: link,
  facebookUrl: link,
});
export type SignatureCard = z.infer<typeof SignatureCard>;

const INK = '#111111';
const YELLOW = '#FFCC00';
const DARK = '#161616';
const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const a = (href: string, label: string, style: string) =>
  href ? `<a href="${esc(href)}" target="_blank" style="${style};text-decoration:none">${label}</a>` : label;
const img = (src: string, w: number, h: number, alt: string, style = '') =>
  `<img src="${esc(src)}" width="${w}" height="${h}" alt="${esc(alt)}" style="display:block;border:0;outline:none;width:${w}px;height:${h}px;${style}">`;
const table = (inner: string, style = '') =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${style}">${inner}</table>`;
const gap = (px: number) => `<tr><td style="height:${px}px;line-height:${px}px;font-size:0">&nbsp;</td></tr>`;

/** "key2africasafaris.com" from "https://www.key2africasafaris.com/" (short enough for a phone). */
export const hostOf = (url: string) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '');
/** "+255 743 900 014" from a wa.me link, or '' when it holds no number. */
export function whatsappNumber(url: string): string {
  const d = (url.match(/wa\.me\/(\d+)/i)?.[1] ?? '').replace(/\D/g, '');
  if (/^255\d{9}$/.test(d)) return `+${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
  return d.length >= 9 ? `+${d}` : '';
}

/** The card as email HTML. `assets` is the public site address the icon images are served from. */
export function signatureHtml(c: SignatureCard, assets: string): string {
  const icon = (name: string) => `${assets.replace(/\/+$/, '')}/email/${name}.png`;
  const rows: string[] = [];

  // Logo, a yellow rule, then the name, the role and three links.
  const contact = [
    c.websiteUrl && [icon('sig-globe'), 'Website', a(c.websiteUrl, esc(hostOf(c.websiteUrl)), `color:${INK}`)],
    c.whatsappUrl && [icon('sig-whatsapp'), 'WhatsApp', a(c.whatsappUrl, 'Chat on WhatsApp', `color:${INK}`)],
    c.reviewsUrl && [icon('sig-star'), 'Reviews', a(c.reviewsUrl, 'Read our reviews', `color:${INK}`)],
  ].filter(Boolean) as [string, string, string][];
  const contactRows = contact
    .map(([src, alt, label]) => `<tr><td width="32" valign="middle" style="width:32px;padding:4px 10px 4px 0">${img(src, 22, 22, alt)}</td><td valign="middle" style="padding:4px 0;font-size:15px;line-height:20px;font-weight:600;color:${INK}">${label}</td></tr>`)
    .join('');
  rows.push(`<tr><td style="padding:0">${table(
    `<tr>${c.logoUrl ? `<td width="104" valign="middle" style="width:104px;padding:0 16px 0 0">${a(c.websiteUrl, img(c.logoUrl, 88, 88, 'Key2africa Safaris'), `color:${INK}`)}</td><td width="3" style="width:3px;background:${YELLOW};font-size:0;line-height:0">&nbsp;</td>` : ''}` +
      `<td valign="middle" style="padding:2px 0 2px ${c.logoUrl ? 18 : 0}px">` +
      `<div style="font-size:26px;line-height:30px;font-weight:700;color:${INK}">${esc(c.name)}</div>` +
      (c.role ? `<div style="font-size:15px;line-height:20px;padding-top:3px;color:#333333">${esc(c.role)}</div>` : '') +
      (contactRows ? table(contactRows, 'margin-top:10px') : '') +
      `</td></tr>`,
  )}</td></tr>`);

  // The planning links in a dark band.
  const plan = [
    c.planUrl && a(c.planUrl, 'Plan a Safari&nbsp;&#8250;', 'color:#ffffff'),
    c.packagesUrl && a(c.packagesUrl, 'View Packages&nbsp;&#8250;', 'color:#ffffff'),
  ].filter(Boolean);
  if (plan.length) {
    rows.push(gap(18));
    rows.push(`<tr><td bgcolor="${DARK}" style="background:${DARK};border-radius:10px;padding:15px 22px">` +
      `<div style="font-size:12px;line-height:16px;letter-spacing:3px;font-weight:700;color:${YELLOW}">START PLANNING</div>` +
      `<div style="padding-top:6px;font-size:18px;line-height:24px;font-weight:700;color:#ffffff">${plan.join(`<span style="color:#8a8a8a;padding:0 14px">|</span>`)}</div>` +
      `</td></tr>`);
  }

  if (c.countries) {
    rows.push(gap(12));
    rows.push(`<tr><td align="center" style="text-align:center;font-size:15px;line-height:20px;font-weight:700;color:${INK}">${esc(c.countries)}</td></tr>`);
  }

  // The yellow news line.
  if (c.bannerText) {
    rows.push(gap(12));
    rows.push(`<tr><td bgcolor="${YELLOW}" style="background:${YELLOW};border-radius:10px;padding:12px 22px">${table(
      `<tr><td valign="middle" style="font-size:16px;line-height:21px;font-weight:700;color:${INK}">${a(c.bannerUrl, esc(c.bannerText), `color:${INK}`)}</td>` +
        (c.bannerUrl && c.bannerLinkText ? `<td align="right" valign="middle" style="padding-left:16px;white-space:nowrap;font-size:16px;line-height:21px;font-weight:700">${a(c.bannerUrl, `${esc(c.bannerLinkText)}&nbsp;&#8594;`, `color:${INK}`)}</td>` : '') +
        `</tr>`,
      'width:100%',
    )}</td></tr>`);
  }

  // The office: pin, a yellow rule, the address and directions.
  if (c.officeAddress) {
    const address = c.officeAddress.split(/\n+/).map((l) => esc(l.trim())).filter(Boolean).join('<br>');
    rows.push(gap(12));
    rows.push(`<tr><td bgcolor="${DARK}" style="background:${DARK};border-radius:10px;padding:16px 22px">${table(
      `<tr><td width="34" valign="middle" style="width:34px;padding-right:16px">${img(icon('sig-pin'), 34, 34, 'Office')}</td>` +
        `<td width="3" style="width:3px;background:${YELLOW};font-size:0;line-height:0">&nbsp;</td>` +
        `<td valign="middle" style="padding-left:18px">` +
        `<div style="font-size:12px;line-height:16px;letter-spacing:3px;font-weight:700;color:${YELLOW}">OUR OFFICE</div>` +
        `<div style="padding-top:5px;font-size:15px;line-height:21px;font-weight:600;color:#ffffff">${address}</div>` +
        // Under the address, not beside it: phones are too narrow for both, and mail apps do not reflow columns.
        (c.directionsUrl ? `<div style="padding-top:8px;font-size:15px;line-height:20px;font-weight:700">${a(c.directionsUrl, 'Get directions&nbsp;&#8599;', `color:${YELLOW}`)}</div>` : '') +
        `</td></tr>`,
      'width:100%',
    )}</td></tr>`);
  }

  // Social links under a yellow line.
  const social = [
    c.instagramUrl && a(c.instagramUrl, img(icon('sig-instagram'), 30, 30, 'Instagram'), `color:${INK}`),
    c.facebookUrl && a(c.facebookUrl, img(icon('sig-facebook'), 30, 30, 'Facebook'), `color:${INK}`),
    c.whatsappUrl && a(c.whatsappUrl, img(icon('sig-whatsapp-round'), 30, 30, 'WhatsApp'), `color:${INK}`),
  ].filter(Boolean);
  if (social.length) {
    rows.push(gap(16));
    rows.push(`<tr><td style="border-top:2px solid ${YELLOW};padding-top:14px">${table(
      `<tr><td valign="middle" style="font-size:12px;line-height:16px;letter-spacing:4px;font-weight:700;color:${INK};padding-right:16px">CONNECT WITH US</td>` +
        `<td width="2" style="width:2px;background:${YELLOW};font-size:0;line-height:0">&nbsp;</td>` +
        social.map((s) => `<td valign="middle" style="padding-left:16px">${s}</td>`).join('') +
        `</tr>`,
    )}</td></tr>`);
  }

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="border-collapse:collapse;width:100%;max-width:560px;font-family:${FONT};color:${INK}">${rows.join('')}</table>`;
}

/** The plain-text twin, for the text part of the message and the composer. Kept short. */
export function signatureCardText(c: SignatureCard): string {
  const wa = whatsappNumber(c.whatsappUrl);
  return [
    c.name,
    c.role,
    [c.websiteUrl && hostOf(c.websiteUrl), wa && `WhatsApp ${wa}`].filter(Boolean).join(' · '),
    c.officeAddress.split(/\n+/).map((l) => l.trim()).filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * The HTML part of a message typed as text. Where the mailbox's plain
 * signature still stands as the composer put it ("-- " then the signature),
 * the designed card takes its place; anything after it (a quoted message)
 * follows the card. An edited or removed signature is sent as typed.
 */
export function composeHtml(bodyText: string, signatureText: string, card: SignatureCard | null, assets: string): string {
  const sig = signatureText.trim();
  if (!card || !sig) return textToHtml(bodyText);
  const marker = `-- \n${sig}`;
  const at = bodyText.indexOf(marker);
  if (at < 0 || (at > 0 && bodyText[at - 1] !== '\n')) return textToHtml(bodyText);
  const before = bodyText.slice(0, at).trimEnd();
  const after = bodyText.slice(at + marker.length).replace(/^\s+/, '');
  return [before && textToHtml(before), `<div style="margin:18px 0 0">${signatureHtml(card, assets)}</div>`, after && `<div style="margin-top:18px">${textToHtml(after)}</div>`]
    .filter(Boolean)
    .join('\n');
}
