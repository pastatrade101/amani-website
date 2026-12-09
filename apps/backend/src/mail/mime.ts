import { createHash } from 'node:crypto';
import type { RemoteAddress, RemoteMessage, RemotePart } from './provider';

/** Which leaves of a message are its text, its HTML and its attachments. */
export function bodyParts(parts: RemotePart[]): { text: RemotePart | null; html: RemotePart | null; attachments: RemotePart[] } {
  const isBody = (p: RemotePart, type: string) => p.contentType === type && p.disposition !== 'attachment' && !p.filename;
  const text = parts.find((p) => isBody(p, 'text/plain')) ?? null;
  const html = parts.find((p) => isBody(p, 'text/html')) ?? null;
  const attachments = parts.filter(
    (p) => p !== text && p !== html && !(p.contentType.startsWith('multipart/')) && (p.filename || p.disposition === 'attachment' || p.contentId || !p.contentType.startsWith('text/')),
  );
  return { text, html, attachments };
}

/**
 * The key a message is known by in its account: the Message-ID header, or
 * (rarely, for mail without one) a hash of what identifies it, so the same
 * message seen in two folders or twice is still one row.
 */
export function messageKey(m: Pick<RemoteMessage, 'messageId' | 'from' | 'date' | 'subject' | 'size' | 'internalDate' | 'to'>): { key: string; synthetic: boolean } {
  if (m.messageId) return { key: m.messageId.slice(0, 500), synthetic: false };
  const basis = [m.from[0]?.address ?? '', m.to.map((a) => a.address).join(','), m.date?.toISOString() ?? m.internalDate?.toISOString() ?? '', m.subject, m.size ?? ''].join('|');
  return { key: `zm-${createHash('sha256').update(basis).digest('hex').slice(0, 40)}@no-message-id`, synthetic: true };
}

/** "Re: Re: Fwd: Safari" → "Safari", for display and a reply's subject. Never used to thread. */
export function baseSubject(s: string): string {
  let out = s.trim();
  for (let i = 0; i < 10; i++) {
    const next = out.replace(/^(?:re|fw|fwd|aw|sv|vs|antw|wg|rif|r)\s*(?:\[\d+\]|\(\d+\))?\s*:\s*/i, '').trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

export function replySubject(s: string): string {
  return /^re\s*:/i.test(s.trim()) ? s.trim() : `Re: ${baseSubject(s) || s.trim()}`.trim();
}

export function forwardSubject(s: string): string {
  return `Fwd: ${baseSubject(s) || s.trim()}`.trim();
}

/** The first words of a message, without quoted replies. */
export function snippetOf(text: string, n = 180): string {
  const lines = text.split('\n').filter((l) => !l.trimStart().startsWith('>'));
  const cut = lines.findIndex((l) => /^On .+wrote:\s*$/.test(l.trim()) || /^-{2,}\s*(Original|Forwarded) Message/i.test(l.trim()));
  const body = (cut > 0 ? lines.slice(0, cut) : lines).join(' ').replace(/\s+/g, ' ').trim();
  return body.length > n ? `${body.slice(0, n - 1)}…` : body;
}

export const formatAddress = (a: RemoteAddress) => (a.name ? `${a.name} <${a.address}>` : a.address);

export const ADDRESS = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;

/** References for a reply: the parent's chain plus the parent, newest last, at most 20 ids. */
export function replyReferences(parent: { rfcMessageId: string | null; referencesIds: string[]; inReplyTo: string | null }): string[] {
  const chain = parent.referencesIds.length ? [...parent.referencesIds] : parent.inReplyTo ? [parent.inReplyTo] : [];
  if (parent.rfcMessageId) chain.push(parent.rfcMessageId);
  const seen = new Set<string>();
  const unique = chain.filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
  // Keep the first (the thread's root) and the latest ones.
  return unique.length > 20 ? [unique[0]!, ...unique.slice(-19)] : unique;
}

/** Plain-text quote of the message being answered. */
export function quoteText(m: { fromName: string | null; fromAddress: string | null; sentAt: Date | null; bodyText: string }): string {
  const who = m.fromName ? `${m.fromName} <${m.fromAddress}>` : (m.fromAddress ?? 'someone');
  const when = m.sentAt ? m.sentAt.toUTCString() : 'an earlier date';
  return `On ${when}, ${who} wrote:\n${m.bodyText.split('\n').map((l) => `> ${l}`).join('\n')}`;
}
