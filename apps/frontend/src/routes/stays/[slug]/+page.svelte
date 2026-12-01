<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	import { ArrowRight, BedDouble, MapPin, Route } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import Enquiry from '$lib/components/home/enquiry.svelte';
	import RichText from '$lib/components/tours/rich-text.svelte';
	import TourCard from '$lib/components/tours/tour-card.svelte';
	import CardSlider from '$lib/components/card-slider.svelte';
	import TourSectionNav from '$lib/components/tours/tour-section-nav.svelte';
	import StayCard from '$lib/components/stays/stay-card.svelte';
	import StayNameList from '$lib/components/stays/stay-name-list.svelte';
	import StayAmenities from '$lib/components/stays/detail/stay-amenities.svelte';
	import StayGlance from '$lib/components/stays/detail/stay-glance.svelte';
	import StayHero from '$lib/components/stays/detail/stay-hero.svelte';
	import StayHighlights from '$lib/components/stays/detail/stay-highlights.svelte';
	import StayLightbox from '$lib/components/stays/detail/stay-lightbox.svelte';
	import StayPhotoMosaic from '$lib/components/stays/detail/stay-photo-mosaic.svelte';
	import StayPlanCard from '$lib/components/stays/detail/stay-plan-card.svelte';
	import StayWhy from '$lib/components/stays/detail/stay-why.svelte';
	import { bestForIcon, STYLE_ICONS } from '$lib/components/stays/stay-icons';
	import { toEastAfricaCountry } from '$lib/countries';
	import { shortPlaceName, textContent, tourPhotos } from '$lib/home-content';
	import { siteInfo } from '$lib/site-info';
	import { bestForLabels, overnightNote, stayGallery, staysHref, stayStyle, stayTypeLabel, styleLabel, tourCategories, whyPhotoIndex, type StayGalleryPhoto } from '$lib/stay-content';
	import { staySeo, stayGuidePlace } from '$lib/stay-seo';
	import { shownNearbyStays } from '$lib/stay-links';
	import { onwardStyleHref } from '$lib/place-links';
	import { placeSafarisLink } from '$lib/safari-collections';
	import { provideAutolinks } from '$lib/autolink-context';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let stay = $derived(data.stay);
	let chrome = $derived(data.chrome);

	let interest = $state('');
	const chooseInterest = (name: string) => { interest = name; };
	const enquireAboutStay = () => chooseInterest(`Stay at ${stay.name}`);
	// The enquiry is about this stay unless the visitor picked something else (or already typed their own).
	let enquiryInterest = $derived(interest || (form?.values?.interest ? '' : `Stay at ${stay.name}`));
	let enquirySection = $derived(chrome.sections.find((section) => section.section_key === 'enquiry' && section.is_active !== false));
	let canEnquire = $derived(Boolean(enquirySection));

	// The API's destination; older payloads only have the list join. An explicit
	// null means the destination is not published, so nothing links to it.
	let place = $derived(stay.destination !== undefined ? stay.destination : stay.destination_id && stay.destinations?.name ? { id: stay.destination_id, name: stay.destinations.name, slug: stay.destinations.slug } : null);
	// The full destination (with its own photo) from the menus, for the honest photo fallback.
	let placeDetails = $derived(place ? (chrome.destinations.find((item) => item.id === place.id) ?? null) : null);
	// The published places (none while the menus fall back to the built-in list,
	// whose addresses may not exist): the breadcrumb's place step links its guide
	// only when the place is one of them, and CMS text links their first mentions.
	let published = $derived(chrome.destinationsAreReference ? [] : chrome.destinations);
	let guidePlace = $derived(stayGuidePlace(stay, published));
	provideAutolinks(() => ({ destinations: published, categories: chrome.categories, counts: chrome.counts, selfPath: `/stays/${encodeURIComponent(stay.slug)}` }));
	let placeShort = $derived(place ? shortPlaceName(place.name) : '');
	let style = $derived(stayStyle(stay));
	let StyleIcon = $derived(STYLE_ICONS[style]);
	let type = $derived(stayTypeLabel(stay.lodge_type));
	let photos = $derived(stayGallery(stay));
	let country = $derived(toEastAfricaCountry(stay.country) ?? '');

	let lead = $derived(textContent(stay.short_description));
	// Skip the short description when the full one already contains it (often under its own heading).
	let showLead = $derived(Boolean(lead) && !textContent(stay.description).includes(lead.slice(0, 80)));
	let hasStory = $derived(Boolean(textContent(stay.description)));
	// A drop cap only suits a real opening paragraph, not a one-line or bold mini-heading,
	// and only when the story opens the section: after the lead it would mark the start twice.
	let dropCap = $derived.by(() => {
		if (photos.length && showLead) return false;
		const first = /^\s*<p[^>]*>([\s\S]*?)<\/p>/i.exec(stay.description ?? '')?.[1] ?? '';
		return !/^\s*<(strong|b)\b/i.test(first) && textContent(first).length > 160;
	});
	let why = $derived(textContent(stay.why_we_recommend) ? (stay.why_we_recommend ?? '') : '');
	let whyIndex = $derived(whyPhotoIndex(photos));
	let perfectFor = $derived(
		(stay.best_for ?? [])
			.map((code) => ({ code, label: bestForLabels([code])[0] ?? '' }))
			.filter((item, index, all) => item.label && all.findIndex((other) => other.label === item.label) === index)
	);
	let highlights = $derived([...(stay.highlights ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((item) => textContent(item.title)).filter(Boolean));
	let amenities = $derived([...(stay.amenities ?? [])].filter((item) => item.name?.trim()).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)));
	let tours = $derived(stay.featured_in_tours ?? []);
	let tourImages = $derived(tourPhotos(tours));
	// Each style links to its own page only when it is published and has enough
	// safaris to be indexed; any other (a draft style, a thin one, or while the
	// catalogue can't be read) is named without a link.
	let categories = $derived(tourCategories(tours).map((category) => ({ ...category, href: onwardStyleHref(category.id, chrome.categories, chrome.counts?.styles ?? null) })));
	// A place's own safaris page once it has enough safaris, else the filtered list.
	const safarisTo = (area: { id: string; slug?: string | null }) => placeSafarisLink(area, data.safariCounts?.[area.id] ?? 0);
	// No safari link for a place no safari visits; while the counts can't be read, keep it.
	const hasSafaris = (id: string) => !data.safariCounts || (data.safariCounts[id] ?? 0) > 0;
	let nearby = $derived(shownNearbyStays(stay));
	// Every other published stay at the place, A to Z, as linked names under the cards (from the server).
	let moreStays = $derived(data.moreStays);
	// The stay's destination first, then the others it is linked to, once each.
	let areas = $derived(
		[...(place ? [place] : []), ...(stay.related_destinations ?? [])]
			.filter((area, index, all) => area.id && area.name && all.findIndex((other) => other.id === area.id) === index)
			.slice(0, 4)
	);

	// One photo viewer for the page; it opens on whichever list was clicked (all, or a filtered set).
	let viewerOpen = $state(false);
	let viewerIndex = $state(0);
	let viewerPhotos = $state.raw<StayGalleryPhoto[]>([]);
	let viewerOpener = $state.raw<HTMLElement | null>(null);
	function openPhotos(list: StayGalleryPhoto[], index: number, opener: HTMLElement) {
		viewerPhotos = list;
		viewerIndex = index;
		viewerOpener = opener;
		viewerOpen = true;
	}

	let seo = $derived(staySeo(stay, data.siteOrigin, published));
	let sections = $derived([
		{ id: 'overview', label: 'Overview' },
		...(highlights.length >= 3 ? [{ id: 'highlights', label: 'Highlights' }] : []),
		...(photos.length >= 3 ? [{ id: 'photos', label: 'Photos' }] : []),
		...(amenities.length ? [{ id: 'amenities', label: 'Amenities' }] : []),
		...(tours.length ? [{ id: 'safaris', label: 'Safaris' }] : []),
		...(nearby.length || moreStays.length ? [{ id: 'nearby', label: 'Nearby stays' }] : []),
		{ id: 'explore', label: 'Explore' }
	]);
	// Anchors that exist here; the header and footer send every other anchor to the home page.
	let onPage = $derived(['top', ...sections.map((section) => section.id), ...(canEnquire ? ['request-quote'] : [])]);
</script>

<Seo
	title={seo.title}
	description={seo.description}
	canonical={seo.canonical}
	image={seo.image}
	imageAlt={stay.name}
	noindex={seo.noindex}
	breadcrumbs={seo.breadcrumbs}
	jsonLd={seo.jsonLd}
/>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} onInterest={chooseInterest} tours={chrome.navTours} categories={chrome.categories} stays={data.navStays} {onPage} />
<main id="main">
	<section id="top" aria-labelledby="stay-title">
		<StayHero {stay} {photos} place={guidePlace} destination={placeDetails} lead={!photos.length && showLead ? lead : ''} {canEnquire} onEnquire={enquireAboutStay} onOpenPhotos={(index, opener) => openPhotos(photos, index, opener)} />
		<div class={`bg-[oklch(.985_.006_85)] pb-10 md:pb-14 ${photos.length ? 'pt-8 md:pt-10' : 'pt-12 md:pt-16'}`}>
			<div class="page-container"><StayGlance {stay} /></div>
		</div>
	</section>
	<TourSectionNav items={sections} {canEnquire} onEnquire={enquireAboutStay} />

	<section id="overview" class="scroll-mt-14 bg-white py-16 md:py-24" aria-labelledby="overview-title">
		<div class="page-container grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-20">
			<div class="min-w-0">
				<div data-motion="reveal">
					<h2 id="overview-title" class="lux-heading">About {stay.name}</h2>
				</div>
				{#if photos.length && showLead}<p class="stay-lead mt-6">{lead}</p>{/if}
				{#if perfectFor.length}
					<h3 id="perfect-for" class="mt-9 text-sm font-semibold text-navy">Perfect for</h3>
					<ul aria-labelledby="perfect-for" class="mt-3 flex flex-wrap gap-2">
						{#each perfectFor as item (item.label)}
							{@const Icon = bestForIcon(item.code)}
							<li class="inline-flex h-9 items-center gap-2 rounded-[8px] bg-[#f1ede4] px-3 text-sm font-medium text-navy"><Icon class="size-4 text-[#D9A900]" aria-hidden="true" />{item.label}</li>
						{/each}
					</ul>
				{/if}
				<div class={`story mt-9 ${dropCap ? 'drop-cap' : ''}`}><RichText value={stay.description} /></div>
				{#if !lead && !hasStory && !why}
					<p class="mt-5 max-w-xl text-sm leading-7 text-muted-foreground">We’re still writing this stay’s full story.{canEnquire ? ' Ask us anything about staying here and our team will answer from first-hand knowledge.' : ''}</p>
				{/if}
				{#if highlights.length && highlights.length < 3}
					<h3 class="mt-10 text-sm font-semibold text-navy">Highlights</h3>
					<ul class="mt-4 grid gap-3">
						{#each highlights as highlight, i (i)}
							<li class="flex items-start gap-3 text-base leading-7 text-navy"><span class="mt-[11px] size-1.5 shrink-0 rotate-45 bg-sun" aria-hidden="true"></span>{highlight}</li>
						{/each}
					</ul>
				{/if}
			</div>
			<StayPlanCard {stay} {canEnquire} onEnquire={enquireAboutStay} />
		</div>
	</section>

	{#if why}
		<StayWhy {why} photo={whyIndex >= 0 ? photos[whyIndex] : null} team={siteInfo.brand} onOpen={(opener) => openPhotos(photos, whyIndex, opener)} />
	{/if}

	{#if highlights.length >= 3}<StayHighlights {highlights} />{/if}

	{#if photos.length >= 3}<StayPhotoMosaic {photos} onOpen={openPhotos} />{/if}

	{#if amenities.length}<StayAmenities {amenities} />{/if}

	{#if tours.length}
		<section id="safaris" class="scroll-mt-14 border-t border-navy/10 bg-[oklch(.985_.006_85)] py-16 md:py-24" aria-labelledby="safaris-title">
			<div class="page-container">
				<div data-motion="reveal" class="flex flex-wrap items-end justify-between gap-5">
					<div class="max-w-2xl">
						<h2 id="safaris-title" class="lux-heading">Safaris that stay here</h2>
						<p class="section-description mt-4">{tours.length === 1 ? 'One of our safaris includes' : `${tours.length} of our safaris include`} {stay.name}. Under each you’ll see the style and day it stays here.</p>
					</div>
					{#if place && hasSafaris(place.id)}<Button href={safarisTo(place)} variant="outline" class="h-11 px-5">All safaris to {placeShort} <ArrowRight class="size-4" /></Button>{/if}
				</div>
				<div class="mt-10">
					<CardSlider items={tours} label="Safaris that stay here" key={(tour) => tour.id} class="card-grid">
						{#snippet card(tour, i)}
							{@const note = overnightNote(tour)}
							<div class="flex flex-1 flex-col gap-3">
								<div class="flex-1"><TourCard {tour} photo={tourImages[i]} /></div>
								{#if note}<p class="overnight-note"><BedDouble class="size-4 shrink-0" aria-hidden="true" /><span>Overnight here: <strong>{note}</strong></span></p>{/if}
							</div>
						{/snippet}
					</CardSlider>
				</div>
			</div>
		</section>
	{/if}

	{#if nearby.length || moreStays.length}
		<section id="nearby" class="scroll-mt-14 border-t border-navy/10 bg-white py-16 md:py-24" aria-labelledby="nearby-title">
			<div class="page-container">
				<div data-motion="reveal" class="flex flex-wrap items-end justify-between gap-5">
					<div class="max-w-2xl">
						<h2 id="nearby-title" class="lux-heading">More stays in {place?.name ?? 'the area'}</h2>
					</div>
					{#if place}<Button href={staysHref({}, { destination_id: place.id })} variant="outline" class="h-11 px-5">See all stays in {placeShort} <ArrowRight class="size-4" /></Button>{/if}
				</div>
				{#if nearby.length}
					<div class="mt-8 grid gap-2.5 sm:mt-10 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-8">
						{#each nearby as other (other.id)}
							<StayCard stay={other} destination={placeDetails} compact />
						{/each}
					</div>
				{/if}
				{#if moreStays.length}
					{#if nearby.length}
						<h3 id="more-stays-title" class="mt-12 text-sm font-semibold text-navy md:mt-14">Also in {placeShort || 'the area'}</h3>
						<div class="mt-3"><StayNameList links={moreStays} labelledby="more-stays-title" /></div>
					{:else}
						<div class="mt-8 sm:mt-10"><StayNameList links={moreStays} labelledby="nearby-title" /></div>
					{/if}
				{/if}
			</div>
		</section>
	{/if}

	<section id="explore" class="scroll-mt-14 border-t border-navy/10 bg-white py-16 md:py-24" aria-labelledby="explore-title">
		<div class="page-container">
			<div data-motion="reveal" class="max-w-2xl">
				<h2 id="explore-title" class="lux-heading">{placeShort ? `Around ${placeShort}` : 'More to explore'}</h2>
			</div>
			<div class="mt-10 grid gap-10 md:grid-cols-2 lg:grid-cols-3 lg:gap-14">
				{#if areas.length}
					<div data-motion="card">
						<h3 class="explore-title"><MapPin class="size-4" aria-hidden="true" />{areas.length === 1 ? 'Destination' : 'Destinations'}</h3>
						<ul class="explore-links">
							{#each areas as area (area.id)}
								<li><a href={staysHref({}, { destination_id: area.id })}>Stays in {area.name}<ArrowRight class="size-3.5" aria-hidden="true" /></a></li>
								{#if hasSafaris(area.id)}<li><a href={safarisTo(area)}>Safaris to {area.name}<ArrowRight class="size-3.5" aria-hidden="true" /></a></li>{/if}
							{/each}
						</ul>
					</div>
				{/if}
				{#if categories.length}
					<div data-motion="card">
						<h3 class="explore-title"><Route class="size-4" aria-hidden="true" />Safari types that stay here</h3>
						<ul class="explore-links">
							{#each categories as category (category.id)}
								<li>{#if category.href}<a href={category.href}>{category.name}<ArrowRight class="size-3.5" aria-hidden="true" /></a>{:else}<span class="explore-plain">{category.name}</span>{/if}</li>
							{/each}
						</ul>
					</div>
				{/if}
				<div data-motion="card">
					<h3 class="explore-title"><StyleIcon class="size-4" aria-hidden="true" />Stays like this</h3>
					<ul class="explore-links">
						<li><a href={staysHref({}, { style })}>{styleLabel(style)} stays<ArrowRight class="size-3.5" aria-hidden="true" /></a></li>
						{#if type && stay.lodge_type}<li><a href={staysHref({}, { lodge_type: stay.lodge_type })}>{type}s<ArrowRight class="size-3.5" aria-hidden="true" /></a></li>{/if}
						{#if country}<li><a href={staysHref({}, { country })}>All stays in {country}<ArrowRight class="size-3.5" aria-hidden="true" /></a></li>{/if}
						<li><a href="/stays">All lodges &amp; camps<ArrowRight class="size-3.5" aria-hidden="true" /></a></li>
					</ul>
				</div>
			</div>
		</div>
	</section>

	{#if enquirySection}
		<Enquiry section={enquirySection} {form} interest={enquiryInterest} />
	{/if}
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} {onPage} />

{#if photos.length > 1}
	<StayLightbox photos={viewerPhotos} bind:open={viewerOpen} bind:index={viewerIndex} opener={viewerOpener} title={stay.name} />
{/if}

<style>
	/* The story in long-form type, opening on a drop cap when the first paragraph is a real one. */
	/* One step above the body (20px over 16px), not a second headline. */
	.stay-lead { max-width: 60ch; font-family: var(--font-display); font-size: var(--text-lg); line-height: 1.6; letter-spacing: -0.01em; color: color-mix(in oklch, var(--navy) 92%, transparent); text-wrap: pretty; }
	@media (min-width: 640px) { .stay-lead { font-size: var(--text-xl); } }
	/* About 70 characters a line: this face's ch runs wide, so the measure is set in rem. */
	div.story :global(.rich-text) { max-width: 40rem; font-size: var(--text-base); line-height: 1.75; text-wrap: pretty; color: color-mix(in oklch, var(--navy) 80%, transparent); }
	/* Two lines tall, so it opens the paragraph rather than outweighing it. */
	div.drop-cap :global(.rich-text > p:first-child::first-letter) { float: left; margin: 0.06em 0.1em 0 0; font-family: var(--font-display); font-size: 3.3em; font-weight: 500; line-height: 0.92; color: var(--navy); }
	div.story :global(.rich-text h2), div.story :global(.rich-text h3) { margin: 1.6em 0 0.5em; font-family: var(--font-display); font-size: var(--text-2xl); font-weight: 500; line-height: 1.2; color: var(--navy); }
	div.story :global(.rich-text > :first-child) { margin-top: 0; }
	div.story :global(.rich-text h2 strong), div.story :global(.rich-text h3 strong) { font-weight: 500; }
	.overnight-note { display: flex; align-items: flex-start; gap: 0.55rem; border-radius: var(--radius-control); background: white; padding: 0.7rem 0.9rem; color: var(--muted-foreground); font-size: var(--text-sm); line-height: 1.5; box-shadow: inset 0 0 0 1px var(--border); }
	.overnight-note :global(svg) { margin-top: 0.1rem; color: #D9A900; }
	.overnight-note strong { color: var(--navy); font-weight: 600; }
	.explore-title { display: flex; align-items: center; gap: 0.5rem; padding-bottom: 0.75rem; font-size: var(--text-sm); font-weight: 600; color: var(--navy); }
	.explore-title :global(svg) { color: #D9A900; }
	.explore-links { display: grid; border-bottom: 1px solid color-mix(in oklch, var(--navy) 10%, transparent); }
	.explore-links a { display: flex; min-height: 3.25rem; align-items: center; justify-content: space-between; gap: 0.75rem; border-top: 1px solid color-mix(in oklch, var(--navy) 10%, transparent); padding: 0.6rem 0; color: var(--navy); font-size: var(--text-base); line-height: 1.45; }
	.explore-plain { display: flex; min-height: 3.25rem; align-items: center; border-top: 1px solid color-mix(in oklch, var(--navy) 10%, transparent); padding: 0.6rem 0; color: var(--navy); font-size: var(--text-base); line-height: 1.45; }
	.explore-links a :global(svg) { flex-shrink: 0; color: var(--muted-foreground); transition: translate 160ms ease-out; }
	.explore-links a:hover :global(svg) { translate: 3px 0; color: var(--navy); }
	@media (min-width: 768px) { div.story :global(.rich-text) { font-size: var(--text-base); } }
	@media (prefers-reduced-motion: reduce) { .explore-links a :global(svg) { transition: none; } .explore-links a:hover :global(svg) { translate: none; } }
</style>
