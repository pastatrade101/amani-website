<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import CardSlider from '$lib/components/card-slider.svelte';
	import JournalCrumbs from '$lib/components/journal/journal-crumbs.svelte';
	import JournalIndex from '$lib/components/journal/journal-index.svelte';
	import JournalPostCard from '$lib/components/journal/journal-post-card.svelte';
	import JournalTopicCard from '$lib/components/journal/journal-topic-card.svelte';
	import { cdnUrl } from '$lib/admin/img';
	import { categoryHref, postHref } from '$lib/journal';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let interest = $state('');
	const chooseInterest = (name: string) => { interest = name; };

	// The journal's name, introduction and search text come from Settings → Travel journal.
	let copy = $derived(data.copy);
	let title = $derived(`${copy.title}: Tanzania safari guides`);
	let description = $derived(copy.metaDescription);
	let canonical = $derived(`${data.siteOrigin}/blog`);
	let ogImage = $derived(data.topics.find((topic) => topic.photo)?.photo ?? '');
	let structured = $derived(JSON.stringify({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'CollectionPage',
				'@id': `${canonical}#page`,
				name: copy.title,
				// The introduction under the heading; the search description is not on the page.
				...(copy.intro ? { description: copy.intro } : {}),
				url: canonical,
				isPartOf: { '@id': `${data.siteOrigin}/#website` },
				publisher: { '@id': `${data.siteOrigin}/#organization` },
				hasPart: data.topics.map((topic) => ({ '@type': 'CollectionPage', name: topic.name, url: `${data.siteOrigin}${categoryHref(topic)}` })),
				mainEntity: { '@type': 'ItemList', itemListElement: data.latest.map((post, i) => ({ '@type': 'ListItem', position: i + 1, url: `${data.siteOrigin}${postHref(post)}`, name: post.title })) }
			},
			{
				'@type': 'BreadcrumbList',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Home', item: `${data.siteOrigin}/` },
					{ '@type': 'ListItem', position: 2, name: copy.title, item: canonical }
				]
			}
		]
	}).replace(/</g, '\\u003c'));
</script>

<Seo {title} {description} canonical="/blog" image={ogImage ? cdnUrl(ogImage) : null} imageAlt={copy.title} jsonLd={[structured]} />

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} />
<main id="main" class="journal-page">
	<JournalCrumbs items={[{ label: 'Home', href: '/' }, { label: copy.title }]} />

	<header class="journal-head page-container">
		<h1 data-motion="hero">{copy.title}</h1>
		{#if copy.intro}<p data-motion="hero" data-motion-delay="0.08">{copy.intro}</p>{/if}
	</header>

	<section class="journal-section page-container" aria-labelledby="journal-topics">
		<h2 id="journal-topics" class="home-heading">Explore by topic</h2>
		<CardSlider items={data.topics} label="Journal topics" key={(topic) => topic.id} class="journal-topics-front">
			{#snippet card(topic, i)}<JournalTopicCard {topic} eager={i < 3} />{/snippet}
		</CardSlider>
	</section>

	<section class="journal-section journal-latest page-container" aria-labelledby="journal-latest" data-motion="reveal">
		<h2 id="journal-latest" class="home-heading">Latest articles</h2>
		<CardSlider items={data.latest} label="Latest articles" key={(post) => post.id} class="journal-post-grid">
			{#snippet card(post)}<JournalPostCard {post} />{/snippet}
		</CardSlider>
	</section>

	<section class="journal-section journal-every page-container" aria-labelledby="journal-every" data-motion="reveal">
		<h2 id="journal-every" class="home-heading">All articles</h2>
		<p class="section-intro">Every article in the journal, by topic, newest first.</p>
		<JournalIndex topics={data.topics} unfiled={data.unfiled} />
	</section>
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} />

<style>
	.journal-head { max-width: 720px; padding-top: 56px; padding-bottom: 40px; text-align: center; }
	.journal-head h1 { margin: 0; font-size: var(--text-title); font-weight: 600; line-height: 1.08; letter-spacing: -0.03em; color: var(--foreground); }
	.journal-head p { margin: 14px auto 0; max-width: 60ch; font-size: var(--text-lead); line-height: 1.7; color: var(--muted-foreground); text-wrap: pretty; }
	.journal-section { padding-bottom: 64px; }
	.journal-section h2 { margin-bottom: 24px; }
	.journal-latest, .journal-every { padding-top: 48px; border-top: 1px solid var(--border); }
	.journal-every { padding-bottom: 80px; }
	.journal-every h2 { margin-bottom: 8px; }
	.section-intro { margin: 0 0 24px; font-size: var(--text-base); color: var(--muted-foreground); }
	:global(.journal-topics-front), :global(.journal-post-grid) { display: grid; gap: 20px; }
	@media (min-width: 768px) {
		:global(.journal-topics-front), :global(.journal-post-grid) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	}
	@media (min-width: 768px) and (max-width: 1023px) {
		/* An odd topic out takes the whole last row. */
		:global(.journal-topics-front > .slider-item:last-child:nth-child(odd)) { grid-column: 1 / -1; }
	}
	@media (min-width: 1024px) {
		/* Topics in rows of three; a short last row is shared out evenly, its cards turned landscape. */
		:global(.journal-topics-front) { grid-template-columns: repeat(6, minmax(0, 1fr)); }
		:global(.journal-topics-front > .slider-item) { grid-column: span 2; }
		:global(.journal-topics-front > .slider-item:nth-last-child(2):nth-child(3n + 1)),
		:global(.journal-topics-front > .slider-item:last-child:nth-child(3n + 2)),
		:global(.journal-topics-front:has(> .slider-item:last-child:nth-child(3n + 1)) > .slider-item:nth-last-child(-n + 4)) { grid-column: span 3; --topic-ratio: 3 / 2; }
		:global(.journal-post-grid) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	}
	@media (max-width: 767px) {
		.journal-head { padding-top: 36px; padding-bottom: 28px; }
		.journal-section { padding-bottom: 48px; }
		.journal-latest, .journal-every { padding-top: 36px; }
		.journal-every { padding-bottom: 56px; }
	}
</style>
