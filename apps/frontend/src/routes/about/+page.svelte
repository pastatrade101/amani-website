<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	import Seo from '$lib/components/seo.svelte';
	import { ArrowRight, ArrowUpRight, Check } from '@lucide/svelte';
	import StarRow from '$lib/components/star-row.svelte';
	import PageHero from '$lib/components/page-hero.svelte';
	import { Button } from '$lib/components/ui/button';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import HomeReviews from '$lib/components/home/home-reviews.svelte';
	import { PHOTO } from '$lib/media-photos';
	import { GUIDE_PATH, safeUrl, textContent } from '$lib/home-content';
	import { refreshSections } from '$lib/homepage-refresh';
	import { planHref } from '$lib/planner/plan-href';
	import type { HomepageSection } from '$lib/types/api';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let interest = $state('');
	const chooseInterest = (name: string) => { interest = name; };

	// The homepage records this page reads. A switched-off section keeps its words
	// off this page too; the built-in copy stands in when the CMS has no row.
	const live = (key: string) => chrome.sections.find((s) => s.section_key === key && s.is_active !== false);
	const builtIn = (key: string) => refreshSections.find((s) => s.section_key === key);
	// Old records were written for another brand; the name on this site is always Key2africa.
	const brand = (text?: string | null) => String(text ?? '').trim();
	const list = <T,>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);

	let intro = $derived(live('company_intro') ?? builtIn('company_intro'));
	let trust = $derived(live('trust_features') ?? builtIn('trust_features'));
	let why = $derived(live('why_us'));
	let how = $derived(live('how_it_works'));
	let reviewsSection = $derived(live('reviews_section'));
	let canEnquire = $derived(chrome.visible.includes('enquiry'));

	let points = $derived(list<string>(intro?.extra_data?.points).map(brand).filter(Boolean));
	type Feature = { title?: string; text?: string };
	let features = $derived(list<Feature>(why?.extra_data?.features).filter((f) => f?.title?.trim()));
	let steps = $derived(list<Feature>(how?.extra_data?.steps).filter((s) => s?.title?.trim()));
	let teamPhoto = $derived(safeUrl(intro?.image_url, PHOTO.teamWithGuests));

	// "Tanzania is home. We also plan safaris in Kenya and Uganda."
	const and = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
	let home = $derived(data.regions[0]?.name ?? 'Tanzania');
	let abroad = $derived(data.regions.slice(1).map((r) => r.name));
	const placeWord = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;
	// Live counts, each a way into the catalogue.
	let catalogue = $derived([
		data.counts.tours ? { href: '/tours', label: `${data.counts.tours} of our safaris` } : null,
		data.counts.stays ? { href: '/stays', label: `${data.counts.stays} places to stay` } : null,
		data.counts.places ? { href: '/destinations', label: `${data.counts.places} parks and places` } : null
	].filter((item) => item !== null));
	let across = $derived(data.regions.length > 1 ? ` across ${and(data.regions.map((r) => r.name))}` : '');

	// The CMS's About page hero, when filled; the built-in photo and words otherwise.
	const builtInAlt = 'A Key2africa safari vehicle on the road above the Ngorongoro Crater';
	let heroPhotos = $derived(data.hero.photos.length ? data.hero.photos.map((photo) => ({ src: photo.src, alt: photo.alt || builtInAlt })) : [{ src: PHOTO.vehicleAbovePlains, alt: builtInAlt }]);
	let heroTitle = $derived(data.hero.title || 'The local team behind your safari');
	let heroIntro = $derived(data.hero.intro || 'Key2africa Tours and Safaris ltd is a safari company based in Arusha, Tanzania. We plan private safaris, Zanzibar stays and Kilimanjaro treks around your dates, budget and pace.');

	const title = 'About us: a locally owned safari company in Arusha';
	const description = 'A locally owned safari company in Arusha, Tanzania, planning private safaris, Zanzibar stays and Kilimanjaro treks around your dates and budget.';
	let canonical = $derived(`${data.siteOrigin}/about`);
	let structured = $derived({ '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About us', url: canonical, about: { '@id': `${data.siteOrigin}/#organization` }, mainEntity: { '@id': `${data.siteOrigin}/#organization` } });
</script>

<Seo {title} {description} canonical="/about" image={heroPhotos[0].src} imageAlt={heroPhotos[0].alt} breadcrumbs={[{ name: 'About us', path: '/about' }]} jsonLd={[structured]} />

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} onPage={['top', 'reviews-section']} />
<main id="main">
	<PageHero
		titleId="about-title"
		photos={heroPhotos}
		imagePosition={data.hero.photos.length ? 'center' : 'center 62%'}
		crumbs={[{ label: 'Home', href: '/' }, { label: 'About us' }]}
		title={heroTitle}
		intro={heroIntro}
	>
		{#snippet actions()}
			<Button variant="safari" href={planHref({ from: 'about' })} data-cta="plan_my_trip" data-cta-location="about">Plan my safari <ArrowRight class="size-4" /></Button>
			<Button href="/contact" variant="outline">Contact us</Button>
		{/snippet}
		{#snippet aside()}
			{#if data.reviewAverage && data.reviews.length}
				<a class="rating-card" href="#reviews-section">
					<span class="rating-stars" role="img" aria-label={`${data.reviewAverage.toFixed(1)} out of 5 stars`}>
						<StarRow filled={Math.round(data.reviewAverage)} size={15} off="rgb(255 255 255 / .3)" />
					</span>
					<strong>{data.reviewAverage.toFixed(1)} <small>out of 5</small></strong>
					<span>From {data.reviewTotal} guest {data.reviewTotal === 1 ? 'review' : 'reviews'}</span>
				</a>
			{/if}
		{/snippet}
	</PageHero>

	<section class="about-band" aria-labelledby="who-title">
		<div class="page-container who">
			<div class="who-copy" data-motion="reveal">
				<h2 id="who-title" class="home-heading">Owned and run from Arusha</h2>
				{#if textContent(intro?.content)}<p class="lede">{brand(textContent(intro?.content))}</p>{/if}
				{#if textContent(trust?.content)}<p class="body">{brand(textContent(trust?.content))}</p>{/if}
				<!-- Written out per count, with no {#each} inside the sentence: GTranslate rebuilds a paragraph that mixes links and text and drops Svelte's markers inside it, and the translated page then redraws in English. -->
				{#if catalogue.length === 3}
					<p class="body catalogue">You can browse <a href={catalogue[0].href}>{catalogue[0].label}</a>, <a href={catalogue[1].href}>{catalogue[1].label}</a> and <a href={catalogue[2].href}>{catalogue[2].label}</a>{across}.</p>
				{:else if catalogue.length === 2}
					<p class="body catalogue">You can browse <a href={catalogue[0].href}>{catalogue[0].label}</a> and <a href={catalogue[1].href}>{catalogue[1].label}</a>{across}.</p>
				{:else if catalogue.length === 1}
					<p class="body catalogue">You can browse <a href={catalogue[0].href}>{catalogue[0].label}</a>{across}.</p>
				{/if}
				{#if points.length}
					<ul class="points">
						{#each points as point (point)}<li><Check aria-hidden="true" />{point}</li>{/each}
					</ul>
				{/if}
			</div>
			<figure class="who-photo" data-motion="image">
				<img src={teamPhoto} {...ladder(teamPhoto, '(min-width: 1024px) 50vw, 100vw')} alt="The Key2africa team with guests beside their safari vehicles" width="1024" height="683" loading="lazy" decoding="async" />
			</figure>
		</div>
	</section>

	{#if why && features.length}
		<section class="about-band home-cream" aria-labelledby="expect-title">
			<div class="page-container expect">
				<div class="expect-head" data-motion="reveal">
					<h2 id="expect-title" class="home-heading">{brand(why.title) || 'What you can expect from us'}</h2>
					{#if brand(textContent(why.content))}<p class="body">{brand(textContent(why.content))}</p>{/if}
				</div>
				<ul class="expect-list">
					{#each features as feature (feature.title)}
						<li data-motion="reveal"><h3>{brand(feature.title)}</h3>{#if feature.text}<p>{brand(textContent(feature.text))}</p>{/if}</li>
					{/each}
				</ul>
			</div>
		</section>
	{/if}

	{#if data.regions.length}
		<section class="about-band" aria-labelledby="where-title">
			<div class="page-container">
				<div class="section-head" data-motion="reveal">
					<h2 id="where-title" class="home-heading">Where we travel</h2>
					<p class="body">{home} is home{abroad.length ? `. We also plan safaris in ${and(abroad)}` : ''}. Each country has its own page with the parks, the best months to go and the safaris that visit them.</p>
				</div>
				<ul class="regions" class:single={data.regions.length === 1}>
					{#each data.regions as region (region.href)}
						<li data-motion="reveal">
							<a href={region.href} class="region">
								{#if region.photo}<img src={region.photo} {...ladder(region.photo, '(min-width: 1280px) 400px, (min-width: 768px) 45vw, 100vw')} alt="" loading="lazy" decoding="async" />{/if}
								<span class="region-text">
									<strong>{region.name}<ArrowUpRight aria-hidden="true" /></strong>
									<small>{placeWord(region.count)}{region.highlights.length ? ` · ${region.highlights.join(', ')}` : ''}</small>
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>
		</section>
	{/if}

	{#if reviewsSection && data.reviews.length}
		<HomeReviews section={reviewsSection as HomepageSection} reviews={data.reviews} reviewTotal={data.reviewTotal} reviewAverage={data.reviewAverage} />
	{/if}

	<section class="about-band" aria-labelledby="how-title">
		<div class="page-container">
			<div class="section-head" data-motion="reveal">
				<h2 id="how-title" class="home-heading">{brand(how?.title) || 'How a trip comes together'}</h2>
				{#if brand(textContent(how?.content))}<p class="body">{brand(textContent(how?.content))}</p>{/if}
				<p class="body catalogue">What a safari costs, how long to go for and what is included are set out in our <a href={GUIDE_PATH}>Tanzania safari guide</a>.</p>
			</div>
			{#if steps.length}
				<div class="steps-wrap">
					<span class="steps-line" data-motion="line" aria-hidden="true"></span>
					<ol class="steps">
						{#each steps as step (step.title)}
							<li data-motion="reveal"><h3>{brand(step.title)}</h3>{#if step.text}<p>{brand(textContent(step.text))}</p>{/if}</li>
						{/each}
					</ol>
				</div>
			{/if}
			<div class="how-actions" data-motion="reveal">
				{#if canEnquire}<Button variant="safari" href={planHref({ from: 'about_steps' })} data-cta="plan_my_trip" data-cta-location="about_steps" class="h-12 px-6">Plan my safari <ArrowRight class="size-4" /></Button>{/if}
				<Button href="/contact" variant="outline" class="h-12 px-6">Talk to our team</Button>
			</div>
		</div>
	</section>
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} onPage={['top', 'reviews-section']} />

<style>
	.about-band { padding-block: clamp(56px, 7vw, 104px); }
	.lede { margin: 22px 0 0; max-width: 40rem; font-size: var(--text-lead); line-height: 1.7; color: var(--navy); text-wrap: pretty; }
	.body { margin: 16px 0 0; max-width: 40rem; font-size: var(--text-base); line-height: 1.75; color: var(--muted-foreground); text-wrap: pretty; }
	.catalogue a { color: var(--navy); font-weight: 600; text-decoration: underline; text-decoration-color: color-mix(in oklch, var(--navy) 28%, transparent); text-decoration-thickness: 1px; text-underline-offset: 4px; transition: text-decoration-color 160ms ease-out; }
	@media (hover: hover) and (pointer: fine) { .catalogue a:hover { text-decoration-color: var(--navy); } }

	/* Rating card on the hero photo: the one fact a first-time visitor checks. */
	.rating-card { display: grid; gap: 4px; padding: 18px 20px; border-radius: var(--radius-surface); background: #fff; color: var(--navy); text-decoration: none; box-shadow: 0 18px 40px -24px rgb(0 0 0 / 0.6); transition: translate 200ms cubic-bezier(0.23, 1, 0.32, 1); }
	.rating-stars { display: flex; gap: 2px; color: #00aa6c; }
	.rating-card strong { margin-top: 6px; font-family: var(--font-display); font-size: var(--text-3xl); font-weight: 600; line-height: 1; letter-spacing: -0.02em; font-variant-numeric: lining-nums; }
	.rating-card strong small { font-family: var(--font-sans); font-size: var(--text-sm); font-weight: 500; letter-spacing: 0; color: var(--muted-foreground); }
	.rating-card > span:last-child { font-size: var(--text-sm); color: var(--muted-foreground); }
	@media (hover: hover) and (pointer: fine) { .rating-card:hover { translate: 0 -2px; } }

	/* Who we are: the words beside our own team photograph. */
	.who { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); gap: clamp(40px, 6vw, 88px); align-items: center; }
	.points { display: grid; gap: 12px; margin: 28px 0 0; padding: 0; list-style: none; }
	.points li { display: flex; align-items: flex-start; gap: 12px; font-size: var(--text-base); line-height: 1.5; color: var(--navy); }
	.points :global(svg) { flex: none; width: 18px; height: 18px; margin-top: 3px; color: var(--gold-ink); }
	.who-photo { margin: 0; }
	.who-photo img { display: block; width: 100%; aspect-ratio: 3 / 2; object-fit: cover; border-radius: var(--radius-surface); }

	/* What to expect: a heading that stays put while the six promises pass beside it. */
	.expect { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: clamp(40px, 6vw, 96px); align-items: start; }
	.expect-head { position: sticky; top: calc(var(--site-header-height) + 32px); }
	.expect-list { margin: 0; padding: 0; list-style: none; }
	.expect-list li { display: grid; grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr); gap: 8px 32px; padding: 26px 0; border-top: 1px solid #e3ded2; }
	.expect-list li:last-child { border-bottom: 1px solid #e3ded2; }
	.expect-list h3 { margin: 0; font-size: var(--text-lg); font-weight: 600; line-height: 1.35; color: var(--navy); text-wrap: balance; }
	.expect-list p { margin: 0; font-size: var(--text-base); line-height: 1.7; color: var(--muted-foreground); text-wrap: pretty; }

	.section-head { max-width: 46rem; }

	/* Where we travel: one photograph per country, the name on it. */
	.regions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; margin: 40px 0 0; padding: 0; list-style: none; }
	.regions.single { grid-template-columns: minmax(0, 1fr); }
	.region { position: relative; display: block; overflow: hidden; aspect-ratio: 4 / 5; border-radius: var(--radius-surface); background: #2b2722; color: #fff; text-decoration: none; isolation: isolate; }
	.regions.single .region { aspect-ratio: 16 / 7; }
	.region img { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-fit: cover; transition: scale 450ms cubic-bezier(0.22, 1, 0.36, 1); }
	.region::after { content: ''; position: absolute; inset: 0; z-index: -1; background: linear-gradient(0deg, rgb(20 18 15 / 0.82) 0%, rgb(20 18 15 / 0.35) 38%, rgb(20 18 15 / 0) 62%); }
	.region-text { position: absolute; inset: auto 0 0; display: grid; gap: 6px; padding: 24px; }
	.region-text strong { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-family: var(--font-display); font-size: var(--text-h4); font-weight: 600; line-height: 1.15; letter-spacing: -0.02em; }
	.region-text strong :global(svg) { flex: none; width: 20px; height: 20px; transition: translate 200ms cubic-bezier(0.23, 1, 0.32, 1); }
	/* Two lines held for the places, so the country names line up across the row. */
	.region-text small { min-height: 3em; font-size: var(--text-sm); line-height: 1.5; color: rgb(255 255 255 / 0.82); }
	.region:active { scale: 0.99; }
	@media (hover: hover) and (pointer: fine) {
		.region:hover img { scale: 1.03; }
		.region:hover .region-text strong :global(svg) { translate: 2px -2px; }
	}

	/* How a trip comes together: four steps on one line that draws in once. */
	.steps-wrap { position: relative; margin-top: 48px; }
	.steps-line { position: absolute; top: 6px; left: 6px; right: 0; height: 1px; background: #d9d3c4; transform-origin: left center; }
	.steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 32px; margin: 0; padding: 0; list-style: none; }
	.steps li { position: relative; padding-top: 34px; }
	.steps li::before { content: ''; position: absolute; top: 0; left: 0; width: 13px; height: 13px; border-radius: 50%; background: var(--sun); box-shadow: 0 0 0 4px #fff; }
	.steps h3 { margin: 0; font-size: var(--text-lg); font-weight: 600; line-height: 1.35; color: var(--navy); text-wrap: balance; }
	.steps p { margin: 10px 0 0; font-size: var(--text-sm); line-height: 1.7; color: var(--muted-foreground); text-wrap: pretty; }
	.how-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 44px; }
	.how-actions :global([data-slot='button']) { transition: color 160ms, background-color 160ms, border-color 160ms, scale 160ms cubic-bezier(0.23, 1, 0.32, 1); }
	.how-actions :global([data-slot='button']:active) { scale: 0.97; }

	@media (max-width: 1023px) {
		.who, .expect { grid-template-columns: minmax(0, 1fr); }
		.expect-head { position: static; }
		.regions { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.steps { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 40px; }
		.steps-line { display: none; }
	}
	@media (max-width: 639px) {
		.expect-list li { grid-template-columns: minmax(0, 1fr); padding: 22px 0; }
		.regions { grid-template-columns: minmax(0, 1fr); gap: 14px; }
		.region, .regions.single .region { aspect-ratio: 4 / 3; }
		.region-text { padding: 20px; }
		.region-text small { min-height: 0; }
		/* Phones read the steps down a line, like the itinerary. */
		.steps { grid-template-columns: minmax(0, 1fr); gap: 0; margin-left: 6px; border-left: 1px solid #d9d3c4; }
		.steps li { padding: 0 0 28px 26px; }
		.steps li:last-child { padding-bottom: 0; }
		.steps li::before { top: 4px; left: -7px; }
		.how-actions { flex-direction: column; }
		.how-actions :global([data-slot='button']) { width: 100%; justify-content: center; }
	}
	@media (prefers-reduced-motion: reduce) {
		.rating-card, .region img, .region-text strong :global(svg), .catalogue a { transition: none; }
	}
</style>
