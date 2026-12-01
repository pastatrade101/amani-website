<script lang="ts">
  import { Clock, TrendingUp, Wrench } from '@lucide/svelte';
  import SourceBadge from './SourceBadge.svelte';

  export let insight: {
    priority: 'critical' | 'high' | 'medium' | 'low';
    confidence: 'high' | 'medium' | 'low';
    title: string;
    why: string;
    impact: string;
    difficulty: 'easy' | 'medium' | 'hard';
    estTime: string;
    source: string;
  };

  const PRIORITY: Record<string, { label: string; cls: string }> = {
    critical: { label: 'Fix first', cls: 'bg-red-500/10 text-red-700' },
    high: { label: 'Important', cls: 'bg-amber-500/12 text-amber-800' },
    medium: { label: 'Worth doing', cls: 'bg-sand text-ink/70' },
    low: { label: 'When you can', cls: 'bg-ink/[0.05] text-ink/55' }
  };
  $: p = PRIORITY[insight.priority] ?? PRIORITY.medium;
</script>

<!-- One suggestion inside the AI summary card: no card of its own. -->
<div class="flex min-w-0 flex-col">
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
    <span class={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${p.cls}`}>{p.label}</span>
    <span class="text-xs text-ink/50">Confidence: <span class="font-medium capitalize text-ink/70">{insight.confidence}</span></span>
  </div>
  <h5 class="mt-1.5 text-[14px] font-semibold leading-snug text-heading">{insight.title}</h5>
  <p class="mt-1 text-[13px] leading-5 text-ink/60">{insight.why}</p>
  <div class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
    <span class="inline-flex items-center gap-1 font-semibold text-emerald-700"><TrendingUp size={13} strokeWidth={2.4} /> {insight.impact}</span>
    <span class="inline-flex items-center gap-1 capitalize text-ink/60"><Wrench size={13} strokeWidth={2.2} /> {insight.difficulty}</span>
    <span class="inline-flex items-center gap-1 text-ink/60"><Clock size={13} strokeWidth={2.2} /> {insight.estTime}</span>
    <span class="ml-auto"><SourceBadge source={insight.source} /></span>
  </div>
</div>
