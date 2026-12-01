<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	import { ArrowDown } from '@lucide/svelte';
	import PageHero from '$lib/components/page-hero.svelte';
	import { Button } from '$lib/components/ui/button';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import DestinationImage from '$lib/components/destinations/destination-image.svelte';
	import CollectionFacts from '$lib/components/collections/collection-facts.svelte';
	import CollectionLinks from '$lib/components/collections/collection-links.svelte';
	import CollectionSafaris from '$lib/components/collections/collection-safaris.svelte';
	import CollectionSection from '$lib/components/collections/collection-section.svelte';
	import CollectionPlan from '$lib/components/collections/collection-plan.svelte';
	import { collectionPageSchema, placeDescription, placeFacts, placeHeading, placeIntro, placeTitle } from '$lib/collection-seo';
	import { placeSafarisHref, toursFilterHref } from '$lib/safari-collections';
	import { destinationFallbackPhoto, destinationHref, destinationImage } from '$lib/destination-content';
	import { safeUrl, shortPlaceName } from '$lib/home-content';
	import { formatPrice } from '$lib/safari-pricing';
	import { PHOTO } from '$lib/media-photos';
	import { planHref } from '$lib/planner/plan-href';
	import type { PageProps } from './$types';

	// Every safari that visits one place, with the places they combine it with
	// and the styles they belong to. Counts and prices only; the place's guide
	// is one link away on its own page.
	let { data, form }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let d = $derived(data.destination);
	let picked = $state('');
	const chooseInterest = (name: string) => { picked = name; };
	let enquiry = $derived(chrome.sections.find((section) => section.section_key === 'enquiry' && section.is_active !== false));
	let onPage = $derived(['top', 'collection-safaris', ...(enquiry ? ['request-quote'] : [])]);
	const price = (amount: number) => formatPrice(amount, 'USD');
	const safaris = (count: number) => `${count} ${count === 1 ? 'safari' : 'safaris'}`;

	let count = $derived(data.summary.count);
	let short = $derived(shortPlaceName(d.name));
	let path = $derived(placeSafarisHref(d.slug));
	let heading = $derived(placeHeading(d.name));
	let hero = $derived(destinationImage(d, true));
	let fallback = $derived(destinationFallbackPhoto(d) || PHOTO.acaciaHaze);
	let planLink = $derived(planHref({ destination: d.slug, from: 'place_safaris' }));
	let interest = $derived(picked || `A journey to ${d.name}`);

	// Destinations › country › place › safaris, the country step only when that country has a page.
	let country = $derived(data.country && data.country.name !== d.name ? data.country : null);
	let crumbs = $derived([{ name: 'Destinations', path: '/destinations' }, ...(country ? [{ name: country.name, path: country.href }] : []), { name: d.name, path: destinationHref(d) }, { name: 'Safaris', path }]);

	let jsonLd = $derived([collectionPageSchema({ origin: data.siteOrigin, path, name: heading, description: placeIntro(d.name, data.summary), tours: data.tours })]);
</script>

<Seo
	title={placeTitle(d.name)}
	description={placeDescription(d.name, data.summary)}
	canonical={path}
	image={safeUrl(d.og_image_url, '') || hero || fallback}
	imageAlt={d.name}
	noindex={data.noindex}
	breadcrumbs={crumbs}
	{jsonLd}
/>
<a href="#main" class="sr-only focus:not-sr-only">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} {onPage} />
<main id="main">
	<PageHero titleId="collection-title" crumbs={[{ label: 'Home', href: '/' }, ...crumbs.slice(0, -1).map((crumb) => ({ label: crumb.name, href: crumb.path })), { label: 'Safaris' }]} title={heading} intro={placeIntro(d.name, data.summary, price)}>
		{#snippet media()}<DestinationImage urls={[hero, d.main_image_url, d.image_url]} alt={d.name} {fallback} hero />{/snippet}
		{#snippet actions()}
			<Button href="#collection-safaris" variant="safari">{count === 1 ? 'See the safari' : `See all ${count} safaris`} <ArrowDown size={16} /></Button>
			{#if enquiry}<Button href={planLink} data-cta="plan_my_trip" data-cta-location="place_safaris" variant="outline">Plan my trip</Button>{/if}
		{/snippet}
	</PageHero>
	<CollectionFacts facts={placeFacts(data.summary, price)} />

	<CollectionSafaris
		title={`${safaris(count)} that ${count === 1 ? 'visits' : 'visit'} ${short}`}
		tours={data.tours}
		links={[
			{ href: toursFilterHref({ places: [d.id] }), label: 'Filter and compare these safaris' },
			{ href: destinationHref(d), label: `Read our ${d.name} guide` }
		]}
		mist
	/>

	{#if data.combined.length}
		<CollectionSection id="also-visited" title={count === 1 ? 'Also on this safari' : 'Also on these safaris'}>
			<CollectionLinks links={data.combined} label={`Other places these safaris visit besides ${d.name}`} />
		</CollectionSection>
	{/if}

	{#if data.styles.length}
		<CollectionSection id="collection-styles" title={`Safari styles that visit ${short}`}>
			<CollectionLinks links={data.styles} label={`Safari styles that visit ${d.name}`} />
		</CollectionSection>
	{/if}

	{#if data.lengths.length}
		<CollectionSection id="collection-lengths" title={`${short} safaris by length`}>
			<CollectionLinks links={data.lengths} label={`Safaris to ${d.name} by length`} />
		</CollectionSection>
	{/if}

	{#if enquiry}
		<CollectionPlan {enquiry} {form} {interest} title={`Plan a trip to ${short}`} href={planLink} location="place_safaris" />
	{/if}
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} {onPage} />
