<script lang="ts">
	import { ArrowLeft, ArrowRight } from '@lucide/svelte';
	import { categoryHref, postHref, type JournalPost } from '$lib/journal';

	/**
	 * The way on through a topic under an article: the older and newer article
	 * in it (topicNeighbours in lib/journal) and the topic's own page. Draws
	 * nothing for an article without a topic.
	 */
	let { topic, older = null, newer = null }: { topic: { name: string; slug: string } | null; older?: JournalPost | null; newer?: JournalPost | null } = $props();
</script>

{#if topic}
	<nav class="journal-neighbours page-container" aria-label={`More in ${topic.name}`}>
		{#if older || newer}
		<ul>
			{#if older}<li class="older"><a href={postHref(older)} rel="prev"><span class="dir"><ArrowLeft aria-hidden="true" />Previous article</span><span class="name">{older.title}</span></a></li>{/if}
			{#if newer}<li class="newer"><a href={postHref(newer)} rel="next"><span class="dir">Next article<ArrowRight aria-hidden="true" /></span><span class="name">{newer.title}</span></a></li>{/if}
		</ul>
		{/if}
		<a class="home-see-all" href={categoryHref(topic)}>All articles in {topic.name} <ArrowRight /></a>
	</nav>
{/if}

<style>
	.journal-neighbours { display: grid; justify-items: center; gap: 12px; padding-top: 32px; padding-bottom: 32px; border-top: 1px solid var(--border); }
	ul { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 48px; width: 100%; margin: 0; padding: 0; list-style: none; }
	li.newer { grid-column: 2; text-align: right; }
	li a { display: grid; gap: 4px; border-radius: 4px; color: var(--foreground); text-decoration: none; transition: color 0.2s ease; }
	.dir { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-sm); color: var(--muted-foreground); }
	li.newer .dir { justify-content: flex-end; }
	.dir :global(svg) { width: 14px; height: 14px; flex: none; }
	.name { font-size: var(--text-base); font-weight: 600; line-height: 1.45; text-wrap: pretty; }
	li a:hover { color: #7a5a26; }
	li a:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
	@media (max-width: 767px) {
		/* Phones: one centred rail, the older article above the newer. */
		ul { grid-template-columns: minmax(0, 1fr); gap: 18px; }
		li.newer { grid-column: auto; }
		li, li.newer { text-align: center; }
		.dir, li.newer .dir { justify-content: center; }
	}
	@media (prefers-reduced-motion: reduce) { li a { transition: none; } }
</style>
