import { apiGet } from '$lib/server/api';
import { safeUrl } from '$lib/home-content';
import { TRIPADVISOR_URL, WHATSAPP_URL } from '$lib/homepage-refresh';
import { reviewCount, reviewRating, type ReviewSummary } from '$lib/review-summary';

/**
 * How to reach the company, from Settings → Contact and Social in the CMS.
 * Only what the CMS holds is shown; the one WhatsApp line the whole site uses
 * and the Arusha base stand in until the CMS has its own values.
 */
export type ContactDetails = {
	whatsappUrl: string;
	whatsappNumber: string;
	email: string;
	phone: string;
	phoneHref: string;
	address: string;
	/** The office's town, from Settings → Contact (Arusha until set). */
	city: string;
	mapsUrl: string;
	hours: string;
	responseTime: string;
	tripadvisorUrl: string;
	social: { label: string; href: string }[];
	reviews: ReviewSummary;
};


const SOCIAL: [key: string, label: string][] = [
	['instagram_url', 'Instagram'],
	['facebook_url', 'Facebook'],
	['youtube_url', 'YouTube'],
	['tiktok_url', 'TikTok'],
	['linkedin_url', 'LinkedIn']
];

/** A setting as plain text: settings are stored as JSON, so a string can arrive still quoted. */
function text(value: unknown): string {
	if (typeof value === 'number') return String(value);
	if (typeof value !== 'string') return '';
	return value.trim().replace(/^"(.*)"$/s, '$1').trim();
}

/** "+255 743 900 014" from any spelling of a Tanzanian number; other numbers keep their own grouping. */
export function formatPhone(raw: string): string {
	const digits = raw.replace(/\D/g, '');
	if (/^255\d{9}$/.test(digits)) return `+${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
	return raw.trim().startsWith('+') || digits.length > 10 ? `+${digits}` : raw.trim();
}

const isEmail = (value: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) && value.length <= 254;
const external = (value: string) => {
	const url = safeUrl(value, '');
	return url.startsWith('http') ? url : '';
};

export async function loadContactDetails(fetch: typeof globalThis.fetch): Promise<ContactDetails> {
	const settings = await apiGet<Record<string, unknown>>('public/settings', fetch).catch(() => ({}) as Record<string, unknown>);
	const get = (key: string) => text(settings[key]);

	const whatsappDigits = get('whatsapp_number').replace(/\D/g, '');
	const whatsappUrl = whatsappDigits.length >= 9 ? `https://wa.me/${whatsappDigits}` : WHATSAPP_URL;
	const email = get('contact_email');
	const phone = get('contact_phone');
	const phoneDigits = phone.replace(/\D/g, '');
	const city = get('city') || 'Arusha';
	const country = get('country') || 'Tanzania';
	const office = get('office_address');

	return {
		whatsappUrl,
		whatsappNumber: formatPhone(whatsappUrl.replace(/\D/g, '')),
		email: isEmail(email) ? email : '',
		phone: phoneDigits.length >= 6 ? formatPhone(phone) : '',
		phoneHref: phoneDigits.length >= 6 ? `tel:+${phoneDigits}` : '',
		city,
		address: [office, city, country].filter(Boolean).filter((part, i, all) => all.indexOf(part) === i).join(', '),
		mapsUrl: external(get('google_maps_url')),
		hours: get('business_hours'),
		responseTime: get('default_response_time_message'),
		tripadvisorUrl: external(get('tripadvisor_url')) || TRIPADVISOR_URL,
		social: SOCIAL.map(([key, label]) => ({ label, href: external(get(key)) })).filter((link) => link.href),
		reviews: {
			rating: reviewRating(get('review_rating')),
			count: reviewCount(get('review_count')),
			links: [
				{ label: 'Tripadvisor', href: external(get('tripadvisor_url')) || TRIPADVISOR_URL },
				{ label: 'Google Reviews', href: external(get('google_reviews_url')) },
				{ label: 'SafariBookings', href: external(get('safaribookings_url')) }
			].filter((link) => link.href)
		}
	};
}
