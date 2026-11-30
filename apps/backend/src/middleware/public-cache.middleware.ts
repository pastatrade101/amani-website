import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

/**
 * In-memory cache for anonymous public GETs.
 *
 * Every page view fans out into the same handful of list calls (categories,
 * homepage, languages, settings...) and each one re-queried Supabase, which
 * bills the returned rows as egress. One answer is now shared by every visitor
 * until it expires or the content changes.
 *
 * Safe by construction:
 *  - GET only, and only without an Authorization header. The CMS always sends
 *    its token, so editors read live data and drafts never enter the cache.
 *  - Content routes only (PUBLIC_PREFIXES). Availability, bookings, currencies,
 *    the trip portal and the AI routes are never cached.
 *  - 200 responses only; errors are never replayed.
 *  - Any successful write empties the whole cache, so a CMS save shows on the
 *    very next request. Visitor writes that never change content (enquiries,
 *    analytics, chat) are the only exceptions, or they would flush it on every
 *    page view.
 *
 * Stale while revalidating: the database is a long way from the server (about
 * 150ms a query), so a miss costs a page one to two seconds. An answer past its
 * TTL is therefore still served, for up to PUBLIC_CACHE_STALE_SECONDS, while one
 * background request reads the fresh copy for the next visitor. Content edits
 * are unaffected (a save empties the cache); this only covers the TTL running out.
 */

const PUBLIC_PREFIXES = [
  '/api/tours',
  '/api/tour-inclusions',
  '/api/tour-exclusions',
  '/api/tour-images',
  '/api/itineraries',
  '/api/pricing-options',
  '/api/categories',
  '/api/countries',
  // Rates change only when the scheduler stores a snapshot, which empties this cache.
  '/api/currencies',
  '/api/translations',
  '/api/destinations',
  '/api/lodges',
  '/api/activities',
  '/api/trip-points',
  '/api/safety-topics',
  '/api/travel-styles',
  '/api/safari-packages',
  '/api/comparisons',
  '/api/blog',
  '/api/blog-categories',
  '/api/gallery',
  '/api/testimonials',
  '/api/specialists',
  '/api/faqs',
  '/api/homepage',
  '/api/seasons',
  '/api/public',
  '/api/branding',
  '/api/reviews',
  '/api/migration-calendar',
  '/api/redirects',
  '/api/page-seo'
];

// Writes that visitors make on ordinary page views. None of them changes what
// a cached route returns.
const NON_CONTENT_WRITES = [
  '/api/analytics',
  '/api/errors',
  '/api/bookings',
  '/api/contact',
  '/api/ai',
  '/api/trip',
  '/api/whatsapp',
  '/api/webhooks',
  '/api/hubspot',
  '/api/payments',
  '/api/auth'
];

const MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 48 * 1024 * 1024;
const MAX_ENTRIES = 1500;

type Entry = { body: string; bytes: number; expires: number };

const store = new Map<string, Entry>();
let totalBytes = 0;
// Bumped by every flush. A read that started before a write must not store the
// pre-write answer it is still holding.
let generation = 0;

const under = (path: string, prefixes: string[]) =>
  prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

const drop = (key: string) => {
  const entry = store.get(key);
  if (!entry) return;
  totalBytes -= entry.bytes;
  store.delete(key);
};

export const clearPublicCache = () => {
  store.clear();
  totalBytes = 0;
  generation += 1;
};

// The background read: a request from this server to itself that skips the
// stored answer. Only honoured from loopback, so a visitor cannot force live reads.
const REFRESH_HEADER = 'x-public-cache-refresh';
const refreshing = new Set<string>();
const isLoopback = (address: string | undefined) =>
  address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';

const refreshInBackground = (req: Request, key: string) => {
  const port = req.socket.localPort;
  if (!port || refreshing.has(key)) return;
  refreshing.add(key);
  fetch(`http://127.0.0.1:${port}${key}`, { headers: { [REFRESH_HEADER]: '1' }, signal: AbortSignal.timeout(20_000) })
    .then((res) => res.arrayBuffer())
    .catch(() => undefined)
    .finally(() => refreshing.delete(key));
};

const remember = (key: string, body: string) => {
  const bytes = Buffer.byteLength(body);
  if (bytes > MAX_ENTRY_BYTES) return;
  drop(key);
  // Map iteration is insertion order, so the first keys are the oldest.
  for (const oldest of store.keys()) {
    if (store.size < MAX_ENTRIES && totalBytes + bytes <= MAX_TOTAL_BYTES) break;
    drop(oldest);
  }
  store.set(key, { body, bytes, expires: Date.now() + env.PUBLIC_CACHE_TTL_SECONDS * 1000 });
  totalBytes += bytes;
};

export const publicCache = (req: Request, res: Response, next: NextFunction) => {
  const path = req.path;

  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    if (!under(path, NON_CONTENT_WRITES)) {
      res.on('finish', () => {
        if (res.statusCode < 400) clearPublicCache();
      });
    }
    return next();
  }

  // These routes answer the CMS (drafts included) and visitors differently for
  // the same URL, so any HTTP cache downstream must key on the token too.
  if (under(path, PUBLIC_PREFIXES)) res.vary('Authorization');

  // Any Authorization header skips the cache both ways: a staff answer is never
  // stored, and a stored visitor answer is never served to the CMS. Checking
  // presence (not validity) is the safe side here — a bogus token only costs a
  // live read, which the route answers as public.
  if (
    req.method !== 'GET' ||
    env.PUBLIC_CACHE_TTL_SECONDS <= 0 ||
    req.headers.authorization ||
    !under(path, PUBLIC_PREFIXES)
  ) {
    return next();
  }

  const key = req.originalUrl;
  const refresh = req.headers[REFRESH_HEADER] === '1' && isLoopback(req.socket.remoteAddress);
  const hit = refresh ? undefined : store.get(key);
  if (hit) {
    const now = Date.now();
    if (hit.expires > now) {
      res.set('X-Cache', 'HIT');
      return res.status(200).type('application/json').send(hit.body);
    }
    // Kept until a fresh copy replaces it, so a failed refresh (or the database
    // being down) still leaves visitors a page.
    if (now - hit.expires <= env.PUBLIC_CACHE_STALE_SECONDS * 1000) {
      refreshInBackground(req, key);
      res.set('X-Cache', 'STALE');
      return res.status(200).type('application/json').send(hit.body);
    }
    drop(key);
  }

  const startedAt = generation;
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode === 200 && generation === startedAt) {
      const serialized = JSON.stringify(body);
      if (serialized !== undefined) remember(key, serialized);
    }
    res.set('X-Cache', 'MISS');
    return json(body);
  };
  return next();
};
