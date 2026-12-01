<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ArrowRight } from '@lucide/svelte';
	import TourCard from '$lib/components/tours/tour-card.svelte';
	import { tourPhotos } from '$lib/home-content';
	import type { Tour } from '$lib/types/api';
	import '$lib/components/destinations/destination.css';

	// Every safari in the collection as the site's tour cards, then quiet links
	// onwards (the same list in the tours filter, the place's guide). Photos are
	// chosen over this list, so image-less neighbours differ. `empty` shows when
	// there is no safari (a style page can exist before its first safari).
	let {
		id = 'collection-safaris',
		title,
		tours,
		links = [],
		mist = false,
		empty
	}: { id?: string; title: string; tours: Tour[]; links?: { href: string; label: string }[]; mist?: boolean; empty?: Snippet } = $props();
	let photos = $derived(tourPhotos(tours));
</script>

<section {id} class={['destination-section collection-safaris', mist && 'mist']} aria-labelledby={`${id}-title`}>
	<div class="page-container">
		<div class="destination-section-head"><div><h2 id={`${id}-title`} class="home-heading">{title}</h2></div></div>
		{#if tours.length}
			<div class="collection-grid">
				{#each tours as tour, i (tour.id)}<TourCard {tour} photo={photos[i]} />{/each}
			</div>
			{#if links.length}
				<p class="collection-onward">
					{#each links as link (link.href)}<a href={link.href}>{link.label}<ArrowRight aria-hidden="true" /></a>{/each}
				</p>
			{/if}
		{:else if empty}
			{@render empty()}
		{/if}
	</div>
</section>

<style>
	.collection-safaris { scroll-margin-top: 88px; }
	.collection-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 272px), 1fr)); gap: 20px; }
	.collection-onward { display: flex; flex-wrap: wrap; gap: 12px 32px; margin: 28px 0 0; }
	.collection-onward a { display: inline-flex; align-items: center; gap: 6px; color: var(--navy); font-size: var(--text-sm); font-weight: 700; text-decoration: none; }
	.collection-onward a :global(svg) { width: 16px; height: 16px; transition: translate 0.2s ease; }
	.collection-onward a:hover :global(svg) { translate: 3px 0; }
	.collection-onward a:focus-visible { outline: 2px solid var(--sun); outline-offset: 3px; border-radius: 4px; }
	@media (max-width: 639px) { .collection-grid { gap: 12px; } .collection-onward { flex-direction: column; } }
	@media (prefers-reduced-motion: reduce) { .collection-onward a :global(svg) { transition: none; } }
</style>
