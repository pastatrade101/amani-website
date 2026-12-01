<script lang="ts">
  import { Button as CmsButton } from '$lib/components/ui/button';

  import { onMount } from 'svelte';
  import {
    Activity, AlertTriangle, AppWindow, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bot, Check,
    CheckCircle2, ClipboardList, Compass, Download, ExternalLink, Eye, Flame, Globe, Hand,
    Info, Lightbulb, Link2, MapPin, MessageCircle, Monitor, MousePointer2, MousePointerClick,
    MoveVertical, PlayCircle, RefreshCw, ScanEye, Send, Sparkles, Target, TrendingUp, Trophy, Users, Zap
  } from '@lucide/svelte';
  import { env as publicEnv } from '$env/dynamic/public';
  import { api } from '$lib/admin/api/client';
  import { clarityDashboardUrl } from '$lib/admin/clarity';
  import { tagConfig } from '$lib/tracking/tags';
  import ChartCanvas from '$lib/admin/components/admin/ChartCanvas.svelte';
  import Sparkline from '$lib/admin/components/admin/Sparkline.svelte';
  import Counter from '$lib/admin/components/admin/Counter.svelte';
  import AnalyticsEmpty from '$lib/admin/components/admin/AnalyticsEmpty.svelte';
  import MetricCard from '$lib/admin/components/admin/ux/MetricCard.svelte';
  import InsightCard from '$lib/admin/components/admin/ux/InsightCard.svelte';
  import BreakdownBars from '$lib/admin/components/admin/ux/BreakdownBars.svelte';
  import DeepLinkCard from '$lib/admin/components/admin/ux/DeepLinkCard.svelte';
  import ScoreRing from '$lib/admin/components/admin/ux/ScoreRing.svelte';
  import { barConfig, doughnutConfig, funnelConfig, lineConfig } from '$lib/admin/charts';

  type Tally = Array<{ label: string; value: number }>;
  type Overview = {
    visitors: number; interactions: number; planMyTripSubmissions: number; requestTripSubmissions: number;
    aiLeads: number; whatsappClicks: number; phoneClicks: number; emailClicks: number; aiAdvisorOpened: number;
    totalLeads: number; formOpens: number; formConversionRate: number; leadConversionRate: number;
  };
  type LeadData = {
    total: number; leadsByDay: Array<{ date: string; value: number }>;
    bySource: Tally; byDestination: Tally; byBudget: Tally; byExperience: Tally;
    byTravellerType: Tally; byAccommodation: Tally; byStatus: Tally;
  };
  type Funnel = { stages: Array<{ key: string; label: string; value: number }>; rates: Record<string, number> };
  type Traffic = { byDay: Array<{ date: string; visitors: number; whatsapp: number; ai: number; events: number }>; byDevice: Tally; topEvents: Tally };
  type Ga4 = {
    configured: boolean; error?: string; activeUsers: number; totalUsers: number; sessions: number; pageViews: number;
    byDay: Array<{ date: string; users: number; sessions: number; pageViews: number }>;
    topPages: Tally; sources: Tally; countries: Tally; devices: Tally;
  };
  // Real Microsoft Clarity aggregates (Data Export API) — nulls where unavailable.
  type ClarityTotals = {
    sessions: number | null; botSessions: number | null; distinctUsers: number | null; pagesPerSession: number | null;
    avgScrollDepth: number | null; totalTimeMs: number | null; activeTimeMs: number | null; rageClicks: number | null;
    deadClicks: number | null; excessiveScroll: number | null; quickBacks: number | null; scriptErrors: number | null; errorClicks: number | null;
  };
  type Clarity = {
    configured: boolean; error?: string; windowDays: number; fetchedAt: string | null;
    totals: ClarityTotals; byDevice: Tally; byBrowser: Tally; byCountry: Tally; byUrl: Tally;
  };
  type UxInsight = {
    id: string; priority: 'critical' | 'high' | 'medium' | 'low'; confidence: 'high' | 'medium' | 'low';
    title: string; why: string; impact: string; difficulty: 'easy' | 'medium' | 'hard'; estTime: string; source: string;
  };
  type UxInsights = { available: boolean; reason?: string; generatedAt: string | null; summary: string | null; insights: UxInsight[]; dataSources: string[] };
  // Deterministic website-intelligence engine (no LLM) — health/category scores,
  // executive summary, rule-based alerts, prioritized actions, real timeline.
  type MetricRef = { value: number | null; source: string; changePct: number | null; status: 'direct' | 'derived' | 'na'; note?: string };
  type CategoryScore = { key: string; label: string; score: number | null; changePct: number | null; available: boolean; reason: string; basis: string };
  type WiAlert = { id: string; severity: 'critical' | 'warning' | 'info' | 'success'; category: string; title: string; detail: string; metric: string | null; deepLink?: string };
  type WiAction = { id: string; priority: 'critical' | 'high' | 'medium' | 'low'; category: string; issue: string; supportingMetric: string; why: string; fix: string; expectedOutcome: string; effort: 'easy' | 'medium' | 'hard'; confidence: 'high' | 'medium' | 'low'; deepLink?: string };
  type WiTimeline = { when: string; date: string; label: string; detail: string; direction: 'up' | 'down' | 'flat' };
  type Intelligence = {
    generatedAt: string; range: { from: string; to: string; days: number; label: string };
    sources: { firstParty: boolean; ga4: boolean; clarity: boolean };
    health: { score: number | null; status: string; changePct: number | null; criticalCount: number; basis: string; contributing: string[] };
    categoryScores: CategoryScore[];
    executive: { metrics: Record<string, MetricRef>; biggestDropOff: string | null; topIssue: string | null };
    alerts: WiAlert[]; actions: WiAction[]; timeline: WiTimeline[];
  };
  // A source-labeled KPI — provider-agnostic so new providers slot in unchanged.
  type MetricCardModel = {
    key: string; label: string; value: number | null; format?: 'number' | 'percent' | 'duration' | 'currency';
    source: string; available: boolean; deepLink?: string; deepLinkLabel?: string; emptyText?: string;
    hint?: string; series?: number[]; icon?: typeof Users; accent?: string;
  };

  const RANGES = [
    { k: 'today', l: 'Today' }, { k: 'yesterday', l: 'Yesterday' }, { k: '7d', l: '7 days' },
    { k: '30d', l: '30 days' }, { k: 'this_month', l: 'This month' }, { k: 'last_month', l: 'Last month' }
  ];

  let range = '30d';
  let loading = true;
  let overview: Overview | null = null;
  let leads: LeadData | null = null;
  let funnel: Funnel | null = null;
  let traffic: Traffic | null = null;
  let ga4: Ga4 | null = null;
  let clarity: Clarity | null = null;
  let ux: UxInsights | null = null;
  let intel: Intelligence | null = null;
  let uxLoading = false;
  let copied = false;
  let updatedAt = 0;
  let eventView: 'business' | 'dev' = 'business';
  let activeStep = -1;

  // ── Microsoft Clarity — one source inside the UX Intelligence Hub. Recordings
  // & heatmaps stay in Clarity (deep-linked); real aggregates come from the API.
  const clarityId = publicEnv.PUBLIC_CLARITY_PROJECT_ID;
  const clarityConnected = Boolean(clarityId);
  const clarityUrl = clarityDashboardUrl(clarityId);
  const clarityLink = (view: string) =>
    clarityId ? `https://clarity.microsoft.com/projects/view/${clarityId}/${view}` : 'https://clarity.microsoft.com/';

  const load = async () => {
    loading = true;
    const params = { range };
    try {
      const [o, l, f, t, g] = await Promise.all([
        api.analytics.overview(params), api.analytics.leads(params),
        api.analytics.funnel(params), api.analytics.timeseries(params),
        api.analytics.traffic(params)
      ]);
      overview = o.data as Overview;
      leads = l.data as LeadData;
      funnel = f.data as Funnel;
      traffic = t.data as Traffic;
      ga4 = g.data as Ga4;
      updatedAt = Date.now();
    } catch {
      overview = null; leads = null; funnel = null; traffic = null; ga4 = null;
    } finally {
      loading = false;
    }
    void loadUx();
  };

  // UX Intelligence (Clarity aggregates + grounded AI insights) loads separately
  // so the core KPIs never wait on it. `force` bypasses the server-side cache.
  const loadUx = async (force = false) => {
    uxLoading = true;
    const q = force ? { range, refresh: '1' } : { range };
    try {
      const [c, u, w] = await Promise.all([
        api.analytics.clarity(force ? { refresh: '1' } : undefined).catch(() => null),
        api.analytics.uxInsights(q).catch(() => null),
        api.analytics.intelligence({ range }).catch(() => null)
      ]);
      clarity = (c?.data ?? null) as Clarity | null;
      ux = (u?.data ?? null) as UxInsights | null;
      intel = (w?.data ?? null) as Intelligence | null;
    } finally {
      uxLoading = false;
    }
  };

  // ── Export + share (real data only) ─────────────────────────────────────────
  const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const exportCsv = () => {
    if (typeof document === 'undefined') return;
    const rows: string[][] = [['Section', 'Metric', 'Value', 'Source', 'Change vs prev']];
    const m = intel?.executive.metrics ?? {};
    for (const [k, v] of Object.entries(m)) rows.push(['Executive', k, v.value == null ? 'N/A' : String(v.value), v.source, v.changePct == null ? '' : `${v.changePct}%`]);
    for (const s of intel?.categoryScores ?? []) rows.push(['Score', s.label, s.score == null ? 'N/A' : String(s.score), 'derived', s.changePct == null ? '' : `${s.changePct}%`]);
    for (const a of intel?.actions ?? []) rows.push(['Action', a.issue, a.supportingMetric, a.priority, a.expectedOutcome]);
    const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `website-analytics-${range}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const copyLink = async () => {
    if (typeof window === 'undefined') return;
    try { await navigator.clipboard.writeText(window.location.href); copied = true; setTimeout(() => (copied = false), 1800); } catch { /* clipboard blocked */ }
  };

  const setRange = (k: string) => { range = k; activeStep = -1; void load(); };
  const scrollTo = (id: string) => { if (typeof document !== 'undefined') document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  onMount(load);

  // ── helpers ──────────────────────────────────────────────────────────────
  const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : a > 0 ? 100 : 0);
  const share = (v: number, total: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  // Momentum = 2nd half of the period vs the 1st half of the same daily series.
  const momentum = (series: number[]): { pct: number } | null => {
    const s = (series ?? []).filter((n) => Number.isFinite(n));
    if (s.length < 4) return null;
    const mid = Math.floor(s.length / 2);
    const earlier = s.slice(0, mid).reduce((a, b) => a + b, 0);
    const recent = s.slice(mid).reduce((a, b) => a + b, 0);
    if (earlier === 0 && recent === 0) return null;
    return { pct: pct(recent, earlier) };
  };
  const topRow = (t?: Tally) =>
    (t ?? []).filter((x) => x.value > 0 && x.label !== 'Not specified' && x.label !== '(not set)').sort((a, b) => b.value - a.value)[0] ?? null;
  const sum = (t?: Tally) => (t ?? []).reduce((a, x) => a + x.value, 0);

  const rel = (ts: number, ref: number) => {
    if (!ts) return '';
    const m = Math.round((ref - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    return `${Math.round(m / 60)}h ago`;
  };
  let now = Date.now();
  onMount(() => { const i = setInterval(() => (now = Date.now()), 30000); return () => clearInterval(i); });
  $: lastUpdatedLabel = updatedAt ? `Updated ${rel(updatedAt, now)}` : '';

  // ── KPI cards (with per-card daily series for sparkline + trend) ────────────
  $: visitorSeries = (traffic?.byDay ?? []).map((d) => d.visitors);
  $: leadSeries = (leads?.leadsByDay ?? []).map((d) => d.value);
  $: eventSeries = (traffic?.byDay ?? []).map((d) => d.events);
  $: waSeries = (traffic?.byDay ?? []).map((d) => d.whatsapp);
  $: aiSeries = (traffic?.byDay ?? []).map((d) => d.ai);

  // ── UX friction cards (Clarity) — real or honestly empty; source-labeled.
  // The business + GA4 KPIs now live in the deterministic Executive summary.
  // Connected means Google answered: a key that GA4 refuses is not "live".
  $: ga4Cfg = ga4?.configured === true && !ga4?.error;
  $: ga4NeedsAccess = /permission/i.test(ga4?.error ?? '');
  $: ga4Note = ga4Cfg
    ? 'Connected'
    : ga4?.configured
      ? ga4NeedsAccess ? 'Waiting for access to be granted' : 'Not answering right now'
      : 'Not connected yet';
  const gtmId = tagConfig().gtm;
  $: cCfg = clarity?.configured === true; // Data Export API token present (real numbers)
  $: cT = clarity?.totals ?? null;

  $: clarityMetrics = [
    { key: 'rage', label: 'Repeated clicks', value: cT?.rageClicks ?? null, source: 'clarity', available: cCfg && cT?.rageClicks != null, deepLink: clarityLink('impressions'), deepLinkLabel: 'Watch recordings', icon: Hand, accent: '#977a35' },
    { key: 'dead', label: 'Clicks that do nothing', value: cT?.deadClicks ?? null, source: 'clarity', available: cCfg && cT?.deadClicks != null, deepLink: clarityLink('impressions'), deepLinkLabel: 'Watch recordings', icon: MousePointer2, accent: '#977a35' },
    { key: 'scroll', label: 'How far people scroll', value: cT?.avgScrollDepth ?? null, format: 'percent', source: 'clarity', available: cCfg && cT?.avgScrollDepth != null, deepLink: clarityLink('heatmaps'), deepLinkLabel: 'Open heatmap', icon: MoveVertical, accent: '#977a35' },
    { key: 'quick', label: 'Left straight away', value: cT?.quickBacks ?? null, source: 'clarity', available: cCfg && cT?.quickBacks != null, deepLink: clarityLink('impressions'), deepLinkLabel: 'Watch recordings', icon: Zap, accent: '#977a35' }
  ] as MetricCardModel[];

  // Breakdowns prefer GA4 (richer), falling back to Clarity; each stays labeled.
  $: deviceRows = ga4Cfg && ga4!.devices.length ? ga4!.devices : clarity?.byDevice ?? [];
  $: deviceSource = ga4Cfg && ga4!.devices.length ? 'ga4' : 'clarity';
  $: countryRows = ga4Cfg && ga4!.countries.length ? ga4!.countries : clarity?.byCountry ?? [];
  $: countrySource = ga4Cfg && ga4!.countries.length ? 'ga4' : 'clarity';
  $: pageRows = ga4Cfg && ga4!.topPages.length ? ga4!.topPages : clarity?.byUrl ?? [];
  $: pageSource = ga4Cfg && ga4!.topPages.length ? 'ga4' : 'clarity';
  $: browserRows = clarity?.byBrowser ?? [];

  // Connection panel — the tools the site reports to; each reflects real config.
  $: hubSources = [
    // The container the public site loads (web container's PUBLIC_GTM_ID); it carries the GA4 and Ads tags.
    { key: 'gtm', label: 'Google Tag Manager', connected: Boolean(gtmId), note: gtmId ? 'Running on the site' : 'Not connected yet' },
    { key: 'ga4', label: 'Google Analytics', connected: ga4Cfg, note: ga4Note },
    { key: 'clarity', label: 'Microsoft Clarity', connected: clarityConnected, note: cCfg ? 'Connected' : clarityConnected ? 'Recordings on · numbers not connected yet' : 'Not connected yet' }
  ];
  $: connectedCount = hubSources.filter((s) => s.connected).length;

  // ── Executive summary — real KPIs + previous-period benchmarks (deterministic).
  const execConfig: Array<{ key: string; label: string; icon: typeof Users; accent: string; format?: 'percent'; series?: () => number[] }> = [
    { key: 'visitors', label: 'Visitors', icon: Users, accent: '#4A3728', series: () => visitorSeries },
    { key: 'sessions', label: 'Visits', icon: Activity, accent: '#E37400' },
    { key: 'pageViews', label: 'Page views', icon: Eye, accent: '#E37400' },
    { key: 'interactions', label: 'Actions on the site', icon: MousePointerClick, accent: '#153733' },
    { key: 'leads', label: 'Enquiries', icon: Target, accent: '#153733', series: () => leadSeries },
    { key: 'conversionRate', label: 'Enquiry rate', icon: TrendingUp, accent: '#153733', format: 'percent' },
    { key: 'formOpens', label: 'Forms opened', icon: ClipboardList, accent: '#4A3728' },
    { key: 'formSubmissions', label: 'Forms sent', icon: Send, accent: '#4A3728' },
    { key: 'bookingRequests', label: 'Trip requests', icon: MapPin, accent: '#153733' },
    { key: 'whatsappClicks', label: 'WhatsApp clicks', icon: MessageCircle, accent: '#128C7E', series: () => waSeries }
  ];
  $: execCards = intel
    ? execConfig.flatMap((cfg) => {
        const ref = intel!.executive.metrics[cfg.key];
        return ref ? [{ cfg, ref }] : [];
      })
    : [];

  // Card surface + keyboard focus ring, shared by every block on the page.
  const CARD = 'rounded-xl border border-ink/10 bg-surface shadow-card';
  const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-1';

  // deterministic-alert + action styling (const maps, used in markup)
  const ALERT_STYLE: Record<string, { tile: string; text: string; icon: typeof Info }> = {
    critical: { tile: 'bg-red-500/10 text-red-600', text: 'text-red-700', icon: AlertTriangle },
    warning: { tile: 'bg-amber-500/12 text-amber-700', text: 'text-amber-700', icon: AlertTriangle },
    info: { tile: 'bg-sand text-ink/60', text: 'text-ink/60', icon: Info },
    success: { tile: 'bg-emerald-500/10 text-emerald-700', text: 'text-emerald-700', icon: CheckCircle2 }
  };
  const PRIO_STYLE: Record<string, { label: string; cls: string }> = {
    critical: { label: 'Fix first', cls: 'bg-red-500/10 text-red-700' },
    high: { label: 'Important', cls: 'bg-amber-500/12 text-amber-800' },
    medium: { label: 'Worth doing', cls: 'bg-sand text-ink/70' },
    low: { label: 'When you can', cls: 'bg-ink/[0.05] text-ink/55' }
  };
  $: healthStatusColor =
    intel?.health.score == null ? 'text-ink/40'
    : intel.health.score >= 70 ? 'text-emerald-600'
    : intel.health.score >= 50 ? 'text-amber-600' : 'text-red-500';

  $: cards = overview
    ? [
        { label: 'Visitors', value: overview.visitors, suffix: '', helper: 'People who visited the site', icon: Users, series: visitorSeries, anchor: 'sec-traffic' },
        { label: 'Enquiries', value: overview.totalLeads, suffix: '', helper: `${overview.leadConversionRate}% of visitors enquired`, icon: ClipboardList, series: leadSeries, anchor: 'sec-leads' },
        { label: 'Plan My Safari', value: overview.planMyTripSubmissions, suffix: '', helper: 'Sent from the safari planner', icon: MapPin, series: [] as number[], anchor: 'sec-leads' },
        { label: 'Request This Trip', value: overview.requestTripSubmissions, suffix: '', helper: 'Sent from a tour page', icon: Send, series: [] as number[], anchor: 'sec-leads' },
        { label: 'AI advisor enquiries', value: overview.aiLeads, suffix: '', helper: `${overview.aiAdvisorOpened} chats started`, icon: Bot, series: aiSeries, anchor: 'sec-events' },
        { label: 'WhatsApp clicks', value: overview.whatsappClicks, suffix: '', helper: `Plus ${overview.phoneClicks} calls · ${overview.emailClicks} emails`, icon: MessageCircle, series: waSeries, anchor: 'sec-events' },
        { label: 'Forms finished', value: overview.formConversionRate, suffix: '%', helper: `Of ${overview.formOpens} forms opened`, icon: TrendingUp, series: [] as number[], anchor: 'sec-funnel' },
        { label: 'Actions on the site', value: overview.interactions, suffix: '', helper: 'Clicks, searches and page views', icon: MousePointerClick, series: eventSeries, anchor: 'sec-events' }
      ]
    : [];

  // ── Conversion funnel drop-offs + auto-detected bottleneck ──────────────────
  const RATE_STEPS = [
    { key: 'visitorsToFormOpen', label: 'Visit → open a form', tip: 'Few visitors start an enquiry. Make the “Plan my safari” button easier to see near the top of each page.' },
    { key: 'formOpenToSubmit', label: 'Open a form → send it', tip: 'People open the form but don’t send it. Fewer questions and a line about privacy usually help.' },
    { key: 'submitToContacted', label: 'Enquiry → reply sent', tip: 'Some enquiries haven’t been marked as replied. Travellers expect an answer within a few hours.' },
    { key: 'contactedToBooked', label: 'Reply → booking', tip: 'Replied enquiries aren’t turning into bookings yet. A faster quote, clear prices and a friendly follow-up help.' }
  ];
  $: funnelSteps = funnel ? RATE_STEPS.map((s) => ({ ...s, rate: funnel!.rates[s.key] ?? 0, dropoff: Math.max(0, 100 - (funnel!.rates[s.key] ?? 0)) })) : [];
  $: bottleneck = funnelSteps.length ? [...funnelSteps].sort((a, b) => a.rate - b.rate)[0] : null;

  // ── AI insight engine — plain-language, derived only from the real data ─────
  type Insight = { icon: typeof Trophy; tone: 'up' | 'down' | 'good' | 'warn' | 'neutral'; label: string; text: string };
  $: insights = (() => {
    if (!overview) return [] as Insight[];
    const out: Insight[] = [];
    const vm = momentum(visitorSeries) ?? momentum(eventSeries);
    if (vm) {
      const up = vm.pct >= 0;
      out.push({
        icon: up ? ArrowUpRight : ArrowDownRight, tone: up ? 'up' : 'down', label: 'Visitors',
        text: `Visits are ${up ? 'up' : 'down'} ${Math.abs(vm.pct)}% in the second half of this period compared with the first half.`
      });
    }
    const dest = topRow(leads?.byDestination);
    if (dest) out.push({ icon: MapPin, tone: 'good', label: 'Most asked-about place', text: `${dest.label} was named in ${dest.value} enquir${dest.value === 1 ? 'y' : 'ies'} (${share(dest.value, leads!.total)}% of all enquiries).` });
    const src = topRow(leads?.bySource);
    if (src) out.push({ icon: Compass, tone: 'good', label: 'Where enquiries start', text: `Most enquiries came through ${src.label}: ${src.value} (${share(src.value, leads!.total)}% of all enquiries).` });
    if (bottleneck) out.push({ icon: AlertTriangle, tone: 'warn', label: 'Where most people stop', text: `${bottleneck.label}: ${bottleneck.rate}% carry on to the next step. This is the step to improve first.` });
    if (overview.leadConversionRate != null) {
      const good = overview.leadConversionRate >= 2;
      out.push({ icon: Target, tone: good ? 'good' : 'neutral', label: 'Enquiry rate', text: `${overview.leadConversionRate}% of visitors sent an enquiry${good ? '. That is a healthy rate for a safari, which people take time to plan.' : '. Clearer buttons to plan a trip could lift this.'}` });
    }
    if (bottleneck) out.push({ icon: Lightbulb, tone: 'neutral', label: 'What to try', text: bottleneck.tip });
    return out;
  })();
  const TONE: Record<Insight['tone'], string> = {
    up: 'bg-emerald-500/12 text-emerald-600', down: 'bg-red-500/12 text-red-600',
    good: 'bg-forest/12 text-forest', warn: 'bg-amber-500/15 text-amber-600', neutral: 'bg-brand-gold/15 text-clay'
  };

  // ── Business-friendly event names (toggle vs raw GA4 names) ──────────────────
  const EVENT_LABELS: Record<string, string> = {
    page_view: 'Page viewed', tour_page_view: 'Tour viewed', destination_page_view: 'Destination viewed',
    safari_style_view: 'Safari style viewed', accommodation_view: 'Stay viewed', tour_list_view: 'Tours list viewed',
    tour_card_click: 'Tour selected', related_tour_click: 'Related tour clicked', tour_filter_used: 'Filters used',
    search: 'Searched', no_search_results: 'Search found nothing',
    plan_my_trip_opened: 'Safari planner opened', plan_my_trip_submitted: 'Planner enquiry sent',
    begin_journey_opened: 'Journey planner opened', begin_journey_submitted: 'Journey enquiry sent',
    request_trip_opened: 'Quote request started', request_trip_submitted: 'Trip request sent',
    form_submit_error: 'Form didn’t send', ai_advisor_opened: 'AI advisor opened', ai_advisor_message_sent: 'AI advisor message',
    ai_advisor_lead_created: 'AI advisor enquiry', cta_click: 'Button clicked',
    whatsapp_click: 'WhatsApp clicked', phone_click: 'Phone clicked', email_click: 'Email clicked'
  };
  const prettyEvent = (raw: string) => EVENT_LABELS[raw] ?? raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  // ── Chart configs ───────────────────────────────────────────────────────────
  const topRows = (t: Tally, n = 6) =>
    (t ?? []).filter((x) => x.value > 0 && x.label !== 'Not specified' && x.label !== '(not set)').slice(0, n);
  const cleanRows = (t: Tally, n = 6) => {
    const rows = (t ?? []).filter((x) => x.label !== 'Not specified' && x.label !== '(not set)' && x.value > 0).slice(0, n);
    return { rows, max: Math.max(1, ...rows.map((x) => x.value)) };
  };

  $: leadsLineCfg = lineConfig((leads?.leadsByDay ?? []).map((d) => d.date.slice(5)), (leads?.leadsByDay ?? []).map((d) => d.value), ' enquiries');
  $: sourceDonutCfg = doughnutConfig(topRows(leads?.bySource ?? []), ' enquiries');
  $: budgetDonutCfg = doughnutConfig(topRows(leads?.byBudget ?? []), ' enquiries');
  $: destBarCfg = barConfig(topRows(leads?.byDestination ?? [], 7), { horizontal: true, unit: ' enquiries' });
  $: funnelCfg = funnel ? funnelConfig(funnel.stages) : null;
  $: deviceDonutCfg = doughnutConfig(topRows(traffic?.byDevice ?? [], 3));

  $: ga4ListBlocks = ga4
    ? [
        { title: 'Most visited pages', list: cleanRows(ga4.topPages, 8) },
        { title: 'Where visitors come from', list: cleanRows(ga4.sources) },
        { title: 'Countries', list: cleanRows(ga4.countries) },
        { title: 'Devices', list: cleanRows(ga4.devices, 3) }
      ]
    : [];
  // Most-viewed tours / destinations, derived from real GA4 page paths.
  const pagesUnder = (prefix: string, n = 6) =>
    cleanRows((ga4?.topPages ?? []).filter((p) => String(p.label).startsWith(prefix) && String(p.label) !== prefix)
      .map((p) => ({ label: String(p.label).replace(prefix, '').replace(/\/$/, '') || '—', value: p.value })), n);
  $: topTourPages = ga4?.configured ? pagesUnder('/tours/') : { rows: [], max: 1 };
  $: topDestPages = ga4?.configured ? pagesUnder('/destinations/') : { rows: [], max: 1 };

  $: breakdownBlocks = leads
    ? [
        { t: 'What they want to do', ...cleanRows(leads.byExperience) },
        { t: 'Who is travelling', ...cleanRows(leads.byTravellerType) },
        { t: 'Where they want to stay', ...cleanRows(leads.byAccommodation) }
      ]
    : [];
  $: statusRows = leads ? cleanRows(leads.byStatus, 8) : { rows: [], max: 1 };
  $: topEventRows = traffic ? cleanRows(traffic.topEvents, 8) : { rows: [], max: 1 };
</script>

<section class="grid gap-6">
  <!-- header + range filter -->
  <header class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
    <div class="min-w-0">
      <h2 class="text-2xl font-semibold tracking-[-0.02em] text-heading">How your website is doing</h2>
      <p class="mt-1 text-sm text-ink/55">
        Visits, enquiries and what to improve next.{#if lastUpdatedLabel}<span class="block text-ink/40 sm:inline"><span class="hidden sm:inline"> · </span>{lastUpdatedLabel}</span>{/if}
      </p>
    </div>
    <div class="grid grid-cols-3 gap-0.5 self-stretch rounded-lg border border-ink/10 bg-surface p-0.5 shadow-card sm:inline-flex sm:self-start lg:self-auto" role="group" aria-label="Date range">
      {#each RANGES as r}
        <button
          type="button"
          aria-pressed={range === r.k}
          class={`h-8 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${FOCUS} ${range === r.k ? 'bg-forest text-white' : 'text-ink/60 hover:bg-sand hover:text-ink'}`}
          onclick={() => setRange(r.k)}
        >{r.l}</button>
      {/each}
    </div>
  </header>

  {#if loading}
    <!-- full-page skeleton -->
    <div class={`h-40 animate-pulse ${CARD}`}></div>
    <div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {#each Array(8) as _}<div class={`h-32 animate-pulse ${CARD}`}></div>{/each}
    </div>
    <div class="grid gap-6 xl:grid-cols-[1.3fr_0.7fr]">
      <div class={`h-72 animate-pulse ${CARD}`}></div>
      <div class={`h-72 animate-pulse ${CARD}`}></div>
    </div>
  {:else if !overview}
    <div class={`p-5 ${CARD}`}>
      <AnalyticsEmpty icon={BarChart3} title="The numbers didn’t load" minHeight={260}
        description="This is usually a short connection hiccup. Your site is still recording visits and enquiries as normal."
        hint="Pick a date range above to try again." />
    </div>
  {:else}
    <!-- ── KPI cards (sparkline + trend + click to drill in) ─────────────── -->
    <div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {#each cards as c}
        {@const Icon = c.icon}
        {@const m = c.series.length ? momentum(c.series) : null}
        <button
          type="button"
          class={`flex min-w-0 flex-col p-4 text-left transition hover:border-ink/20 hover:shadow-card-hover sm:p-5 ${CARD} ${FOCUS}`}
          onclick={() => scrollTo(c.anchor)}
        >
          <span class="flex min-w-0 items-center gap-2.5">
            <span class="hidden size-8 shrink-0 place-items-center rounded-lg bg-sand text-ink/60 sm:grid"><Icon size={16} /></span>
            <span class="line-clamp-2 text-[13px] font-medium leading-4 text-ink/70 sm:truncate">{c.label}</span>
          </span>
          <span class="mt-4 flex items-baseline justify-between gap-2">
            <span class="text-[26px] font-semibold leading-none tracking-[-0.02em] text-heading tabular-nums sm:text-[28px]"><Counter value={typeof c.value === 'number' ? c.value : 0} suffix={c.suffix} decimals={c.suffix === '%' ? 1 : 0} /></span>
            {#if m}
              <span class={`inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold tabular-nums ${m.pct >= 0 ? 'text-emerald-700' : 'text-red-600'}`} title="Second half of the period vs the first">
                {#if m.pct >= 0}<ArrowUpRight size={13} />{:else}<ArrowDownRight size={13} />{/if}{Math.abs(m.pct)}%
              </span>
            {/if}
          </span>
          <span class="mt-2.5 flex items-end justify-between gap-3">
            <span class="line-clamp-2 min-w-0 text-xs leading-4 text-ink/50 sm:truncate">{c.helper}</span>
            {#if c.series.length}<span class="hidden shrink-0 sm:block"><Sparkline data={c.series} color="#39332b" width={72} height={24} /></span>{/if}
          </span>
        </button>
      {/each}
    </div>

    <!-- ── AI insights ────────────────────────────────────────────────────── -->
    <section class={`p-5 ${CARD}`} aria-labelledby="takeaways-title">
      <div class="flex items-center gap-3">
        <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-gold/25 text-ink"><Sparkles size={17} /></span>
        <div class="min-w-0">
          <h3 id="takeaways-title" class="text-[15px] font-semibold text-heading">What stands out this period</h3>
          <p class="mt-0.5 text-xs text-ink/50">Worked out from this period’s numbers</p>
        </div>
      </div>
      {#if insights.length}
        <ul class="mt-4 grid gap-x-8 md:grid-cols-2 xl:grid-cols-3">
          {#each insights as ins}
            {@const I = ins.icon}
            <li class="flex gap-3 border-t border-ink/[0.07] py-3.5">
              <span class={`grid size-8 shrink-0 place-items-center rounded-lg ${TONE[ins.tone]}`}><I size={15} /></span>
              <div class="min-w-0">
                <p class="text-[13px] font-semibold text-ink/80">{ins.label}</p>
                <p class="mt-0.5 text-[13px] leading-5 text-ink/60">{ins.text}</p>
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <AnalyticsEmpty icon={Sparkles} title="Nothing to show yet" minHeight={140}
          description="Once people visit and send enquiries, this shows the trend, the most asked-about place and where people stop."
          hint="Sharing the site on WhatsApp, Instagram or Google brings the first visits." />
      {/if}
    </section>

    <!-- ══ Website Intelligence — deterministic health, behaviour & priorities (real-only) ══ -->
    <section id="sec-ux" class="grid scroll-mt-24 gap-4" aria-labelledby="intel-title">
      <div class="flex flex-col gap-3 pt-2 md:flex-row md:items-end md:justify-between">
        <div class="min-w-0">
          <h3 id="intel-title" class="text-lg font-semibold tracking-[-0.01em] text-heading">Site health and what to improve</h3>
          <p class="mt-0.5 text-[13px] text-ink/55">{connectedCount} of {hubSources.length} tools connected</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <CmsButton variant="outline" size="sm" onclick={() => loadUx(true)} disabled={uxLoading} class="text-xs" aria-label="Refresh these numbers">
            <RefreshCw size={14} class={uxLoading ? 'animate-spin' : ''} /> Refresh
          </CmsButton>
          <CmsButton variant="outline" size="sm" onclick={exportCsv} class="text-xs" aria-label="Download as a spreadsheet">
            <Download size={14} /> Download
          </CmsButton>
          <CmsButton variant="outline" size="sm" onclick={copyLink} class="text-xs" aria-label="Copy dashboard link">
            {#if copied}<Check size={14} /> Copied{:else}<Link2 size={14} /> Copy link{/if}
          </CmsButton>
          <CmsButton size="sm" href={clarityUrl} target="_blank" rel="noopener noreferrer" class="bg-forest text-xs text-white hover:bg-forest/90">
            Open Clarity <ExternalLink size={13} />
          </CmsButton>
        </div>
      </div>

      <!-- connected sources + website health -->
      <div class={CARD}>
        <ul class="grid gap-x-6 gap-y-3 border-b border-ink/[0.07] p-5 sm:grid-cols-2 xl:grid-cols-4">
          {#each hubSources as s}
            <li class="flex min-w-0 items-start gap-2.5">
              <span class={`mt-1.5 size-2 shrink-0 rounded-full ${s.connected ? 'bg-emerald-500' : 'bg-ink/20'}`} aria-hidden="true"></span>
              <div class="min-w-0">
                <p class="truncate text-[13px] font-semibold text-ink/80">{s.label}<span class="sr-only"> — {s.connected ? 'connected' : 'not connected'}</span></p>
                <p class="truncate text-xs text-ink/50" title={s.note}>{s.note}</p>
              </div>
            </li>
          {/each}
        </ul>
        <div class="grid gap-6 p-5 lg:grid-cols-[auto_1fr] lg:items-center">
          <div class="flex items-center gap-4">
            <ScoreRing score={intel?.health.score ?? null} label={intel?.health.status ?? ''} size={112} stroke={9} />
            <div class="min-w-0">
              <p class="text-[13px] font-medium text-ink/55">Overall</p>
              <p class={`mt-0.5 text-2xl font-semibold ${healthStatusColor}`}>{intel?.health.status ?? 'N/A'}</p>
              <p class={`mt-1 flex items-center gap-1.5 text-xs font-medium ${intel && intel.health.criticalCount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                {#if intel && intel.health.criticalCount > 0}<AlertTriangle size={13} /> {intel.health.criticalCount} thing{intel.health.criticalCount === 1 ? '' : 's'} to fix first{:else}<CheckCircle2 size={13} /> Nothing urgent{/if}
              </p>
              <p class="mt-1 text-xs text-ink/40">Based on this period’s visits and enquiries</p>
            </div>
          </div>
          {#if intel?.categoryScores.length}
            <div class="grid grid-cols-2 gap-x-4 gap-y-5 border-t border-ink/[0.07] pt-5 sm:grid-cols-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              {#each intel.categoryScores as cat (cat.key)}
                <div class="flex min-w-0 flex-col items-center text-center">
                  <ScoreRing score={cat.score} size={64} stroke={6} />
                  <p class="mt-2 text-[13px] font-semibold text-ink/75">{cat.label}</p>
                  <p class="mt-0.5 line-clamp-2 text-[11px] leading-4 text-ink/45" title={cat.reason}>{cat.reason}</p>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <!-- Executive summary — real KPIs + previous-period benchmarks -->
      <div class="grid gap-3">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 class="text-[15px] font-semibold text-heading">Summary</h4>
          <p class="text-xs text-ink/50">{intel?.range.label ?? range}, compared with the period before</p>
        </div>
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
          {#each execCards as x (x.cfg.key)}
            <MetricCard
              label={x.cfg.label} value={x.ref.value} format={x.cfg.format ?? 'number'} source={x.ref.source}
              available={x.ref.status !== 'na'} emptyText={x.ref.note ?? ''} changePct={x.ref.changePct}
              series={x.cfg.series ? x.cfg.series() : []} icon={x.cfg.icon} accent={x.cfg.accent} loading={uxLoading && !intel} />
          {/each}
        </div>
        {#if intel && (intel.executive.biggestDropOff || intel.executive.topIssue)}
          <div class="grid gap-3 sm:grid-cols-2">
            {#if intel.executive.biggestDropOff}
              <div class={`flex items-start gap-3 p-4 ${CARD}`}>
                <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/12 text-amber-700"><ArrowDownRight size={16} /></span>
                <div class="min-w-0"><p class="text-xs font-medium text-ink/55">Where most people stop</p><p class="mt-0.5 text-[13px] font-semibold leading-5 text-ink/85">{intel.executive.biggestDropOff}</p></div>
              </div>
            {/if}
            {#if intel.executive.topIssue}
              <div class={`flex items-start gap-3 p-4 ${CARD}`}>
                <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-red-500/10 text-red-600"><AlertTriangle size={16} /></span>
                <div class="min-w-0"><p class="text-xs font-medium text-ink/55">Most important to fix</p><p class="mt-0.5 text-[13px] font-semibold leading-5 text-ink/85">{intel.executive.topIssue}</p></div>
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <!-- Alerts — rule-based on real conditions -->
      {#if intel?.alerts.length}
        <div class={CARD}>
          <div class="flex items-baseline justify-between gap-3 px-5 pt-5">
            <h4 class="text-[15px] font-semibold text-heading">Things to know</h4>
            <p class="text-xs text-ink/50">{intel.alerts.length} this period</p>
          </div>
          <ul class="mt-2 divide-y divide-ink/[0.07] px-5 pb-1">
            {#each intel.alerts as a (a.id)}
              {@const st = ALERT_STYLE[a.severity] ?? ALERT_STYLE.info}
              <li class="flex items-start gap-3 py-3.5">
                <span class={`grid size-8 shrink-0 place-items-center rounded-lg ${st.tile}`}><svelte:component this={st.icon} size={15} /></span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p class="text-[13px] font-semibold text-ink/85">{a.title}</p>
                    <span class="rounded-md bg-sand px-1.5 py-0.5 text-[11px] font-medium capitalize text-ink/55">{a.category}</span>
                    {#if a.metric}<span class={`text-xs font-semibold tabular-nums ${st.text}`}>{a.metric}</span>{/if}
                  </div>
                  <p class="mt-0.5 text-[13px] leading-5 text-ink/60">{a.detail}</p>
                </div>
                {#if a.deepLink}<a class={`inline-flex shrink-0 items-center gap-0.5 rounded-md text-xs font-semibold text-ink/60 transition-colors hover:text-ink ${FOCUS}`} href={clarityLink(a.deepLink)} target="_blank" rel="noopener noreferrer">View<ArrowUpRight size={13} /></a>{/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      <!-- Recommended action plan — deterministic, priority-ordered -->
      {#if intel?.actions.length}
        <div class={CARD}>
          <div class="flex items-baseline justify-between gap-3 px-5 pt-5">
            <h4 class="text-[15px] font-semibold text-heading">What to do next</h4>
            <p class="text-xs text-ink/50">Most important first</p>
          </div>
          <ul class="mt-2 divide-y divide-ink/[0.07] px-5 pb-1">
            {#each intel.actions as a (a.id)}
              {@const p = PRIO_STYLE[a.priority] ?? PRIO_STYLE.medium}
              <li class="py-4">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span class={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${p.cls}`}>{p.label}</span>
                  <span class="rounded-md bg-sand px-1.5 py-0.5 text-[11px] font-medium capitalize text-ink/55">{a.category}</span>
                  <span class="text-xs font-medium tabular-nums text-ink/50">{a.supportingMetric}</span>
                </div>
                <p class="mt-1.5 text-[14px] font-semibold text-heading">{a.issue}</p>
                <p class="mt-1 max-w-[75ch] text-[13px] leading-5 text-ink/60"><span class="font-medium text-ink/75">Why it matters:</span> {a.why}</p>
                <p class="mt-0.5 max-w-[75ch] text-[13px] leading-5 text-ink/60"><span class="font-medium text-ink/75">What to do:</span> {a.fix}</p>
                <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span class="inline-flex items-center gap-1 font-semibold text-emerald-700"><TrendingUp size={13} /> {a.expectedOutcome}</span>
                  <span class="text-ink/55">Work: <span class="font-medium capitalize text-ink/70">{a.effort}</span></span>
                  <span class="text-ink/55">How sure: <span class="font-medium capitalize text-ink/70">{a.confidence}</span></span>
                  {#if a.deepLink}<a class={`ml-auto inline-flex items-center gap-0.5 rounded-md font-semibold text-ink/60 transition-colors hover:text-ink ${FOCUS}`} href={clarityLink(a.deepLink)} target="_blank" rel="noopener noreferrer">See the details<ArrowUpRight size={13} /></a>{/if}
                </div>
              </li>
            {/each}
          </ul>
        </div>
      {:else if intel}
        <div class={`flex items-center gap-3 p-4 ${CARD}`}>
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700"><CheckCircle2 size={16} /></span>
          <p class="text-[13px] text-ink/70">Nothing needs fixing in this period. The site is doing what it should.</p>
        </div>
      {/if}

      <!-- AI analyst summary — supporting, grounded in real data (not a chatbot) -->
      <div class={`p-5 ${CARD}`}>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-gold/25 text-ink"><Sparkles size={17} /></span>
            <div class="min-w-0">
              <h4 class="text-[15px] font-semibold text-heading">AI summary</h4>
              <p class="mt-0.5 text-xs text-ink/50">A short read of the numbers above</p>
            </div>
          </div>
          {#if ux?.generatedAt}
            <span class="text-xs text-ink/40">Generated {new Date(ux.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          {/if}
        </div>
        {#if uxLoading && !ux}
          <div class="mt-4 grid gap-2" aria-hidden="true">
            <div class="h-4 w-3/4 animate-pulse rounded bg-ink/[0.07]"></div>
            <div class="h-4 w-2/3 animate-pulse rounded bg-ink/[0.05]"></div>
          </div>
        {:else if ux?.available}
          {#if ux.summary}<p class="mt-4 max-w-[75ch] text-sm leading-6 text-ink/70">{ux.summary}</p>{/if}
          {#if ux.insights.length}
            <ul class="mt-4 grid gap-x-8 border-t border-ink/[0.07] lg:grid-cols-2">
              {#each ux.insights as ins (ins.id)}<li class="border-b border-ink/[0.07] py-4 last:border-b-0 lg:[&:nth-last-child(2):nth-child(odd)]:border-b-0"><InsightCard insight={ins} /></li>{/each}
            </ul>
          {/if}
          {#if ux.dataSources.length}<p class="mt-3 text-xs text-ink/45">Based on: {ux.dataSources.join(' · ')}</p>{/if}
        {:else}
          <p class="mt-4 flex items-start gap-2.5 text-[13px] leading-6 text-ink/55">
            <Lightbulb size={16} class="mt-1 shrink-0 text-ink/35" />
            {ux?.reason ?? 'The summary appears once there are enough visits to say something useful.'}
          </p>
        {/if}
      </div>

      <!-- UX friction signals (Clarity) -->
      <div class="grid gap-3">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 class="text-[15px] font-semibold text-heading">How easy the site is to use</h4>
          <p class="text-xs text-ink/50">From Microsoft Clarity</p>
        </div>
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {#each clarityMetrics as m (m.key)}
            <MetricCard
              label={m.label} value={m.value} format={m.format ?? 'number'} source={m.source}
              available={m.available} deepLink={m.deepLink} deepLinkLabel={m.deepLinkLabel ?? 'Open in Clarity'}
              emptyText={m.emptyText ?? ''} icon={m.icon} accent={m.accent ?? '#977a35'} loading={uxLoading && !clarity} />
          {/each}
        </div>
      </div>

      <!-- breakdowns (GA4 preferred, Clarity fallback — each stays labeled) -->
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <BreakdownBars title="Devices" source={deviceSource} rows={deviceRows} icon={Monitor} emptyText="Shows phones, tablets and computers once Google Analytics or Clarity is connected." />
        <BreakdownBars title="Countries" source={countrySource} rows={countryRows} icon={Globe} emptyText="Shows where visitors are from once Google Analytics or Clarity is connected." />
        <BreakdownBars title="Most visited pages" source={pageSource} rows={pageRows} icon={AppWindow} emptyText="Shows the most visited pages once Google Analytics or Clarity is connected." />
        <BreakdownBars title="Browsers" source="clarity" rows={browserRows} icon={AppWindow} emptyText="Shows which browsers people use once Clarity is fully connected." />
      </div>

      <!-- Event timeline — real detected changes only -->
      {#if intel?.timeline.length}
        <div class={`p-5 ${CARD}`}>
          <div class="flex items-baseline justify-between gap-3">
            <h4 class="text-[15px] font-semibold text-heading">Notable changes</h4>
            <p class="text-xs text-ink/50">Found in your numbers</p>
          </div>
          <ol class="ml-2 mt-4 grid gap-4 border-l border-ink/10 pl-5">
            {#each intel.timeline as ev (ev.date + ev.label)}
              <li class="relative">
                <span class={`absolute -left-[27px] top-0.5 grid size-4 place-items-center rounded-full ring-4 ring-surface ${ev.direction === 'up' ? 'bg-emerald-500' : ev.direction === 'down' ? 'bg-red-500' : 'bg-ink/30'}`} aria-hidden="true">
                  <svelte:component this={ev.direction === 'up' ? ArrowUpRight : ev.direction === 'down' ? ArrowDownRight : ArrowRight} size={10} class="text-white" strokeWidth={3} />
                </span>
                <p class="text-xs font-medium text-ink/45">{ev.when}</p>
                <p class="text-[13px] font-semibold text-ink/80">{ev.label}</p>
                <p class="text-xs text-ink/55">{ev.detail}</p>
              </li>
            {/each}
          </ol>
        </div>
      {/if}

      <!-- deep-link launchers — recordings & heatmaps live in Clarity, never rebuilt -->
      <div class="grid gap-3">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 class="text-[15px] font-semibold text-heading">Explore in Microsoft Clarity</h4>
          <p class="text-xs text-ink/50">Watch how people use the site</p>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <DeepLinkCard title="Session recordings" desc="Replays of real visits" href={clarityLink('impressions')} icon={PlayCircle} enabled={clarityConnected} />
          <DeepLinkCard title="Heatmaps" desc="Where people click and how far they scroll" href={clarityLink('heatmaps')} icon={Flame} enabled={clarityConnected} />
          <DeepLinkCard title="Frustrated clicks" desc="Spots where people get stuck" href={clarityLink('impressions')} icon={Hand} enabled={clarityConnected} />
          <DeepLinkCard title="Clarity dashboard" desc="Everything Clarity has recorded" href={clarityUrl} icon={Activity} enabled={clarityConnected} />
        </div>
      </div>

      {#if !clarityConnected}
        <div class={`p-5 ${CARD}`}>
          <AnalyticsEmpty icon={ScanEye} title="Connect Microsoft Clarity" minHeight={140}
            description="Clarity shows replays of visits and where people click, so you can see what confuses them. Your web team connects it once and the panels above fill in on their own."
            hint="Clarity hides what visitors type, such as names and emails." />
        </div>
      {/if}
    </section>

    <!-- ── funnel (interactive: click a step; bottleneck auto-flagged) ───── -->
    {#if funnel}
      <section id="sec-funnel" class={`scroll-mt-24 p-5 ${CARD}`} aria-labelledby="funnel-title">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 id="funnel-title" class="text-[15px] font-semibold text-heading">From visit to booking</h3>
            <p class="mt-0.5 text-xs text-ink/50">How many people reach each step</p>
          </div>
          {#if bottleneck}
            <p class="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
              <AlertTriangle size={14} /> Most people stop at: {bottleneck.label}
            </p>
          {/if}
        </div>
        {#if funnelCfg}<ChartCanvas {...funnelCfg} height={300} />{/if}
        <div class="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {#each funnelSteps as step, i}
            <button
              type="button"
              aria-pressed={activeStep === i}
              class={`rounded-lg border p-3 text-center transition-colors ${FOCUS} ${activeStep === i ? 'border-forest bg-forest/[0.05]' : step.key === bottleneck?.key ? 'border-amber-400/70 bg-amber-50/60 hover:border-amber-500' : 'border-ink/10 bg-surface hover:border-ink/25'}`}
              onclick={() => (activeStep = activeStep === i ? -1 : i)}
            >
              <span class="block text-2xl font-semibold tabular-nums text-heading">{step.rate}%</span>
              <span class="mt-0.5 block text-xs font-medium text-ink/55">{step.label}</span>
            </button>
          {/each}
        </div>
        {#if activeStep >= 0 && funnelSteps[activeStep]}
          <div class="mt-4 flex gap-3 border-t border-ink/[0.07] pt-4">
            <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-gold/25 text-ink"><Lightbulb size={16} /></span>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-ink">{funnelSteps[activeStep].dropoff}% stop at “{funnelSteps[activeStep].label}”</p>
              <p class="mt-0.5 max-w-[75ch] text-[13px] leading-5 text-ink/60">{funnelSteps[activeStep].tip}</p>
            </div>
          </div>
        {:else}
          <p class="mt-3 text-center text-xs text-ink/45">Tap a step to see how many people stop there and what may help.</p>
        {/if}
      </section>
    {/if}

    <!-- ── GA4 traffic quality ──────────────────────────────────────────── -->
    {#if ga4}
      <section id="sec-traffic" class={`scroll-mt-24 p-5 ${CARD}`} aria-labelledby="traffic-title">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 id="traffic-title" class="text-[15px] font-semibold text-heading">Website visits</h3>
            <p class="mt-0.5 text-xs text-ink/50">From Google Analytics</p>
          </div>
          {#if ga4.configured && !ga4.error}
            <p class="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <span class="size-2 rounded-full bg-emerald-500" aria-hidden="true"></span>{ga4.activeUsers} on the site now
            </p>
          {/if}
        </div>

        {#if !ga4.configured}
          <AnalyticsEmpty icon={Users} title="Connect Google Analytics" minHeight={200}
            description="Google Analytics adds visits, the most viewed pages and tours, where visitors come from and which devices they use. Your web team connects it once. Everything else on this page already works without it." />
        {:else if ga4.error}
          <div class="flex items-start gap-3">
            <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-red-500/10 text-red-600"><AlertTriangle size={16} /></span>
            <div class="min-w-0">
              <p class="text-[13px] font-semibold text-ink/85">{ga4NeedsAccess ? 'Google Analytics is almost connected' : 'Google Analytics isn’t answering right now'}</p>
              <p class="mt-0.5 text-[13px] leading-5 text-ink/60">{ga4NeedsAccess ? 'Someone with admin rights in Google Analytics needs to give the dashboard read access. Nothing is wrong with the site.' : 'Visits are still being recorded. The numbers will show here once Google answers again.'}</p>
              <details class="mt-2 text-xs text-ink/50">
                <summary class={`cursor-pointer rounded-sm font-medium text-ink/60 hover:text-ink ${FOCUS}`}>Details for your web team</summary>
                <p class="mt-1 break-words leading-5">{ga4.error}</p>
              </details>
            </div>
          </div>
        {:else}
          <dl class="grid grid-cols-2 gap-y-4 sm:grid-cols-4">
            {#each [['Visitors', ga4.totalUsers], ['Visits', ga4.sessions], ['Page views', ga4.pageViews], ['On the site now', ga4.activeUsers]] as [label, value], i}
              <div class={`min-w-0 ${i % 2 === 1 ? 'border-l border-ink/[0.07] pl-4' : ''} ${i > 0 ? 'sm:border-l sm:border-ink/[0.07] sm:pl-5' : ''}`}>
                <dt class="text-xs font-medium text-ink/55">{label}</dt>
                <dd class="mt-1 text-2xl font-semibold tabular-nums text-heading"><Counter value={Number(value)} /></dd>
              </div>
            {/each}
          </dl>
          {#if ga4ListBlocks.length}
            <div class="mt-5 grid gap-6 border-t border-ink/[0.07] pt-5 lg:grid-cols-2 xl:grid-cols-4">
              {#each ga4ListBlocks as block}
                <div class="min-w-0">
                  <p class="text-[13px] font-semibold text-ink/75">{block.title}</p>
                  {#if block.list.rows.length}
                    <div class="mt-2.5 grid gap-2.5">
                      {#each block.list.rows as row}
                        <div>
                          <div class="flex items-center justify-between gap-2 text-xs">
                            <span class="min-w-0 truncate text-ink/70" title={row.label}>{row.label}</span>
                            <span class="shrink-0 font-semibold tabular-nums text-ink/60">{row.value}</span>
                          </div>
                          <div class="mt-1 h-1.5 overflow-hidden rounded-sm bg-ink/[0.06]">
                            <div class="h-full rounded-sm bg-forest/80" style={`width: ${(row.value / block.list.max) * 100}%`}></div>
                          </div>
                        </div>
                      {/each}
                    </div>
                  {:else}
                    <p class="mt-2 text-xs text-ink/45">Nothing yet.</p>
                  {/if}
                </div>
              {/each}
            </div>
            {#if topTourPages.rows.length || topDestPages.rows.length}
              <div class="mt-5 grid gap-6 border-t border-ink/[0.07] pt-5 md:grid-cols-2">
                {#each [{ t: 'Most viewed tours', d: topTourPages, i: Trophy }, { t: 'Most viewed destinations', d: topDestPages, i: MapPin }] as blk}
                  {@const BI = blk.i}
                  <div class="min-w-0">
                    <p class="flex items-center gap-1.5 text-[13px] font-semibold text-ink/75"><BI size={14} class="text-ink/45" /> {blk.t}</p>
                    {#if blk.d.rows.length}
                      <ul class="mt-2 divide-y divide-ink/[0.06]">
                        {#each blk.d.rows as row}
                          <li class="flex items-center justify-between gap-3 py-2 text-xs">
                            <span class="min-w-0 truncate text-ink/70" title={row.label}>{row.label}</span>
                            <span class="shrink-0 font-semibold tabular-nums text-ink/60">{row.value}</span>
                          </li>
                        {/each}
                      </ul>
                    {:else}
                      <p class="mt-2 text-xs text-ink/45">No page views yet.</p>
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
          {/if}
        {/if}
      </section>
    {/if}

    <!-- ── leads over time + source ─────────────────────────────────────── -->
    <div id="sec-leads" class="grid scroll-mt-24 gap-6 xl:grid-cols-[1.3fr_0.7fr]">
      <section class={`min-w-0 p-5 ${CARD}`}>
        <h3 class="text-[15px] font-semibold text-heading">Enquiries by day</h3>
        <p class="mt-0.5 text-xs text-ink/50">How many enquiries came in each day</p>
        <div class="mt-4">
          {#if (leads?.leadsByDay ?? []).some((d) => d.value > 0)}<ChartCanvas {...leadsLineCfg} height={280} />
          {:else}<AnalyticsEmpty icon={ClipboardList} title="No enquiries in these dates" minHeight={280}
            description="Every enquiry from the safari planner, a tour page or the AI advisor shows here by day."
            hint="Try a longer date range above." />{/if}
        </div>
      </section>
      <section class={`min-w-0 p-5 ${CARD}`}>
        <h3 class="text-[15px] font-semibold text-heading">Where enquiries start</h3>
        <p class="mt-0.5 text-xs text-ink/50">Planner, tour page or AI advisor</p>
        <div class="mt-4">
          {#if (leads?.bySource ?? []).some((x) => x.value > 0)}<ChartCanvas {...sourceDonutCfg} height={280} />
          {:else}<AnalyticsEmpty icon={Compass} title="Nothing to show yet" minHeight={280}
            description="Once enquiries come in, you'll see whether they start from the planner, a tour page or the AI advisor." />{/if}
        </div>
      </section>
    </div>

    <!-- ── lead status pipeline ─────────────────────────────────────────── -->
    {#if statusRows.rows.length}
      <section class={`p-5 ${CARD}`}>
        <h3 class="text-[15px] font-semibold text-heading">Enquiry status</h3>
        <p class="mt-0.5 text-xs text-ink/50">Where each enquiry is now</p>
        <div class="mt-4 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
          {#each statusRows.rows as s}
            <div class="min-w-0">
              <p class="text-2xl font-semibold tabular-nums text-heading">{s.value}</p>
              <p class="mt-0.5 truncate text-xs font-medium capitalize text-ink/60">{s.label.replace(/_/g, ' ')}</p>
              <div class="mt-2 h-1.5 overflow-hidden rounded-sm bg-ink/[0.06]">
                <div class="h-full rounded-sm bg-forest/80" style={`width: ${(s.value / statusRows.max) * 100}%`}></div>
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <!-- ── demand + budget ──────────────────────────────────────────────── -->
    <div class="grid gap-6 xl:grid-cols-2">
      <section class={`min-w-0 p-5 ${CARD}`}>
        <h3 class="text-[15px] font-semibold text-heading">Most asked-about places</h3>
        <p class="mt-0.5 text-xs text-ink/50">Named in enquiries</p>
        <div class="mt-4">
          {#if (leads?.byDestination ?? []).some((x) => x.label !== 'Not specified' && x.value > 0)}<ChartCanvas {...destBarCfg} height={280} />
          {:else}<AnalyticsEmpty icon={MapPin} title="Nothing to show yet" minHeight={280}
            description="When enquiries name a park or region, this shows which ones people ask about most." />{/if}
        </div>
      </section>
      <section class={`min-w-0 p-5 ${CARD}`}>
        <h3 class="text-[15px] font-semibold text-heading">Budgets</h3>
        <p class="mt-0.5 text-xs text-ink/50">What people plan to spend</p>
        <div class="mt-4">
          {#if (leads?.byBudget ?? []).some((x) => x.value > 0)}<ChartCanvas {...budgetDonutCfg} height={280} />
          {:else}<AnalyticsEmpty icon={Target} title="Nothing to show yet" minHeight={280}
            description="When enquiries include a budget, this shows how they split, which helps when pricing trips." />{/if}
        </div>
      </section>
    </div>

    <!-- ── ranked lead breakdowns ───────────────────────────────────────── -->
    <div class="grid gap-6 lg:grid-cols-3">
      {#each breakdownBlocks as block}
        <section class={`min-w-0 p-5 ${CARD}`}>
          <h3 class="text-[15px] font-semibold text-heading">{block.t}</h3>
          {#if block.rows.length}
            <div class="mt-4 grid gap-3">
              {#each block.rows as row}
                <div>
                  <div class="flex items-center justify-between gap-2 text-[13px]">
                    <span class="min-w-0 truncate text-ink/75" title={row.label}>{row.label}</span>
                    <span class="shrink-0 font-semibold tabular-nums text-ink/60">{row.value}</span>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-sm bg-ink/[0.06]">
                    <div class="h-full rounded-sm bg-forest/80" style={`width: ${(row.value / block.max) * 100}%`}></div>
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <p class="mt-3 text-[13px] text-ink/45">Nothing yet in these dates.</p>
          {/if}
        </section>
      {/each}
    </div>

    <!-- ── events (business/dev toggle) + devices ───────────────────────── -->
    {#if traffic}
      <div id="sec-events" class="grid scroll-mt-24 gap-6 lg:grid-cols-[0.55fr_0.45fr]">
        <section class={`min-w-0 p-5 ${CARD}`}>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h3 class="text-[15px] font-semibold text-heading">What visitors do most</h3>
            <div class="inline-flex rounded-lg border border-ink/10 bg-surface p-0.5" role="group" aria-label="Name style">
              <button type="button" aria-pressed={eventView === 'business'} class={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${FOCUS} ${eventView === 'business' ? 'bg-forest text-white' : 'text-ink/60 hover:bg-sand hover:text-ink'}`} onclick={() => (eventView = 'business')}>Simple</button>
              <button type="button" aria-pressed={eventView === 'dev'} class={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${FOCUS} ${eventView === 'dev' ? 'bg-forest text-white' : 'text-ink/60 hover:bg-sand hover:text-ink'}`} onclick={() => (eventView = 'dev')}>Technical</button>
            </div>
          </div>
          {#if topEventRows.rows.length}
            <div class="mt-4 grid gap-3">
              {#each topEventRows.rows as ev}
                <div>
                  <div class="flex items-center justify-between gap-2 text-[13px]">
                    <span class={`min-w-0 truncate text-ink/75 ${eventView === 'dev' ? 'font-mono text-xs' : ''}`}>{eventView === 'dev' ? ev.label : prettyEvent(ev.label)}</span>
                    <span class="shrink-0 font-semibold tabular-nums text-ink/60">{ev.value}</span>
                  </div>
                  <div class="mt-1 h-1.5 overflow-hidden rounded-sm bg-ink/[0.06]">
                    <div class="h-full rounded-sm bg-forest/80" style={`width: ${(ev.value / topEventRows.max) * 100}%`}></div>
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <AnalyticsEmpty icon={MousePointerClick} title="Nothing yet in these dates" minHeight={200}
              description="Tour views, searches, button clicks and opened forms show here as people use the site." />
          {/if}
        </section>
        <section class={`min-w-0 p-5 ${CARD}`}>
          <h3 class="text-[15px] font-semibold text-heading">Devices</h3>
          <div class="mt-4">
            {#if traffic.byDevice.some((x) => x.value > 0)}<ChartCanvas {...deviceDonutCfg} height={200} />
            {:else}<AnalyticsEmpty icon={Users} title="Nothing yet in these dates" minHeight={200}
              description="Shows how many people use a phone, tablet or computer." />{/if}
          </div>
        </section>
      </div>
    {/if}
  {/if}
</section>
