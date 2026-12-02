/**
 * The rating and review count across the review sites, as entered in
 * Settings → Social (empty when not entered), and the links to those sites.
 */
export type ReviewSummary = { rating: string; count: string; links: { label: string; href: string }[] };

/** "5.0" from "5", "4.85" or "4,9"; empty unless it is a rating out of 5. */
export function reviewRating(raw: string): string {
	const value = Number(raw.replace(',', '.'));
	return raw && Number.isFinite(value) && value > 0 && value <= 5 ? value.toFixed(1) : '';
}

/** "100+" or "1,240"; empty unless it is a count. */
export function reviewCount(raw: string): string {
	const value = raw.replace(/\s/g, '');
	return /^\d{1,3}(,?\d{3})*\+?$/.test(value) && /[1-9]/.test(value) ? value : '';
}
