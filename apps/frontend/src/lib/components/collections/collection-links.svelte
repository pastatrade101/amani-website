<script lang="ts">
	import { ArrowRight } from '@lucide/svelte';
	import type { CollectionLink } from '$lib/safari-collections';

	// Links to other collections: tiles with how many of this page's safaris
	// each covers, or (`plain`) a ruled list of names.
	let { links, plain = false, label }: { links: CollectionLink[]; plain?: boolean; label?: string } = $props();
	const safaris = (count: number) => `${count} ${count === 1 ? 'safari' : 'safaris'}`;
</script>

{#if links.length}
	<ul class={['collection-links', plain && 'plain']} aria-label={label}>
		{#each links as link (link.href)}
			<li>
				<a href={link.href}>
					<strong>{link.label}</strong>
					{#if !plain && link.count}<span>{safaris(link.count)}</span>{/if}
					<ArrowRight aria-hidden="true" />
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.collection-links { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
	a { display: flex; align-items: center; gap: 12px; height: 100%; min-height: 64px; padding: 14px 18px; border: 1px solid var(--border); border-radius: var(--radius-surface); background: #fff; color: var(--navy); text-decoration: none; transition: border-color 0.2s ease, box-shadow 0.2s ease; }
	strong { flex: 1; min-width: 0; font-size: var(--text-base); font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
	span { flex: none; color: var(--muted-foreground); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
	a :global(svg) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: translate 0.2s ease; }
	a:hover { border-color: #cfc6b2; box-shadow: 0 12px 28px -22px rgb(39 36 31 / 0.5); }
	a:hover :global(svg) { translate: 3px 0; color: var(--navy); }
	a:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; }

	/* The plain list: one column of names split by hairlines. */
	.plain { grid-template-columns: minmax(0, 1fr); gap: 0; }
	.plain li + li { border-top: 1px solid var(--border); }
	.plain a { min-height: 52px; padding: 12px 2px; border: 0; border-radius: 0; background: transparent; }
	.plain strong { font-size: var(--text-sm); font-weight: 600; }
	.plain a:hover { box-shadow: none; }
	.plain a:focus-visible { border-radius: 6px; }

	@media (prefers-reduced-motion: reduce) { a, a :global(svg) { transition: none; } }
</style>
