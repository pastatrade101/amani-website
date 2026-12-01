<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	import { ArrowRight } from '@lucide/svelte';
	import { cdnUrl } from '$lib/admin/img';
	import { PHOTO } from '$lib/media-photos';
	import { journalDate, postHref, summaryOf, type JournalPost } from '$lib/journal';

	/**
	 * An article card: photo, topic and date, title, and (unless compact, where
	 * cards in a row keep their titles aligned) a short summary. The title link
	 * covers the whole card.
	 */
	let { post, compact = false, showTopic = true }: { post: JournalPost; compact?: boolean; showTopic?: boolean } = $props();
	let href = $derived(postHref(post));
	let photo = $derived(cdnUrl(post.featured_image_url || PHOTO.openPlains));
	let date = $derived(journalDate(post.published_at));
	let topic = $derived(showTopic ? (post.blog_categories?.name ?? '') : '');
	let summary = $derived(compact ? '' : summaryOf(post, 160));
</script>

<article class="post-card" data-motion="card" data-motion-hover="card">
	<div class="photo"><img src={photo} {...ladder(photo, '(min-width: 1280px) 400px, (min-width: 768px) 45vw, 100vw')} alt="" loading="lazy" decoding="async" width="760" height="475" /></div>
	<div class="body">
		{#if topic || date}<p class="meta">{[topic, date].filter(Boolean).join(' · ')}</p>{/if}
		<h3><a {href}>{post.title}</a></h3>
		{#if summary}<p class="summary">{summary}</p>{/if}
		<span class="read" aria-hidden="true">Read article<ArrowRight /></span>
	</div>
</article>

<style>
	.post-card { position: relative; display: flex; flex-direction: column; height: 100%; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-surface); background: var(--card); transition: border-color 0.2s ease, box-shadow 0.2s ease; }
	.post-card:hover { border-color: color-mix(in oklch, var(--charcoal) 22%, var(--border)); box-shadow: 0 10px 24px -18px rgb(39 36 31 / 0.35); }
	.photo { aspect-ratio: 16 / 10; overflow: hidden; background: #e9e5da; }
	img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.6s cubic-bezier(0.2, 0.7, 0.2, 1); }
	.post-card:hover img { transform: scale(1.03); }
	.body { display: flex; flex: 1; flex-direction: column; padding: 18px 20px 20px; }
	.meta { margin: 0 0 8px; font-size: 13px; line-height: 1.4; color: var(--muted-foreground); }
	h3 { margin: 0; font-size: var(--text-lg); font-weight: 600; line-height: 1.35; letter-spacing: -0.01em; color: var(--foreground); text-wrap: pretty; }
	h3 a { color: inherit; text-decoration: none; }
	h3 a::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
	h3 a:focus-visible { outline: none; }
	.post-card:has(h3 a:focus-visible) { outline: 2px solid var(--ring); outline-offset: 3px; }
	.summary { display: -webkit-box; margin: 10px 0 0; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; font-size: var(--text-sm); line-height: 1.65; color: var(--muted-foreground); }
	.read { display: inline-flex; align-items: center; gap: 6px; margin-top: auto; padding-top: 16px; font-size: var(--text-sm); font-weight: 700; color: var(--foreground); transition: color 0.2s ease; }
	.read :global(svg) { width: 15px; height: 15px; transition: transform 0.2s ease; }
	.post-card:hover .read { color: #7a5a26; }
	.post-card:hover .read :global(svg) { transform: translateX(3px); }
	@media (prefers-reduced-motion: reduce) { img, .read :global(svg) { transition: none; } }
</style>
