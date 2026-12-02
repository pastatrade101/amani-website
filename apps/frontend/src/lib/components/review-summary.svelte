<script lang="ts">
	import { ArrowUpRight } from '@lucide/svelte';
	import StarRow from '$lib/components/star-row.svelte';
	import type { ReviewSummary } from '$lib/review-summary';

	/**
	 * Stars, "5.0 rating · 100+ reviews" and the review sites to read them on.
	 * The rating and count are the ones entered in Settings → Social; until
	 * then, the average and number of the approved reviews in Admin → Reviews.
	 * `card` is the white card that sits on a hero photograph.
	 */
	let {
		summary = null,
		average = null,
		total = 0,
		card = false
	}: { summary?: ReviewSummary | null; average?: number | null; total?: number; card?: boolean } = $props();

	let rating = $derived(summary?.rating || (average ? average.toFixed(1) : ''));
	let count = $derived(summary?.count || (total ? String(total) : ''));
	let single = $derived(count === '1');
	let links = $derived(summary?.links ?? []);
</script>

{#if rating || links.length}
	<div class={['review-summary', card && 'card']}>
		{#if rating}
			<p class="score">
				<span class="stars" role="img" aria-label={`${rating} out of 5 stars`}><StarRow filled={Math.round(Number(rating))} size={card ? 15 : 18} off="#d9d4ca" /></span>
				<span class="figures">{rating} rating{#if count}<span class="dot" aria-hidden="true">·</span>{count} {single ? 'review' : 'reviews'}{/if}</span>
			</p>
		{/if}
		{#if links.length}
			<ul class="sites" aria-label="Read our reviews">
				{#each links as link (link.label)}
					<li><a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}<ArrowUpRight aria-hidden="true" /><span class="sr-only"> (opens in a new tab)</span></a></li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.review-summary { display: grid; gap: 14px; color: var(--navy); }
	.score { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 0; }
	.stars { display: inline-flex; gap: 2px; color: #e3a21a; }
	.figures { font-family: var(--font-display); font-size: var(--text-xl); font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; color: var(--navy); font-variant-numeric: lining-nums; }
	.dot { margin-inline: 0.4em; color: var(--muted-foreground); }
	.sites { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 0; padding: 14px 0 0; border-top: 1px solid var(--border); list-style: none; }
	.sites a { display: inline-flex; align-items: center; gap: 4px; font-size: var(--text-sm); font-weight: 600; color: var(--navy); text-decoration: none; }
	.sites a :global(svg) { width: 14px; height: 14px; color: var(--muted-foreground); transition: translate 180ms ease; }
	@media (hover: hover) and (pointer: fine) {
		.sites a:hover { text-decoration: underline; text-underline-offset: 3px; }
		.sites a:hover :global(svg) { translate: 2px -2px; }
	}
	.sites a:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; border-radius: 2px; }
	/* On a hero photo: a white card, the figures a step smaller. */
	.card { gap: 12px; padding: 18px 20px; border-radius: var(--radius-surface); background: #fff; box-shadow: 0 18px 40px -24px rgb(0 0 0 / 0.6); }
	.card .figures { font-size: var(--text-lg); }
	.card .sites { gap: 6px 16px; padding-top: 12px; }
	@media (prefers-reduced-motion: reduce) { .sites a :global(svg) { transition: none; } }
</style>
