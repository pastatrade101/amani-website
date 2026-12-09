import { fail, type RequestEvent } from '@sveltejs/kit';
import { apiRequest, ApiError } from '$lib/server/api';
import { checkContact, cleanNotes, parsePlan, planIdempotencyKey, planLead, planReference, recapRows } from '$lib/planner/compose';

// Dates a day behind UTC are still "today" somewhere the visitor may be.
const earliestDay = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

/**
 * The "plan" action on /plan-my-trip. Each plan becomes a lead (POST
 * /api/bookings, source plan_my_trip), as the enquiry form's do, so it reaches
 * /admin/bookings, the team's alert email and the Sites app.
 * Returns { success, reference (the lead's booking code), recap } or fail(…, { success, message, field? }).
 */
export async function planTrip({ request, fetch, getClientAddress, url }: RequestEvent) {
	const data = await request.formData();
	const value = (key: string) => String(data.get(key) ?? '').trim();
	if (value('company_website')) return fail(400, { success: false, message: 'Unable to send this request.' });
	const answers = parsePlan(String(data.get('plan') ?? ''), earliestDay());
	if (!answers) return fail(400, { success: false, message: 'Something went wrong with your answers. Please check them and try again.' });
	if (!answers.consent) return fail(400, { success: false, message: 'Please tick the box so we can contact you about your enquiry.', field: 'consent' });
	const contact = checkContact({ full_name: value('full_name'), email: value('email'), dial_code: value('dial_code'), phone: value('phone') }, answers.contact);
	if (!contact.ok) return fail(400, { success: false, message: contact.message, field: contact.field });
	// One key per page load: a repeat of the same request carries the same
	// reference and idempotency key, and the bookings API answers it with the lead it already made.
	const requestKey = planReference(value('request_key')) ? value('request_key') : crypto.randomUUID();
	const reference = planReference(requestKey)!;
	try {
		const lead = await apiRequest<{ booking_code?: string | null }>('bookings', fetch, {
			method: 'POST', headers: { 'X-Forwarded-For': getClientAddress() },
			body: JSON.stringify(planLead(answers, contact, {
				reference,
				idempotencyKey: planIdempotencyKey(requestKey)!,
				notes: cleanNotes(data.get('notes')),
				page: { url: `${url.origin}${url.pathname}`, title: 'Plan my safari' }
			}))
		});
		// The lead's own code is the one the traveller's email, WhatsApp and our team
		// use, so the screen shows it too; a repeat gets the stored lead, so the same code.
		return { success: true, reference: lead.booking_code || reference, recap: recapRows(answers) };
	} catch (error) {
		const status = error instanceof ApiError ? error.status : 0;
		// 428 is the backend asking for a captcha after several sends; the planner has none, so it reads as "wait".
		if (status === 429 || status === 428) return fail(429, { success: false, message: 'Please wait a few minutes before sending another request.' });
		if (status === 400 || status === 422) return fail(400, { success: false, message: 'Please check your details and try again.' });
		return fail(503, { success: false, message: 'We couldn’t send your plan right now. Your answers are still here; please try again shortly.' });
	}
}
