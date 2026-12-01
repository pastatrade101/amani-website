<script lang="ts">
  import { ArrowDownRight, ArrowUpRight } from '@lucide/svelte';
  import Counter from '../Counter.svelte';
  import Sparkline from '../Sparkline.svelte';
  import SourceBadge from './SourceBadge.svelte';

  // One KPI, provider-agnostic. Renders a real value + its source, OR — when the
  // metric isn't available from any connected source — an honest empty/deep-link
  // state. It NEVER invents a number.
  export let label: string;
  export let value: number | null = null;
  export let format: 'number' | 'percent' | 'duration' | 'currency' = 'number';
  export let source = 'website';
  export let available = true;
  export let deepLink: string | undefined = undefined;
  export let deepLinkLabel = 'Open in Clarity';
  export let emptyText = '';
  export let hint = '';
  export let series: number[] = [];
  export let icon: typeof ArrowUpRight | undefined = undefined;
  export let accent = '#153733';
  export let loading = false;
  // Previous-period benchmark. `invertChange` = a drop is good (bounce/quick-backs).
  export let changePct: number | null = null;
  export let invertChange = false;

  $: changeGood = changePct == null ? null : invertChange ? changePct < 0 : changePct > 0;
  $: changeUp = changePct != null && changePct > 0;

  // ms → "1m 20s" / "45s"
  const duration = (ms: number): string => {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return `${m}m ${s % 60}s`;
  };
  $: show = available && value != null && Number.isFinite(value);
  $: emptyLabel = emptyText || (deepLink ? 'Shows once Clarity is fully connected' : 'Shows once connected');
</script>

<div class="flex min-w-0 flex-col rounded-xl border border-ink/10 bg-surface p-4 shadow-card">
  <div class="flex items-start justify-between gap-2">
    <div class="flex min-w-0 items-center gap-2">
      {#if icon}
        <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-sand text-ink/60">
          <svelte:component this={icon} size={14} strokeWidth={2.2} />
        </span>
      {/if}
      <p class="line-clamp-2 text-[13px] font-medium leading-4 text-ink/70 sm:truncate" title={label}>{label}</p>
    </div>
    {#if show && series.length > 1}
      <span class="hidden shrink-0 sm:block"><Sparkline data={series} color="#39332b" width={56} height={20} /></span>
    {/if}
  </div>

  {#if loading}
    <div class="mt-3 h-7 w-24 animate-pulse rounded-md bg-ink/[0.06]"></div>
    <div class="mt-2.5 h-3 w-20 animate-pulse rounded bg-ink/[0.05]"></div>
  {:else if show}
    <p class="mt-3 flex items-baseline justify-between gap-2">
      <span class="text-2xl font-semibold leading-none tracking-[-0.02em] text-heading tabular-nums">
        {#if format === 'currency'}${''}<Counter value={value ?? 0} />
        {:else if format === 'percent'}<Counter value={value ?? 0} suffix="%" decimals={1} />
        {:else if format === 'duration'}{duration(value ?? 0)}
        {:else}<Counter value={value ?? 0} />{/if}
      </span>
      {#if changePct != null}
        <span class={`inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold tabular-nums ${changeGood ? 'text-emerald-700' : 'text-red-600'}`} title="Compared with the previous period">
          <svelte:component this={changeUp ? ArrowUpRight : ArrowDownRight} size={13} strokeWidth={2.4} />{Math.abs(changePct)}%
        </span>
      {/if}
    </p>
    <div class="mt-auto flex items-center justify-between gap-2 pt-3">
      <SourceBadge {source} />
      {#if hint}<span class="truncate text-[11px] text-ink/45" title={hint}>{hint}</span>{/if}
    </div>
  {:else}
    <p class="mt-3 text-[13px] leading-5 text-ink/50">{emptyLabel}</p>
    <div class="mt-auto flex items-center justify-between gap-2 pt-3">
      <SourceBadge {source} />
      {#if deepLink}
        <a
          class="inline-flex shrink-0 items-center gap-0.5 rounded-md text-xs font-semibold text-ink/60 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          href={deepLink}
          target="_blank"
          rel="noopener noreferrer"
        >
          {deepLinkLabel}<ArrowUpRight size={13} strokeWidth={2.4} />
        </a>
      {/if}
    </div>
  {/if}
</div>
