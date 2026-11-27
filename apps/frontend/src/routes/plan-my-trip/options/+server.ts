import { json } from '@sveltejs/kit';
import { plannerData } from '$lib/server/planner-data';
import type { RequestHandler } from './$types';

/**
 * The popup planner's options (countries, trip types, seasons) and what the
 * link that opened it prefills. Same query as /plan-my-trip; read-only.
 */
export const GET: RequestHandler = async ({ fetch, url }) =>
	json(await plannerData(fetch, url), { headers: { 'cache-control': 'private, max-age=60' } });
