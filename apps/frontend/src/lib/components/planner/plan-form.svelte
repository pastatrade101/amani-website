<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	/**
	 * The main safari form, in three steps (your trip, your preferences, contact
	 * details). It opens as a popup from every "Plan my safari" link
	 * (planner-dialog.svelte) and sits on the /plan-my-trip page for direct visits.
	 * The countries are the ones with published places, the interests are the
	 * published trip types and the accommodation levels are the four the stays are
	 * graded in. It posts to /plan-my-trip?/plan (lib/server/plan-trip.ts), which
	 * makes it a lead in /admin/bookings and sends the alert email.
	 */
	import { onMount, tick } from 'svelte';
	import { fly, scale } from 'svelte/transition';
	import { backOut, cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { ArrowLeft, ArrowRight, Check, Lightbulb, LoaderCircle, Minus, Plus } from '@lucide/svelte';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import Steps from '$lib/components/planner/steps.svelte';
	import Savanna from '$lib/components/planner/savanna.svelte';
	import PhoneField from '$lib/components/forms/phone-field.svelte';
	import { PHOTO } from '$lib/media-photos';
	import {
		ACCOMMODATIONS, BUDGETS, CHILD_MAX_AGE, LENGTHS, MAX_NOTES, MAX_OCCASION, MONTH_NAMES, NOT_SURE, NOT_SURE_LABEL, SAFARI_TYPES,
		emptyAnswers, notSure, partyFor, type Named, type PlanAnswers
	} from '$lib/planner/options';
	import { bandDays, seasonFor, seasonNote } from '$lib/planner/planner';
	import { cleanLine, phoneDigits, validEmail } from '$lib/planner/compose';
	import { PLANNER_PATH } from '$lib/planner/plan-href';
	import type { PlannerData } from '$lib/planner/prefill';
	import TravelWhen from '$lib/components/forms/travel-when.svelte';
	import { residenceOptions } from '$lib/forms/regions';
	import { createFormTracker } from '$lib/tracking/form-tracker';
	import { newTransactionId } from '$lib/tracking/data-layer';
	import { campaignTags, lastCta, visitDetails } from '$lib/tracking/attribution';

	let { data, variant = 'page', onclose }: { data: PlannerData | null; variant?: 'page' | 'dialog'; onclose?: () => void } = $props();

	const STEPS = ['Your trip', 'Your preferences', 'Contact details'];
	const STEP_KEYS = ['your_trip', 'your_preferences', 'contact_details'];
	const LAST = STEPS.length - 1;
	// Unique ids, so the popup never clashes with a form on the page behind it.
	const uid = `pf${Math.random().toString(36).slice(2, 7)}`;
	const id = (name: string) => `${uid}-${name}`;
	const titleTag = $derived(variant === 'page' ? 'h1' : 'h2');
	const stepTag = $derived(variant === 'page' ? 'h2' : 'h3');

	const now = new Date();
	const thisYear = now.getFullYear();
	const pad = (n: number) => String(n).padStart(2, '0');
	/** This month and the 23 after it, as "2027-07" with "July 2027". */
	const months = Array.from({ length: 24 }, (_, i) => {
		const d = new Date(thisYear, now.getMonth() + i, 1);
		return { value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` };
	});
	const residences = residenceOptions();

	// ── Answers ─────────────────────────────────────────────────────────────────
	let a = $state<PlanAnswers>(emptyAnswers(thisYear));
	// When: an exact start date, or a month ("2027-07" or 'not_sure'); never both.
	let travelDate = $state('');
	let travelMonth = $state('');
	let duration = $state('');
	let safariType = $state('');
	let comfort = $state('');
	let budgetBand = $state('');
	let occasion = $state('');
	let residence = $state('');
	let consent = $state(false);
	// Contact details: only asked on the last step, never sent to analytics.
	let fullName = $state('');
	let email = $state('');
	let dialCode = $state('');
	let phone = $state('');
	let notes = $state('');
	let honeypot = $state('');
	let requestKey = '';

	// A link from a tour, stay or destination page prefills what it can, once the
	// options arrive (the popup opens before they do). None of it counts as a start.
	let ready = $state(false);
	$effect(() => {
		if (!data || ready) return;
		const prefill = data.prefill;
		const picked = data.countries.filter((item) => prefill.countries.includes(item.slug));
		if (picked.length) a.countries = picked.map((item) => ({ slug: item.slug, name: item.name }));
		else if (prefill.countriesUnsure) a.countries = [notSure()];
		const type = data.types.find((item) => item.slug === prefill.type);
		if (type) a.types = [{ slug: type.slug, name: type.name }];
		if (prefill.party === 'family') [a.children, a.childAges] = [1, [null]];
		else if (prefill.party === 'solo') a.adults = 1;
		a.context = prefill.context;
		a.from = prefill.from;
		const month = prefill.year !== null && prefill.month !== null ? `${prefill.year}-${pad(prefill.month + 1)}` : '';
		if (prefill.date) travelDate = prefill.date;
		else if (months.some((item) => item.value === month)) travelMonth = month;
		else if (prefill.monthUnsure) travelMonth = NOT_SURE;
		ready = true;
	});

	let step = $state(0);
	let dir = $state(1);
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);
	let submitted = $state(false);
	let reference = $state('');
	let recap = $state<{ label: string; value: string }[]>([]);
	let errorMessage = $state('');
	let root = $state<HTMLElement>();
	let nextButton = $state<HTMLButtonElement>();

	// ── Tracking ────────────────────────────────────────────────────────────────
	// Opened, first answer, each step passed, what stopped a step, where it was
	// left, and the lead. Only ids, bands and step names leave the page, never
	// what anyone typed.
	const tracker = createFormTracker({ form_name: 'plan_my_trip', form_type: 'trip_planner', lead_type: 'plan_my_trip' }, 'plan_my_trip_submitted');
	onMount(() => {
		// One key per opening: the backend treats a repeat of it as the same request.
		requestKey = crypto.randomUUID?.() ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
		tracker.opened();
		return tracker.watchLeave();
	});
	$effect(() => tracker.at(step, STEP_KEYS[step]));
	const touch = () => tracker.started();
	const firstError = () => Object.keys(errors)[0] ?? 'unknown';
	const clear = (...keys: string[]) => {
		if (keys.some((key) => errors[key])) errors = Object.fromEntries(Object.entries(errors).filter(([key]) => !keys.includes(key)));
	};

	// ── Step 1: your trip ─────────────────────────────────────────────────────────
	let countriesUnsure = $derived(a.countries.some((item) => item.slug === NOT_SURE));
	function toggleCountry(option: Named) {
		const rest = a.countries.filter((item) => item.slug !== NOT_SURE);
		a.countries = rest.some((item) => item.slug === option.slug) ? rest.filter((item) => item.slug !== option.slug) : [...rest, option];
		clear('countries');
		touch();
	}
	function toggleCountriesUnsure() {
		a.countries = countriesUnsure ? [] : [notSure()];
		clear('countries');
		touch();
	}
	function toggleInterest(option: Named) {
		a.types = a.types.some((item) => item.slug === option.slug) ? a.types.filter((item) => item.slug !== option.slug) : [...a.types, option];
		touch();
	}
	let monthIndex = $derived(travelDate ? Number(travelDate.slice(5, 7)) - 1 : travelMonth && travelMonth !== NOT_SURE ? Number(travelMonth.slice(5, 7)) - 1 : null);
	let season = $derived(monthIndex === null || !data ? null : seasonFor(data.seasons, monthIndex));
	const monthLabel = (value: string) => (value === NOT_SURE ? NOT_SURE_LABEL : (months.find((item) => item.value === value)?.label ?? ''));
	const lengthText = (value: string) => (value === NOT_SURE ? NOT_SURE_LABEL : (LENGTHS.find((item) => item.id === value)?.label ?? ''));

	// ── Step 2: your preferences ───────────────────────────────────────────────────
	const setAdults = (n: number) => ((a.adults = Math.max(1, Math.min(20, n))), touch());
	function setChildren(n: number) {
		a.children = Math.max(0, Math.min(20, n));
		a.childAges = Array.from({ length: a.children }, (_, i) => a.childAges[i] ?? null);
		touch();
	}
	function setAge(index: number, input: HTMLInputElement) {
		const digits = input.value.replace(/\D/g, '').slice(0, 2);
		a.childAges[index] = digits === '' ? null : Math.min(CHILD_MAX_AGE, Number(digits));
		input.value = a.childAges[index] === null ? '' : String(a.childAges[index]);
		touch();
	}
	const budgetText = (value: string) => (value === NOT_SURE ? NOT_SURE_LABEL : (BUDGETS.find((item) => item.id === value)?.label ?? ''));
	const residenceText = (code: string) => residences.find((item) => item.code === code)?.name ?? '';

	// ── Moving through the steps ──────────────────────────────────────────────────
	function validate(index: number): boolean {
		const e: Record<string, string> = {};
		if (index === 0) {
			if (!a.countries.length) e.countries = 'Choose at least one country, or “Not sure yet”.';
			if (!travelMonth && !travelDate) e.month = 'Choose a date or month, or “Not sure yet”.';
			if (!duration) e.duration = 'Choose a length, or “Not sure yet”.';
		}
		if (index === LAST) {
			const name = cleanLine(fullName, 151);
			if (name.length < 2 || name.length > 150) e.full_name = 'Please enter your full name.';
			if (!validEmail(email.trim())) e.email = 'Please enter a valid email address.';
			const digits = phoneDigits(phone);
			// WhatsApp is optional; a number that is given must be one we can dial.
			if (digits && !/^\d{6,14}$/.test(digits)) e.phone = 'Please enter a WhatsApp number of 6 to 14 digits.';
			else if (digits && !dialCode) e.phone = 'Please choose the country code for your WhatsApp number.';
			if (!consent) e.consent = 'Please tick the box so we can contact you about your enquiry.';
		}
		errors = e;
		return !Object.keys(e).length;
	}

	const ms = (n: number) => (prefersReducedMotion.current ? 0 : n);
	const behavior = (): ScrollBehavior => (prefersReducedMotion.current ? 'auto' : 'smooth');
	/** The popup scrolls inside itself; the page scrolls the window. */
	const scroller = () => root?.closest<HTMLElement>('[data-plan-scroll]') ?? null;
	const nudge = () =>
		!prefersReducedMotion.current &&
		nextButton?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-out' });
	async function showFirstError() {
		await tick();
		root?.querySelector<HTMLElement>('[role="alert"]')?.scrollIntoView({ behavior: behavior(), block: 'center' });
		root?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] button:not(:disabled)')?.focus({ preventScroll: true });
	}
	async function goTo(index: number) {
		dir = index >= step ? 1 : -1;
		step = index;
		errorMessage = '';
		await tick();
		// Only scroll when the steps row is out of sight; a short step should not jump.
		const top = root?.querySelector<HTMLElement>('[data-step-top]');
		const box = scroller();
		const limit = box ? box.getBoundingClientRect().top : 0;
		if (top && top.getBoundingClientRect().top < limit) top.scrollIntoView({ behavior: behavior(), block: 'start' });
		root?.querySelector<HTMLElement>('[data-step-heading]')?.focus({ preventScroll: true });
	}
	function next() {
		if (validate(step)) {
			tracker.step(step, STEP_KEYS[step]);
			return goTo(Math.min(LAST, step + 1));
		}
		tracker.invalid(STEP_KEYS[step], firstError());
		nudge();
		showFirstError();
	}
	const back = () => goTo(Math.max(0, step - 1));
	const edit = (index: number) => index < step && goTo(index);

	// ── Sending ───────────────────────────────────────────────────────────────────
	function answers(): PlanAnswers {
		const exact = Boolean(travelDate);
		const picked = !exact && travelMonth && travelMonth !== NOT_SURE;
		const hasPhone = Boolean(phoneDigits(phone));
		return {
			...$state.snapshot(a),
			party: partyFor(a.adults, a.children),
			dateMode: exact ? 'exact' : 'flexible',
			year: exact ? Number(travelDate.slice(0, 4)) : picked ? Number(travelMonth.slice(0, 4)) : thisYear,
			month: exact ? Number(travelDate.slice(5, 7)) - 1 : picked ? Number(travelMonth.slice(5, 7)) - 1 : null,
			dateUnsure: !exact && travelMonth === NOT_SURE,
			startDate: travelDate,
			endDate: '',
			length: duration as PlanAnswers['length'],
			safariType: safariType as PlanAnswers['safariType'],
			comfort: comfort as PlanAnswers['comfort'],
			budgetBand: budgetBand as PlanAnswers['budgetBand'],
			occasion: cleanLine(occasion, MAX_OCCASION),
			residence,
			consent,
			contact: hasPhone ? 'whatsapp' : 'email',
			whatsappOk: hasPhone,
			lastCta: lastCta(),
			campaign: visitDetails()
		};
	}
	const submitPlan: SubmitFunction = ({ formData, cancel }) => {
		if (submitting) return cancel();
		if (!validate(LAST)) {
			tracker.invalid(STEP_KEYS[LAST], firstError());
			nudge();
			showFirstError();
			return cancel();
		}
		submitting = true;
		errorMessage = '';
		const plan = answers();
		for (const [key, value] of Object.entries({ plan: JSON.stringify(plan), request_key: requestKey, full_name: fullName, email, dial_code: dialCode, phone, notes, company_website: honeypot })) formData.set(key, value);
		return async ({ result }) => {
			submitting = false;
			if (result.type === 'success' && result.data?.success) {
				reference = String(result.data.reference ?? '');
				recap = (result.data.recap as typeof recap) ?? [];
				submitted = true;
				await tick();
				const box = scroller();
				if (box) box.scrollTo({ top: 0, behavior: behavior() });
				else window.scrollTo({ top: 0, behavior: behavior() });
				root?.querySelector<HTMLElement>('[data-done-heading]')?.focus({ preventScroll: true });
				// The lead, only now the server has it. Never a name, email or phone.
				tracker.submitted(
					{
						lead_source: 'plan_my_trip',
						transaction_id: newTransactionId(),
						traveller_type: plan.party || undefined,
						duration_days: bandDays(plan.length) || undefined,
						budget_range: plan.budgetBand || undefined,
						experience_type: plan.types.map((type) => type.slug).join(',') || undefined,
						accommodation_level: plan.comfort || undefined,
						destination: plan.countries.map((country) => country.slug).join(',') || plan.context?.slug
					},
					{ travel_date: travelDate || (travelMonth === NOT_SURE ? '' : travelMonth), cta_clicked: lastCta(), ...campaignTags() }
				);
				return;
			}
			const failure = result.type === 'failure' ? ((result.data ?? {}) as { message?: string; field?: string }) : {};
			tracker.failed(result.type === 'failure' && result.status === 429 ? 'rate_limited' : result.type === 'failure' && result.status === 400 ? 'server_validation' : 'submit_failed');
			if (failure.field && failure.message) {
				errors = { [failure.field]: failure.message };
				showFirstError();
			} else errorMessage = failure.message ?? 'We couldn’t send your plan right now. Your answers are still here; please try again shortly.';
		};
	};

	const fieldError = (key: string) => (errors[key] ? id(`${key}-error`) : undefined);
</script>

{#snippet heading(text: string, lede: string)}
	<svelte:element this={stepTag} class="step-title" data-step-heading tabindex="-1">{text}</svelte:element>
	<p class="lede">{lede}</p>
{/snippet}

<div bind:this={root} class="pf" class:dialog={variant === 'dialog'}>
	<div class="strip" aria-hidden="true">
		<img src={PHOTO.elephant} {...ladder(PHOTO.elephant, '(min-width: 1024px) 50vw, 100vw')} alt="" fetchpriority={variant === 'page' ? 'high' : undefined} />
		<img src={PHOTO.campTent} {...ladder(PHOTO.campTent, '(min-width: 1024px) 50vw, 100vw')} alt="" />
		<img src={PHOTO.teamWithGuests} {...ladder(PHOTO.teamWithGuests, '(min-width: 1024px) 50vw, 100vw')} alt="" />
	</div>

	{#if submitted}
		<div class="body done" data-conversion="lead-submitted" in:fly={{ y: 16, duration: ms(420), easing: cubicOut }}>
			<span class="done-mark" in:scale={{ start: 0.4, duration: ms(480), delay: ms(120), easing: backOut }}><Check strokeWidth={2.4} /></span>
			<svelte:element this={titleTag} id={id('title')} class="pf-title" data-done-heading tabindex="-1">Thank you, your plan is on its way</svelte:element>
			<p class="lede center">Our safari team will read your answers and send your free, tailor-made proposal.{#if reference} Your reference is <b>{reference}</b>.{/if}</p>
			{#if recap.length}
				<dl class="recap">
					{#each recap as row (row.label)}<div><dt>{row.label}</dt><dd>{row.value}</dd></div>{/each}
				</dl>
			{/if}
			<div class="actions split-even">
				{#if variant === 'dialog'}
					<button type="button" class="btn-main" onclick={() => onclose?.()}>Done</button>
				{:else}
					<a class="btn-main" href="/">Back to home</a>
				{/if}
				<a class="btn-back" href="/tours" onclick={() => onclose?.()}>Browse safaris <ArrowRight aria-hidden="true" /></a>
			</div>
		</div>
	{:else}
		<div class="body" data-step-top>
			<svelte:element this={titleTag} id={id('title')} class="pf-title">Plan your African safari</svelte:element>
			{#if a.context}<p class="context">Planning around <strong>{a.context.name}</strong></p>{/if}
			<div class="steps-row"><Steps steps={STEPS} {step} onedit={edit} /></div>

			{#if !data}
				<div class="loading" role="status" aria-live="polite">
					<span class="sr-only">Loading the planner…</span>
					<span class="bone w40"></span><span class="bone w70 thin"></span>
					<div class="bones3"><span class="bone tall"></span><span class="bone tall"></span><span class="bone tall"></span></div>
					<div class="pair"><span class="bone"></span><span class="bone"></span></div>
					<span class="bone"></span>
				</div>
			{:else}
				{#key step}
					<div class="step" in:fly={{ x: 24 * dir, duration: ms(320), easing: cubicOut }}>
						{#if step === 0}
							{@render heading('Where would you like to go?', 'Select one or more countries you would like to explore.')}
							{#if errors.countries}<p class="error" role="alert">{errors.countries}</p>{/if}
							<div class="countries" role="group" aria-label="Countries" data-invalid={errors.countries ? '' : undefined}>
								{#each data.countries as country, i (country.slug)}
									{@const on = a.countries.some((item) => item.slug === country.slug)}
									<button type="button" class="country" class:on aria-pressed={on} style={`--i: ${i}`} onclick={() => toggleCountry({ slug: country.slug, name: country.name })}>
										{#if country.flag}<img src={country.flag} alt="" width="26" height="20" />{/if}
										<span class="name">{country.name}</span>
										<span class="tick" aria-hidden="true">{#if on}<Check strokeWidth={3} />{/if}</span>
									</button>
								{/each}
							</div>
							<button type="button" class="not-sure" class:on={countriesUnsure} aria-pressed={countriesUnsure} onclick={toggleCountriesUnsure}>
								<span class="box" aria-hidden="true">{#if countriesUnsure}<Check strokeWidth={3} />{/if}</span>Not sure yet
							</button>

							<div class="pair">
								<div class="field">
									<Label id={id('month-label')} for={id('month')}>Travel date</Label>
									<TravelWhen id={id('month')} bind:date={travelDate} bind:month={travelMonth} invalid={Boolean(errors.month)} labelledby={id('month-label')} describedby={fieldError('month')} placeholder="Date or month" icon={false} months={24} onchange={() => (clear('month'), touch())} />
									{#if errors.month}<p id={id('month-error')} class="error" role="alert">{errors.month}</p>{/if}
								</div>
								<div class="field">
									<Label for={id('duration')}>Safari duration</Label>
									<Select.Root type="single" bind:value={duration} onValueChange={() => (clear('duration'), touch())}>
										<Select.Trigger id={id('duration')} class="control" aria-invalid={errors.duration ? 'true' : undefined} aria-describedby={fieldError('duration')}>{duration ? lengthText(duration) : 'Select duration'}</Select.Trigger>
										<Select.Content class="z-[70]">
											{#each LENGTHS as band (band.id)}<Select.Item value={band.id} label={band.label}>{band.label}</Select.Item>{/each}
											<Select.Item value={NOT_SURE} label={NOT_SURE_LABEL}>{NOT_SURE_LABEL}</Select.Item>
										</Select.Content>
									</Select.Root>
									{#if errors.duration}<p id={id('duration-error')} class="error" role="alert">{errors.duration}</p>{/if}
								</div>
							</div>
							{#if monthIndex !== null && season && seasonNote(season)}
								<p class="season"><Lightbulb aria-hidden="true" /><span><b>{MONTH_NAMES[monthIndex]}, {season.name}:</b> {seasonNote(season)}</span></p>
							{/if}

							<fieldset class="field">
								<legend>Safari type</legend>
								<div class="options three">
									{#each [...SAFARI_TYPES, { id: NOT_SURE, label: 'Not sure' }] as option (option.id)}
										<label class="option" class:on={safariType === option.id}>
											<input type="radio" name={id('safari-type')} value={option.id} bind:group={safariType} onchange={touch} />
											<span class="radio" aria-hidden="true"></span>{option.label}
										</label>
									{/each}
								</div>
							</fieldset>

							{#if data.types.length}
								<fieldset class="field">
									<legend>What are you most interested in? <span class="hint">(Select all that apply)</span></legend>
									<div class="interests">
										{#each data.types as type (type.slug)}
											<label class="interest">
												<Checkbox checked={a.types.some((item) => item.slug === type.slug)} onCheckedChange={() => toggleInterest({ slug: type.slug, name: type.name })} />
												<span>{type.name}</span>
											</label>
										{/each}
									</div>
								</fieldset>
							{/if}
						{:else if step === 1}
							{@render heading('Make it yours', 'Tell us a bit more so we can tailor the right safari for you.')}

							<div class="pair">
								{#each [{ key: 'adults', label: 'Adults', min: 1, value: a.adults, set: setAdults }, { key: 'children', label: 'Children (0–15)', min: 0, value: a.children, set: setChildren }] as counter (counter.key)}
									<div class="field">
										<span class="label" id={id(`${counter.key}-label`)}>{counter.label}</span>
										<div class="counter" role="group" aria-labelledby={id(`${counter.key}-label`)}>
											<button type="button" aria-label={`Fewer ${counter.key}`} disabled={counter.value <= counter.min} onclick={() => counter.set(counter.value - 1)}><Minus /></button>
											<span aria-live="polite">{counter.value}</span>
											<button type="button" aria-label={`More ${counter.key}`} disabled={counter.value >= 20} onclick={() => counter.set(counter.value + 1)}><Plus /></button>
										</div>
									</div>
								{/each}
							</div>
							{#if a.children > 0}
								<div class="field">
									<span class="label" id={id('ages-label')}>Ages of children <span class="hint">(for lodge age limits)</span></span>
									<div class="ages" role="group" aria-labelledby={id('ages-label')}>
										{#each a.childAges as age, i (i)}
											<input inputmode="numeric" maxlength={2} aria-label={`Age of child ${i + 1}`} placeholder={`Child ${i + 1}`} value={age === null ? '' : String(age)} oninput={(event) => setAge(i, event.currentTarget)} />
										{/each}
									</div>
								</div>
							{/if}

							<fieldset class="field">
								<legend>Accommodation level</legend>
								<div class="options four">
									{#each ACCOMMODATIONS as option (option.id)}
										<label class="option" class:on={comfort === option.id}>
											<input type="radio" name={id('accommodation')} value={option.id} bind:group={comfort} onchange={touch} />
											<span class="radio" aria-hidden="true"></span>{option.label}
										</label>
									{/each}
								</div>
							</fieldset>

							<div class="field">
								<Label for={id('budget')}>Budget per person <span class="hint">(approximately, before flights)</span></Label>
								<Select.Root type="single" bind:value={budgetBand} onValueChange={touch}>
									<Select.Trigger id={id('budget')} class="control">{budgetBand ? budgetText(budgetBand) : 'Select a budget'}</Select.Trigger>
									<Select.Content class="z-[70]">
										{#each BUDGETS as band (band.id)}<Select.Item value={band.id} label={band.label}>{band.label}</Select.Item>{/each}
										<Select.Item value={NOT_SURE} label={NOT_SURE_LABEL}>{NOT_SURE_LABEL}</Select.Item>
									</Select.Content>
								</Select.Root>
							</div>

							<div class="field">
								<Label for={id('occasion')}>Special occasion <span class="hint">(optional)</span></Label>
								<Input id={id('occasion')} maxlength={MAX_OCCASION} bind:value={occasion} oninput={touch} placeholder="e.g. honeymoon, anniversary, birthday" class="control" />
							</div>
						{:else}
							{@render heading('Let’s get in touch', 'Share your details so our safari team can create your proposal.')}

							<form id={id('form')} method="POST" action={`${PLANNER_PATH}?/plan`} novalidate use:enhance={submitPlan} class="contact-form">
								<!-- Honeypot: off-screen, so people never see it and autofill skips it; bots reading the HTML fill it. -->
								<div class="honeypot" aria-hidden="true">
									<label for={id('company-website')}>Company website</label>
									<input id={id('company-website')} name="company_website" tabindex="-1" autocomplete="off" bind:value={honeypot} />
								</div>
								<div class="field">
									<Label for={id('full-name')}>Full name</Label>
									<Input id={id('full-name')} name="full_name" autocomplete="name" maxlength={150} bind:value={fullName} placeholder="e.g. John Mwangi" aria-invalid={errors.full_name ? 'true' : undefined} aria-describedby={fieldError('full_name')} class="control" />
									{#if errors.full_name}<p id={id('full_name-error')} class="error" role="alert">{errors.full_name}</p>{/if}
								</div>
								<div class="field">
									<Label for={id('email')}>Email address</Label>
									<Input id={id('email')} name="email" type="email" autocomplete="email" maxlength={254} bind:value={email} placeholder="e.g. john@example.com" aria-invalid={errors.email ? 'true' : undefined} aria-describedby={fieldError('email')} class="control" />
									{#if errors.email}<p id={id('email-error')} class="error" role="alert">{errors.email}</p>{/if}
								</div>
								<div class="field">
									<Label for={id('phone')}>WhatsApp number <span class="hint">(optional)</span></Label>
									<PhoneField id={id('phone')} bind:dialCode bind:phone placeholder="e.g. 712 345 678" invalid={Boolean(errors.phone)} describedby={fieldError('phone')} />
									{#if errors.phone}<p id={id('phone-error')} class="error" role="alert">{errors.phone}</p>{/if}
								</div>
								<div class="field">
									<Label for={id('residence')}>Country of residence</Label>
									<Select.Root type="single" bind:value={residence}>
										<Select.Trigger id={id('residence')} class="control">{residence ? residenceText(residence) : 'Select your country'}</Select.Trigger>
										<Select.Content class="z-[70] max-h-72">
											{#each residences as item (item.code)}<Select.Item value={item.code} label={item.name}>{item.name}</Select.Item>{/each}
										</Select.Content>
									</Select.Root>
								</div>
								<div class="field">
									<Label for={id('notes')}>Additional requests</Label>
									<Textarea id={id('notes')} name="notes" rows={3} maxlength={MAX_NOTES} bind:value={notes} placeholder="Anything else about your safari plans, interests or questions…" class="control area" />
								</div>
								<div class="consent" data-invalid={errors.consent ? '' : undefined}>
									<Checkbox id={id('consent')} bind:checked={consent} onCheckedChange={() => clear('consent')} aria-invalid={errors.consent ? 'true' : undefined} aria-describedby={fieldError('consent')} />
									<Label for={id('consent')}>I agree to be contacted about my enquiry.</Label>
								</div>
								{#if errors.consent}<p id={id('consent-error')} class="error" role="alert">{errors.consent}</p>{/if}
								{#if errorMessage}<p class="send-error" role="alert">{errorMessage}</p>{/if}
							</form>
						{/if}
					</div>
				{/key}
			{/if}

			<div class="actions" class:split={step > 0}>
				{#if step > 0}
					<button type="button" class="btn-back" aria-label="Back" onclick={back}><ArrowLeft aria-hidden="true" /><span class="back-text">Back</span></button>
				{/if}
				{#if step < LAST}
					<button bind:this={nextButton} type="button" class="btn-main" disabled={!data} onclick={next}>Continue <ArrowRight aria-hidden="true" /></button>
				{:else}
					<button bind:this={nextButton} type="submit" form={id('form')} class="btn-main" disabled={submitting}>
						{#if submitting}<LoaderCircle class="spin" aria-hidden="true" /> Sending…{:else}Create my tailor-made safari <ArrowRight aria-hidden="true" />{/if}
					</button>
				{/if}
			</div>
			{#if step === LAST}<p class="promise">Free, no-obligation safari proposal.</p>{/if}
		</div>
		<Savanna />
	{/if}
</div>

<style>
	.pf { --pad: clamp(16px, 4vw, 32px); --when-height: 44px; background: oklch(0.99 0.006 88); color: var(--navy); }

	/* Three real photographs across the top: wildlife, a camp, the team. */
	.strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 2px; height: 104px; overflow: hidden; background: white; }
	.strip img { width: 100%; height: 100%; min-height: 0; object-fit: cover; }
	.strip img:nth-child(1) { object-position: 50% 55%; }
	.strip img:nth-child(3) { object-position: 50% 30%; }
	.dialog .strip { height: 88px; }

	.body { padding: 20px var(--pad) 4px; scroll-margin-top: calc(var(--site-header-height, 72px) + 12px); }
	.dialog .body { scroll-margin-top: 0; }
	.pf-title { font-family: var(--font-display); font-size: var(--text-h3); font-weight: 600; line-height: 1.15; letter-spacing: -.025em; text-align: center; text-wrap: balance; outline: none; }
	.context { margin-top: 4px; text-align: center; font-size: var(--text-sm); color: var(--muted-foreground); }
	.context strong { color: var(--navy); font-weight: 600; }
	.steps-row { margin-top: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }

	.step, .loading { display: grid; gap: 14px; padding-top: 18px; }
	.step-title { font-family: var(--font-display); font-size: var(--text-lg); font-weight: 600; line-height: 1.25; letter-spacing: -.015em; outline: none; }
	.lede { margin-top: -10px; font-size: var(--text-sm); line-height: 1.55; color: var(--muted-foreground); }
	.lede.center { margin-top: 6px; text-align: center; }
	.lede b { color: var(--navy); }

	.field { display: grid; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
	.field :global([data-slot='label']), .label, legend { font-size: var(--text-sm); font-weight: 600; color: var(--navy); }
	legend { margin-bottom: 6px; padding: 0; }
	.hint { font-weight: 400; color: var(--muted-foreground); }
	.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
	.error { font-size: var(--text-xs); font-weight: 500; color: var(--destructive); }
	.step > .error { margin-top: -6px; }

	/* One control height, the site's 8px corners. */
	.pf :global(.control) { width: 100%; height: 44px; min-height: 44px; border-radius: var(--radius-control); background: white; font-size: var(--text-sm); }
	.pf :global(.control.area) { height: auto; min-height: 84px; line-height: 1.55; }

	/* Countries: one row each, flag, name and a tick. */
	.countries { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
	.country { position: relative; display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--radius-control); background: white; color: var(--navy); font: 600 var(--text-sm)/1.2 var(--font-sans); text-align: left; cursor: pointer; transition: border-color 160ms ease, background-color 160ms ease, scale 160ms cubic-bezier(0.23, 1, 0.32, 1); animation: rise 380ms cubic-bezier(0.22, 1, 0.36, 1) backwards; animation-delay: calc(var(--i, 0) * 45ms + 40ms); }
	.country img { flex: none; width: 26px; height: 20px; object-fit: cover; border-radius: 3px; box-shadow: 0 0 0 1px rgb(0 0 0 / .08); }
	.country .name { flex: 1; min-width: 0; }
	.country:active { scale: 0.98; }
	.country.on { border-color: var(--sun); background: color-mix(in oklch, var(--sun) 14%, white); box-shadow: inset 0 0 0 1px var(--sun); }
	.tick { display: grid; flex: none; place-items: center; width: 18px; height: 18px; border: 1px solid var(--border); border-radius: 4px; background: white; }
	.country.on .tick { border-color: var(--navy); background: var(--navy); color: white; }
	.tick :global(svg), .box :global(svg) { width: 12px; height: 12px; }
	@keyframes rise { from { transform: translateY(6px); } }

	.not-sure { display: inline-flex; align-items: center; gap: 8px; justify-self: start; min-height: 36px; margin-top: -8px; padding: 0; border: 0; background: none; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.box { display: grid; place-items: center; width: 18px; height: 18px; border: 1px solid color-mix(in oklch, var(--navy) 35%, transparent); border-radius: 4px; background: white; }
	.not-sure.on .box { border-color: var(--navy); background: var(--navy); color: white; }

	/* Radio choices as quiet tiles. */
	.options { display: grid; gap: 8px; }
	.options.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	.options.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
	.option { position: relative; display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--radius-control); background: white; font-size: var(--text-sm); font-weight: 500; color: var(--navy); cursor: pointer; transition: border-color 160ms ease, background-color 160ms ease; }
	.option input { position: absolute; opacity: 0; pointer-events: none; }
	.radio { flex: none; width: 16px; height: 16px; border: 1.5px solid color-mix(in oklch, var(--navy) 40%, transparent); border-radius: 50%; background: white; }
	.option.on { border-color: var(--sun); background: color-mix(in oklch, var(--sun) 14%, white); font-weight: 600; }
	.option.on .radio { border-color: var(--navy); box-shadow: inset 0 0 0 3.5px white, inset 0 0 0 8px var(--navy); }
	.option:has(input:focus-visible) { outline: 2px solid var(--sun); outline-offset: 2px; }
	@media (hover: hover) and (pointer: fine) { .option:hover, .country:hover { border-color: var(--sun); } }

	.interests { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px 14px; }
	.interest { display: flex; align-items: flex-start; gap: 9px; font-size: var(--text-sm); line-height: 1.3; color: var(--navy); cursor: pointer; }
	.interest :global([data-slot='checkbox']) { margin-top: 1px; }

	.season { display: flex; align-items: flex-start; gap: 9px; margin-top: -4px; padding: 10px 12px; border-radius: var(--radius-control); background: var(--secondary); font-size: var(--text-xs); line-height: 1.55; }
	.season :global(svg) { flex: none; width: 15px; height: 15px; margin-top: 1px; color: var(--gold-ink); }

	.counter { display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; height: 44px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; }
	.counter span { text-align: center; font-size: var(--text-base); font-weight: 600; font-variant-numeric: tabular-nums; }
	.counter button { display: grid; place-items: center; height: 100%; border: 0; background: none; color: var(--navy); cursor: pointer; }
	.counter button:disabled { opacity: .3; cursor: not-allowed; }
	.counter button :global(svg) { width: 16px; height: 16px; }
	.ages { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
	.ages input { height: 44px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; font: 500 var(--text-sm)/1 var(--font-sans); color: var(--navy); }
	.ages input:focus { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }

	.contact-form { position: relative; display: grid; gap: 13px; }
	.honeypot { position: absolute; top: 0; left: -9999px; width: 0; height: 0; overflow: hidden; }
	.consent { display: flex; align-items: center; gap: 10px; }
	.consent :global([data-slot='label']) { font-size: var(--text-sm); font-weight: 400; color: var(--navy); }
	.consent + .error { margin-top: -8px; }
	.send-error { padding: 10px 12px; border-radius: var(--radius-control); background: oklch(0.97 0.05 85); font-size: var(--text-sm); color: oklch(0.42 0.1 60); }

	/* Back and continue. The sun button is the one action on every step. */
	.actions { display: grid; gap: 10px; margin-top: 20px; }
	.actions.split { grid-template-columns: minmax(0, 0.38fr) minmax(0, 1fr); }
	.actions.split-even { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.btn-main, .btn-back { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 0 18px; border-radius: var(--radius-control); font: 700 var(--text-sm)/1 var(--font-sans); text-decoration: none; cursor: pointer; transition: background-color 160ms ease, border-color 160ms ease, scale 160ms cubic-bezier(0.23, 1, 0.32, 1); }
	.btn-main { border: 0; background: var(--sun); color: var(--navy); }
	.btn-back { border: 1px solid color-mix(in oklch, var(--navy) 28%, transparent); background: white; color: var(--navy); font-weight: 600; }
	.btn-main:active, .btn-back:active { scale: 0.97; }
	.btn-main:disabled { opacity: .65; cursor: progress; }
	.btn-main :global(svg), .btn-back :global(svg) { width: 17px; height: 17px; transition: translate 180ms ease; }
	@media (hover: hover) and (pointer: fine) {
		.btn-main:not(:disabled):hover { background: color-mix(in oklab, var(--sun) 90%, black); }
		.btn-main:hover :global(svg) { translate: 3px 0; }
		.btn-back:hover { border-color: var(--navy); }
	}
	.btn-main :global(.spin) { animation: spin 900ms linear infinite; }
	@keyframes spin { to { rotate: 360deg; } }
	.promise { margin-top: 8px; text-align: center; font-size: var(--text-xs); font-style: italic; color: var(--muted-foreground); }

	/* In the popup the buttons stay in reach while the step scrolls. */
	.dialog .actions { position: sticky; bottom: 0; z-index: 2; margin: 16px calc(var(--pad) * -1) 0; padding: 12px var(--pad) calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid var(--border); background: oklch(0.99 0.006 88); }
	.dialog .promise { margin-top: 10px; }

	/* Sent. */
	.done { display: grid; justify-items: center; padding-bottom: 24px; }
	.done-mark { display: grid; place-items: center; width: 52px; height: 52px; margin: 6px 0 12px; border-radius: 50%; background: color-mix(in oklch, var(--sun) 30%, white); }
	.done-mark :global(svg) { width: 26px; height: 26px; }
	.recap { width: 100%; margin-top: 16px; border: 1px solid var(--border); border-radius: var(--radius-surface); background: white; }
	.recap div { display: grid; grid-template-columns: minmax(0, 8rem) minmax(0, 1fr); gap: 12px; padding: 9px 14px; font-size: var(--text-sm); }
	.recap div + div { border-top: 1px solid var(--border); }
	.recap dt { color: var(--muted-foreground); }
	.recap dd { overflow-wrap: anywhere; }
	.done .actions { width: 100%; }
	.dialog .done .actions { position: static; margin: 20px 0 0; padding: 0; border: 0; background: none; }

	/* Loading the options: the shape of step one. */
	.bone { display: block; height: 44px; border-radius: var(--radius-control); background: linear-gradient(90deg, var(--secondary) 0%, color-mix(in oklch, var(--secondary) 40%, white) 50%, var(--secondary) 100%) 0 0 / 200% 100%; animation: shimmer 1.2s linear infinite; }
	.bone.w40 { width: 40%; height: 20px; }
	.bone.w70 { width: 70%; }
	.bone.thin { height: 12px; margin-top: -6px; }
	.bone.tall { height: 48px; }
	.bones3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
	@keyframes shimmer { to { background-position: -200% 0; } }

	@media (max-width: 639px) {
		.strip, .dialog .strip { height: 76px; }
		.body { padding-top: 16px; }
		/* Three across on a phone: the tick drops out and the chosen tile carries a small check badge. */
		.countries { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
		.country { gap: 7px; min-height: 44px; padding: 0 8px; font-size: var(--text-xs); }
		.country img { width: 22px; height: 16px; }
		.tick { display: none; }
		.country.on .tick { position: absolute; top: -6px; right: -5px; display: grid; width: 17px; height: 17px; border-radius: 50%; }
		.options.four { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.interests { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		/* 16px text, so iOS never zooms into a field. */
		.pf :global(.control), .ages input { font-size: 16px; }
		.recap div { grid-template-columns: minmax(0, 6.5rem) minmax(0, 1fr); }
	}
	/* Small phones: Back shrinks to its arrow so the main button keeps its full words. */
	@media (max-width: 389px) {
		.actions.split { grid-template-columns: 48px minmax(0, 1fr); }
		.actions.split .btn-back { padding: 0; }
		.back-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
		.options.three .option { padding: 0 8px; gap: 6px; font-size: var(--text-xs); }
	}
	@media (max-width: 339px) { .interests { grid-template-columns: 1fr; } }
	@media (prefers-reduced-motion: reduce) {
		.country, .bone { animation: none; }
		.country, .option, .btn-main, .btn-back, .btn-main :global(svg) { transition: none; }
		.btn-main :global(.spin) { animation-duration: 2.4s; }
	}
</style>
