<!--
	Five rating stars, `filled` of them in the text colour and the rest in `off`.
	Drawn by one CSS mask (Lucide's star), not five inline SVGs: a page of
	reviews carried 78 KB of identical star markup. The stars sit straight in
	the parent's flex row (display: contents), so its gap still spaces them.
	The parent names the rating for screen readers; these are hidden.
-->
<script lang="ts">
	let { filled, size = 18, off = '#e0ddd7' }: { filled: number; size?: number; off?: string } = $props();
</script>

<span class="star-set" style:--star-size="{size}px" style:--star-off={off}>{#each Array(5) as _, i (i)}<i class="star" class:on={i < filled} aria-hidden="true"></i>{/each}</span>

<style>
	.star-set { display: contents; }
	.star {
		display: block;
		flex: none;
		width: var(--star-size);
		height: var(--star-size);
		background: var(--star-off);
		-webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z'/%3E%3C/svg%3E") center / contain no-repeat;
		mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z'/%3E%3C/svg%3E") center / contain no-repeat;
	}
	.star.on { background: currentColor; }
	@media (forced-colors: active) {
		.star { forced-color-adjust: none; background: GrayText; }
		.star.on { background: CanvasText; }
	}
</style>
