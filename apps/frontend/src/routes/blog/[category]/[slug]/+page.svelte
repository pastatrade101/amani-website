<script lang="ts">
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import JournalArticle from '$lib/components/journal/journal-article.svelte';
	import JournalCrumbs from '$lib/components/journal/journal-crumbs.svelte';
	import JournalNeighbours from '$lib/components/journal/journal-neighbours.svelte';
	import { provideAutolinks } from '$lib/autolink-context';
	import { categoryHref, postHref } from '$lib/journal';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let interest = $state('');
	const chooseInterest = (name: string) => { interest = name; };
	let copy = $derived(data.copy);
	let topic = $derived(data.post.blog_categories);

	// The article's first mention of each published place and safari style links
	// to its page. The stand-in places shown while the API is down have no page.
	const noPlaces: never[] = [];
	provideAutolinks(() => ({
		destinations: data.chrome.destinationsAreReference ? noPlaces : data.chrome.destinations,
		categories: data.chrome.categories,
		counts: data.chrome.counts,
		selfPath: postHref(data.post)
	}));
</script>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} />
<main id="main" class="journal-page">
	<JournalCrumbs
		items={[
			{ label: 'Home', href: '/' },
			{ label: copy.title, href: '/blog' },
			...(topic ? [{ label: topic.name, href: categoryHref(topic) }] : []),
			{ label: data.post.title }
		]}
	/>
	<JournalArticle post={data.post} related={data.related} origin={data.siteOrigin} {copy} />
	<JournalNeighbours topic={topic ?? null} older={data.neighbours.older} newer={data.neighbours.newer} />
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} />
