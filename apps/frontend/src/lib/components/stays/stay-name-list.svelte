<script lang="ts">
	import { ArrowRight } from '@lucide/svelte';
	import type { StayNameLink } from '$lib/stay-links';

	// A compact ruled list of stay names, each linking to its page: one column
	// on phones, newspaper columns (read down, A to Z) on wider screens.
	let { links, label, labelledby }: { links: StayNameLink[]; label?: string; labelledby?: string } = $props();
</script>

{#if links.length}
	<ul class="stay-names" aria-label={labelledby ? undefined : label} aria-labelledby={labelledby}>
		{#each links as link (link.id)}
			<li><a href={link.href}><span>{link.name}</span><ArrowRight aria-hidden="true" /></a></li>
		{/each}
	</ul>
{/if}

<style>
	.stay-names { margin: 0; padding: 0; list-style: none; columns: 1; column-gap: 2.5rem; }
	li { break-inside: avoid; border-top: 1px solid color-mix(in oklch, var(--navy) 10%, transparent); }
	a { display: flex; min-height: 2.75rem; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.55rem 0; color: var(--navy); font-size: var(--text-sm); font-weight: 500; line-height: 1.4; text-decoration: none; }
	span { min-width: 0; overflow-wrap: anywhere; }
	a :global(svg) { flex: none; width: 14px; height: 14px; color: var(--muted-foreground); transition: translate 160ms ease-out; }
	a:hover :global(svg) { translate: 3px 0; color: var(--navy); }
	a:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; border-radius: 6px; }
	@media (min-width: 640px) { .stay-names { columns: 2; } }
	@media (min-width: 1024px) { .stay-names { columns: 3; } }
	@media (prefers-reduced-motion: reduce) { a :global(svg) { transition: none; } a:hover :global(svg) { translate: none; } }
</style>
