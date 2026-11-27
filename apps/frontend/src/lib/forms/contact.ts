import { DIAL_CODES } from '../planner/options.js';
import { phoneDigits } from '../planner/compose.js';

export type PhoneCheck = { ok: true; phone: string | null } | { ok: false; message: string };

/**
 * An optional phone or WhatsApp number from the two-part field (phone-field.svelte):
 * blank is fine; a number needs 6 to 14 digits and one of the listed country
 * codes. Sent on as "+255 712345678", the shape the planner already uses.
 */
export function checkOptionalPhone(dialCode: string, phone: string): PhoneCheck {
	const digits = phoneDigits(String(phone ?? '').trim());
	if (!digits) return { ok: true, phone: null };
	if (!/^\d{6,14}$/.test(digits)) return { ok: false, message: 'Please enter a phone number of 6 to 14 digits.' };
	if (!DIAL_CODES.some((item) => item.code === dialCode)) return { ok: false, message: 'Please choose the country code for your phone number.' };
	return { ok: true, phone: `${dialCode} ${digits}` };
}
