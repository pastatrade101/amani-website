<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	import { ArrowDown, ArrowRight, Check } from '@lucide/svelte';
	import PageHero from '$lib/components/page-hero.svelte';
	import { Button } from '$lib/components/ui/button';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import RichText from '$lib/components/tours/rich-text.svelte';
	import FaqList from '$lib/components/faq/faq-list.svelte';
	import CollectionFacts from '$lib/components/collections/collection-facts.svelte';
	import CollectionLinks from '$lib/components/collections/collection-links.svelte';
	import CollectionSafaris from '$lib/components/collections/collection-safaris.svelte';
	import CollectionSection from '$lib/components/collections/collection-section.svelte';
	import CollectionPlan from '$lib/components/collections/collection-plan.svelte';
	import { capitalise, collectionHero, collectionPageSchema, lengthArticle, lengthDescription, lengthFacts, lengthIntro, lengthTitle, styleDescription, styleTitle } from '$lib/collection-seo';
	import { lengthHref, styleHref, toursFilterHref } from '$lib/safari-collections';
	import { styleFacts } from '$lib/safari-style';
	import { absoluteUrl, faqPageSchema } from '$lib/seo';
	import { formatPrice } from '$lib/safari-pricing';
	import { PHOTO } from '$lib/media-photos';
	import { planHref } from '$lib/planner/plan-href';
	import { provideAutolinks } from '$lib/autolink-context';
	import '$lib/components/destinations/destination.css';
	import type { PageProps } from './$types';

	// A safari style's page (its guide, then its safaris) or a length's page
	// (its safaris only). Every number comes from the published safaris; every
	// sentence about a style is the editor's.
	let { data, form }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let picked = $state('');
	const chooseInterest = (name: string) => { picked = name; };
	let enquiry = $derived(chrome.sections.find((section) => section.section_key === 'enquiry' && section.is_active !== false));
	let onPage = $derived(['top', 'collection-safaris', ...(enquiry ? ['request-quote'] : [])]);
	const price = (amount: number) => formatPrice(amount, 'USD');
	const safaris = (count: number) => `${count} ${count === 1 ? 'safari' : 'safaris'}`;

	let style = $derived(data.kind === 'style' ? data.guide : null);
	let count = $derived(data.summary.count);
	let path = $derived(data.kind === 'style' ? styleHref(data.guide.slug) : lengthHref(data.days));
	// First mentions of published places and other styles in the style's own text link to their pages.
	provideAutolinks(() => ({ destinations: chrome.destinationsAreReference ? [] : chrome.destinations, categories: chrome.categories, counts: chrome.counts, selfPath: path }));
	let heading = $derived(data.kind === 'style' ? data.guide.name : lengthTitle(data.days, data.summary));
	let crumb = $derived(data.kind === 'style' ? data.guide.name : `${data.days}-day safaris`);
	let intro = $derived(data.kind === 'style' ? data.guide.shortDescription : lengthIntro(data.days, data.summary, price));
	let facts = $derived(data.kind === 'style' ? styleFacts(data.guide, data.summary, price) : lengthFacts(data.summary, price));
	let hero = $derived(collectionHero(data.tours, { src: PHOTO.vehiclesAcacia, alt: 'Safari vehicles parked around an acacia tree on the plains' }));
	let location = $derived(data.kind === 'style' ? 'style_page' : 'length_page');
	let planLink = $derived(planHref(data.kind === 'style' ? { category: data.guide.slug, from: 'style_page' } : { from: 'length_page' }));
	let interest = $derived(picked || (data.kind === 'style' ? data.guide.name : `${capitalise(lengthArticle(data.days))} ${data.days}-day safari`));
	let planTitle = $derived(data.kind === 'style' ? 'Plan a trip in this style' : `Plan ${lengthArticle(data.days)} ${data.days}-day safari`);
	// One safari on a length page: the headings say so.
	let placesTitle = $derived(count === 1 ? 'Places this safari visits' : 'Places these safaris visit');
	let stylesTitle = $derived(count === 1 ? 'This safari’s style' : 'Safari styles among these');
	let listTitle = $derived(
		data.kind === 'style'
			? count ? `${safaris(count)} in this style` : 'Safaris in this style'
			: `${safaris(count)} of ${data.days} ${data.days === 1 ? 'day' : 'days'}`
	);
	// The same safaris in the tours filter, to narrow them further or compare.
	let filterHref = $derived(toursFilterHref(data.kind === 'style' ? { styles: [data.guide.id] } : { daysMin: data.days, daysMax: data.days }));
	let faqs = $derived(data.kind === 'style' ? data.faqs : []);

	let title = $derived(data.kind === 'style' ? styleTitle(data.guide) : heading);
	let description = $derived(data.kind === 'style' ? styleDescription(data.guide) : lengthDescription(data.days, data.summary));
	let canonical = $derived(absoluteUrl(data.siteOrigin, path));
	// The page's own words under its heading (in US dollars), and the questions it shows.
	let jsonLd = $derived([
		collectionPageSchema({ origin: data.siteOrigin, path, name: heading, description: data.kind === 'style' ? data.guide.shortDescription : lengthIntro(data.days, data.summary), tours: data.tours }),
		faqs.length ? faqPageSchema(canonical, faqs) : null
	]);
</script>

<Seo {title} {description} canonical={path} image={hero.src} imageAlt={hero.alt} noindex={data.noindex} breadcrumbs={[{ name: 'Tours', path: '/tours' }, { name: crumb, path }]} {jsonLd} />
<a href="#main" class="sr-only focus:not-sr-only">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} {onPage} />
<main id="main">
	<PageHero titleId="collection-title" image={hero.src} imageAlt={hero.alt} crumbs={[{ label: 'Home', href: '/' }, { label: 'Tours', href: '/tours' }, { label: crumb }]} title={heading} {intro}>
		{#snippet actions()}
			{#if count}<Button href="#collection-safaris" variant="safari">{count === 1 ? 'See the safari' : `See all ${count} safaris`} <ArrowDown size={16} /></Button>{/if}
			{#if enquiry}<Button href={planLink} data-cta="plan_my_trip" data-cta-location={location} variant={count ? 'outline' : 'safari'}>Plan my trip</Button>{/if}
		{/snippet}
	</PageHero>
	<CollectionFacts {facts} />

	{#if style && (style.description || style.whoItsFor || style.highlights.length)}
		<section id="style-overview" class="destination-section page-container" aria-labelledby="style-overview-title">
			<div class="style-overview">
				<div class="style-story">
					<h2 id="style-overview-title" class="home-heading">About {style.name}</h2>
					<RichText value={style.description} />
				</div>
				{#if style.whoItsFor || style.highlights.length}
					<div class="style-notes">
						{#if style.whoItsFor}<div><h3>Who it suits</h3><RichText value={style.whoItsFor} /></div>{/if}
						{#if style.highlights.length}
							<div>
								<h3>Highlights</h3>
								<ul class="style-highlights">
									{#each style.highlights as highlight, i (i)}<li><Check aria-hidden="true" /><RichText value={highlight} /></li>{/each}
								</ul>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</section>
	{/if}

	<CollectionSafaris title={listTitle} tours={data.tours} links={[{ href: filterHref, label: 'Filter and compare these safaris' }]} mist>
		{#snippet empty()}
			<div class="destination-empty">
				<p>We haven’t listed an itinerary in this style yet.{enquiry ? ' Tell us what you have in mind and we’ll plan a trip around it.' : ''}</p>
				<div class="empty-actions">
					{#if enquiry}<Button href={planLink} data-cta="plan_my_trip" data-cta-location={location} variant="safari">Plan my trip <ArrowRight size={16} /></Button>{/if}
					<Button href="/tours" variant="outline">See all safaris</Button>
				</div>
			</div>
		{/snippet}
	</CollectionSafaris>

	{#if style && (style.costs || style.route)}
		<CollectionSection id="style-planning" title="Planning your trip">
			<div class="two-up">
				{#if style.costs}<div><h3>What shapes the price</h3><RichText value={style.costs} /></div>{/if}
				{#if style.route}<div><h3>Choosing the route</h3><RichText value={style.route} /></div>{/if}
			</div>
		</CollectionSection>
	{/if}

	{#if data.places.length}
		<CollectionSection id="collection-places" title={placesTitle}>
			<CollectionLinks links={data.places} label={placesTitle} />
		</CollectionSection>
	{/if}

	{#if data.kind === 'length' && data.styles.length}
		<CollectionSection id="collection-styles" title={stylesTitle}>
			<CollectionLinks links={data.styles} label={stylesTitle} />
		</CollectionSection>
	{/if}

	{#if style && faqs.length}
		<section id="style-faqs" class="page-container destination-section">
			<FaqList {faqs} title={`Questions about ${style.name}`} />
		</section>
	{/if}

	{#if data.kind === 'style' && (data.styles.length || data.lengths.length)}
		<CollectionSection id="more-ways" title="More ways to choose">
			<div class="two-up">
				{#if data.styles.length}<div><h3>Other safari styles</h3><CollectionLinks links={data.styles} plain /></div>{/if}
				{#if data.lengths.length}<div><h3>Safaris by length</h3><CollectionLinks links={data.lengths} plain /></div>{/if}
			</div>
		</CollectionSection>
	{:else if data.kind === 'length' && data.lengths.length}
		<CollectionSection id="other-lengths" title="Other lengths">
			<CollectionLinks links={data.lengths} label="Other lengths" />
		</CollectionSection>
	{/if}

	{#if enquiry}
		<CollectionPlan {enquiry} {form} {interest} title={planTitle} href={planLink} {location} />
	{/if}
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} {onPage} />

<style>
	/* The style's guide: the editor's overview, with who it suits and its highlights beside it. */
	.style-overview { display: grid; gap: 40px; }
	.style-story { min-width: 0; max-width: 760px; }
	.style-story :global(.rich-text) { margin-top: 24px; }
	.style-notes { display: grid; align-content: start; gap: 32px; min-width: 0; }
	h3 { margin: 0 0 12px; color: var(--navy); font-size: var(--text-lg); font-weight: 600; line-height: 1.3; }
	.style-highlights { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
	.style-highlights li { display: flex; align-items: flex-start; gap: 12px; }
	.style-highlights li :global(svg) { flex: none; width: 18px; height: 18px; margin-top: 4px; color: var(--navy); }
	.style-highlights li :global(.rich-text) { min-width: 0; }
	.two-up { display: grid; gap: 36px; }
	.two-up > div { min-width: 0; }
	.destination-empty p { margin-top: 0; }
	.empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; }
	@media (min-width: 1024px) {
		.style-overview { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 72px; }
		.two-up { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 56px; }
	}
</style>
