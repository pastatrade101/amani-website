<script lang="ts">
	/**
	 * The home page hero: the photograph, the headline, and a short white form
	 * (where, when, how many, how to reach you). The two pickers are <details>
	 * menus with real checkboxes and number fields, so the form also works
	 * before JavaScript loads; the month is a native select.
	 */
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Minus, Plus } from '@lucide/svelte';
	import PhoneField from '$lib/components/forms/phone-field.svelte';
	import { Button } from '$lib/components/ui/button';
	import { PHOTO } from '$lib/media-photos';
	import { safeUrl, textContent } from '$lib/home-content';
	import { NOT_SURE, NOT_SURE_LABEL } from '$lib/planner/options';
	import { upcomingMonths } from '$lib/forms/travel-months';
	import { MAX_TRAVELLERS, travellersLabel, validateHeroEnquiry, type HeroEnquiryErrors, type HeroEnquiryField, type HeroEnquiryResult } from '$lib/hero-enquiry';
	import type { PlannerCountry } from '$lib/planner/prefill';
	import { newTransactionId } from '$lib/tracking/data-layer';
	import { trackEvent } from '$lib/admin/analytics';
	import type { HomepageSection } from '$lib/types/api';

	let { section, canEnquire = true, countries = [], form = null }: { section: HomepageSection; canEnquire?: boolean; countries?: PlannerCountry[]; form?: HeroEnquiryResult | null } = $props();

	let index = $state(0);
	let extra = $derived(section.extra_data ?? {});
	let slides = $derived.by(() => {
		const saved = Array.isArray(extra.hero_slides) ? extra.hero_slides.filter((slide) => slide && typeof slide === 'object' && slide.image_url) : [];
		return saved.length ? saved : [{ image_url: section.image_url || PHOTO.balloonPlains }];
	});
	let current = $derived(slides[index % slides.length] as Record<string, unknown>);
	let title = $derived(textContent(String(current.title || section.title || 'Discover Tanzania. Your Way.')));
	let highlight = $derived(String(current.title_highlight || extra.title_highlight || ''));
	let subtitle = $derived(textContent(String(current.subtitle || section.content || '')));
	let fit = $derived(String(current.image_fit || extra.hero_image_fit));

	// The form.
	// "Jul 2027": short enough for half the card on a phone.
	const months = upcomingMonths(24).map((item) => ({ value: item.value, label: `${item.label.slice(0, 3)} ${item.value.slice(0, 4)}` }));
	let ready = $state(false);
	let sending = $state(false);
	let sentAgain = $state(false);
	let destinations = $state<string[]>([]);
	let month = $state('');
	let adults = $state(2);
	let children = $state(0);
	let name = $state('');
	let email = $state('');
	let dialCode = $state('');
	let phone = $state('');
	let errors = $state<HeroEnquiryErrors>({});
	let idempotencyKey = $state(newTransactionId());
	let placesOpen = $state(false);
	let partyOpen = $state(false);
	let card = $state<HTMLElement | null>(null);

	let chosen = $derived(countries.filter((country) => destinations.includes(country.slug)));
	let notSure = $derived(destinations.includes(NOT_SURE));
	let party = $derived(travellersLabel(adults, children));

	const values = () => ({ destinations, travel_month: month, adults: String(adults), children: String(children), full_name: name, email, dial_code: dialCode, phone });

	// "Not sure yet" stands alone: choosing it clears the countries, and a country clears it.
	function pick(slug: string, on: boolean) {
		if (slug === NOT_SURE) destinations = on ? [NOT_SURE] : [];
		else destinations = on ? [...destinations.filter((item) => item !== NOT_SURE), slug] : destinations.filter((item) => item !== slug);
		if (errors.destinations) errors = { ...errors, destinations: undefined };
	}
	const clamp = (value: number, min: number) => Math.min(MAX_TRAVELLERS, Math.max(min, Number.isFinite(value) ? Math.round(value) : min));

	const FIELD_IDS: Record<HeroEnquiryField, string> = { destinations: 'hero-places', travel_month: 'hero-month', adults: 'hero-party', children: 'hero-party', full_name: 'hero-name', email: 'hero-email', phone: 'hero-phone' };
	async function validate() {
		errors = validateHeroEnquiry(values());
		const first = (Object.keys(errors) as HeroEnquiryField[]).find((key) => errors[key]);
		if (!first) return true;
		await tick();
		document.getElementById(FIELD_IDS[first])?.focus();
		return false;
	}

	function reset() {
		sentAgain = true;
		destinations = [];
		month = '';
		adults = 2;
		children = 0;
		name = '';
		email = '';
		phone = '';
		errors = {};
	}

	// After a failed post (with or without JavaScript), the visitor's answers come back.
	$effect(() => {
		const saved = form?.values;
		if (!saved) return;
		destinations = saved.destinations.filter((slug) => slug === NOT_SURE || countries.some((country) => country.slug === slug));
		month = months.some((item) => item.value === saved.travel_month) || saved.travel_month === NOT_SURE ? saved.travel_month : '';
		adults = clamp(Number(saved.adults), 1);
		children = clamp(Number(saved.children), 0);
		name = saved.full_name;
		email = saved.email;
		dialCode = saved.dial_code;
		phone = saved.phone;
		errors = form?.errors ?? {};
	});

	onMount(() => {
		ready = true;
		// The two menus close on a click elsewhere or on Escape, one at a time.
		const outside = (event: PointerEvent) => {
			for (const menu of card?.querySelectorAll('details[open]') ?? []) if (!menu.contains(event.target as Node)) (menu as HTMLDetailsElement).open = false;
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			const menu = card?.querySelector('details[open]') as HTMLDetailsElement | null;
			if (!menu) return;
			menu.open = false;
			menu.querySelector('summary')?.focus();
		};
		document.addEventListener('pointerdown', outside);
		document.addEventListener('keydown', escape);
		return () => {
			document.removeEventListener('pointerdown', outside);
			document.removeEventListener('keydown', escape);
		};
	});
</script>

<section class="home-hero" aria-label="Plan your safari">
	<img class="hero-photo" src={safeUrl(String(current.image_url), PHOTO.balloonPlains)} alt="Safari landscape" fetchpriority="high" width="1920" height="1088" style={`object-fit:${['contain', 'scale-down'].includes(fit) ? fit : 'cover'}`} />
	<div class="hero-shade" aria-hidden="true"></div>
	<div class={['home-container', 'hero-grid', !canEnquire && 'without-form']}>
		<div class="hero-copy">
			<h1 data-motion="hero">{title}{#if highlight}<span class="text-sun"> {highlight}</span>{/if}</h1>
			{#if subtitle}<p class="hero-description" data-motion="hero" data-motion-delay="0.08">{subtitle}</p>{/if}
			{#if slides.length > 1}
				<div class="slide-nav">
					<Button variant="outline" size="icon" class="bg-white/10 text-white" aria-label="Previous hero photo" onclick={() => (index = (index - 1 + slides.length) % slides.length)}><ChevronLeft class="size-4" /></Button>
					<span>{(index % slides.length) + 1} / {slides.length}</span>
					<Button variant="outline" size="icon" class="bg-white/10 text-white" aria-label="Next hero photo" onclick={() => (index = (index + 1) % slides.length)}><ChevronRight class="size-4" /></Button>
				</div>
			{/if}
		</div>

		{#if canEnquire}
			<!-- Links to the quote form ("/#request-quote") from the menus and other pages land here. -->
			<aside id="plan-form" class="hero-card" aria-labelledby="hero-form-title" data-motion="hero" data-motion-delay="0.14" bind:this={card}>
				<span id="request-quote" class="quote-anchor" aria-hidden="true"></span>
				<h2 id="hero-form-title">Let’s find your perfect safari</h2>
				<p class="card-intro">Tell us a little about your dream trip.</p>

				{#if form?.success && !sentAgain}
					<div role="status" class="done">
						<span class="done-mark"><Check strokeWidth={2.6} /></span>
						<p>{form.message}</p>
						<button type="button" onclick={reset}>Send another request</button>
					</div>
				{:else}
					<form
						method="POST"
						action="?/heroEnquire#plan-form"
						novalidate
						use:enhance={async ({ cancel }) => {
							placesOpen = false;
							partyOpen = false;
							if (!(await validate())) return cancel();
							sending = true;
							return async ({ result, update }) => {
								try {
									await update({ reset: false, invalidateAll: false });
									if (result.type === 'success' && result.data?.success) {
										idempotencyKey = newTransactionId();
										sentAgain = false;
										trackEvent('form_submitted', { form_name: 'homepage_hero', lead_source: 'enquiry_form', transaction_id: newTransactionId() });
									}
								} finally {
									sending = false;
								}
							};
						}}
					>
						{#if form?.message && !form.success}<p role="alert" class="alert">{form.message}</p>{/if}

						<div class="field">
							<span class="label" id="hero-places-label">Destination</span>
							<details class="menu" bind:open={placesOpen}>
								<summary id="hero-places" class="control" aria-labelledby="hero-places-label hero-places-value" data-invalid={errors.destinations ? '' : undefined} aria-describedby={errors.destinations ? 'hero-places-error' : undefined}>
									<span id="hero-places-value" class={['value', !destinations.length && 'empty']}>
										{#if notSure}{NOT_SURE_LABEL}
										{:else if chosen.length}
											<span class="flags" aria-hidden="true">{#each chosen.slice(0, 3) as country (country.slug)}{#if country.flag}<img src={country.flag} alt="" width="20" height="15" />{/if}{/each}</span>
											<span class="names">{chosen.map((country) => country.name).join(', ')}</span>
										{:else}Choose destinations{/if}
									</span>
									<ChevronDown class="chev" aria-hidden="true" />
								</summary>
								<fieldset class="panel">
									<legend class="sr-only">Destinations</legend>
									{#each countries as country (country.slug)}
										<label class="row">
											<input type="checkbox" name="destination" value={country.slug} checked={destinations.includes(country.slug)} onchange={(event) => pick(country.slug, event.currentTarget.checked)} />
											{#if country.flag}<img src={country.flag} alt="" width="24" height="18" loading="lazy" />{/if}
											<span class="row-name">{country.name}</span>
											<span class="box" aria-hidden="true"><Check strokeWidth={3} /></span>
										</label>
									{/each}
									<label class="row unsure">
										<input type="checkbox" name="destination" value={NOT_SURE} checked={notSure} onchange={(event) => pick(NOT_SURE, event.currentTarget.checked)} />
										<span class="row-name">{NOT_SURE_LABEL}</span>
										<span class="box" aria-hidden="true"><Check strokeWidth={3} /></span>
									</label>
									{#if ready}<button type="button" class="panel-done" onclick={() => (placesOpen = false)}>Done</button>{/if}
								</fieldset>
							</details>
							{#if errors.destinations}<p id="hero-places-error" class="error">{errors.destinations}</p>{/if}
						</div>

						<div class="pair">
							<div class="field">
								<label class="label" for="hero-month">Travel month</label>
								<div class="select-wrap">
									<select id="hero-month" name="travel_month" class={['control', !month && 'empty']} bind:value={month} aria-invalid={errors.travel_month ? 'true' : undefined} aria-describedby={errors.travel_month ? 'hero-month-error' : undefined} onchange={() => errors.travel_month && (errors = { ...errors, travel_month: undefined })}>
										<option value="" disabled>Pick a month</option>
										{#each months as item (item.value)}<option value={item.value}>{item.label}</option>{/each}
										<option value={NOT_SURE}>{NOT_SURE_LABEL}</option>
									</select>
									<ChevronDown class="chev" aria-hidden="true" />
								</div>
								{#if errors.travel_month}<p id="hero-month-error" class="error">{errors.travel_month}</p>{/if}
							</div>

							<div class="field">
								<span class="label" id="hero-party-label">Travelers</span>
								<details class="menu" bind:open={partyOpen}>
									<summary id="hero-party" class="control" aria-labelledby="hero-party-label hero-party-value" data-invalid={errors.adults || errors.children ? '' : undefined} aria-describedby={errors.adults || errors.children ? 'hero-party-error' : undefined}>
										<span id="hero-party-value" class="value"><span class="party-long">{party}</span><span class="party-short">{adults + children} {adults + children === 1 ? 'traveler' : 'travelers'}</span></span>
										<ChevronDown class="chev" aria-hidden="true" />
									</summary>
									<fieldset class="panel party">
										<legend class="sr-only">Travelers</legend>
										{#each [{ key: 'adults', label: 'Adults', min: 1 }, { key: 'children', label: 'Children', min: 0 }] as row (row.key)}
											{@const count = row.key === 'adults' ? adults : children}
											{@const set = (value: number) => (row.key === 'adults' ? (adults = clamp(value, row.min)) : (children = clamp(value, row.min)))}
											<div class="stepper">
												<label for={`hero-${row.key}`}>{row.label}</label>
												{#if ready}<button type="button" aria-label={`Fewer ${row.label.toLowerCase()}`} disabled={count <= row.min} onclick={() => set(count - 1)}><Minus /></button>{/if}
												<input id={`hero-${row.key}`} name={row.key} type="number" inputmode="numeric" min={row.min} max={MAX_TRAVELLERS} value={count} onchange={(event) => set(Number(event.currentTarget.value))} />
												{#if ready}<button type="button" aria-label={`More ${row.label.toLowerCase()}`} disabled={count >= MAX_TRAVELLERS} onclick={() => set(count + 1)}><Plus /></button>{/if}
											</div>
										{/each}
										{#if ready}<button type="button" class="panel-done" onclick={() => (partyOpen = false)}>Done</button>{/if}
									</fieldset>
								</details>
								{#if errors.adults || errors.children}<p id="hero-party-error" class="error">{errors.adults ?? errors.children}</p>{/if}
							</div>
						</div>

						<div class="field">
							<label class="label" for="hero-name">Full name</label>
							<input id="hero-name" class="control" name="full_name" bind:value={name} maxlength={100} autocomplete="name" placeholder="Your full name" aria-invalid={errors.full_name ? 'true' : undefined} aria-describedby={errors.full_name ? 'hero-name-error' : undefined} />
							{#if errors.full_name}<p id="hero-name-error" class="error">{errors.full_name}</p>{/if}
						</div>
						<div class="field">
							<label class="label" for="hero-email">Email</label>
							<input id="hero-email" class="control" name="email" type="email" bind:value={email} maxlength={254} autocomplete="email" placeholder="you@email.com" aria-invalid={errors.email ? 'true' : undefined} aria-describedby={errors.email ? 'hero-email-error' : undefined} />
							{#if errors.email}<p id="hero-email-error" class="error">{errors.email}</p>{/if}
						</div>
						<div class="field">
							<label class="label" for="hero-phone">Phone / WhatsApp <span class="hint">(optional)</span></label>
							<PhoneField id="hero-phone" bind:dialCode bind:phone invalid={Boolean(errors.phone)} describedby={errors.phone ? 'hero-phone-error' : undefined} />
							{#if errors.phone}<p id="hero-phone-error" class="error">{errors.phone}</p>{/if}
						</div>

						<input type="hidden" name="idempotency_key" value={idempotencyKey} />
						<div class="hidden" aria-hidden="true"><label for="hero-website">Website</label><input id="hero-website" name="website" tabindex="-1" autocomplete="off" /></div>

						<button type="submit" class="submit" disabled={sending}>{sending ? 'Sending…' : 'Get my safari ideas'}<ArrowRight aria-hidden="true" /></button>
						<p class="note">Personalised recommendations from our local safari experts.</p>
					</form>
				{/if}
			</aside>
		{/if}
	</div>
</section>

<style>
	.home-hero { position: relative; isolation: isolate; background: var(--navy); color: white; overflow: hidden; }
	.hero-photo, .hero-shade { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-position: 60% center; }
	/* Deep behind the words on the left, thinning towards the card. */
	.hero-shade { z-index: -1; background: linear-gradient(90deg, rgb(20 18 15 / .78) 0%, rgb(20 18 15 / .6) 30%, rgb(20 18 15 / .38) 55%, rgb(20 18 15 / .26) 100%), linear-gradient(0deg, rgb(20 18 15 / .4) 0%, rgb(20 18 15 / 0) 35%); }
	.hero-grid { display: grid; grid-template-columns: minmax(0, 1fr) 420px; align-items: center; gap: 64px; min-height: clamp(600px, 84svh, 760px); padding-block: 48px; }
	.hero-grid.without-form { grid-template-columns: 1fr; min-height: 560px; }
	.hero-copy { max-width: 640px; }
	h1 { font-size: var(--text-display); line-height: 1.02; text-wrap: balance; }
	.hero-description { max-width: 50ch; margin-top: 20px; font-size: var(--text-lead); line-height: 1.65; color: rgb(255 255 255 / .9); }
	.slide-nav { display: flex; align-items: center; gap: 12px; margin-top: 28px; font-size: var(--text-xs); color: rgb(255 255 255 / .8); }

	/* The card: white, the site's 12px corners, every control 46px. */
	.hero-card { position: relative; scroll-margin-top: 110px; padding: 24px; border-radius: var(--radius-surface); background: white; color: var(--navy); box-shadow: 0 30px 70px -30px rgb(0 0 0 / .55); }
	.quote-anchor { position: absolute; top: 0; left: 0; width: 0; height: 0; }
	.hero-card h2 { font-family: var(--font-display); font-size: var(--text-xl); font-weight: 600; line-height: 1.2; letter-spacing: -.02em; }
	.card-intro { margin-top: 4px; font-size: var(--text-sm); color: var(--muted-foreground); }
	form { display: grid; gap: 12px; margin-top: 18px; container-type: inline-size; }
	.alert { padding: 10px 12px; border: 1px solid color-mix(in oklch, var(--destructive) 40%, transparent); border-radius: var(--radius-control); background: color-mix(in oklch, var(--destructive) 6%, white); font-size: var(--text-sm); color: var(--destructive); }
	.field { position: relative; display: grid; gap: 6px; min-width: 0; }
	.label { font-size: var(--text-sm); font-weight: 600; color: var(--navy); }
	.hint { font-weight: 400; color: var(--muted-foreground); }
	.error { font-size: var(--text-xs); font-weight: 500; color: var(--destructive); }
	.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
	.party-short { display: none; }
	@container (max-width: 380px) { .party-long { display: none; } .party-short { display: inline; } }
	@container (max-width: 250px) { .pair { grid-template-columns: 1fr; } }

	.control { display: flex; align-items: center; width: 100%; height: 46px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.3 var(--font-sans); transition: border-color 160ms ease, box-shadow 160ms ease; }
	.control::placeholder { color: var(--muted-foreground); font-weight: 400; }
	.control:focus, .control:focus-visible { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	.control[aria-invalid='true'], .control[data-invalid] { border-color: var(--destructive); }
	@media (hover: hover) and (pointer: fine) { summary.control:hover, select.control:hover { border-color: color-mix(in oklch, var(--navy) 35%, transparent); } }

	.select-wrap { position: relative; }
	select.control { padding-right: 30px; appearance: none; cursor: pointer; }
	select.control.empty { color: var(--muted-foreground); font-weight: 400; }
	select option { color: var(--navy); }
	.select-wrap :global(.chev) { position: absolute; top: 50%; right: 10px; translate: 0 -50%; pointer-events: none; }
	:global(.hero-card .chev) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: rotate 180ms ease; }

	/* The two menus: a summary that looks like a field, a panel that opens over the fields below. */
	.menu { position: relative; }
	summary.control { gap: 8px; justify-content: space-between; list-style: none; cursor: pointer; user-select: none; }
	summary::-webkit-details-marker { display: none; }
	.menu[open] > summary { border-color: var(--sun); }
	.menu[open] > summary :global(.chev) { rotate: 180deg; }
	.value { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; overflow: hidden; white-space: nowrap; }
	.value.empty { color: var(--muted-foreground); font-weight: 400; }
	.names { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.flags { display: flex; flex: none; }
	.flags img, .row img { flex: none; object-fit: cover; border-radius: 2px; box-shadow: 0 0 0 1px rgb(0 0 0 / .08); }
	.flags img { width: 20px; height: 15px; }
	.flags img + img { margin-left: -5px; box-shadow: 0 0 0 1.5px white; }
	.panel { position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; right: 0; display: grid; gap: 2px; max-height: 300px; margin: 0; padding: 6px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-surface); background: white; box-shadow: 0 18px 40px -16px rgb(20 18 15 / .35); animation: drop 160ms cubic-bezier(0.22, 1, 0.36, 1); }
	@keyframes drop { from { opacity: 0; transform: translateY(-4px); } }
	.row { position: relative; display: flex; align-items: center; gap: 10px; min-height: 42px; padding: 0 10px; border-radius: 6px; font-size: var(--text-sm); font-weight: 500; cursor: pointer; }
	.row input { position: absolute; opacity: 0; pointer-events: none; }
	.row img { width: 24px; height: 18px; }
	.row-name { flex: 1; min-width: 0; }
	.unsure { margin-top: 4px; border-top: 1px solid var(--border); border-radius: 0 0 6px 6px; padding-top: 2px; }
	.box { display: grid; flex: none; place-items: center; width: 18px; height: 18px; border: 1px solid color-mix(in oklch, var(--navy) 30%, transparent); border-radius: 4px; background: white; color: transparent; }
	.box :global(svg) { width: 12px; height: 12px; }
	.row:has(input:checked) { background: color-mix(in oklch, var(--sun) 14%, white); font-weight: 600; }
	.row:has(input:checked) .box { border-color: var(--navy); background: var(--navy); color: white; }
	.row:has(input:focus-visible) { outline: 2px solid var(--sun); outline-offset: -2px; }
	@media (hover: hover) and (pointer: fine) { .row:hover { background: var(--secondary); } .row:has(input:checked):hover { background: color-mix(in oklch, var(--sun) 20%, white); } }
	.panel-done { justify-self: end; min-height: 36px; margin-top: 4px; padding: 0 14px; border: 0; border-radius: var(--radius-control); background: var(--navy); color: white; font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }

	.party { left: auto; width: max(100%, 240px); gap: 4px; padding: 10px; }
	.stepper { display: grid; grid-template-columns: 1fr 34px 44px 34px; align-items: center; gap: 6px; min-height: 44px; }
	.stepper label { font-size: var(--text-sm); font-weight: 600; }
	.stepper button { display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); cursor: pointer; transition: border-color 160ms ease, scale 120ms ease; }
	.stepper button :global(svg) { width: 14px; height: 14px; }
	.stepper button:active:not(:disabled) { scale: .94; }
	.stepper button:disabled { opacity: .4; cursor: default; }
	@media (hover: hover) and (pointer: fine) { .stepper button:not(:disabled):hover { border-color: var(--sun); } }
	.stepper input { width: 100%; height: 34px; padding: 0; border: 0; background: none; color: var(--navy); font: 700 var(--text-base)/1 var(--font-sans); text-align: center; font-variant-numeric: tabular-nums; appearance: textfield; -moz-appearance: textfield; }
	.stepper input::-webkit-inner-spin-button, .stepper input::-webkit-outer-spin-button { appearance: none; margin: 0; }
	.stepper input:focus-visible { outline: 2px solid var(--sun); border-radius: 6px; }

	.submit { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 50px; margin-top: 4px; padding: 0 20px; border: 0; border-radius: var(--radius-control); background: var(--sun); color: var(--navy); font: 700 var(--text-base)/1 var(--font-sans); cursor: pointer; transition: background-color 160ms ease, scale 120ms ease; }
	.submit :global(svg) { width: 18px; height: 18px; transition: translate 180ms ease; }
	.submit:active:not(:disabled) { scale: .985; }
	.submit:disabled { opacity: .7; cursor: progress; }
	@media (hover: hover) and (pointer: fine) { .submit:hover { background: color-mix(in oklab, var(--sun) 90%, black); } .submit:hover :global(svg) { translate: 3px 0; } }
	.submit:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
	.note { margin-top: -2px; text-align: center; font-size: var(--text-xs); color: var(--muted-foreground); }

	.done { display: grid; justify-items: center; gap: 10px; margin-top: 18px; padding: 24px 16px; border-radius: var(--radius-control); background: color-mix(in oklch, var(--sun) 12%, white); text-align: center; font-size: var(--text-sm); line-height: 1.6; }
	.done-mark { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--sun); color: var(--navy); }
	.done-mark :global(svg) { width: 20px; height: 20px; }
	.done button { min-height: 44px; padding: 0 16px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }

	@media (prefers-reduced-motion: reduce) { .panel { animation: none; } :global(.hero-card .chev), .submit :global(svg) { transition: none; } }
	@media (max-width: 1100px) { .hero-grid { grid-template-columns: minmax(0, 1fr) 390px; gap: 40px; } .hero-card { padding: 22px 20px; } }
	@media (max-width: 900px) {
		.hero-grid { grid-template-columns: 1fr; gap: 32px; min-height: 0; padding-block: 48px 40px; }
		.hero-card { width: 100%; max-width: 560px; }
		.hero-shade { background: linear-gradient(180deg, rgb(20 18 15 / .62), rgb(20 18 15 / .5) 45%, rgb(20 18 15 / .66)); }
	}
	@media (max-width: 639px) {
		.hero-grid { gap: 18px; padding-block: 24px 20px; }
		h1 { font-size: var(--text-3xl); line-height: 1.08; }
		/* The paragraph stays on tablets and up; on a phone the form comes first. */
		.hero-description { display: none; }
		.pair { gap: 8px; }
		.hero-card { padding: 20px 16px; }
		form { gap: 10px; margin-top: 16px; }
		.field { gap: 4px; }
		.control, .hero-card :global(.phone-field input), .hero-card :global(.phone-field .dial) { height: 44px; min-height: 44px; }
		.control, .stepper input { font-size: 16px; }
	}
</style>
