<script lang="ts">
	/**
	 * The enquiry block at the end of a page: a photograph, the heading on the
	 * left, a white card on the right with name, email, phone, when, and a
	 * message. Posts to the page's shared "enquire" action (lib/server/enquiry.ts).
	 * On phones the photo drops away and the card sits on the cream ground.
	 */
	import { enhance } from '$app/forms';
	import { ArrowRight, CalendarDays, Check, ChevronDown } from '@lucide/svelte';
	import { today, parseDate, DateFormatter, type DateValue } from '@internationalized/date';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import PhoneField from '$lib/components/forms/phone-field.svelte';
	import { PHOTO } from '$lib/media-photos';
	import { textContent } from '$lib/home-content';
	import { activityCost } from '$lib/optional-activities';
	import { MONTH_NAMES, NOT_SURE, NOT_SURE_LABEL } from '$lib/planner/options';
	import { monthLabel, upcomingMonths } from '$lib/forms/travel-months';
	import { MESSAGE_MAX, validateEnquiry, type EnquiryErrors, type EnquiryField, type EnquiryValues } from '$lib/enquiry-form';
	import { trackEvent } from '$lib/admin/analytics';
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

	const ZONE = 'Africa/Dar_es_Salaam';
	const dateFormat = new DateFormatter('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: ZONE });
	// The months as a small calendar of their own, a row of years each.
	// (Grouped by hand: Object.groupBy is missing on older iPhones.)
	const monthsByYear = upcomingMonths(18).reduce<{ year: string; items: { value: string; short: string; label: string }[] }[]>((groups, item) => {
		const year = item.value.slice(0, 4);
		const month = { value: item.value, short: MONTH_NAMES[Number(item.value.slice(5)) - 1].slice(0, 3), label: item.label };
		if (groups.at(-1)?.year === year) groups.at(-1)!.items.push(month);
		else groups.push({ year, items: [month] });
		return groups;
	}, []);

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
	let whenOpen = $state(false);
	let whenTab = $state<'date' | 'month'>('date');
	let extrasOpen = $state(false);

	let dateValue = $derived.by((): DateValue | undefined => { try { return travelDate ? parseDate(travelDate) : undefined; } catch { return undefined; } });
	let whenLabel = $derived(dateValue ? dateFormat.format(dateValue.toDate(ZONE)) : travelMonth === NOT_SURE ? NOT_SURE_LABEL : monthLabel(travelMonth));
	let chosenActivities = $derived(optionalActivities.filter((item) => selectedIds.includes(item.activity.id)));

	const values = (): EnquiryValues => ({ full_name: name, email, dial_code: dialCode, phone, message, travel_date: travelDate, travel_month: travelMonth, travelers: '', interest: interest ?? '', optional_activity_ids: selectedIds });
	const clear = (field: EnquiryField) => errors[field] && (errors = { ...errors, [field]: undefined });

	function setWhen(date: string, month: string) {
		travelDate = date;
		travelMonth = month;
		whenOpen = false;
		clear('travel');
	}
	const selectActivity = (id: string, checked: boolean) => (selectedIds = checked ? [...new Set([...selectedIds, id])] : selectedIds.filter((value) => value !== id));

	const FIELD_IDS: Partial<Record<EnquiryField, string>> = { full_name: 'enquiry-name', email: 'enquiry-email', phone: 'enquiry-phone', travel: 'enquiry-when', message: 'enquiry-message' };
	function validate() {
		errors = validateEnquiry(values());
		const first = (Object.keys(FIELD_IDS) as EnquiryField[]).find((key) => errors[key]);
		if (first) queueMicrotask(() => document.getElementById(FIELD_IDS[first]!)?.focus());
		return !Object.values(errors).some(Boolean);
	}

	// The lead, once the server has it: generate_lead in Google with lead_source
	// enquiry_form. Only the form's name and campaign tags, never what was typed.
	const enquirySent = () => trackEvent('form_submitted', { form_name: 'enquiry_form', form_type: 'enquiry', lead_type: 'enquiry_form', lead_source: 'enquiry_form', transaction_id: newTransactionId() }, { cta_clicked: lastCta(), ...campaignTags() });

	function reset() {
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
	<img class="enquiry-photo" src={photo} alt="" loading="lazy" decoding="async" width="1920" height="1080" />
	<div class="enquiry-shade" aria-hidden="true"></div>
	<div class="page-container enquiry-grid">
		<div class="enquiry-copy" data-motion="reveal">
			<h2>{title}</h2>
			{#if lede}<p>{lede}</p>{/if}
		</div>

		<div class="enquiry-card" data-motion="reveal" data-motion-delay="0.12">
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
								}
							} finally {
								sending = false;
							}
						};
					}}
				>
					{#if interest}<p class="about">Enquiring about <strong>{interest}</strong></p>{/if}
					{#if form?.message && !form.success}<p role="alert" class="alert">{form.message}</p>{/if}

					<div class="field">
						<label class="label" for="enquiry-name">Full name</label>
						<input id="enquiry-name" class="control" name="full_name" bind:value={name} maxlength={150} autocomplete="name" placeholder="Your full name" aria-invalid={errors.full_name ? 'true' : undefined} aria-describedby={errors.full_name ? 'enquiry-name-error' : undefined} oninput={() => clear('full_name')} />
						{#if errors.full_name}<p id="enquiry-name-error" class="error">{errors.full_name}</p>{/if}
					</div>
					<div class="field">
						<label class="label" for="enquiry-email">Email</label>
						<input id="enquiry-email" class="control" name="email" type="email" bind:value={email} maxlength={254} autocomplete="email" placeholder="you@email.com" aria-invalid={errors.email ? 'true' : undefined} aria-describedby={errors.email ? 'enquiry-email-error' : undefined} oninput={() => clear('email')} />
						{#if errors.email}<p id="enquiry-email-error" class="error">{errors.email}</p>{/if}
					</div>
					<div class="field">
						<label class="label" for="enquiry-phone">Phone / WhatsApp <span class="hint">(optional)</span></label>
						<PhoneField id="enquiry-phone" bind:dialCode bind:phone invalid={Boolean(errors.phone)} describedby={errors.phone ? 'enquiry-phone-error' : undefined} />
						{#if errors.phone}<p id="enquiry-phone-error" class="error">{errors.phone}</p>{/if}
					</div>

					<div class="field">
						<span class="label" id="enquiry-when-label">Travel date</span>
						<Popover.Root bind:open={whenOpen}>
							<Popover.Trigger id="enquiry-when" class={['control', 'when', errors.travel && 'invalid']} aria-labelledby="enquiry-when-label enquiry-when-value" aria-describedby={errors.travel ? 'enquiry-when-error' : undefined}>
								<CalendarDays class="when-icon" aria-hidden="true" />
								<span id="enquiry-when-value" class={['when-value', !whenLabel && 'empty']}>{whenLabel || 'Select date or month'}</span>
								<ChevronDown class="when-chev" aria-hidden="true" />
							</Popover.Trigger>
							<Popover.Content class="z-[70] w-auto gap-0 rounded-[var(--radius-surface)] p-0" align="start">
								<div class="when-pop">
									<div class="when-tabs" role="tablist" aria-label="Travel date">
										<button type="button" role="tab" aria-selected={whenTab === 'date'} class:on={whenTab === 'date'} onclick={() => (whenTab = 'date')}>Exact date</button>
										<button type="button" role="tab" aria-selected={whenTab === 'month'} class:on={whenTab === 'month'} onclick={() => (whenTab = 'month')}>Month</button>
									</div>
									{#if whenTab === 'date'}
										<Calendar type="single" value={dateValue} onValueChange={(value) => value && setWhen(value.toString(), '')} minValue={today(ZONE)} captionLayout="dropdown" />
									{:else}
										<div class="months">
											{#each monthsByYear as group (group.year)}
												<p class="year">{group.year}</p>
												<div class="month-grid">
													{#each group.items as item (item.value)}<button type="button" class:on={travelMonth === item.value} aria-label={item.label} aria-pressed={travelMonth === item.value} onclick={() => setWhen('', item.value)}>{item.short}</button>{/each}
												</div>
											{/each}
										</div>
									{/if}
									<div class="when-foot">
										<button type="button" class:on={travelMonth === NOT_SURE} onclick={() => setWhen('', NOT_SURE)}>{NOT_SURE_LABEL}</button>
										{#if travelDate || travelMonth}<button type="button" onclick={() => setWhen('', '')}>Clear</button>{/if}
									</div>
								</div>
							</Popover.Content>
						</Popover.Root>
						<input type="hidden" name="travel_date" value={travelDate} />
						<input type="hidden" name="travel_month" value={travelMonth} />
						{#if errors.travel}<p id="enquiry-when-error" class="error">{errors.travel}</p>{/if}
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
						<textarea id="enquiry-message" class="control area" name="message" rows={4} maxlength={MESSAGE_MAX} bind:value={message} placeholder="Your interests, trip length, budget, or anything we should know." aria-invalid={errors.message ? 'true' : undefined} aria-describedby={errors.message ? 'enquiry-message-error' : undefined} oninput={() => clear('message')}></textarea>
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
	.enquiry-grid { display: grid; grid-template-columns: minmax(0, 1fr) 460px; align-items: center; gap: clamp(40px, 6vw, 88px); }
	.enquiry-copy { max-width: 520px; color: white; }
	.enquiry-copy h2 { font-family: var(--font-display); font-size: var(--text-h2); font-weight: 600; line-height: 1.08; letter-spacing: -.025em; text-wrap: balance; }
	.enquiry-copy p { max-width: 44ch; margin-top: 16px; font-size: var(--text-lead); line-height: 1.65; color: rgb(255 255 255 / .88); }

	.enquiry-card { padding: 24px; border-radius: var(--radius-surface); background: white; color: var(--navy); box-shadow: 0 30px 70px -30px rgb(0 0 0 / .55); }
	form { display: grid; gap: 12px; }
	.about { padding-bottom: 12px; border-bottom: 1px solid var(--border); font-size: var(--text-sm); line-height: 1.5; color: var(--muted-foreground); }
	.about strong { color: var(--navy); font-weight: 600; }
	.alert { padding: 10px 12px; border: 1px solid color-mix(in oklch, var(--destructive) 40%, transparent); border-radius: var(--radius-control); background: color-mix(in oklch, var(--destructive) 6%, white); font-size: var(--text-sm); color: var(--destructive); }
	.field { display: grid; gap: 6px; min-width: 0; }
	.label { font-size: var(--text-sm); font-weight: 600; color: var(--navy); }
	.hint { font-weight: 400; color: var(--muted-foreground); }
	.error { font-size: var(--text-xs); font-weight: 500; color: var(--destructive); }

	.control, :global(.enquiry-card .control) { display: flex; align-items: center; width: 100%; height: 46px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.3 var(--font-sans); transition: border-color 160ms ease, box-shadow 160ms ease; }
	.control::placeholder { color: var(--muted-foreground); font-weight: 400; }
	.control.area { height: auto; min-height: 104px; padding: 10px 12px; line-height: 1.55; resize: vertical; }
	.control:focus, :global(.enquiry-card .control:focus-visible) { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	.control[aria-invalid='true'], :global(.enquiry-card .control.invalid) { border-color: var(--destructive); }

	:global(.enquiry-card .when) { gap: 8px; text-align: left; cursor: pointer; }
	:global(.enquiry-card .when[data-state='open']) { border-color: var(--sun); }
	:global(.enquiry-card .when-icon), :global(.enquiry-card .when-chev), :global(.enquiry-card .extras-chev) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: rotate 180ms ease; }
	:global(.enquiry-card .when[data-state='open'] .when-chev) { rotate: 180deg; }
	.when-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.when-value.empty { color: var(--muted-foreground); font-weight: 400; }

	/* The date picker: two tabs, the calendar or the months, then "Not sure yet". */
	.when-pop { display: grid; width: min(300px, calc(100vw - 32px)); padding: 8px; color: var(--navy); }
	.when-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: var(--radius-control); background: var(--secondary); }
	.when-tabs button { min-height: 34px; border: 0; border-radius: 6px; background: none; color: var(--muted-foreground); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.when-tabs button.on { background: white; color: var(--navy); box-shadow: 0 1px 3px rgb(20 18 15 / .12); }
	.when-pop :global([data-slot='calendar']) { margin-inline: auto; }
	.months { display: grid; gap: 6px; padding: 10px 4px 4px; }
	.year { margin-top: 4px; font-size: var(--text-xs); font-weight: 600; color: var(--muted-foreground); }
	.month-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
	.month-grid button { min-height: 36px; border: 1px solid var(--border); border-radius: 6px; background: white; color: var(--navy); font: 500 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.month-grid button.on { border-color: var(--navy); background: var(--navy); color: white; font-weight: 600; }
	.when-foot { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--border); }
	.when-foot button { min-height: 36px; padding: 0 10px; border: 0; border-radius: 6px; background: none; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.when-foot button.on { background: color-mix(in oklch, var(--sun) 18%, white); }
	.when-foot button + button { color: var(--muted-foreground); font-weight: 500; }
	@media (hover: hover) and (pointer: fine) { .month-grid button:not(.on):hover { border-color: var(--sun); } .when-foot button:hover { background: var(--secondary); } }

	/* Optional activities fold away until wanted. */
	.extras { border: 1px solid var(--border); border-radius: var(--radius-control); background: color-mix(in oklch, var(--secondary) 45%, white); }
	.extras summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; padding: 0 12px; list-style: none; font-size: var(--text-sm); font-weight: 600; cursor: pointer; }
	.extras summary::-webkit-details-marker { display: none; }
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

	.submit { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 50px; margin-top: 4px; padding: 0 20px; border: 0; border-radius: var(--radius-control); background: var(--sun); color: var(--navy); font: 700 var(--text-base)/1 var(--font-sans); cursor: pointer; transition: background-color 160ms ease, scale 120ms ease; }
	.submit :global(svg) { width: 18px; height: 18px; transition: translate 180ms ease; }
	.submit:active:not(:disabled) { scale: .985; }
	.submit:disabled { opacity: .7; cursor: progress; }
	.submit:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
	@media (hover: hover) and (pointer: fine) { .submit:hover { background: color-mix(in oklab, var(--sun) 90%, black); } .submit:hover :global(svg) { translate: 3px 0; } }
	.note { margin-top: -2px; text-align: center; font-size: var(--text-xs); color: var(--muted-foreground); }

	.done { display: grid; justify-items: center; gap: 10px; padding: 28px 16px; border-radius: var(--radius-control); background: color-mix(in oklch, var(--sun) 12%, white); text-align: center; font-size: var(--text-sm); line-height: 1.6; }
	.done-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--sun); color: var(--navy); }
	.done-mark :global(svg) { width: 20px; height: 20px; }
	.done button { min-height: 44px; padding: 0 16px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }

	@media (prefers-reduced-motion: reduce) { .submit :global(svg), :global(.enquiry-card .when-chev), :global(.enquiry-card .extras-chev) { transition: none; } }
	@media (max-width: 1023px) { .enquiry-grid { grid-template-columns: minmax(0, 1fr) 420px; gap: 40px; } }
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
		form { gap: 10px; }
		.field { gap: 4px; }
		.control, :global(.enquiry-card .control), .enquiry-card :global(.phone-field input), .enquiry-card :global(.phone-field .dial) { height: 44px; min-height: 44px; font-size: 16px; }
		.control.area { height: auto; min-height: 104px; }
	}
</style>
