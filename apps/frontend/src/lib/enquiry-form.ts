/**
 * The enquiry block (components/home/enquiry.svelte) and its shared "enquire"
 * action (lib/server/enquiry.ts): the same checks in the browser and on the
 * server, and the lines the team reads in the booking.
 */
import { NOT_SURE } from './planner/options.js';
import { validEmail } from './planner/compose.js';
import { isUpcomingMonth, monthLabel } from './forms/travel-months.js';
import { checkOptionalPhone } from './forms/contact.js';

export type EnquiryValues = {
	full_name: string;
	email: string;
	dial_code: string;
	phone: string;
	message: string;
	/** An exact start date, "2027-07-14", or ''. */
	travel_date: string;
	/** A month, "2027-07", 'not_sure', or ''. Never sent together with a date. */
	travel_month: string;
	/** Older links and forms may still send a party size; the block itself no longer asks. */
	travelers: string;
	interest: string;
	optional_activity_ids: string[];
};
export type EnquiryField = 'full_name' | 'email' | 'phone' | 'travel' | 'message' | 'travelers' | 'interest' | 'activities';
export type EnquiryErrors = Partial<Record<EnquiryField, string>>;
export type EnquiryResult = { success: boolean; message: string; values: EnquiryValues | null; errors?: EnquiryErrors };

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** A real calendar day from yesterday on (a day's slack for time zones). */
export function isTravelDate(value: string, now = new Date()) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	if (!Number.isFinite(date.getTime()) || isoDay(date) !== value) return false;
	return value >= isoDay(new Date(now.getTime() - 86_400_000));
}

export function validateEnquiry(values: EnquiryValues, now = new Date()): EnquiryErrors {
	const errors: EnquiryErrors = {};
	const name = values.full_name.trim();
	if (name.length < 2 || name.length > 150) errors.full_name = 'Please enter your full name.';
	if (!validEmail(values.email.trim()) || values.email.trim().length > 254) errors.email = 'Please enter a valid email address.';
	const phone = checkOptionalPhone(values.dial_code, values.phone);
	if (!phone.ok) errors.phone = phone.message;
	if (values.travel_date && values.travel_month) errors.travel = 'Choose either a date or a month.';
	else if (values.travel_date && !isTravelDate(values.travel_date, now)) errors.travel = 'Please choose a date from today on.';
	else if (values.travel_month && values.travel_month !== NOT_SURE && !isUpcomingMonth(values.travel_month, 24, now)) errors.travel = 'Please choose a month from the list.';
	const message = values.message.trim();
	if (message.length < MESSAGE_MIN) errors.message = 'Tell us a little about your trip (at least 10 characters).';
	else if (message.length > MESSAGE_MAX) errors.message = 'Please keep your message under 5,000 characters.';
	if (values.travelers && !/^([1-9]|1[0-9]|20)$/.test(values.travelers)) errors.travelers = 'Please choose between 1 and 20 travelers.';
	if (values.interest.length > 200) errors.interest = 'Please shorten what you would like to explore.';
	if (values.optional_activity_ids.length > 50 || values.optional_activity_ids.some((id) => !UUID.test(id))) errors.activities = 'Please select valid optional activities.';
	return errors;
}

/** "Travel date: 14 July 2027", "Travel month: July 2027", or "Travel dates: not decided yet". */
export function travelLine(values: Pick<EnquiryValues, 'travel_date' | 'travel_month'>): string {
	if (values.travel_date) {
		const date = new Date(`${values.travel_date}T00:00:00Z`);
		return `Travel date: ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
	}
	const month = monthLabel(values.travel_month);
	return month ? `Travel month: ${month}` : 'Travel dates: not decided yet';
}

/** The visitor's message, then what they chose, for the booking's message. */
export function enquiryMessage(values: EnquiryValues): string {
	const lines = [travelLine(values), values.travelers && `Travelers: ${values.travelers}`, values.interest && `Interest: ${values.interest}`].filter(Boolean);
	return `${values.message.trim()}\n\n${lines.join('\n')}`;
}
