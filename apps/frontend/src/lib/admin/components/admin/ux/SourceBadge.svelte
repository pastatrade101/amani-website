<script lang="ts">
  // Where a number comes from, so the dashboard never blurs Google, Clarity and
  // the site's own records together. New providers just add a row here.
  export let source = 'website';

  const MAP: Record<string, { label: string; color: string }> = {
    website: { label: 'Your website', color: '#39332b' },
    enquiries: { label: 'Your enquiries', color: '#39332b' },
    business: { label: 'Your enquiries', color: '#39332b' },
    ga4: { label: 'Google Analytics', color: '#E37400' },
    clarity: { label: 'Microsoft Clarity', color: '#977a35' },
    gsc: { label: 'Search Console', color: '#cbae6b' },
    'google-ads': { label: 'Google Ads', color: '#cbae6b' },
    'meta-ads': { label: 'Meta Ads', color: '#bf9b48' },
    hubspot: { label: 'HubSpot', color: '#FF7A59' }
  };
  $: cfg = MAP[source] ?? { label: source, color: '#7A8B87' };
</script>

<span class="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-ink/50" title={`From ${cfg.label}`}>
  <span class="size-1.5 shrink-0 rounded-full" style={`background:${cfg.color}`} aria-hidden="true"></span>
  <span class="truncate">{cfg.label}</span>
</span>
