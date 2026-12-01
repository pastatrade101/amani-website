<script lang="ts">
	import type { Snippet } from 'svelte';
	import '$lib/components/destinations/destination.css';

	// One band of a collection page: a plain heading, an optional line under
	// it, then the content. `mist` gives the band the destination pages' light ground.
	let { id, title, intro = '', mist = false, children }: { id: string; title: string; intro?: string; mist?: boolean; children: Snippet } = $props();
</script>

<section {id} class={['destination-section collection-section', mist && 'mist']} aria-labelledby={`${id}-title`}>
	<div class="page-container">
		<div class="destination-section-head">
			<div>
				<h2 id={`${id}-title`} class="home-heading">{title}</h2>
				{#if intro}<p>{intro}</p>{/if}
			</div>
		</div>
		{@render children()}
	</div>
</section>

<style>
	.collection-section { scroll-margin-top: 88px; }
</style>
