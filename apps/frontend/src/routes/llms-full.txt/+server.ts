import { llmsResponse } from '$lib/server/llms';
import type { RequestHandler } from './$types';

/** Every published safari and destination in plain text (lib/llms.ts). */
export const GET: RequestHandler = ({ fetch, url }) => llmsResponse(fetch, url.origin, true);
