import { fail, type RequestEvent } from '@sveltejs/kit';
import type { TourDetail } from '$lib/types/api';
import { apiGet, apiRequest, ApiError } from '$lib/server/api';
import { checkOptionalPhone } from '$lib/forms/contact';
import { enquiryMessage, validateEnquiry, type EnquiryResult, type EnquiryValues } from '$lib/enquiry-form';

export type { EnquiryValues };

/**
 * The "enquire" form action, shared by every page that shows the enquiry block
 * (tours, stays, destinations, contact, the safari guide). Returns
 * { success, message, values, errors } for the block to show.
 */
export async function enquire({ request, fetch, getClientAddress, params, url }: RequestEvent) {
	const data = await request.formData();
	const value = (key: string) => String(data.get(key) ?? '').trim();
	const values: EnquiryValues = {
		full_name: value('full_name'),
		email: value('email'),
		dial_code: value('dial_code'),
		phone: value('phone'),
		message: value('message'),
		travel_date: value('travel_date'),
		travel_month: value('travel_month'),
		travelers: value('travelers'),
		interest: value('interest'),
		optional_activity_ids: [...new Set(data.getAll('optional_activity_ids').map(String))]
	};
	const result = (success: boolean, message: string, errors = {}): EnquiryResult => ({ success, message, values: success ? null : values, errors });
	if (value('website')) return fail(400, result(false, 'Unable to send this enquiry.'));
	const errors = validateEnquiry(values);
	if (Object.keys(errors).length) return fail(400, result(false, errors.activities ?? 'Please check the highlighted fields.', errors));

	const phone = checkOptionalPhone(values.dial_code, values.phone);
	try {
		const tour = params.slug && url.pathname.startsWith('/tours/') ? await apiGet<TourDetail>(`tours/${encodeURIComponent(params.slug)}`, fetch) : null;
		// Contextual enquiries belong to bookings so they can seed tailored quotations.
		await apiRequest('bookings', fetch, {
			method: 'POST',
			headers: { 'X-Forwarded-For': getClientAddress() },
			body: JSON.stringify({
				tour_id: tour?.id ?? null,
				full_name: values.full_name,
				email: values.email,
				phone: phone.ok ? phone.phone : null,
				travel_date: values.travel_date || null,
				// The block no longer asks for a party size; the backend's default stands, marked unconfirmed below.
				...(values.travelers ? { number_of_adults: Number(values.travelers), number_of_children: 0 } : {}),
				message: enquiryMessage(values),
				source: tour ? 'tour_enquiry' : 'homepage_trip_planner',
				optional_activity_ids: values.optional_activity_ids,
				idempotency_key: value('idempotency_key') || undefined,
				lead_context: {
					v: 1,
					form_type: tour ? 'tour_enquiry' : 'homepage_trip_planner',
					page: { url: url.href, title: tour?.title ?? 'Plan my safari' },
					answers: { travel_interests: values.interest, travel_month: values.travel_month || undefined, party_size_unconfirmed: !values.travelers }
				}
			})
		});
		return result(true, 'Thank you, your enquiry is with our safari team. We’ll be in touch with a tailored proposal.');
	} catch (error) {
		if (error instanceof ApiError && [400, 404, 422].includes(error.status)) return fail(422, result(false, values.optional_activity_ids.length ? 'Please check your details and refresh the optional activities; an option may no longer be available.' : 'Please check your details and try again.'));
		// 428 is the backend asking for a captcha after several sends; this form has none, so it reads as "wait".
		const waiting = error instanceof ApiError && (error.status === 429 || error.status === 428);
		return fail(waiting ? 429 : 503, result(false, waiting ? 'Please wait a few minutes before sending another enquiry.' : 'We couldn’t send your enquiry right now. Your details are still here; please try again shortly.'));
	}
}
