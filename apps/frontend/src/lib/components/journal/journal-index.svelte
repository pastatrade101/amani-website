<script lang="ts">
	import { categoryHref, journalDate, postHref, type JournalPost, type JournalTopic } from '$lib/journal';

	/**
	 * Every article in the journal as plain ruled lists, one per topic in the
	 * topic order, newest first, then any article outside a topic. Rendered on
	 * the server, so each article is one link away from the journal's front page.
	 */
	let { topics, unfiled = [] }: { topics: JournalTopic[]; unfiled?: JournalPost[] } = $props();

	let groups = $derived([
		...topics.map((topic) => ({ key: topic.id, name: topic.name, href: categoryHref(topic), posts: topic.posts })),
		...(unfiled.length ? [{ key: 'unfiled', name: 'More articles', href: '', posts: unfiled }] : [])
	]);
	const count = (n: number) => `${n} ${n === 1 ? 'article' : 'articles'}`;
	const dated = (post: JournalPost) => post.published_at || post.created_at || '';
</script>

<div class="journal-index">
	{#each groups as group (group.key)}
		<section class="index-group" aria-labelledby={`index-${group.key}`}>
			<div class="index-topic">
				<h3 id={`index-${group.key}`}>{#if group.href}<a href={group.href}>{group.name}</a>{:else}{group.name}{/if}</h3>
				<p>{count(group.posts.length)}</p>
			</div>
			<ul>
				{#each group.posts as post (post.id)}
					<li>
						<a href={postHref(post)}>
							<span class="index-title">{post.title}</span>
							{#if journalDate(dated(post))}<time datetime={dated(post)}>{journalDate(dated(post))}</time>{/if}
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>

<style>
	.journal-index { display: grid; }
	.index-group { display: grid; grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr); gap: 8px 48px; padding: 28px 0; border-top: 1px solid var(--border); }
	.index-group:last-child { border-bottom: 1px solid var(--border); }
	.index-topic h3 { margin: 0; font-size: var(--text-lg); font-weight: 600; line-height: 1.35; color: var(--navy); text-wrap: balance; }
	.index-topic a { border-radius: 4px; color: inherit; text-decoration: none; transition: color 0.2s ease; }
	.index-topic p { margin: 4px 0 0; font-size: var(--text-sm); color: var(--muted-foreground); }
	ul { display: grid; margin: 0; padding: 0; list-style: none; }
	li + li { border-top: 1px dashed var(--border); }
	li a { display: flex; align-items: baseline; justify-content: space-between; gap: 6px 24px; min-height: 44px; padding: 10px 0; border-radius: 4px; color: var(--foreground); text-decoration: none; transition: color 0.2s ease; }
	li:first-child a { padding-top: 0; }
	.index-title { font-size: var(--text-base); font-weight: 500; line-height: 1.45; text-wrap: pretty; }
	time { flex: none; font-size: var(--text-sm); line-height: 1.45; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
	.index-topic a:hover, li a:hover { color: #7a5a26; }
	a:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
	@media (max-width: 767px) {
		.index-group { grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 24px 0; }
		/* Phones: the date drops under the title, both on the one rail. */
		li a { flex-direction: column; justify-content: center; gap: 2px; }
	}
	@media (prefers-reduced-motion: reduce) { a { transition: none; } }
</style>
