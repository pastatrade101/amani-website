<script lang="ts">
	/** The planner's three steps, joined by a line. Steps already passed can be reopened. */
	import { Check } from '@lucide/svelte';
	let { steps, step, onedit }: { steps: string[]; step: number; onedit: (index: number) => void } = $props();
</script>

<ol class="steps" aria-label="Planner steps">
	{#each steps as label, i (label)}
		<li class:done={i < step} class:current={i === step}>
			<button type="button" disabled={i >= step} aria-current={i === step ? 'step' : undefined} aria-label={`Step ${i + 1} of ${steps.length}: ${label}${i < step ? ', done' : ''}`} onclick={() => onedit(i)}>
				<span class="dot" aria-hidden="true">{#if i < step}<Check strokeWidth={2.6} />{:else}{i + 1}{/if}</span>
				<span class="label">{label}</span>
			</button>
		</li>
	{/each}
</ol>

<style>
	.steps { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 0; padding: 0; list-style: none; }
	li { display: flex; flex: 0 1 auto; align-items: center; gap: 10px; min-width: 0; }
	/* The line to the next step. */
	li:not(:last-child)::after { content: ''; flex: 1 1 40px; min-width: 16px; max-width: 64px; height: 1px; background: var(--border); }
	li.done:not(:last-child)::after { background: var(--navy); }
	button { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; min-width: 0; padding: 0; border: 0; background: none; color: var(--muted-foreground); font: 500 var(--text-sm)/1.2 var(--font-sans); cursor: pointer; }
	button:disabled { cursor: default; }
	.dot { display: grid; flex: none; place-items: center; width: 30px; height: 30px; border: 1px solid var(--border); border-radius: 50%; background: white; font-size: var(--text-sm); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--muted-foreground); transition: background-color 200ms ease, border-color 200ms ease, color 200ms ease; }
	.dot :global(svg) { width: 15px; height: 15px; }
	.current button { color: var(--navy); font-weight: 600; }
	.current .dot { border-color: var(--sun); background: var(--sun); color: var(--navy); }
	.done button { color: var(--navy); }
	.done .dot { border-color: var(--navy); background: var(--navy); color: white; }
	@media (hover: hover) and (pointer: fine) { .done button:hover .label { text-decoration: underline; text-underline-offset: 4px; } }
	.label { white-space: nowrap; }
	/* Phones: three equal columns, the label under its dot, the line between the dots. */
	@media (max-width: 479px) {
		.steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; }
		li { position: relative; justify-content: center; }
		li:not(:last-child)::after { position: absolute; top: 13px; left: calc(50% + 20px); right: calc(-50% + 20px); min-width: 0; max-width: none; }
		button { flex-direction: column; gap: 5px; min-height: 0; padding-bottom: 2px; font-size: var(--text-xs); text-align: center; }
		.dot { width: 26px; height: 26px; font-size: var(--text-xs); }
	}
	@media (prefers-reduced-motion: reduce) { .dot { transition: none; } }
</style>
