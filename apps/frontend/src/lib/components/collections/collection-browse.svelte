<script lang="ts">
	import { ArrowRight } from '@lucide/svelte';
	import { rail } from '$lib/motion/rail';
	import type { LinkGroup } from '$lib/footer-links';

	// Every safari collection page with how many safaris it lists, in plain
	// groups (by style, length and place; lib/footer-links builds them, so only
	// pages worth indexing appear). Wide screens show the groups side by side as
	// ruled lists, phones as centred swipe rails. Rendered on the server, so each
	// page is one link from the hub whatever the filter above shows.
	let { groups, id = 'browse-safaris', title = 'Browse safaris' }: { groups: LinkGroup[]; id?: string; title?: string } = $props();
	const safaris = (count = 0) => `${count} ${count === 1 ? 'safari' : 'safaris'}`;
</script>

{#if groups.length}
	<section {id} class="browse" aria-labelledby={`${id}-title`}>
		<div class="page-container">
			<h2 id={`${id}-title`} class="section-heading" data-motion="reveal">{title}</h2>
			<div class="groups" style:--groups={groups.length}>
				{#each groups as group (group.id)}
					<div class="group">
						<h3 id={`${id}-${group.id}`}>{group.title}</h3>
						<ul aria-labelledby={`${id}-${group.id}`} use:rail>
							{#each group.links as link (link.href)}
								<li>
									<a href={link.href}>
										<strong>{link.label}</strong>
										{#if link.count}<span>{safaris(link.count)}</span>{/if}
										<ArrowRight aria-hidden="true" />
									</a>
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</div>
		</div>
	</section>
{/if}

<style>
	.browse { padding-block: 56px; background: #fff; border-top: 1px solid var(--border); }
	.groups { display: grid; gap: 28px; margin-top: 22px; }
	.group { min-width: 0; }
	h3 { margin: 0; color: var(--navy); font-size: var(--text-lg); font-weight: 600; line-height: 1.3; }
	ul { margin: 0; padding: 0; list-style: none; }
	a { color: var(--navy); text-decoration: none; }
	strong { min-width: 0; font-size: var(--text-sm); font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
	span { color: var(--muted-foreground); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
	a :global(svg) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: translate 0.2s ease, color 0.2s ease; }
	a:hover :global(svg) { translate: 3px 0; color: var(--navy); }
	a:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; border-radius: 6px; }

	/* Phones: each group a centred swipe rail of small tiles, name over count. */
	@media (max-width: 767px) {
		ul { --tile: min(58vw, 220px); display: flex; gap: 10px; margin: 12px calc(50% - 50vw) 0; padding: 4px calc((100vw - var(--tile)) / 2) 8px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: none; }
		ul::-webkit-scrollbar { display: none; }
		li { flex: none; width: var(--tile); min-width: 0; scroll-snap-align: center; scale: calc(1 - var(--rail-abs, 0) * 0.04); opacity: calc(1 - var(--rail-abs, 0) * 0.25); }
		a { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: center; gap: 2px 10px; height: 100%; min-height: 76px; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--radius-surface); background: #fff; }
		strong { grid-column: 1; }
		span { grid-column: 1; grid-row: 2; font-size: var(--text-xs); }
		a :global(svg) { grid-column: 2; grid-row: 1 / span 2; align-self: center; }
	}

	/* Wider screens: the groups side by side, each a ruled list of names. */
	@media (min-width: 768px) {
		.browse { padding-block: 72px; }
		.groups { grid-template-columns: repeat(var(--groups, 3), minmax(0, 1fr)); gap: 48px; margin-top: 34px; }
		h3 { padding-bottom: 12px; border-bottom: 1px solid var(--border); }
		li + li { border-top: 1px solid var(--border); }
		a { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 12px 2px; }
		strong { flex: 1; }
		span { flex: none; }
	}
	@media (prefers-reduced-motion: reduce) { a :global(svg) { transition: none; } }
</style>
