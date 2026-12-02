<script lang="ts">
	import Seo from '$lib/components/seo.svelte';
	/**
	 * Plan my trip as a page: for direct visits, shared links and visitors
	 * without JavaScript. On the rest of the site the same form opens as a popup.
	 */
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import PlanForm from '$lib/components/planner/plan-form.svelte';
	import { PHOTO } from '$lib/media-photos';
	import { siteInfo } from '$lib/site-info';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const description = `Tell us where and when you would like to travel, and ${siteInfo.brand} will plan a tailor-made safari proposal with you.`;
</script>

<Seo title="Plan your African safari" {description} canonical="/plan-my-trip" image={PHOTO.elephant} imageAlt="An elephant on safari in Tanzania" />

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={data.chrome.visible} activities={data.chrome.activities} destinations={data.chrome.destinations} onInterest={() => {}} tours={data.chrome.navTours} categories={data.chrome.categories} stays={data.chrome.navStays} onPage={['top']} />
<main id="main" class="planner-page">
	<div id="top" class="planner-card"><PlanForm data={data.planner} /></div>
</main>
<SiteFooter visible={data.chrome.visible} destinations={data.chrome.destinations} onInterest={() => {}} onPage={['top']} />

<style>
	.planner-page { padding: clamp(16px, 3vw, 40px) 16px clamp(28px, 4vw, 56px); background: var(--secondary); }
	.planner-card { width: min(100%, 620px); margin-inline: auto; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-surface); box-shadow: 0 24px 60px -36px rgb(45 41 36 / .28); }
	@media (max-width: 639px) {
		.planner-page { padding: 0 0 24px; }
		.planner-card { border: 0; border-radius: 0; box-shadow: none; }
	}
</style>
