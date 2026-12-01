<script lang="ts">
  import { ArrowUpRight } from '@lucide/svelte';

  // A launcher into Microsoft Clarity for the things that CAN'T be exported
  // (recordings, heatmaps, rage-click reports). We never recreate Clarity's UI —
  // we open it. Disabled (with a hint) until Clarity is connected.
  export let title: string;
  export let desc: string;
  export let href: string;
  export let icon: typeof ArrowUpRight;
  export let enabled = true;
</script>

{#if enabled}
  <a
    class="group flex min-w-0 items-start gap-3 rounded-xl border border-ink/10 bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-ink/20 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    {href}
    target="_blank"
    rel="noopener noreferrer"
  >
    <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-sand text-ink/65">
      <svelte:component this={icon} size={17} strokeWidth={2.1} />
    </span>
    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-1 text-[13px] font-semibold text-ink/85">
        {title}
        <ArrowUpRight size={13} strokeWidth={2.4} class="shrink-0 text-ink/35 transition group-hover:translate-x-0.5 group-hover:text-ink/70" />
      </span>
      <span class="mt-0.5 block text-xs leading-4 text-ink/55">{desc}</span>
    </span>
  </a>
{:else}
  <div class="flex min-w-0 items-start gap-3 rounded-xl border border-ink/10 bg-surface/60 p-4">
    <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-ink/[0.04] text-ink/35">
      <svelte:component this={icon} size={17} strokeWidth={2.1} />
    </span>
    <span class="min-w-0 flex-1">
      <span class="block text-[13px] font-semibold text-ink/55">{title}</span>
      <span class="mt-0.5 block text-xs leading-4 text-ink/45">Available once Clarity is connected</span>
    </span>
  </div>
{/if}
