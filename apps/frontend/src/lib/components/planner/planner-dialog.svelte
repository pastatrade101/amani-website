<script lang="ts">
	/**
	 * The planner as a popup. Every link to /plan-my-trip on a public page opens
	 * it (the root layout catches the click), with the link's prefill. A centred
	 * card on larger screens, a full-height sheet on phones. Without JavaScript
	 * the link simply goes to the page.
	 */
	import { untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { X } from '@lucide/svelte';
	import PlanForm from './plan-form.svelte';
	import { PLANNER_PATH } from '$lib/planner/plan-href';
	import { plannerDialog, plannerOptions } from '$lib/planner/planner-dialog.svelte';
	import type { PlannerData } from '$lib/planner/prefill';

	let data = $state<PlannerData | null>(null);
	let failed = $state(false);
	// A new form each time it opens: a fresh request key and a clean start.
	let opening = $state(0);

	$effect(() => {
		if (!plannerDialog.open) return;
		const search = plannerDialog.search;
		data = null;
		failed = false;
		untrack(() => (opening += 1));
		let current = true;
		plannerOptions(search).then(
			(result) => current && (data = result),
			() => current && (failed = true)
		);
		return () => (current = false);
	});
</script>

<DialogPrimitive.Root bind:open={() => plannerDialog.open, (value) => (plannerDialog.open = value)}>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="planner-overlay" />
		<DialogPrimitive.Content class="planner-sheet" aria-label="Plan your African safari">
			<DialogPrimitive.Close class="planner-close" aria-label="Close the planner"><X strokeWidth={2.2} /></DialogPrimitive.Close>
			<div class="planner-scroll" data-plan-scroll>
				{#if failed}
					<div class="planner-failed">
						<p>We couldn’t load the planner just now.</p>
						<a href={`${PLANNER_PATH}${plannerDialog.search}`} data-sveltekit-reload>Open it as a page</a>
					</div>
				{:else}
					{#key opening}<PlanForm {data} variant="dialog" onclose={() => (plannerDialog.open = false)} />{/key}
				{/if}
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>

<style>
	:global(.planner-overlay) { position: fixed; inset: 0; z-index: 60; background: rgb(28 25 22 / .58); }
	:global(.planner-overlay[data-state='open']) { animation: planner-fade 200ms ease-out; }
	:global(.planner-overlay[data-state='closed']) { animation: planner-fade 160ms ease-in reverse forwards; }
	:global(.planner-sheet) {
		position: fixed; z-index: 61; top: 50%; left: 50%; display: flex; flex-direction: column;
		width: min(100% - 32px, 600px); max-height: min(100dvh - 40px, 880px); overflow: hidden;
		border-radius: var(--radius-surface); background: oklch(0.99 0.006 88);
		box-shadow: 0 30px 80px -30px rgb(20 18 15 / .55); outline: none; translate: -50% -50%;
	}
	:global(.planner-sheet[data-state='open']) { animation: planner-pop 260ms cubic-bezier(0.22, 1, 0.36, 1); }
	:global(.planner-sheet[data-state='closed']) { animation: planner-pop 160ms ease-in reverse forwards; }
	:global(.planner-scroll) { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
	:global(.planner-close) {
		position: absolute; z-index: 3; top: 10px; right: 10px; display: grid; place-items: center; width: 36px; height: 36px;
		border: 0; border-radius: 50%; background: rgb(255 255 255 / .92); color: var(--navy); cursor: pointer;
		box-shadow: 0 2px 10px rgb(0 0 0 / .18); transition: scale 160ms ease;
	}
	:global(.planner-close svg) { width: 18px; height: 18px; }
	:global(.planner-close:active) { scale: .94; }
	:global(.planner-close:focus-visible) { outline: 2px solid var(--sun); outline-offset: 2px; }
	.planner-failed { display: grid; gap: 12px; justify-items: center; padding: 64px 24px; text-align: center; font-size: var(--text-sm); color: var(--navy); }
	.planner-failed a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border-radius: var(--radius-control); background: var(--sun); color: var(--navy); font-weight: 700; text-decoration: none; }

	/* Phones: a full-height sheet that slides up, the buttons pinned at the bottom. */
	@media (max-width: 639px) {
		:global(.planner-sheet) { inset: 0; top: auto; left: 0; width: 100%; height: 100dvh; max-height: 100dvh; border-radius: 0; translate: none; }
		:global(.planner-sheet[data-state='open']) { animation: planner-up 300ms cubic-bezier(0.22, 1, 0.36, 1); }
		:global(.planner-sheet[data-state='closed']) { animation: planner-up 200ms ease-in reverse forwards; }
		:global(.planner-close) { top: calc(8px + env(safe-area-inset-top)); right: 8px; }
	}
	@keyframes -global-planner-fade { from { opacity: 0; } }
	@keyframes -global-planner-pop { from { opacity: 0; transform: translateY(12px) scale(.98); } }
	@keyframes -global-planner-up { from { transform: translateY(100%); } }
	@media (prefers-reduced-motion: reduce) {
		:global(.planner-overlay), :global(.planner-sheet) { animation-duration: 1ms !important; }
	}
</style>
