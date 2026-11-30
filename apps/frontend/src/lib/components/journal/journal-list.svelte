<script lang="ts">
	import { ArrowRight } from '@lucide/svelte';
	import { postHref, type JournalPost } from '$lib/journal';

	/** Every article of a topic as a plain list of titles, in two columns from tablet width up. */
	let { posts }: { posts: JournalPost[] } = $props();
</script>

<ul class="journal-list">
	{#each posts as post (post.id)}
		<li><a href={postHref(post)}><span>{post.title}</span><ArrowRight aria-hidden="true" /></a></li>
	{/each}
</ul>

<style>
	.journal-list { display: grid; margin: 0; padding: 0; list-style: none; }
	li { border-bottom: 1px dashed var(--border); }
	a { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 52px; padding: 12px 0; border-radius: 4px; font-size: var(--text-base); font-weight: 500; line-height: 1.45; color: var(--foreground); text-decoration: none; transition: color 0.2s ease; }
	a :global(svg) { width: 16px; height: 16px; flex: none; color: var(--muted-foreground); transition: transform 0.2s ease, color 0.2s ease; }
	a:hover { color: #7a5a26; }
	a:hover :global(svg) { color: #7a5a26; transform: translateX(3px); }
	a:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
	@media (min-width: 768px) { .journal-list { grid-template-columns: 1fr 1fr; column-gap: 48px; } }
	@media (prefers-reduced-motion: reduce) { a :global(svg) { transition: none; } }
</style>
