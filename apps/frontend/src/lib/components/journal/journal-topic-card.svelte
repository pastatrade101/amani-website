<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	import { ArrowRight } from '@lucide/svelte';
	import { cdnUrl } from '$lib/admin/img';
	import { PHOTO } from '$lib/media-photos';
	import { categoryHref, type JournalTopic } from '$lib/journal';

	/** A journal topic: the photo of its newest article, its name, what it covers and how much there is to read. */
	let { topic, eager = false }: { topic: JournalTopic; eager?: boolean } = $props();
	let photo = $derived(cdnUrl(topic.photo || PHOTO.openPlains));
</script>

<a class="topic-card" href={categoryHref(topic)} data-motion="card" data-motion-hover="card">
	<img src={photo} {...ladder(photo, '(min-width: 1280px) 400px, (min-width: 768px) 45vw, 100vw')} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" width="720" height="900" />
	<span class="veil" aria-hidden="true"></span>
	<span class="copy">
		<strong>{topic.name}</strong>
		{#if topic.description}<span class="about">{topic.description}</span>{/if}
		<span class="more">{topic.count === 1 ? 'Read the article' : `Read ${topic.count} articles`}<ArrowRight aria-hidden="true" /></span>
	</span>
</a>

<style>
	.topic-card { position: relative; display: block; overflow: hidden; height: 100%; min-height: 360px; border-radius: var(--radius-surface); background: #e9e5da; color: #fff; text-decoration: none; isolation: isolate; }
	img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform 0.6s cubic-bezier(0.2, 0.7, 0.2, 1); }
	.veil { position: absolute; inset: 0; background: linear-gradient(to top, rgb(28 26 22 / 0.92) 0%, rgb(28 26 22 / 0.72) 28%, rgb(28 26 22 / 0.28) 58%, rgb(28 26 22 / 0) 80%); }
	.copy { position: absolute; inset: auto 0 0; display: flex; flex-direction: column; gap: 6px; padding: 22px; }
	strong { font-size: var(--text-xl); font-weight: 600; line-height: 1.2; letter-spacing: -0.01em; }
	.about { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; font-size: var(--text-sm); line-height: 1.55; color: rgb(255 255 255 / 0.84); }
	.more { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; font-size: var(--text-sm); font-weight: 600; color: var(--sun); }
	.more :global(svg) { width: 15px; height: 15px; transition: transform 0.2s ease; }
	.topic-card:hover img { transform: scale(1.03); }
	.topic-card:hover .more :global(svg) { transform: translateX(3px); }
	.topic-card:focus-visible { outline: 2px solid var(--ring); outline-offset: 3px; }
	@media (min-width: 1024px) { .topic-card { min-height: 0; aspect-ratio: var(--topic-ratio, 4 / 5); } }
	@media (prefers-reduced-motion: reduce) { img, .more :global(svg) { transition: none; } }
</style>
