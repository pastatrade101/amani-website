import type { RequestHandler } from './$types';

/**
 * /safaris has no page of its own: the collections live under it
 * (/safaris/great-migration-safaris, /safaris/7-days) and the full list is
 * /tours. A permanent redirect that keeps any query string.
 */
const toTours: RequestHandler = ({ url }) => new Response(null, { status: 308, headers: { location: `/tours${url.search}` } });

export const GET = toTours;
export const HEAD = toTours;
