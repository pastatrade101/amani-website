<script lang="ts">
	/**
	 * The hero's short card (where and when), on the home page and the tours
	 * page. The button carries both answers into the planner popup, which asks
	 * the rest; without JavaScript the same form opens /plan-my-trip with them.
	 * `from` names the page for the planner and analytics, `idPrefix` keeps the
	 * ids apart, and `anchors` adds the ids the menus' quote links land on
	 * (home only: elsewhere the enquiry section owns #request-quote).
	 */
	import { onMount } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { ArrowRight, Check, ChevronDown } from '@lucide/svelte';
	import TravelWhen from '$lib/components/forms/travel-when.svelte';
	import { NOT_SURE, NOT_SURE_LABEL } from '$lib/planner/options';
	import { PLANNER_PATH } from '$lib/planner/plan-href';
	import { openPlanner } from '$lib/planner/planner-dialog.svelte';
	import type { PlannerCountry } from '$lib/planner/prefill';

	let {
		countries = [],
		from = 'home_hero',
		idPrefix = 'hero',
		anchors = false,
		class: className = '',
		...rest
	}: { countries?: PlannerCountry[]; from?: string; idPrefix?: string; anchors?: boolean; class?: string } & HTMLAttributes<HTMLElement> = $props();

	// The two answers.
	let destinations = $state<string[]>([]);
	let travelDate = $state('');
	let travelMonth = $state('');
	let placesOpen = $state(false);
	let card = $state<HTMLElement | null>(null);
	let chosen = $derived(countries.filter((country) => destinations.includes(country.slug)));
	let notSure = $derived(destinations.includes(NOT_SURE));

	// "Not sure yet" stands alone: choosing it clears the countries, and a country clears it.
	function pick(slug: string, on: boolean) {
		if (slug === NOT_SURE) destinations = on ? [NOT_SURE] : [];
		else destinations = on ? [...destinations.filter((item) => item !== NOT_SURE), slug] : destinations.filter((item) => item !== slug);
	}

	// On to the planner popup, with what was chosen here already filled in.
	function continueToPlanner(event: SubmitEvent) {
		event.preventDefault();
		placesOpen = false;
		const query = new URLSearchParams();
		for (const slug of destinations) query.append('country', slug);
		if (travelDate) query.set('date', travelDate);
		else if (travelMonth) query.set('month', travelMonth);
		query.set('from', from);
		openPlanner(`?${query}`);
	}

	onMount(() => {
		// Boxes ticked before the page finished loading still count.
		const early = [...(card?.querySelectorAll<HTMLInputElement>('input[name="country"]:checked') ?? [])].map((box) => box.value);
		if (early.length && !destinations.length) destinations = early.includes(NOT_SURE) ? [NOT_SURE] : early;

		// The destination menu closes on a click elsewhere or on Escape.
		const outside = (event: PointerEvent) => {
			const menu = card?.querySelector('details[open]');
			if (menu && !menu.contains(event.target as Node)) placesOpen = false;
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || !placesOpen) return;
			placesOpen = false;
			document.getElementById(`${idPrefix}-places`)?.focus();
		};
		document.addEventListener('pointerdown', outside);
		document.addEventListener('keydown', escape);
		return () => {
			document.removeEventListener('pointerdown', outside);
			document.removeEventListener('keydown', escape);
		};
	});
</script>

<aside {...rest} id={anchors ? 'plan-form' : undefined} class={['plan-card', className]} aria-labelledby={`${idPrefix}-form-title`} bind:this={card}>
	<!-- Links to the quote form ("/#request-quote") from the menus and other pages land here. -->
	{#if anchors}<span id="request-quote" class="quote-anchor" aria-hidden="true"></span>{/if}
	<h2 id={`${idPrefix}-form-title`}>Let’s find your perfect safari</h2>
	<p class="card-intro">Tell us a little about your dream trip.</p>

	<form method="GET" action={PLANNER_PATH} onsubmit={continueToPlanner}>
		<div class="field">
			<span class="label" id={`${idPrefix}-places-label`}>Destination</span>
			<details class="menu" bind:open={placesOpen}>
				<summary id={`${idPrefix}-places`} class="control" aria-labelledby={`${idPrefix}-places-label ${idPrefix}-places-value`}>
					<span id={`${idPrefix}-places-value`} class={['value', !destinations.length && 'empty']}>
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
							<input type="checkbox" name="country" value={country.slug} checked={destinations.includes(country.slug)} onchange={(event) => pick(country.slug, event.currentTarget.checked)} />
							{#if country.flag}<img src={country.flag} alt="" width="24" height="18" loading="lazy" />{/if}
							<span class="row-name">{country.name}</span>
							<span class="box" aria-hidden="true"><Check strokeWidth={3} /></span>
						</label>
					{/each}
					<label class="row unsure">
						<input type="checkbox" name="country" value={NOT_SURE} checked={notSure} onchange={(event) => pick(NOT_SURE, event.currentTarget.checked)} />
						<span class="row-name">{NOT_SURE_LABEL}</span>
						<span class="box" aria-hidden="true"><Check strokeWidth={3} /></span>
					</label>
					<button type="button" class="panel-done" onclick={() => (placesOpen = false)}>Done</button>
				</fieldset>
			</details>
		</div>

		<div class="field">
			<span class="label" id={`${idPrefix}-when-label`}>Travel date</span>
			<TravelWhen id={`${idPrefix}-when`} bind:date={travelDate} bind:month={travelMonth} labelledby={`${idPrefix}-when-label`} dateName="date" monthName="month" />
		</div>

		<input type="hidden" name="from" value={from} />
		<button type="submit" class="submit" data-cta="plan_my_trip" data-cta-location={from}>Design My Africa Safari<ArrowRight aria-hidden="true" /></button>
		<p class="note">Personalised recommendations from our local safari experts.</p>
	</form>
</aside>

<style>
	/* The card: white, the site's 12px corners, two fields and the button. */
	.plan-card { position: relative; scroll-margin-top: 110px; padding: 24px; border-radius: var(--radius-surface); background: white; color: var(--navy); text-align: left; box-shadow: 0 30px 70px -30px rgb(0 0 0 / .55); }
	.quote-anchor { position: absolute; top: 0; left: 0; width: 0; height: 0; }
	h2 { margin: 0; font-family: var(--font-display); font-size: var(--text-xl); font-weight: 600; line-height: 1.2; letter-spacing: -.02em; }
	.card-intro { margin: 4px 0 0; font-size: var(--text-sm); color: var(--muted-foreground); }
	form { display: grid; gap: 14px; margin-top: 18px; }
	.field { position: relative; display: grid; gap: 6px; min-width: 0; }
	.label { font-size: var(--text-sm); font-weight: 600; color: var(--navy); }

	.control { display: flex; align-items: center; width: 100%; height: 46px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.3 var(--font-sans); transition: border-color 160ms ease, box-shadow 160ms ease; }
	.control:focus-visible { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	@media (hover: hover) and (pointer: fine) { summary.control:hover { border-color: color-mix(in oklch, var(--navy) 35%, transparent); } }
	.plan-card :global(.chev) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: rotate 180ms ease; }

	/* The destination menu: a summary that looks like a field, a panel over what follows. */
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
	.unsure { margin-top: 4px; padding-top: 2px; border-top: 1px solid var(--border); border-radius: 0 0 6px 6px; }
	.box { display: grid; flex: none; place-items: center; width: 18px; height: 18px; border: 1px solid color-mix(in oklch, var(--navy) 30%, transparent); border-radius: 4px; background: white; color: transparent; }
	.box :global(svg) { width: 12px; height: 12px; }
	.row:has(input:checked) { background: color-mix(in oklch, var(--sun) 14%, white); font-weight: 600; }
	.row:has(input:checked) .box { border-color: var(--navy); background: var(--navy); color: white; }
	.row:has(input:focus-visible) { outline: 2px solid var(--sun); outline-offset: -2px; }
	@media (hover: hover) and (pointer: fine) { .row:hover { background: var(--secondary); } .row:has(input:checked):hover { background: color-mix(in oklch, var(--sun) 20%, white); } }
	.panel-done { justify-self: end; min-height: 36px; margin-top: 4px; padding: 0 14px; border: 0; border-radius: var(--radius-control); background: var(--navy); color: white; font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }

	.submit { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 50px; margin-top: 2px; padding: 0 20px; border: 0; border-radius: var(--radius-control); background: var(--sun); color: var(--navy); font: 700 var(--text-base)/1 var(--font-sans); cursor: pointer; transition: background-color 160ms ease, scale 120ms ease; }
	.submit :global(svg) { width: 18px; height: 18px; transition: translate 180ms ease; }
	.submit:active { scale: .985; }
	.submit:focus-visible { outline: 2px solid var(--navy); outline-offset: 2px; }
	@media (hover: hover) and (pointer: fine) { .submit:hover { background: color-mix(in oklab, var(--sun) 90%, black); } .submit:hover :global(svg) { translate: 3px 0; } }
	.note { margin: -4px 0 0; text-align: center; font-size: var(--text-xs); color: var(--muted-foreground); }

	@media (prefers-reduced-motion: reduce) { .panel { animation: none; } .plan-card :global(.chev), .submit :global(svg) { transition: none; } }
	@media (max-width: 1100px) { .plan-card { padding: 22px 20px; } }
	/* On a phone the card's intro gives way to the form. */
	@media (max-width: 639px) {
		.plan-card { padding: 20px 16px; --when-height: 44px; }
		.card-intro { display: none; }
		h2 { font-size: var(--text-lg); }
		form { gap: 12px; margin-top: 14px; }
		.field { gap: 4px; }
		.control { height: 44px; font-size: 16px; }
	}
</style>
