import { timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

/**
 * A read made by the website server while it renders a page, marked with the
 * key both servers share (SSR_READ_KEY). The global rate limit skips these:
 * the visitor's address still travels in X-Forwarded-For, but one crawler
 * fanning out ~30 reads per page should not turn whole pages into 503s.
 * Writes, and every route with its own limiter, are never skipped.
 */
export const isTrustedSsrRead = (req: { method: string; get(name: string): string | undefined }, key = env.SSR_READ_KEY): boolean => {
  if (!key || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  const sent = req.get('x-ssr-key');
  if (!sent) return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
};
