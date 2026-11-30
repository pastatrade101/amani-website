<script lang="ts">
	import { Slider } from 'bits-ui';
	import type { RangeFacet } from '$lib/tour-filter';

	/**
	 * A two-handled slider over a histogram, for the tour length and the price.
	 * The bars count the safaris at each value with the other filters kept; the
	 * list follows when a handle is let go (or moved with the keyboard), so a
	 * drag doesn't refilter, and rewrite the address, on every pixel.
	 */
	let { facet, label, format, onchange }: { facet: RangeFacet; label: string; format: (value: number) => string; onchange: (span: number[]) => void } = $props();

	let dragging = $state<number[] | null>(null);
	let value = $derived(dragging ?? [facet.low, facet.high]);
	let top = $derived(Math.max(1, ...facet.bins.map((bin) => bin.count)));
	// Whole-number scales (days) include both ends of a bar; prices run up to the next bar.
	const inside = (from: number, to: number) => (facet.step === 1 ? to >= value[0] && from <= value[1] : to > value[0] && from < value[1]);
</script>

<div class="range-filter">
	<div class="bars" aria-hidden="true">
		{#each facet.bins as bin (bin.from)}<span class:in={inside(bin.from, bin.to)} style={`--h: ${bin.count ? Math.max(bin.count / top, 0.1) : 0}`}></span>{/each}
	</div>
	<Slider.Root
		type="multiple"
		{value}
		min={facet.min}
		max={facet.max}
		step={facet.step}
		autoSort
		class="slider"
		onValueChange={(next) => (dragging = next)}
		onValueCommit={(next) => {
			dragging = null;
			onchange(next);
		}}
	>
		{#snippet children({ thumbItems })}
			<span class="track"><Slider.Range class="fill" /></span>
			{#each thumbItems as thumb (thumb.index)}
				<Slider.Thumb index={thumb.index} class="thumb" aria-label={`${thumb.index === 0 ? 'Lowest' : 'Highest'} ${label}`} aria-valuetext={format(thumb.value)} />
			{/each}
		{/snippet}
	</Slider.Root>
	<div class="ends" aria-hidden="true"><span>{format(value[0])}</span><span>{format(value[1])}</span></div>
</div>

<style>
	/* --thumb sets the handle size; the bars sit inside the handles' travel. */
	.range-filter { --thumb: 22px; margin-top: 12px; }
	.bars { display: flex; align-items: flex-end; gap: 2px; height: 40px; padding-inline: calc(var(--thumb) / 2); }
	.bars span { flex: 1; min-width: 0; height: calc(var(--h) * 100%); border-radius: 2px 2px 0 0; background: oklch(0.91 0.018 82); transition: background-color 160ms ease-out, height 260ms cubic-bezier(0.22, 1, 0.36, 1); }
	.bars span.in { background: oklch(0.78 0.05 76); }
	/* Taller than the handles, so a thumb is easy to catch on a phone. */
	.range-filter :global(.slider) { position: relative; display: flex; align-items: center; width: 100%; height: 32px; margin-block: -5px; touch-action: none; user-select: none; cursor: pointer; }
	.track { position: relative; flex: 1; height: 4px; overflow: hidden; border-radius: 2px; background: oklch(0.89 0.014 80); }
	.track :global(.fill) { position: absolute; height: 100%; background: var(--navy); }
	.range-filter :global(.thumb) { display: block; width: var(--thumb); height: var(--thumb); border: 2px solid var(--navy); border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgb(20 18 15 / 0.22); cursor: grab; transition: box-shadow 160ms ease-out, scale 160ms ease-out; }
	.range-filter :global(.thumb[data-active]) { cursor: grabbing; scale: 1.08; }
	.range-filter :global(.thumb:focus-visible) { outline: none; box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 55%, transparent), 0 1px 3px rgb(20 18 15 / 0.22); }
	.ends { display: flex; justify-content: space-between; gap: 12px; margin-top: 6px; color: var(--navy); font-size: var(--text-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
	@media (hover: hover) and (pointer: fine) { .range-filter :global(.thumb:hover) { box-shadow: 0 0 0 5px color-mix(in oklch, var(--navy) 10%, transparent), 0 1px 3px rgb(20 18 15 / 0.22); } }
	@media (prefers-reduced-motion: reduce) { .bars span, .range-filter :global(.thumb) { transition: none; } }
</style>
