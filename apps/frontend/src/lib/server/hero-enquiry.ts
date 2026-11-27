import { fail, type RequestEvent } from '@sveltejs/kit';
import { NOT_SURE } from '../planner/options.js';
import { monthLabel } from '../forms/travel-months.js';
import { checkOptionalPhone } from '../forms/contact.js';
import { countryName, travellersLabel, validateHeroEnquiry, type HeroEnquiryResult, type HeroEnquiryValues } from '../hero-enquiry.js';

/**
 * The home page hero form, sent to the bookings API like the other enquiry
 * forms. A month is not a date, so no travel_date is sent: the month is in the
 * message and in lead_context.answers.
 */
export function createHeroEnquiry(send: (payload: Record<string, unknown>, event: RequestEvent) => Promise<unknown>) {
	return async (event: RequestEvent) => {
		const data = await event.request.formData();
		const get = (key: string) => String(data.get(key) ?? '').trim();
		const values: HeroEnquiryValues = {
			destinations: [...new Set(data.getAll('destination').map((value) => String(value).trim()).filter(Boolean))].slice(0, 20),
			travel_month: get('travel_month'),
			adults: get('adults'),
			children: get('children'),
			full_name: get('full_name'),
			email: get('email'),
			dial_code: get('dial_code'),
			phone: get('phone')
		};
		const errors = validateHeroEnquiry(values);
		const response = (success: boolean, message: string): HeroEnquiryResult => ({ formKind: 'hero', success, message, values: success ? null : values, errors: success ? {} : errors });
		if (get('website')) return fail(400, response(false, 'Unable to send this enquiry.'));
		if (Object.keys(errors).length) return fail(400, response(false, 'Please check the highlighted fields.'));

		const adults = Number(values.adults);
		const children = Number(values.children);
		const phone = checkOptionalPhone(values.dial_code, values.phone);
		const places = values.destinations.includes(NOT_SURE) ? 'Destination not decided yet' : values.destinations.map(countryName).join(', ');
		const month = values.travel_month === NOT_SURE ? 'Travel month not decided yet' : monthLabel(values.travel_month);
		const message = `Safari ideas request: ${places} · ${month} · ${travellersLabel(adults, children)}`;
		try {
			await send(
				{
					full_name: values.full_name,
					email: values.email,
					...(phone.ok && phone.phone ? { phone: phone.phone } : {}),
					number_of_adults: adults,
					number_of_children: children,
					message,
					source: 'homepage_trip_planner',
					idempotency_key: get('idempotency_key') || undefined,
					hp_company: '',
					lead_context: {
						v: 1,
						form_type: 'homepage_trip_planner',
						form_variant: 'hero',
						page: { url: event.url.href, title: 'Plan your safari' },
						answers: { destinations: values.destinations, travel_month: values.travel_month, adults, children }
					}
				},
				event
			);
			return response(true, 'Thank you, your request is with our safari team. We’ll be in touch with ideas for your trip.');
		} catch (reason) {
			const status = reason && typeof reason === 'object' && 'status' in reason ? Number(reason.status) : 503;
			const waiting = [428, 429].includes(status);
			return fail(waiting ? 429 : 503, response(false, waiting ? 'Please wait a few minutes before sending another enquiry.' : 'We couldn’t send your request. Your details are still here; please try again.'));
		}
	};
}
