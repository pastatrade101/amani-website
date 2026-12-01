<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	import Seo from '$lib/components/seo.svelte';
	import { ArrowRight, ChevronDown, Clock } from '@lucide/svelte';
	import { cdnUrl } from '$lib/admin/img';
	import { toMetaText } from '$lib/admin/richText';
	import { Button } from '$lib/components/ui/button';
	import CardSlider from '$lib/components/card-slider.svelte';
	import JournalPostCard from '$lib/components/journal/journal-post-card.svelte';
	import { useAutolinks } from '$lib/autolink-context';
	import { articleLayout, categoryHref, journalDate, postHref, readingMinutes, summaryOf, type JournalPost } from '$lib/journal';
	import { planHref } from '$lib/planner/plan-href';
	import { blogPostingSchema } from '$lib/site-pages-seo';
	import type { JournalCopy } from '$lib/journal-copy';

	/**
	 * A journal article: title, summary and reading time, the photo, then the
	 * text with an "On this page" list beside it (above it on phones), a closing
	 * invitation to plan, and onward reading. Every word comes from the article.
	 */
	let { post, related = [], origin, copy }: { post: JournalPost; related?: JournalPost[]; origin: string; copy: JournalCopy } = $props();

	// Search and sharing: the article's own SEO title and description when the CMS has them.
	let canonical = $derived(`${origin}${postHref(post)}`);
	let pageTitle = $derived((post.meta_title || post.title).trim());
	let description = $derived(summaryOf({ excerpt: post.meta_description || post.excerpt, content: post.content }, 160));
	let shareImage = $derived(post.og_image_url || post.featured_image_url ? cdnUrl(post.og_image_url || post.featured_image_url) : '');

	let layout = $derived(articleLayout(post.content));
	// The text as read: the first mention on the page of each published place and
	// safari style links to its page (when the page provides autolinks). The
	// summary, structured data and "On this page" keep reading the plain layout.
	// Each text is named (the lead, a section by its place) so two sections
	// with the same words do not both take the link.
	const link = useAutolinks();
	let body = $derived({ lead: link(layout.lead, 'lead'), sections: layout.sections.map((section, i) => ({ ...section, html: link(section.html, i) })) });
	let hasToc = $derived(layout.sections.length > 1);
	let minutes = $derived(readingMinutes(post.content));
	let published = $derived(journalDate(post.published_at));
	let topic = $derived(post.blog_categories ?? null);
	// An imported excerpt is often the opening sentence: shown twice it reads as an error.
	const words = (value: string) => toMetaText(value, 400).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	let summary = $derived.by(() => {
		const excerpt = (post.excerpt ?? '').trim();
		if (!excerpt) return '';
		const opening = words(layout.lead || layout.sections[0]?.html || '');
		return opening.startsWith(words(excerpt).replace(/\s*…$/, '').slice(0, 60)) ? '' : excerpt;
	});

	// Structured data from what the article shows: the summary under the title
	// (else its opening words, not the unseen SEO description), the photo on the
	// page, the reading time and topic. It prints no byline, so the company is the author.
	let opening = $derived([layout.lead, ...layout.sections.map((section) => section.html)].map((html) => toMetaText(html, 400)).find(Boolean) ?? '');
	let structured = $derived.by(() => {
		const crumbs = [
			{ name: 'Home', item: `${origin}/` },
			{ name: copy.title, item: `${origin}/blog` },
			...(topic ? [{ name: topic.name, item: `${origin}${categoryHref(topic)}` }] : []),
			{ name: post.title, item: canonical }
		];
		const article = blogPostingSchema({
			origin,
			url: canonical,
			title: post.title,
			description: summary || opening,
			image: post.featured_image_url ? cdnUrl(post.featured_image_url) : '',
			publishedAt: post.published_at,
			modifiedAt: post.updated_at,
			section: topic?.name,
			minutes,
			blog: { name: copy.title, url: `${origin}/blog` }
		});
		return { '@context': 'https://schema.org', '@graph': [article, { '@type': 'BreadcrumbList', itemListElement: crumbs.map((crumb, i) => ({ '@type': 'ListItem', position: i + 1, ...crumb })) }] };
	});

	// "On this page": the section being read.
	let active = $state('');
	let tocOpen = $state(false);
	$effect(() => {
		const ids = layout.sections.map((section) => section.id);
		if (ids.length < 2) return;
		let frame = 0;
		const update = () => {
			const line = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 80) + 96;
			const nodes = ids.map((id) => document.getElementById(id)).filter((node): node is HTMLElement => node !== null);
			const passed = nodes.filter((node) => node.getBoundingClientRect().top <= line);
			active = (passed.at(-1) ?? nodes[0])?.id ?? '';
		};
		const onScroll = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(update);
		};
		update();
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			window.removeEventListener('scroll', onScroll);
			cancelAnimationFrame(frame);
		};
	});
</script>

<Seo title={pageTitle} {description} {canonical} image={shareImage || null} imageAlt={post.title} type="article" jsonLd={[structured]} />
<svelte:head>
	{#if post.published_at}<meta property="article:published_time" content={post.published_at} />{/if}
	{#if post.updated_at}<meta property="article:modified_time" content={post.updated_at} />{/if}
</svelte:head>

<article class="journal-article" aria-labelledby="article-title">
	<header class="article-head page-container">
		<h1 id="article-title">{post.title}</h1>
		{#if summary}<p class="summary">{summary}</p>{/if}
		<p class="meta">
			<span><Clock aria-hidden="true" />{minutes} min read</span>
			{#if published}<span>Published <time datetime={post.published_at}>{published}</time></span>{/if}
			{#if topic}<span>In <a href={categoryHref(topic)}>{topic.name}</a></span>{/if}
		</p>
	</header>

	<div class="page-container">
		{#if hasToc}
			<details class="toc-mobile" bind:open={tocOpen}>
				<summary>On this page<ChevronDown aria-hidden="true" /></summary>
				<nav aria-label="On this page">
					<ol>
						{#each layout.sections as section (section.id)}
							<li><a href={`#${section.id}`} aria-current={active === section.id ? 'location' : undefined} onclick={() => (tocOpen = false)}>{section.title}</a></li>
						{/each}
					</ol>
				</nav>
			</details>
		{/if}

		{#if post.featured_image_url}
			<figure class="article-photo">
				<img src={cdnUrl(post.featured_image_url)} {...ladder(post.featured_image_url, '100vw')} alt={post.title} width="1500" height="844" fetchpriority="high" decoding="async" />
			</figure>
		{/if}

		<div class="article-grid" class:has-toc={hasToc}>
			{#if hasToc}
				<aside class="toc">
					<div class="toc-sticky">
						<p class="toc-title">On this page</p>
						<nav aria-label="On this page">
							<ol>
								{#each layout.sections as section (section.id)}
									<li><a href={`#${section.id}`} aria-current={active === section.id ? 'location' : undefined}>{section.title}</a></li>
								{/each}
							</ol>
						</nav>
						{#if topic}<a class="toc-back" href={categoryHref(topic)}>More in {topic.name}<ArrowRight aria-hidden="true" /></a>{/if}
					</div>
				</aside>
			{/if}

			<div class="article-body">
				{#if body.lead}<div class="prose">{@html body.lead}</div>{/if}
				{#each body.sections as section, i (section.id)}
					<section id={section.id} class="article-section" class:first={i === 0 && !body.lead}>
						<h2>{section.title}</h2>
						<div class="prose">{@html section.html}</div>
					</section>
				{/each}

				<aside class="article-cta" aria-labelledby="article-cta-title">
					<h2 id="article-cta-title">{copy.ctaTitle}</h2>
					{#if copy.ctaText}<p>{copy.ctaText}</p>{/if}
					<div class="cta-actions">
						<Button variant="safari" href={planHref({ from: 'journal' })} data-cta="plan_my_trip" data-cta-location="journal" class="h-12 px-6">Plan my safari <ArrowRight class="size-4" /></Button>
						<Button href="/tours" variant="outline" class="h-12 px-6">Browse safaris</Button>
					</div>
				</aside>
			</div>
		</div>
	</div>

	{#if related.length}
		<section class="related page-container" aria-labelledby="related-title" data-motion="reveal">
			<h2 id="related-title" class="home-heading">Continue exploring</h2>
			<CardSlider items={related} label="More articles" key={(item) => item.id} class="journal-related-grid">
				{#snippet card(item)}<JournalPostCard post={item} compact />{/snippet}
			</CardSlider>
		</section>
	{/if}
</article>

<style>
	.article-head { max-width: 800px; padding-top: 48px; padding-bottom: 28px; }
	h1 { margin: 0; font-size: clamp(var(--text-3xl), 1.2rem + 2.2vw, var(--text-4xl)); font-weight: 600; line-height: 1.15; letter-spacing: -0.03em; color: var(--foreground); text-wrap: balance; }
	.summary { margin: 16px 0 0; font-size: var(--text-lead); line-height: 1.7; color: var(--muted-foreground); text-wrap: pretty; }
	.meta { display: flex; flex-wrap: wrap; gap: 6px 20px; margin: 20px 0 0; font-size: var(--text-sm); color: var(--muted-foreground); }
	.meta span { display: inline-flex; align-items: center; gap: 6px; }
	.meta :global(svg) { width: 14px; height: 14px; }
	.meta a { font-weight: 600; color: var(--foreground); text-decoration: none; }
	.meta a:hover { color: #7a5a26; }

	.article-photo { margin: 0 0 40px; }
	.article-photo img { display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: var(--radius-surface); object-fit: cover; background: #e9e5da; }

	.toc-mobile { max-width: 800px; margin: 0 auto 24px; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-control); }
	.toc-mobile summary { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 12px 16px; background: #f7f5ef; font-size: var(--text-sm); font-weight: 600; color: var(--foreground); list-style: none; cursor: pointer; }
	.toc-mobile summary::-webkit-details-marker { display: none; }
	.toc-mobile summary :global(svg) { width: 16px; height: 16px; transition: transform 0.2s ease; }
	.toc-mobile[open] summary :global(svg) { transform: rotate(180deg); }
	.toc-mobile nav { padding: 6px 8px 10px; }

	ol { margin: 0; padding: 0; list-style: none; }
	nav a { display: block; padding: 8px 10px; border-radius: var(--radius-control); font-size: var(--text-sm); line-height: 1.45; color: var(--muted-foreground); text-decoration: none; transition: color 0.2s ease, background-color 0.2s ease; }
	nav a:hover { color: var(--foreground); }
	nav a[aria-current='location'] { background: #f7f5ef; font-weight: 600; color: var(--foreground); }
	.toc-mobile nav a { min-height: 44px; display: flex; align-items: center; }

	.article-grid { display: grid; gap: 24px; padding-bottom: 56px; }
	.article-body { width: 100%; max-width: 760px; min-width: 0; margin-inline: auto; }
	.toc { display: none; }
	.toc-title { margin: 0 0 10px; padding-inline: 10px; font-size: 13px; font-weight: 600; color: var(--foreground); }
	.toc-back { display: inline-flex; align-items: center; gap: 6px; margin: 18px 10px 0; font-size: var(--text-sm); font-weight: 700; color: var(--foreground); text-decoration: none; }
	.toc-back :global(svg) { width: 15px; height: 15px; transition: transform 0.2s ease; }
	.toc-back:hover { color: #7a5a26; }
	.toc-back:hover :global(svg) { transform: translateX(3px); }

	.article-section { scroll-margin-top: calc(var(--site-header-height) + 64px); margin-top: 48px; }
	.article-section.first { margin-top: 0; }
	.article-section > h2 { margin: 0 0 18px; font-size: var(--text-h4); font-weight: 600; line-height: 1.25; letter-spacing: -0.02em; color: var(--foreground); text-wrap: balance; }

	.prose { font-size: 17px; line-height: 1.8; color: color-mix(in oklch, var(--charcoal) 84%, white); overflow-wrap: break-word; }
	.prose :global(p), .prose :global(ul), .prose :global(ol), .prose :global(blockquote) { margin: 0 0 1.1em; }
	.prose :global(:last-child) { margin-bottom: 0; }
	.prose :global(h3) { margin: 1.8em 0 0.6em; font-size: var(--text-xl); font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; color: var(--foreground); }
	.prose :global(h4) { margin: 1.5em 0 0.5em; font-size: var(--text-lg); font-weight: 600; line-height: 1.35; color: var(--foreground); }
	.prose :global(ul) { padding-left: 1.3em; list-style: disc; }
	.prose :global(ol) { padding-left: 1.3em; list-style: decimal; }
	.prose :global(li + li) { margin-top: 0.4em; }
	.prose :global(li::marker) { color: var(--muted-foreground); }
	.prose :global(strong) { font-weight: 600; color: var(--foreground); }
	.prose :global(a) { font-weight: 600; color: var(--foreground); text-decoration: underline; text-decoration-color: color-mix(in oklch, var(--charcoal) 35%, transparent); text-underline-offset: 3px; text-decoration-thickness: 1px; }
	.prose :global(a:hover) { text-decoration-color: currentColor; }
	.prose :global(blockquote) { padding-left: 1.3em; font-style: italic; }

	.article-cta { margin-top: 56px; padding: 28px; border: 1px solid #e9e5da; border-radius: var(--radius-surface); background: #f7f5ef; }
	.article-cta h2 { margin: 0; font-size: var(--text-h4); font-weight: 600; line-height: 1.25; letter-spacing: -0.02em; color: var(--foreground); }
	.article-cta p { margin: 10px 0 0; font-size: var(--text-base); line-height: 1.7; color: var(--muted-foreground); }
	.cta-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 22px; }

	.related { padding-top: 48px; padding-bottom: 72px; border-top: 1px solid var(--border); }
	.related h2 { margin-bottom: 24px; }
	:global(.journal-related-grid) { display: grid; gap: 20px; }

	@media (min-width: 768px) {
		.prose { font-size: 18px; line-height: 1.85; }
		.article-cta { padding: 36px; }
		:global(.journal-related-grid) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	}
	@media (min-width: 1024px) {
		.article-head { padding-top: 56px; }
		.article-grid.has-toc { grid-template-columns: 240px minmax(0, 1fr); gap: 56px; }
		.article-grid.has-toc .article-body { margin-inline: 0; }
		.toc { display: block; }
		.toc-sticky { position: sticky; top: calc(var(--site-header-height) + 64px); max-height: calc(100dvh - var(--site-header-height) - 88px); overflow-y: auto; transition: top 0.25s ease; }
		:global(html[data-header-hidden]) .toc-sticky { top: 64px; }
		.toc-mobile { display: none; }
	}
	@media (max-width: 767px) {
		.article-head { padding-top: 32px; }
		.article-photo { margin-bottom: 28px; }
		.article-cta { padding: 22px; }
		.cta-actions :global(a) { flex: 1 1 100%; }
		.related { padding-bottom: 48px; }
	}
	@media (prefers-reduced-motion: reduce) { .toc-sticky, .toc-mobile summary :global(svg), .toc-back :global(svg) { transition: none; } }
	:global(html:has(.journal-article)) { scroll-behavior: smooth; }
	@media (prefers-reduced-motion: reduce) { :global(html:has(.journal-article)) { scroll-behavior: auto; } }
</style>
