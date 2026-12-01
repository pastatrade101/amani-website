<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	/**
	 * The enquiry block at the end of a page: a photograph, the heading on the
	 * left, a white card on the right with name, email, phone, when, and a
	 * message. Posts to the page's shared "enquire" action (lib/server/enquiry.ts).
	 * On phones the photo drops away and the card sits on the cream ground.
	 */
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { ArrowRight, Check, ChevronDown } from '@lucide/svelte';
	import PhoneField from '$lib/components/forms/phone-field.svelte';
	import TravelWhen from '$lib/components/forms/travel-when.svelte';
	import { PHOTO } from '$lib/media-photos';
	import { textContent } from '$lib/home-content';
	import { activityCost } from '$lib/optional-activities';
	import { MESSAGE_MAX, validateEnquiry, type EnquiryErrors, type EnquiryField, type EnquiryValues } from '$lib/enquiry-form';
	import { createFormTracker } from '$lib/tracking/form-tracker';
	import { campaignTags, lastCta } from '$lib/tracking/attribution';
	import { newTransactionId } from '$lib/tracking/data-layer';
	import type { HomepageSection, TourActivityItem } from '$lib/types/api';

	// The result of the shared `enquire` action, from whichever page hosts the block.
	type EnquiryForm = { success?: boolean; message?: string; values?: Partial<EnquiryValues> | null; errors?: EnquiryErrors } | null | undefined;
	let {
		section,
		form,
		interest,
		optionalActivities = [],
		selectedIds = $bindable([]),
		heading,
		intro,
		buttonLabel = 'Send my enquiry',
		image
	}: { section: HomepageSection; form: EnquiryForm; interest: string; optionalActivities?: TourActivityItem[]; selectedIds?: string[]; heading?: string; intro?: string; buttonLabel?: string; image?: string } = $props();

	let title = $derived(heading || section.title || 'Plan your safari with us');
	let lede = $derived(intro ?? textContent(section.content));
	let photo = $derived(image || PHOTO.vehiclesAcacia);


	let name = $state('');
	let email = $state('');
	let dialCode = $state('');
	let phone = $state('');
	let travelDate = $state('');
	let travelMonth = $state('');
	let message = $state('');
	let errors = $state<EnquiryErrors>({});
	let sending = $state(false);
	let sentAgain = $state(false);
	let idempotencyKey = $state(newTransactionId());
	let extrasOpen = $state(false);

	let chosenActivities = $derived(optionalActivities.filter((item) => selectedIds.includes(item.activity.id)));

	const values = (): EnquiryValues => ({ full_name: name, email, dial_code: dialCode, phone, message, travel_date: travelDate, travel_month: travelMonth, travelers: '', interest: interest ?? '', optional_activity_ids: selectedIds });
	const clear = (field: EnquiryField) => errors[field] && (errors = { ...errors, [field]: undefined });

	const selectActivity = (id: string, checked: boolean) => (selectedIds = checked ? [...new Set([...selectedIds, id])] : selectedIds.filter((value) => value !== id));

	const FIELD_IDS: Partial<Record<EnquiryField, string>> = { full_name: 'enquiry-name', email: 'enquiry-email', phone: 'enquiry-phone', travel: 'enquiry-when', message: 'enquiry-message' };
	// The form's path, like the planner's: seen, first answer, what stopped it,
	// a failed send, where it was left, and the lead. Field keys only, never values.
	const tracker = createFormTracker({ form_name: 'enquiry_form', form_type: 'enquiry', lead_type: 'enquiry_form' });
	const STEP = 'details';
	let card = $state<HTMLElement>();
	const touch = () => tracker.started();

	onMount(() => {
		tracker.at(0, STEP);
		const stopLeave = tracker.watchLeave();
		// The block closes most pages, so "opened" means the card came into view, not the page loading.
		if (!card || !('IntersectionObserver' in window)) {
			tracker.opened();
			return stopLeave;
		}
		const seen = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				tracker.opened();
				seen.disconnect();
			},
			{ threshold: 0.35 }
		);
		seen.observe(card);
		return () => {
			seen.disconnect();
			stopLeave();
		};
	});

	function validate() {
		errors = validateEnquiry(values());
		const first = (Object.keys(FIELD_IDS) as EnquiryField[]).find((key) => errors[key]);
		if (first) {
			tracker.invalid(STEP, first);
			queueMicrotask(() => document.getElementById(FIELD_IDS[first]!)?.focus());
		}
		return !Object.values(errors).some(Boolean);
	}

	// The lead, once the server has it: generate_lead in Google with lead_source
	// enquiry_form. Only the form's name and campaign tags, never what was typed.
	const enquirySent = () => tracker.submitted({ lead_source: 'enquiry_form', transaction_id: newTransactionId() }, { cta_clicked: lastCta(), ...campaignTags() });
	// A refused or failed send, by kind (the action answers 400/422 for details, 429 when busy).
	const sendFailed = (status: number | undefined) => tracker.failed(status === 429 ? 'rate_limited' : status === 400 || status === 422 ? 'server_validation' : 'submit_failed');

	function reset() {
		tracker.again();
		sentAgain = true;
		name = '';
		email = '';
		phone = '';
		travelDate = '';
		travelMonth = '';
		message = '';
		errors = {};
	}

	// After a failed post the visitor's answers come back; after a sent one the activities clear.
	$effect(() => {
		if (form?.success) {
			selectedIds = [];
			return;
		}
		const saved = form?.values;
		if (!saved) return;
		name = saved.full_name ?? '';
		email = saved.email ?? '';
		dialCode = saved.dial_code ?? '';
		phone = saved.phone ?? '';
		travelDate = saved.travel_date ?? '';
		travelMonth = saved.travel_month ?? '';
		message = saved.message ?? '';
		if (saved.optional_activity_ids) selectedIds = saved.optional_activity_ids;
		errors = form?.errors ?? {};
	});
	// Activities picked elsewhere on the page show here, open.
	$effect(() => {
		if (selectedIds.length) extrasOpen = true;
	});
</script>

<section id="request-quote" class="enquiry">
	<img class="enquiry-photo" src={photo} {...ladder(photo, '100vw')} alt="" loading="lazy" decoding="async" width="1920" height="1080" />
	<div class="enquiry-shade" aria-hidden="true"></div>
	<div class="page-container enquiry-grid">
		<div class="enquiry-copy" data-motion="reveal">
			<h2>{title}</h2>
			{#if lede}<p>{lede}</p>{/if}
		</div>

		<div class="enquiry-card" data-motion="reveal" data-motion-delay="0.12" bind:this={card}>
			{#if form?.success && !sentAgain}
				<div role="status" class="done">
					<span class="done-mark"><Check strokeWidth={2.6} /></span>
					<p>{form.message}</p>
					<button type="button" onclick={reset}>Send another enquiry</button>
				</div>
			{:else}
				<form
					method="POST"
					action="?/enquire#request-quote"
					novalidate
					oninput={touch}
					onchange={touch}
					use:enhance={({ cancel }) => {
						if (!validate()) return cancel();
						sending = true;
						return async ({ result, update }) => {
							try {
								await update({ reset: false, invalidateAll: false });
								if (result.type === 'success' && result.data?.success === true) {
									enquirySent();
									idempotencyKey = newTransactionId();
									sentAgain = false;
									selectedIds = [];
								} else sendFailed(result.type === 'failure' ? result.status : undefined);
							} finally {
								sending = false;
							}
						};
					}}
				>
					{#if interest}<p class="about">Enquiring about <strong>{interest}</strong></p>{/if}
					{#if form?.message && !form.success}<p role="alert" class="alert">{form.message}</p>{/if}

					<!-- Side by side once the card is wide enough; one column on phones. -->
					<div class="pair">
						<div class="field">
							<label class="label" for="enquiry-name">Full name</label>
							<input id="enquiry-name" class="control" name="full_name" bind:value={name} maxlength={150} autocomplete="name" placeholder="Your name" aria-invalid={errors.full_name ? 'true' : undefined} aria-describedby={errors.full_name ? 'enquiry-name-error' : undefined} oninput={() => clear('full_name')} />
							{#if errors.full_name}<p id="enquiry-name-error" class="error">{errors.full_name}</p>{/if}
						</div>
						<div class="field">
							<label class="label" for="enquiry-email">Email</label>
							<input id="enquiry-email" class="control" name="email" type="email" bind:value={email} maxlength={254} autocomplete="email" placeholder="you@email.com" aria-invalid={errors.email ? 'true' : undefined} aria-describedby={errors.email ? 'enquiry-email-error' : undefined} oninput={() => clear('email')} />
							{#if errors.email}<p id="enquiry-email-error" class="error">{errors.email}</p>{/if}
						</div>
					</div>
					<div class="pair pair-wide">
						<div class="field">
							<label class="label" for="enquiry-phone">Phone / WhatsApp <span class="hint">(optional)</span></label>
							<PhoneField id="enquiry-phone" placeholder="Number" bind:dialCode bind:phone invalid={Boolean(errors.phone)} describedby={errors.phone ? 'enquiry-phone-error' : undefined} />
							{#if errors.phone}<p id="enquiry-phone-error" class="error">{errors.phone}</p>{/if}
						</div>
						<div class="field">
							<span class="label" id="enquiry-when-label">Travel date</span>
							<TravelWhen id="enquiry-when" placeholder="Date or month" bind:date={travelDate} bind:month={travelMonth} invalid={Boolean(errors.travel)} labelledby="enquiry-when-label" describedby={errors.travel ? 'enquiry-when-error' : undefined} dateName="travel_date" monthName="travel_month" onchange={() => (clear('travel'), touch())} />
							{#if errors.travel}<p id="enquiry-when-error" class="error">{errors.travel}</p>{/if}
						</div>
					</div>

					{#if optionalActivities.length}
						<details class="extras" bind:open={extrasOpen}>
							<summary>
								<span>Add optional activities{#if chosenActivities.length}<span class="hint"> · {chosenActivities.length} chosen</span>{/if}</span>
								<ChevronDown class="extras-chev" aria-hidden="true" />
							</summary>
							<p class="extras-note">We’ll confirm availability and prices in your proposal.</p>
							<div class="extras-list">
								{#each optionalActivities as item (item.activity.id)}
									<label class="extra">
										<input type="checkbox" checked={selectedIds.includes(item.activity.id)} onchange={(event) => selectActivity(item.activity.id, event.currentTarget.checked)} />
										<span class="extra-text"><span class="extra-name">{item.activity.name}</span><span class="extra-cost">{activityCost(item)}</span></span>
										<span class="box" aria-hidden="true"><Check strokeWidth={3} /></span>
									</label>
								{/each}
							</div>
						</details>
					{/if}
					{#each selectedIds as id (id)}<input type="hidden" name="optional_activity_ids" value={id} />{/each}

					<div class="field">
						<label class="label" for="enquiry-message">Your message</label>
						<textarea id="enquiry-message" class="control area" name="message" rows={2} maxlength={MESSAGE_MAX} bind:value={message} placeholder="Trip length, who’s travelling, budget, anything we should know." aria-invalid={errors.message ? 'true' : undefined} aria-describedby={errors.message ? 'enquiry-message-error' : undefined} oninput={() => clear('message')}></textarea>
						{#if errors.message}<p id="enquiry-message-error" class="error">{errors.message}</p>{/if}
					</div>

					<input type="hidden" name="interest" value={interest ?? ''} />
					<input type="hidden" name="idempotency_key" value={idempotencyKey} />
					<div class="hidden" aria-hidden="true"><label for="enquiry-website">Website</label><input id="enquiry-website" name="website" tabindex="-1" autocomplete="off" /></div>

					<button type="submit" class="submit" disabled={sending}>{sending ? 'Sending…' : buttonLabel}<ArrowRight aria-hidden="true" /></button>
					<p class="note">Free, no-obligation safari proposal.</p>
				</form>
			{/if}
		</div>
	</div>
</section>

<style>
	.enquiry { position: relative; isolation: isolate; overflow: hidden; padding-block: clamp(56px, 7vw, 88px); background: var(--navy); scroll-margin-top: 72px; }
	.enquiry-photo, .enquiry-shade { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-fit: cover; object-position: center 60%; }
	.enquiry-shade { z-index: -1; background: linear-gradient(90deg, rgb(20 18 15 / .76) 0%, rgb(20 18 15 / .55) 40%, rgb(20 18 15 / .3) 100%); }
	.enquiry-grid { display: grid; grid-template-columns: minmax(0, 1fr) 540px; align-items: center; gap: clamp(40px, 6vw, 88px); }
	.enquiry-copy { max-width: 520px; color: white; }
	.enquiry-copy h2 { font-family: var(--font-display); font-size: var(--text-h2); font-weight: 600; line-height: 1.08; letter-spacing: -.025em; text-wrap: balance; }
	.enquiry-copy p { max-width: 44ch; margin-top: 16px; font-size: var(--text-lead); line-height: 1.65; color: rgb(255 255 255 / .88); }

	/* The card sizes its own fields: two per row once it is wide enough (container query below). */
	.enquiry-card { --when-height: 44px; container-type: inline-size; padding: 24px; border-radius: var(--radius-surface); background: white; color: var(--navy); box-shadow: 0 30px 70px -30px rgb(0 0 0 / .55); }
	form { display: grid; gap: 12px; }
	.pair { display: grid; gap: 12px; }
	/* Name and email pair first; the phone (code + number) needs a little more room to pair with the date. */
	@container (min-width: 430px) { .pair:not(.pair-wide) { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; } }
	@container (min-width: 480px) { .pair-wide { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; } }
	.about { font-size: var(--text-sm); line-height: 1.45; color: var(--muted-foreground); text-wrap: pretty; }
	.about strong { color: var(--navy); font-weight: 600; }
	.alert { padding: 10px 12px; border: 1px solid color-mix(in oklch, var(--destructive) 40%, transparent); border-radius: var(--radius-control); background: color-mix(in oklch, var(--destructive) 6%, white); font-size: var(--text-sm); color: var(--destructive); }
	.field { display: grid; gap: 5px; min-width: 0; }
	.label { overflow: hidden; font-size: var(--text-sm); font-weight: 600; line-height: 1.35; color: var(--navy); text-overflow: ellipsis; white-space: nowrap; }
	.hint { font-weight: 400; color: var(--muted-foreground); }
	.error { font-size: var(--text-xs); font-weight: 500; line-height: 1.4; color: var(--destructive); }

	.control, :global(.enquiry-card .control) { display: flex; align-items: center; width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.3 var(--font-sans); transition: border-color 160ms ease, box-shadow 160ms ease; }
	.enquiry-card :global(.phone-field input), .enquiry-card :global(.phone-field .dial) { height: 44px; min-height: 44px; }
	.control::placeholder { color: var(--muted-foreground); font-weight: 400; }
	/* Two lines to start, growing with what is typed. */
	.control.area { height: auto; min-height: 72px; max-height: 240px; padding: 10px 12px; line-height: 1.5; resize: vertical; field-sizing: content; }
	.control:focus, :global(.enquiry-card .control:focus-visible) { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	.control[aria-invalid='true'], :global(.enquiry-card .control.invalid) { border-color: var(--destructive); }


	/* Optional activities fold away until wanted. */
	.extras { border: 1px solid var(--border); border-radius: var(--radius-control); background: color-mix(in oklch, var(--secondary) 45%, white); }
	.extras summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; padding: 0 12px; list-style: none; font-size: var(--text-sm); font-weight: 600; cursor: pointer; }
	.extras summary::-webkit-details-marker { display: none; }
	:global(.enquiry-card .extras-chev) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: rotate 180ms ease; }
	.extras[open] summary :global(.extras-chev) { rotate: 180deg; }
	.extras-note { padding: 0 12px; font-size: var(--text-xs); color: var(--muted-foreground); }
	.extras-list { display: grid; gap: 2px; max-height: 232px; margin-top: 6px; padding: 0 6px 6px; overflow-y: auto; }
	.extra { position: relative; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 6px 8px; border-radius: 6px; background: white; cursor: pointer; }
	.extra input { position: absolute; opacity: 0; pointer-events: none; }
	.extra-text { display: grid; flex: 1; min-width: 0; gap: 1px; }
	.extra-name { font-size: var(--text-sm); font-weight: 600; line-height: 1.3; }
	.extra-cost { font-size: var(--text-xs); color: var(--muted-foreground); }
	.box { display: grid; flex: none; place-items: center; width: 18px; height: 18px; border: 1px solid color-mix(in oklch, var(--navy) 30%, transparent); border-radius: 4px; background: white; color: transparent; }
	.box :global(svg) { width: 12px; height: 12px; }
	.extra:has(input:checked) { background: color-mix(in oklch, var(--sun) 14%, white); }
	.extra:has(input:checked) .box { border-color: var(--navy); background: var(--navy); color: white; }
	.extra:has(input:focus-visible), .extras summary:focus-visible { outline: 2px solid var(--sun); outline-offset: -2px; }

	.submit { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 48px; margin-top: 2px; padding: 0 20px; border: 0; border-radius: var(--radius-control); background: var(--sun); color: var(--navy); font: 700 var(--text-base)/1 var(--font-sans); cursor: pointer; transition: background-color 160ms ease, scale 120ms ease; }
	.submit :global(svg) { width: 18px; height: 18px; transition: translate 180ms ease; }
	.submit:active:not(:disabled) { scale: .985; }
	.submit:disabled { opacity: .7; cursor: progress; }
	.submit:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
	@media (hover: hover) and (pointer: fine) { .submit:hover { background: color-mix(in oklab, var(--sun) 90%, black); } .submit:hover :global(svg) { translate: 3px 0; } }
	.note { margin-top: -4px; text-align: center; font-size: var(--text-xs); color: var(--muted-foreground); }

	.done { display: grid; justify-items: center; gap: 10px; padding: 28px 16px; border-radius: var(--radius-control); background: color-mix(in oklch, var(--sun) 12%, white); text-align: center; font-size: var(--text-sm); line-height: 1.6; }
	.done-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--sun); color: var(--navy); }
	.done-mark :global(svg) { width: 20px; height: 20px; }
	.done button { min-height: 44px; padding: 0 16px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }

	@media (prefers-reduced-motion: reduce) { .submit :global(svg), :global(.enquiry-card .extras-chev) { transition: none; } }
	@media (max-width: 1023px) { .enquiry-grid { grid-template-columns: minmax(0, 1fr) 480px; gap: 40px; } }
	/* Tablets and phones: the heading above, the card below; on phones no photo, the cream ground. */
	@media (max-width: 860px) {
		.enquiry-grid { grid-template-columns: 1fr; gap: 24px; }
		.enquiry-copy { max-width: 600px; }
		.enquiry-card { width: 100%; max-width: 560px; }
	}
	@media (max-width: 639px) {
		.enquiry { padding-block: 40px 32px; background: var(--secondary); }
		.enquiry-photo, .enquiry-shade { display: none; }
		.enquiry-copy { color: var(--navy); }
		.enquiry-copy p { margin-top: 10px; font-size: var(--text-base); color: var(--muted-foreground); }
		.enquiry-card { padding: 20px 16px; border: 1px solid var(--border); box-shadow: 0 18px 40px -30px rgb(45 41 36 / .3); }
		form, .pair { gap: 10px; }
		.field { gap: 4px; }
		.control, :global(.enquiry-card .control), .enquiry-card :global(.phone-field input), .enquiry-card :global(.phone-field .dial) { height: 44px; min-height: 44px; font-size: 16px; }
		.control.area { height: auto; min-height: 76px; }
	}
</style>
