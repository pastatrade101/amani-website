<script lang="ts">
	import CollectionLinks from '$lib/components/collections/collection-links.svelte';
	import type { CollectionLink } from '$lib/safari-collections';

	// "Keep exploring": the collection pages this safari leads on to, worked out
	// on the server (related-tours.ts) so each exists and is worth indexing, with
	// how many safaris each holds. A group without links is left out, and the
	// whole section when every group is empty (as while the catalogue can't be read).
	let { groups }: { groups: { id: string; title: string; links: CollectionLink[] }[] } = $props();
	let shown = $derived(groups.filter((group) => group.links.length));
</script>

{#if shown.length}
	<section class="sp-section explore" aria-labelledby="explore-title">
		<div class="sp-head"><h2 id="explore-title" class="sp-h2">Keep exploring</h2></div>
		<div class="groups">
			{#each shown as group (group.id)}
				<div class="group">
					<h3>{group.title}</h3>
					<CollectionLinks links={group.links} label={group.title} />
				</div>
			{/each}
		</div>
	</section>
{/if}

<style>
	.groups { display: grid; gap: 40px; }
	h3 { margin: 0 0 16px; font-size: var(--text-base); font-weight: 600; color: var(--sp-ink); }
	@media (max-width: 767px) { .groups { gap: 32px; } }
</style>
