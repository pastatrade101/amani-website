<script lang="ts">
	import { ladder } from '$lib/image-ladder';
	import { cdnUrl } from '$lib/admin/img';
	import { PHOTO } from '$lib/media-photos';

	// Travel journal articles that name a place: the article's photo (the
	// journal's own stand-in when it has none, as on its cards), its title and
	// its summary, each row one link. Bordered like the onward link tiles beside it.
	type Article = { title: string; href: string; excerpt?: string | null; image?: string | null };
	let { articles, label }: { articles: Article[]; label?: string } = $props();
</script>

{#if articles.length}
	<ul class="journal-links" aria-label={label}>
		{#each articles as article (article.href)}
			<li>
				<a href={article.href}>
					<img src={cdnUrl(article.image || PHOTO.openPlains)} {...ladder(article.image || PHOTO.openPlains, '192px')} alt="" loading="lazy" decoding="async" width="192" height="144" />
					<span class="text">
						<strong>{article.title}</strong>
						{#if article.excerpt}<span class="excerpt">{article.excerpt}</span>{/if}
					</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.journal-links { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
	a { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; gap: 16px; height: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-surface); background: #fff; color: var(--navy); text-decoration: none; transition: border-color 0.2s ease, box-shadow 0.2s ease; }
	img { width: 96px; height: 72px; border-radius: 6px; background: #e9e5da; object-fit: cover; }
	.text { display: grid; gap: 4px; min-width: 0; }
	strong { font-size: var(--text-base); font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; text-wrap: pretty; }
	.excerpt { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; color: var(--muted-foreground); font-size: var(--text-sm); line-height: 1.55; }
	a:hover { border-color: #cfc6b2; box-shadow: 0 12px 28px -22px rgb(39 36 31 / 0.5); }
	a:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; }
	@media (max-width: 639px) { a { grid-template-columns: 80px minmax(0, 1fr); gap: 14px; } img { width: 80px; height: 60px; } }
	@media (prefers-reduced-motion: reduce) { a { transition: none; } }
</style>
