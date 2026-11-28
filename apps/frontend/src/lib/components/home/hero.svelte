<script lang="ts">
	/**
	 * The home page hero: the photograph, the headline, and a short card (where
	 * and when). The button carries both answers into the planner popup, which
	 * asks the rest. Without JavaScript the same form opens /plan-my-trip with
	 * them. On phones the photo stays clear and the card overlaps its foot.
	 */
	import { onMount } from 'svelte';
	import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight } from '@lucide/svelte';
	import TravelWhen from '$lib/components/forms/travel-when.svelte';
	import { Button } from '$lib/components/ui/button';
	import { PHOTO } from '$lib/media-photos';
	import { safeUrl, textContent } from '$lib/home-content';
	import { NOT_SURE, NOT_SURE_LABEL } from '$lib/planner/options';
	import { PLANNER_PATH } from '$lib/planner/plan-href';
	import { openPlanner } from '$lib/planner/planner-dialog.svelte';
	import type { PlannerCountry } from '$lib/planner/prefill';
	import type { HomepageSection } from '$lib/types/api';

	let { section, canEnquire = true, countries = [] }: { section: HomepageSection; canEnquire?: boolean; countries?: PlannerCountry[] } = $props();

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
		query.set('from', 'home_hero');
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
			document.getElementById('hero-places')?.focus();
		};
		document.addEventListener('pointerdown', outside);
		document.addEventListener('keydown', escape);
		return () => {
			document.removeEventListener('pointerdown', outside);
			document.removeEventListener('keydown', escape);
		};
	});
</script>

<section class={['home-hero', !canEnquire && 'without-form']} aria-label="Plan your safari">
	<img class="hero-photo" src={safeUrl(String(current.image_url), PHOTO.balloonPlains)} alt="Safari landscape" fetchpriority="high" width="1920" height="1088" style={`object-fit:${['contain', 'scale-down'].includes(fit) ? fit : 'cover'}`} />
	<div class="hero-shade" aria-hidden="true"></div>
	<div class="home-container hero-grid">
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

				<form method="GET" action={PLANNER_PATH} onsubmit={continueToPlanner}>
					<div class="field">
						<span class="label" id="hero-places-label">Destination</span>
						<details class="menu" bind:open={placesOpen}>
							<summary id="hero-places" class="control" aria-labelledby="hero-places-label hero-places-value">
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
						<span class="label" id="hero-when-label">Travel date</span>
						<TravelWhen id="hero-when" bind:date={travelDate} bind:month={travelMonth} labelledby="hero-when-label" dateName="date" monthName="month" />
					</div>

					<input type="hidden" name="from" value="home_hero" />
					<button type="submit" class="submit" data-cta="plan_my_trip" data-cta-location="home_hero">Get my safari ideas<ArrowRight aria-hidden="true" /></button>
					<p class="note">Personalised recommendations from our local safari experts.</p>
				</form>
			</aside>
		{/if}
	</div>
</section>

<style>
	.home-hero { position: relative; isolation: isolate; background: var(--navy); color: white; overflow: hidden; }
	.hero-photo, .hero-shade { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-position: 60% center; }
	/* Deep behind the words on the left, thinning towards the card. */
	.hero-shade { z-index: -1; background: linear-gradient(90deg, rgb(20 18 15 / .78) 0%, rgb(20 18 15 / .6) 30%, rgb(20 18 15 / .38) 55%, rgb(20 18 15 / .26) 100%), linear-gradient(0deg, rgb(20 18 15 / .4) 0%, rgb(20 18 15 / 0) 35%); }
	.hero-grid { display: grid; grid-template-columns: minmax(0, 1fr) 400px; align-items: center; gap: 64px; min-height: clamp(560px, 78svh, 720px); padding-block: 48px; }
	.without-form .hero-grid { grid-template-columns: 1fr; }
	.hero-copy { max-width: 640px; }
	h1 { font-size: var(--text-display); line-height: 1.02; text-wrap: balance; }
	.hero-description { max-width: 50ch; margin-top: 20px; font-size: var(--text-lead); line-height: 1.65; color: rgb(255 255 255 / .9); }
	.slide-nav { display: flex; align-items: center; gap: 12px; margin-top: 28px; font-size: var(--text-xs); color: rgb(255 255 255 / .8); }

	/* The card: white, the site's 12px corners, two fields and the button. */
	.hero-card { position: relative; scroll-margin-top: 110px; padding: 24px; border-radius: var(--radius-surface); background: white; color: var(--navy); box-shadow: 0 30px 70px -30px rgb(0 0 0 / .55); }
	.quote-anchor { position: absolute; top: 0; left: 0; width: 0; height: 0; }
	.hero-card h2 { font-family: var(--font-display); font-size: var(--text-xl); font-weight: 600; line-height: 1.2; letter-spacing: -.02em; }
	.card-intro { margin-top: 4px; font-size: var(--text-sm); color: var(--muted-foreground); }
	form { display: grid; gap: 14px; margin-top: 18px; }
	.field { position: relative; display: grid; gap: 6px; min-width: 0; }
	.label { font-size: var(--text-sm); font-weight: 600; color: var(--navy); }

	.control { display: flex; align-items: center; width: 100%; height: 46px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.3 var(--font-sans); transition: border-color 160ms ease, box-shadow 160ms ease; }
	.control:focus-visible { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	@media (hover: hover) and (pointer: fine) { summary.control:hover { border-color: color-mix(in oklch, var(--navy) 35%, transparent); } }
	:global(.hero-card .chev) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: rotate 180ms ease; }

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
	.note { margin-top: -4px; text-align: center; font-size: var(--text-xs); color: var(--muted-foreground); }

	@media (prefers-reduced-motion: reduce) { .panel { animation: none; } :global(.hero-card .chev), .submit :global(svg) { transition: none; } }
	@media (max-width: 1100px) { .hero-grid { grid-template-columns: minmax(0, 1fr) 380px; gap: 40px; } .hero-card { padding: 22px 20px; } }

	/*
	 * Tablets and phones: the photo stays clear with only the title on it, and
	 * the card overlaps its foot onto the page. The container steps aside
	 * (display: contents) so photo, title and card share one grid.
	 */
	@media (max-width: 900px) {
		.home-hero { --gutter: 8vw; --overlap: 88px; display: grid; grid-template-columns: var(--gutter) minmax(0, 1fr) var(--gutter); grid-template-rows: auto var(--overlap) auto; background: var(--background); color: var(--navy); }
		.hero-grid { display: contents; }
		.hero-photo, .hero-shade { position: relative; inset: auto; z-index: 0; grid-column: 1 / -1; grid-row: 1 / 3; }
		.hero-shade { z-index: 1; background: linear-gradient(180deg, rgb(20 18 15 / .55) 0%, rgb(20 18 15 / .3) 45%, rgb(20 18 15 / .12) 100%); }
		.hero-copy { position: relative; z-index: 2; grid-column: 2; grid-row: 1; justify-self: center; display: grid; align-content: start; justify-items: center; min-height: 230px; max-width: 600px; padding: 32px 0 24px; color: white; text-align: center; }
		.hero-card { position: relative; z-index: 3; grid-column: 2; grid-row: 2 / 4; justify-self: center; width: 100%; max-width: 520px; margin-bottom: 32px; border: 1px solid var(--border); box-shadow: 0 24px 50px -28px rgb(20 18 15 / .45); }
		.without-form { grid-template-rows: auto; }
		.without-form .hero-photo, .without-form .hero-shade { grid-row: 1; }
		.without-form .hero-copy { padding-bottom: 40px; }
	}
	@media (max-width: 767px) { .home-hero { --gutter: 5vw; } }
	@media (max-width: 639px) {
		.home-hero { --overlap: 96px; }
		.hero-copy { min-height: 236px; padding-top: 30px; }
		h1 { font-size: var(--text-3xl); line-height: 1.08; }
		/* On a phone the paragraph and the card's intro give way to the form. */
		.hero-description, .card-intro { display: none; }
		.hero-card { padding: 20px 16px; margin-bottom: 24px; --when-height: 44px; }
		.hero-card h2 { font-size: var(--text-lg); }
		form { gap: 12px; margin-top: 14px; }
		.field { gap: 4px; }
		.control { height: 44px; font-size: 16px; }
	}
</style>
