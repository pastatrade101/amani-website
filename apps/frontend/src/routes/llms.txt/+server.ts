import { llmsResponse } from '$lib/server/llms';
import type { RequestHandler } from './$types';

/** A Markdown map of the site for AI assistants (lib/llms.ts), the same pages as the sitemap. */
export const GET: RequestHandler = ({ fetch, url }) => llmsResponse(fetch, url.origin, false);
