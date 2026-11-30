<script lang="ts">
	import { ChevronRight } from '@lucide/svelte';

	/**
	 * The trail above every journal page; the last item is the page itself. It
	 * stays pinned under the site header while reading (and moves up when the
	 * header hides), so it must sit directly in <main>.
	 */
	type Crumb = { label: string; href?: string };
	let { items }: { items: Crumb[] } = $props();
</script>

<div class="journal-crumbs">
	<nav aria-label="Breadcrumb" class="page-container">
		<ol>
			{#each items as item, i (i)}
				<li class:current={!item.href}>
					{#if i > 0}<ChevronRight aria-hidden="true" />{/if}
					{#if item.href}<a href={item.href}>{item.label}</a>{:else}<span aria-current="page">{item.label}</span>{/if}
				</li>
			{/each}
		</ol>
	</nav>
</div>

<style>
	.journal-crumbs { position: sticky; top: var(--site-header-height, 0px); z-index: 30; border-bottom: 1px solid var(--border); background: color-mix(in oklch, var(--background) 94%, transparent); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); transition: top 0.25s ease; }
	:global(html[data-header-hidden]) .journal-crumbs { top: 0; }
	ol { display: flex; align-items: center; gap: 6px; min-width: 0; margin: 0; padding: 12px 0; overflow: hidden; list-style: none; font-size: 13px; line-height: 20px; color: var(--muted-foreground); white-space: nowrap; }
	li { display: flex; flex: none; align-items: center; gap: 6px; }
	li.current { flex: 0 1 auto; min-width: 0; }
	li :global(svg) { width: 14px; height: 14px; flex: none; }
	a { border-radius: 4px; color: inherit; text-decoration: none; transition: color 0.2s ease; }
	a:hover { color: var(--foreground); }
	a:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
	span { overflow: hidden; text-overflow: ellipsis; font-weight: 500; color: var(--foreground); }
	@media (prefers-reduced-motion: reduce) { .journal-crumbs { transition: none; } }
</style>
