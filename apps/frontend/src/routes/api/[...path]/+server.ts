import { env } from '$env/dynamic/private';
import { changesLinkedContent } from '$lib/cms-writes';
import { invalidateCatalogue } from '$lib/server/catalogue';
import { invalidateJournalCards } from '$lib/server/journal';
import type { RequestHandler } from './$types';

/** After a CMS save to safaris, places, styles or the journal, pages stop linking from the five-minute copies. */
const forgetLinkedContent = () => {
  invalidateCatalogue();
  invalidateJournalCards();
};

const proxy: RequestHandler = async ({ request, params, url, getClientAddress }) => {
  const base = new URL((env.API_BASE_URL || 'http://127.0.0.1:5000/api').replace(/\/+$/, '') + '/');
  const target = new URL(`${params.path || ''}${url.search}`, base);
  if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname)) {
    return new Response('Invalid API path.', { status: 400 });
  }
  const headers = new Headers();
  for (const name of ['accept', 'content-type', 'authorization']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Internal SSR fetches can have no socket address in the development server.
  try {
    const address = getClientAddress();
    if (address) headers.set('x-forwarded-for', address);
  } catch {
    // Keep the request usable without inventing or trusting a forwarded IP.
  }
  const init: RequestInit = { method: request.method, headers, redirect: 'manual', signal: AbortSignal.timeout(60000) };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();
  const contentWrite = changesLinkedContent(request.method, target.pathname.slice(base.pathname.length));
  try {
    const upstream = await fetch(target, init);
    const responseHeaders = new Headers({ 'cache-control': 'no-store' });
    for (const name of ['content-type', 'content-disposition', 'retry-after']) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    let body: BodyInit | null = upstream.body;
    if (contentWrite && upstream.status < 400) {
      // Empty the copies only once the whole answer is in: the API empties its
      // own cache when it has finished sending, and a page read before that
      // would put the pre-save safaris straight back. A save whose answer
      // breaks off still happened, so they are emptied either way.
      body = await upstream.arrayBuffer().finally(forgetLinkedContent);
    }
    return new Response(request.method === 'HEAD' || upstream.status === 204 ? null : body, {
      status: upstream.status, headers: responseHeaders
    });
  } catch {
    return Response.json({ success: false, message: 'The backend is unavailable. Please try again.' }, { status: 502 });
  }
};
export const fallback = proxy;
