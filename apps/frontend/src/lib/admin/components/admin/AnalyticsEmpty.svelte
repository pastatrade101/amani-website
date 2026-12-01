<script lang="ts">
  import { Lightbulb, type ArrowRight } from '@lucide/svelte';

  // Onboarding empty state: says what will appear here and how to make it happen,
  // instead of a blank "No data yet" box. `icon` is any Lucide icon component.
  export let icon: typeof ArrowRight;
  export let title: string;
  export let description = '';
  export let hint = '';
  export let minHeight = 220;
</script>

<div class="grid place-items-center content-center gap-2 px-4 py-6 text-center" style={`min-height:${minHeight}px`}>
  <span class="grid size-10 place-items-center rounded-xl bg-sand text-ink/55">
    <svelte:component this={icon} size={19} strokeWidth={1.9} />
  </span>
  <p class="mt-1 text-sm font-semibold text-ink/80">{title}</p>
  {#if description}<p class="max-w-sm text-[13px] leading-5 text-ink/55">{description}</p>{/if}
  {#if hint}
    <p class="mt-1 inline-flex max-w-sm items-start gap-1.5 text-left text-xs leading-5 text-ink/50">
      <Lightbulb size={14} class="mt-0.5 shrink-0 text-ink/40" /> <span>{hint}</span>
    </p>
  {/if}
</div>
