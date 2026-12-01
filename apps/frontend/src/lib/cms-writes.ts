/**
 * Which CMS saves change the data the site keeps for its links: the published
 * safaris behind the header, footer, related safaris and collection counts
 * (server/catalogue) and the journal cards behind "from the journal"
 * (server/journal). Both are kept for five minutes. The CMS saves through this
 * app's /api proxy, which empties both after a successful save matched here,
 * so a safari that was just unpublished or renamed stops being linked on the
 * next page instead of up to five minutes later.
 *
 * This is a list of what does change them, not of what doesn't: visitors write
 * on ordinary page views (enquiries, contact, analytics, the AI advisor, error
 * reports, the trip portal) and must never empty the caches, or every visit
 * would read the whole catalogue again. Every route listed needs a staff
 * sign-in, so a visitor's write to one fails before anything is emptied.
 * Changes made elsewhere (SQL in the database editor) still show within the
 * five minutes.
 */
const LINKED_CONTENT_ROUTES = new Set([
	// Create, edit, publish, delete and bulk delete. The editor's places and
	// its day-by-day content are saved through /tours as well.
	'tours',
	// Itinerary days and their CSV import: the list carries each safari's day count.
	'itineraries',
	'itinerary-import',
	// Seasons and price options: the cards' "from" price and comfort levels.
	'pricing-options',
	// The tours filter reads what a safari includes (private vehicle, flights).
	'tour-inclusions',
	// Carried inside every listed safari: its style, places, start and end, specialist.
	'categories',
	'destinations',
	'trip-points',
	'specialists',
	// The journal's articles and topics.
	'blog',
	'blog-categories',
	// The CMS's CSV bootstrap (styles, places, articles, prices) and its content reset.
	'import'
]);

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * True when a write to this API path can change the cached safaris or journal
 * cards. `path` is the part after /api/ ("tours/<id>/content"); the backend
 * routes ignore case, so this does too.
 */
export function changesLinkedContent(method: string, path: string): boolean {
	if (!WRITE_METHODS.has(method.toUpperCase())) return false;
	const route = path.replace(/^\/+/, '').split(/[/?#]/, 1)[0].toLowerCase();
	return LINKED_CONTENT_ROUTES.has(route);
}
