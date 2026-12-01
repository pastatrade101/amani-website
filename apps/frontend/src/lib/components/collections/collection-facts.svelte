<script lang="ts">
	import type { Fact } from '$lib/collection-seo';

	// A collection page's facts under its hero: counts and prices from the
	// published safaris, and on a style page what the editor wrote. One row on
	// wide screens, a ruled list on phones.
	let { facts }: { facts: Fact[] } = $props();
</script>

{#if facts.length}
	<div class="collection-facts">
		<dl class="page-container">
			{#each facts as fact (fact.label)}
				<div><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
			{/each}
		</dl>
	</div>
{/if}

<style>
	.collection-facts { border-bottom: 1px solid var(--border); background: #fff; }
	dl { display: grid; margin-block: 0; padding-block: 6px; }
	dl div { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; padding: 12px 0; border-top: 1px solid var(--border); }
	dl div:first-child { border-top: 0; }
	dt { color: var(--muted-foreground); font-size: var(--text-sm); }
	dd { margin: 0; color: var(--navy); font-size: var(--text-sm); font-weight: 600; text-align: right; }
	@media (min-width: 768px) {
		dl { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 28px; padding-block: 26px; }
		dl div { display: grid; align-content: start; gap: 6px; padding: 0; border-top: 0; }
		dd { font-size: var(--text-base); line-height: 1.45; text-align: left; }
	}
</style>
