<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import CardSlider from '$lib/components/card-slider.svelte';
	import JournalArticle from '$lib/components/journal/journal-article.svelte';
	import JournalCrumbs from '$lib/components/journal/journal-crumbs.svelte';
	import JournalList from '$lib/components/journal/journal-list.svelte';
	import JournalPostCard from '$lib/components/journal/journal-post-card.svelte';
	import JournalTopicCard from '$lib/components/journal/journal-topic-card.svelte';
	import { cdnUrl } from '$lib/admin/img';
	import { provideAutolinks } from '$lib/autolink-context';
	import { categoryHref, postHref } from '$lib/journal';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let interest = $state('');
	const chooseInterest = (name: string) => { interest = name; };

	// An article read here links the first mention of each published place and
	// safari style. The stand-in places shown while the API is down have no page.
	const noPlaces: never[] = [];
	provideAutolinks(() => ({
		destinations: data.chrome.destinationsAreReference ? noPlaces : data.chrome.destinations,
		categories: data.chrome.categories,
		counts: data.chrome.counts,
		selfPath: data.kind === 'article' ? postHref(data.post) : categoryHref(data.topic)
	}));

	// A topic page: its newest guides as cards, then every article as a list.
	let copy = $derived(data.copy);
	let topic = $derived(data.kind === 'topic' ? data.topic : null);
	let newest = $derived(topic ? topic.posts.slice(0, 3) : []);
	let canonical = $derived(topic ? `${data.siteOrigin}${categoryHref(topic)}` : '');
	let pageTitle = $derived(topic ? `${topic.name} | ${copy.title}` : '');
	let description = $derived(topic ? (topic.description?.trim() || `${topic.name}: articles from the Key2africa ${copy.title.toLowerCase()}.`) : '');
	let structured = $derived(topic ? JSON.stringify({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'CollectionPage',
				'@id': `${canonical}#page`,
				name: topic.name,
				// Only the topic's own description, as shown under its heading.
				...(topic.description?.trim() ? { description: topic.description.trim() } : {}),
				url: canonical,
				isPartOf: { '@type': 'Blog', name: copy.title, url: `${data.siteOrigin}/blog` },
				mainEntity: { '@type': 'ItemList', itemListElement: topic.posts.map((post, i) => ({ '@type': 'ListItem', position: i + 1, url: `${data.siteOrigin}${postHref(post)}`, name: post.title })) }
			},
			{
				'@type': 'BreadcrumbList',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'Home', item: `${data.siteOrigin}/` },
					{ '@type': 'ListItem', position: 2, name: copy.title, item: `${data.siteOrigin}/blog` },
					{ '@type': 'ListItem', position: 3, name: topic.name, item: canonical }
				]
			}
		]
	}).replace(/</g, '\\u003c') : '');
</script>

{#if topic}
	<Seo title={pageTitle} {description} canonical={canonical} image={topic.photo ? cdnUrl(topic.photo) : null} imageAlt={topic.name} jsonLd={[structured]} />
{/if}

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} />
<main id="main" class="journal-page">
	{#if data.kind === 'topic' && topic}
		<JournalCrumbs items={[{ label: 'Home', href: '/' }, { label: copy.title, href: '/blog' }, { label: topic.name }]} />

		<header class="journal-head page-container">
			<h1 data-motion="hero">{topic.name}</h1>
			{#if topic.description}<p data-motion="hero" data-motion-delay="0.08">{topic.description}</p>{/if}
		</header>

		<section class="journal-section page-container" aria-labelledby="topic-newest">
			<h2 id="topic-newest" class="home-heading">{topic.count > newest.length ? 'Newest guides' : topic.count === 1 ? 'The guide' : 'The guides'}</h2>
			<CardSlider items={newest} label={`Newest in ${topic.name}`} key={(post) => post.id} class="journal-post-grid">
				{#snippet card(post)}<JournalPostCard {post} showTopic={false} />{/snippet}
			</CardSlider>
		</section>

		{#if topic.count > newest.length}
			<section class="journal-section journal-all page-container" aria-labelledby="topic-all" data-motion="reveal">
				<h2 id="topic-all" class="home-heading">All articles</h2>
				<p class="section-intro">Every {topic.name.toLowerCase()} article in the journal, newest first.</p>
				<JournalList posts={topic.posts} />
			</section>
		{/if}

		{#if data.others.length}
			<section class="journal-section journal-others page-container" aria-labelledby="topic-others" data-motion="reveal">
				<h2 id="topic-others" class="home-heading">More topics</h2>
				<CardSlider items={data.others} label="More journal topics" key={(item) => item.id} class="journal-topics-more">
					{#snippet card(item)}<JournalTopicCard topic={item} />{/snippet}
				</CardSlider>
			</section>
		{/if}
	{:else if data.kind === 'article'}
		<JournalCrumbs items={[{ label: 'Home', href: '/' }, { label: copy.title, href: '/blog' }, { label: data.post.title }]} />
		<JournalArticle post={data.post} related={data.related} origin={data.siteOrigin} {copy} />
	{/if}
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} />

<style>
	.journal-head { max-width: 760px; padding-top: 56px; padding-bottom: 40px; text-align: center; }
	.journal-head h1 { margin: 0; font-size: var(--text-title); font-weight: 600; line-height: 1.08; letter-spacing: -0.03em; color: var(--foreground); text-wrap: balance; }
	.journal-head p { margin: 14px auto 0; max-width: 60ch; font-size: var(--text-lead); line-height: 1.7; color: var(--muted-foreground); text-wrap: pretty; }
	.journal-section { padding-bottom: 64px; }
	.journal-section h2 { margin-bottom: 24px; }
	.journal-all, .journal-others { padding-top: 48px; border-top: 1px solid var(--border); }
	.journal-all h2 { margin-bottom: 8px; }
	.section-intro { margin: 0 0 20px; font-size: var(--text-base); color: var(--muted-foreground); }
	.journal-others { padding-bottom: 80px; }
	:global(.journal-topics-more), :global(.journal-post-grid) { display: grid; gap: 20px; }
	@media (min-width: 768px) {
		:global(.journal-topics-more) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		:global(.journal-post-grid) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	}
	@media (min-width: 1024px) {
		:global(.journal-topics-more) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
		:global(.journal-post-grid) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	}
	@media (max-width: 767px) {
		.journal-head { padding-top: 36px; padding-bottom: 28px; }
		.journal-section { padding-bottom: 48px; }
		.journal-all, .journal-others { padding-top: 36px; }
		.journal-others { padding-bottom: 56px; }
	}
</style>
