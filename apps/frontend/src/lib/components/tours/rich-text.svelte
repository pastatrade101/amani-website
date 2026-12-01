<script lang="ts">
	import { useAutolinks } from '$lib/autolink-context';
	import { sanitizeRichText } from '$lib/tour-html';

	// CMS rich text, passed through the page's own allow-list before {@html}.
	let { value, class: className = '' }: { value?: string | null; class?: string } = $props();
	// On a page that provides autolinks, the first mention of a published place or style links to its page.
	// Called once here, so this block keeps its own answer and an identical block elsewhere does not repeat the link.
	const link = useAutolinks();
	let html = $derived(link(sanitizeRichText(value)));
</script>

{#if html}
	<div class={`rich-text ${className}`}>{@html html}</div>
{/if}

<style>
	.rich-text { font-size: var(--text-sm); line-height: 1.85; color: color-mix(in oklch, var(--navy) 80%, white); overflow-wrap: anywhere; }
	.rich-text :global(p + p), .rich-text :global(p + ul), .rich-text :global(p + ol), .rich-text :global(ul + p), .rich-text :global(ol + p), .rich-text :global(ul + ul), .rich-text :global(ol + ol) { margin-top: 0.85em; }
	.rich-text :global(ul) { list-style: disc; padding-left: 1.25rem; }
	.rich-text :global(ol) { list-style: decimal; padding-left: 1.25rem; }
	.rich-text :global(li + li) { margin-top: 0.3em; }
	.rich-text :global(strong) { font-weight: 600; color: var(--navy); }
	.rich-text :global(a) { color: var(--navy); font-weight: 500; text-decoration: underline; text-underline-offset: 3px; }
	@media (min-width: 640px) { .rich-text { font-size: var(--text-base); line-height: 1.9; } }
</style>
