/**
 * The home page hero form: where, when, how many, and how to reach you.
 * Checked the same way in the browser and on the server (lib/server/hero-enquiry.ts).
 */
import { NOT_SURE } from './planner/options.js';
import { validEmail } from './planner/compose.js';
import { isUpcomingMonth } from './forms/travel-months.js';
import { checkOptionalPhone } from './forms/contact.js';

export const MAX_HERO_DESTINATIONS = 10;
export const MAX_TRAVELLERS = 20;

export type HeroEnquiryValues = {
	/** Country slugs, or just 'not_sure'. */
	destinations: string[];
	/** "2027-07" or 'not_sure'. */
	travel_month: string;
	adults: string;
	children: string;
	full_name: string;
	email: string;
	dial_code: string;
	phone: string;
};
export type HeroEnquiryField = 'destinations' | 'travel_month' | 'adults' | 'children' | 'full_name' | 'email' | 'phone';
export type HeroEnquiryErrors = Partial<Record<HeroEnquiryField, string>>;
export type HeroEnquiryResult = { formKind: 'hero'; success: boolean; message: string; values: HeroEnquiryValues | null; errors: HeroEnquiryErrors };

const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const whole = (value: string, min: number, max: number) => {
	const n = Number(value);
	return value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export function validateHeroEnquiry(values: HeroEnquiryValues, now = new Date()): HeroEnquiryErrors {
	const errors: HeroEnquiryErrors = {};
	const places = values.destinations;
	if (!places.length) errors.destinations = 'Choose at least one destination.';
	else if (places.length > MAX_HERO_DESTINATIONS || places.some((slug) => slug !== NOT_SURE && !SLUG.test(slug)) || (places.includes(NOT_SURE) && places.length > 1)) errors.destinations = 'Please choose destinations from the list.';
	if (!values.travel_month) errors.travel_month = 'Choose a month.';
	else if (values.travel_month !== NOT_SURE && !isUpcomingMonth(values.travel_month, 24, now)) errors.travel_month = 'Please choose a month from the list.';
	if (whole(values.adults, 1, MAX_TRAVELLERS) === null) errors.adults = `Adults must be between 1 and ${MAX_TRAVELLERS}.`;
	if (whole(values.children, 0, MAX_TRAVELLERS) === null) errors.children = `Children must be between 0 and ${MAX_TRAVELLERS}.`;
	const name = values.full_name.trim();
	if (name.length < 2 || name.length > 100) errors.full_name = 'Please enter your full name.';
	if (!validEmail(values.email.trim())) errors.email = 'Please enter a valid email address.';
	const phone = checkOptionalPhone(values.dial_code, values.phone);
	if (!phone.ok) errors.phone = phone.message;
	return errors;
}

/** "tanzania" as "Tanzania", "south-africa" as "South Africa". */
export const countryName = (slug: string) => slug.split('-').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');

/** "2 adults, 0 children", "1 adult, 1 child". */
export const travellersLabel = (adults: number, children: number) =>
	`${adults} ${adults === 1 ? 'adult' : 'adults'}, ${children} ${children === 1 ? 'child' : 'children'}`;
