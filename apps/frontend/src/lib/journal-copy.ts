/**
 * The travel journal's own wording, edited in the CMS under Settings → Travel
 * journal. Articles and topics are CMS records of their own (Blog); this is
 * the text around them. Until a setting is saved, the website and the
 * settings form both show the wording below.
 */
export const JOURNAL_COPY_DEFAULTS = {
	journal_title: 'Travel journal',
	journal_intro: 'Safari planning advice, park and wildlife guides, and travel tips for Tanzania, Kenya and Zanzibar, written by our team in Arusha.',
	journal_meta_description: 'Safari planning advice, park and wildlife guides, and travel tips for Tanzania, Kenya and Zanzibar from the Key2africa team in Arusha.',
	journal_cta_title: 'Ready to plan your safari?',
	journal_cta_text: 'Tell us your dates, who is travelling and what you hope to see. Our team in Arusha will shape a route around it and send you a free quote.'
} as const;

export type JournalCopy = { title: string; intro: string; metaDescription: string; ctaTitle: string; ctaText: string };

/** A setting as plain text: settings are stored as JSON, so a string can arrive still quoted. */
const text = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/^"(.*)"$/s, '$1').trim() : '');

/** The journal's wording from the public settings, each part falling back on its own. */
export function journalCopy(settings: Record<string, unknown> | null | undefined): JournalCopy {
	const get = (key: keyof typeof JOURNAL_COPY_DEFAULTS) => text(settings?.[key]) || JOURNAL_COPY_DEFAULTS[key];
	return {
		title: get('journal_title'),
		intro: get('journal_intro'),
		metaDescription: get('journal_meta_description'),
		ctaTitle: get('journal_cta_title'),
		ctaText: get('journal_cta_text')
	};
}
