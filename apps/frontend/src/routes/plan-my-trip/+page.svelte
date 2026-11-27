<script lang="ts">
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

<svelte:head>
	<title>Plan your African safari | {siteInfo.company}</title>
	<meta name="description" content={description} />
	<meta property="og:title" content={`Plan your African safari | ${siteInfo.brand}`} />
	<meta property="og:description" content={description} />
	<meta property="og:site_name" content={siteInfo.company} />
	<meta property="og:image" content={new URL(PHOTO.elephant, data.siteOrigin).href} />
	<link rel="canonical" href={`${data.siteOrigin}/plan-my-trip`} />
</svelte:head>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={data.visible} activities={data.activities} destinations={data.destinations} onInterest={() => {}} tours={data.navTours} categories={data.categories} stays={data.navStays} onPage={['top']} />
<main id="main" class="planner-page">
	<div id="top" class="planner-card"><PlanForm data={data.planner} /></div>
</main>
<SiteFooter visible={data.visible} destinations={data.destinations} onInterest={() => {}} onPage={['top']} />

<style>
	.planner-page { padding: clamp(16px, 3vw, 40px) 16px clamp(28px, 4vw, 56px); background: var(--secondary); }
	.planner-card { width: min(100%, 620px); margin-inline: auto; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-surface); box-shadow: 0 24px 60px -36px rgb(45 41 36 / .28); }
	@media (max-width: 639px) {
		.planner-page { padding: 0 0 24px; }
		.planner-card { border: 0; border-radius: 0; box-shadow: none; }
	}
</style>
