import {
  getEventTimeseries, getFunnel, getOverview, type ResolvedRange
} from './analytics.service';
import { getTraffic, isGa4Configured } from './ga4.service';
import { getClarityInsights, type ClarityInsights } from './clarity.service';

// ----------------------------------------------------------------------------
// Website Intelligence — a DETERMINISTIC rules engine (no LLM). It turns the
// real analytics we already collect (first-party events + funnel, GA4 traffic,
// Clarity aggregates) into a health score, category scores, executive summary,
// rule-based alerts, prioritized improvement actions and a real event timeline.
// Every number is measured or transparently derived; missing data → null / N/A.
// Nothing is invented and no industry averages are used.
// ----------------------------------------------------------------------------

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const round = (n: number) => Math.round(n);
const pctChange = (cur: number, prev: number): number | null =>
  prev > 0 ? round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : prev === 0 && cur === 0 ? 0 : null;
// Transparent linear normalizer: value at/below `lo` → 0, at/above `hi` → 100.
const normalize = (v: number, lo: number, hi: number) => clamp(((v - lo) / (hi - lo)) * 100);
const rate = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

type Severity = 'critical' | 'warning' | 'info' | 'success';
type Priority = 'critical' | 'high' | 'medium' | 'low';
type Confidence = 'high' | 'medium' | 'low';
type Effort = 'easy' | 'medium' | 'hard';
// Shown to the owner as a small tag on each alert and action, so plain words.
type Category = 'Visitors' | 'Engagement' | 'Enquiries' | 'Ease of use' | 'Enquiry steps';

export type MetricRef = { value: number | null; source: string; changePct: number | null; status: 'direct' | 'derived' | 'na'; note?: string };
export type CategoryScore = { key: string; label: string; score: number | null; changePct: number | null; available: boolean; reason: string; basis: string };
export type Alert = { id: string; severity: Severity; category: Category; title: string; detail: string; metric: string | null; deepLink?: string };
export type Action = {
  id: string; priority: Priority; category: Category; issue: string; supportingMetric: string;
  why: string; fix: string; expectedOutcome: string; effort: Effort; confidence: Confidence; deepLink?: string;
};
export type TimelineEvent = { when: string; date: string; label: string; detail: string; direction: 'up' | 'down' | 'flat' };

export type WebsiteIntelligence = {
  generatedAt: string;
  range: { from: string; to: string; days: number; label: string };
  previousRange: { from: string; to: string };
  sources: { firstParty: boolean; ga4: boolean; clarity: boolean };
  health: { score: number | null; status: string; changePct: number | null; criticalCount: number; basis: string; contributing: string[] };
  categoryScores: CategoryScore[];
  executive: { metrics: Record<string, MetricRef>; biggestDropOff: string | null; topIssue: string | null };
  alerts: Alert[];
  actions: Action[];
  timeline: TimelineEvent[];
};

const previousRange = (r: ResolvedRange): ResolvedRange => {
  const from = new Date(r.fromIso);
  const prevTo = new Date(from.getTime() - 86_400_000);
  const prevFrom = new Date(prevTo.getTime() - (r.days - 1) * 86_400_000);
  return { fromIso: prevFrom.toISOString(), toIso: prevTo.toISOString(), days: r.days };
};

const statusFor = (score: number): string =>
  score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 50 ? 'Fair' : 'Needs work';

const confidenceFor = (sample: number): Confidence => (sample >= 200 ? 'high' : sample >= 50 ? 'medium' : 'low');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OverviewShape = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FunnelShape = any;

export const getWebsiteIntelligence = async (range: ResolvedRange): Promise<WebsiteIntelligence> => {
  const prev = previousRange(range);
  const [overview, funnel, timeseries, overviewPrev, ga4, clarity] = await Promise.all([
    getOverview(range).catch(() => null),
    getFunnel(range).catch(() => null),
    getEventTimeseries(range).catch(() => null),
    getOverview(prev).catch(() => null),
    getTraffic(range).catch(() => null),
    getClarityInsights().catch(() => null)
  ]);

  const o = (overview ?? {}) as OverviewShape;
  const op = (overviewPrev ?? {}) as OverviewShape;
  const f = (funnel ?? { stages: [], rates: {} }) as FunnelShape;
  const c = (clarity ?? null) as ClarityInsights | null;
  const cCfg = Boolean(c?.configured);
  const ga4Cfg = isGa4Configured() && Boolean((ga4 as { configured?: boolean } | null)?.configured);
  const firstParty = Boolean(overview);

  const num = (obj: OverviewShape, key: string): number => Number(obj?.[key] ?? 0);
  const visitors = num(o, 'visitors');
  const visitorsPrev = num(op, 'visitors');
  const interactions = num(o, 'interactions');
  const leads = num(o, 'totalLeads');
  const leadsPrev = num(op, 'totalLeads');
  const formOpens = num(o, 'formOpens');
  const formSubs = num(o, 'planMyTripSubmissions') + num(o, 'requestTripSubmissions');
  const bookingRequests = num(o, 'requestTripSubmissions');
  const whatsapp = num(o, 'whatsappClicks');
  const convRate = num(o, 'leadConversionRate');
  const convRatePrev = num(op, 'leadConversionRate');
  const formConvRate = num(o, 'formConversionRate');

  // ── biggest funnel drop-off (real stage values) ─────────────────────────────
  const stages = (f.stages ?? []) as Array<{ key: string; label: string; value: number }>;
  let biggestDrop: { from: string; to: string; pct: number } | null = null;
  for (let i = 0; i < stages.length - 1; i++) {
    const a = stages[i], b = stages[i + 1];
    if (a.value > 0) {
      const dropPct = round(((a.value - b.value) / a.value) * 100);
      if (dropPct > 0 && (!biggestDrop || dropPct > biggestDrop.pct)) biggestDrop = { from: a.label, to: b.label, pct: dropPct };
    }
  }
  const biggestDropOff = biggestDrop ? `${biggestDrop.pct}% of people stop between ${biggestDrop.from.toLowerCase()} and ${biggestDrop.to.toLowerCase()}` : null;

  // ── Clarity friction rates (per session), only when export is live ──────────
  const cSessions = cCfg ? c!.totals.sessions ?? 0 : 0;
  const rageRate = cCfg && cSessions > 0 && c!.totals.rageClicks != null ? rate(c!.totals.rageClicks, cSessions) : null;
  const deadRate = cCfg && cSessions > 0 && c!.totals.deadClicks != null ? rate(c!.totals.deadClicks, cSessions) : null;
  const quickBackRate = cCfg && cSessions > 0 && c!.totals.quickBacks != null ? rate(c!.totals.quickBacks, cSessions) : null;
  const scrollDepth = cCfg ? c!.totals.avgScrollDepth : null;

  // ── category scores (transparent, disclosed; only where inputs exist) ───────
  const catScores: CategoryScore[] = [];
  // Conversion Health — visitor→lead + form completion (first-party, direct).
  if (firstParty && visitors > 0) {
    const s = round(0.6 * normalize(convRate, 0, 4) + 0.4 * normalize(formConvRate, 0, 60));
    const sPrev = visitorsPrev > 0 ? round(normalize(convRatePrev, 0, 4)) : null;
    catScores.push({ key: 'conversion', label: 'Enquiries', score: s, changePct: sPrev != null ? pctChange(s, sPrev) : null, available: true,
      reason: `${convRate}% of visitors enquire · ${formConvRate}% finish the form`, basis: 'Derived from website analytics' });
  } else {
    catScores.push({ key: 'conversion', label: 'Enquiries', score: null, changePct: null, available: false, reason: 'Fills in once visitors arrive.', basis: 'Derived from website analytics' });
  }
  // Engagement Health — scroll depth (Clarity) + interactions per visitor.
  if ((scrollDepth != null) || (firstParty && visitors > 0)) {
    const perVisitor = visitors > 0 ? interactions / visitors : 0;
    const engParts: number[] = [];
    if (scrollDepth != null) engParts.push(normalize(scrollDepth, 20, 80));
    if (firstParty && visitors > 0) engParts.push(normalize(perVisitor, 1, 6));
    const s = engParts.length ? round(engParts.reduce((a, b) => a + b, 0) / engParts.length) : null;
    catScores.push({ key: 'engagement', label: 'Engagement', score: s, changePct: null, available: s != null,
      reason: scrollDepth != null ? `Visitors see ${round(scrollDepth)}% of a page · ${perVisitor.toFixed(1)} actions each` : `${perVisitor.toFixed(1)} actions per visitor`,
      basis: 'Derived from website analytics' });
  } else {
    catScores.push({ key: 'engagement', label: 'Engagement', score: null, changePct: null, available: false, reason: 'Fills in once visitors start browsing.', basis: 'Derived from website analytics' });
  }
  // UX Health — Clarity friction (rage/dead clicks). Needs Clarity export.
  if (rageRate != null || deadRate != null) {
    const penalty = (rageRate ?? 0) * 4 + (deadRate ?? 0) * 2; // each 1% of sessions costs points
    const s = round(clamp(100 - penalty));
    catScores.push({ key: 'ux', label: 'Ease of use', score: s, changePct: null, available: true,
      reason: `Repeated clicks in ${(rageRate ?? 0).toFixed(1)}% of visits · unresponsive clicks in ${(deadRate ?? 0).toFixed(1)}%`, basis: 'Derived from website analytics' });
  } else {
    catScores.push({ key: 'ux', label: 'Ease of use', score: null, changePct: null, available: false, reason: 'Fills in once Microsoft Clarity is fully connected.', basis: 'Derived from website analytics' });
  }
  // Traffic Quality — quick-back / bounce proxy (Clarity).
  if (quickBackRate != null) {
    const s = round(clamp(100 - quickBackRate));
    catScores.push({ key: 'traffic', label: 'Visit quality', score: s, changePct: null, available: true,
      reason: `${quickBackRate.toFixed(1)}% of visitors left straight away`, basis: 'Derived from website analytics' });
  } else {
    catScores.push({ key: 'traffic', label: 'Visit quality', score: null, changePct: null, available: false, reason: 'Fills in once Microsoft Clarity is fully connected.', basis: 'Derived from website analytics' });
  }

  // ── overall health = mean of available category scores ──────────────────────
  const avail = catScores.filter((s) => s.score != null).map((s) => s.score as number);
  const healthScore = avail.length ? round(avail.reduce((a, b) => a + b, 0) / avail.length) : null;

  // ── alerts (rule-based on real conditions) ──────────────────────────────────
  const alerts: Alert[] = [];
  if (!ga4Cfg) alerts.push({ id: 'ga4-off', severity: 'info', category: 'Visitors', title: 'Google Analytics is not connected yet', detail: 'Sessions, page views and where visitors come from will appear here once your web team finishes connecting Google Analytics. Nothing is wrong with the site.', metric: null });
  if (!cCfg) alerts.push({ id: 'clarity-off', severity: 'info', category: 'Ease of use', title: 'Clarity numbers are not connected yet', detail: 'Click, scroll and frustration numbers will appear here once your web team finishes connecting Microsoft Clarity. Nothing is wrong with the site.', metric: null });
  if (firstParty && visitors > 0 && leads === 0) alerts.push({ id: 'no-leads', severity: 'warning', category: 'Enquiries', title: 'No enquiries yet this period', detail: `${visitors} people visited but nobody has sent an enquiry yet. It is worth sending a test enquiry to check the form works.`, metric: `${visitors} visitors · 0 enquiries` });
  if (formOpens > 0 && formSubs === 0) alerts.push({ id: 'form-abandon', severity: 'critical', category: 'Enquiries', title: 'Forms opened but none sent', detail: `${formOpens} people opened an enquiry form but none sent it. The form may have a problem, so send a test enquiry and tell your web team if it fails.`, metric: `${formOpens} opened · 0 sent` });
  else if (formOpens >= 10 && rate(formSubs, formOpens) < 20) alerts.push({ id: 'low-form-conv', severity: 'warning', category: 'Enquiries', title: 'Few people finish the enquiry form', detail: `${round(rate(formSubs, formOpens))}% of people who open the form send it. A shorter form with fewer required fields usually helps.`, metric: `${round(rate(formSubs, formOpens))}% finish` });
  const visChange = pctChange(visitors, visitorsPrev);
  if (visChange != null && visChange <= -30 && visitorsPrev >= 20) alerts.push({ id: 'traffic-drop', severity: 'warning', category: 'Visitors', title: 'Fewer visitors than last period', detail: `Visitors fell ${Math.abs(visChange)}% compared with the previous period (${visitorsPrev} → ${visitors}).`, metric: `${visChange}% visitors` });
  const convChange = pctChange(convRate, convRatePrev);
  if (convChange != null && convChange <= -20 && leadsPrev > 0) alerts.push({ id: 'conv-drop', severity: 'warning', category: 'Enquiries', title: 'Fewer visitors are enquiring', detail: `The share of visitors who send an enquiry fell ${Math.abs(convChange)}% compared with the previous period.`, metric: `${convChange}% enquiry rate` });
  if (rageRate != null && rageRate >= 5) alerts.push({ id: 'rage', severity: 'warning', category: 'Ease of use', title: 'Visitors are clicking repeatedly', detail: `${rageRate.toFixed(1)}% of visits include repeated clicks on the same spot, usually a sign something feels slow or broken. The Clarity recordings show where.`, metric: `${rageRate.toFixed(1)}% of visits`, deepLink: 'impressions' });
  if (deadRate != null && deadRate >= 5) alerts.push({ id: 'dead', severity: 'warning', category: 'Ease of use', title: 'Clicks that do nothing', detail: `${deadRate.toFixed(1)}% of visits include clicks on things that don't respond, such as a photo or text people expect to open.`, metric: `${deadRate.toFixed(1)}% of visits`, deepLink: 'impressions' });
  if (scrollDepth != null && scrollDepth < 40 && cSessions >= 30) alerts.push({ id: 'scroll', severity: 'warning', category: 'Engagement', title: 'Most visitors don\'t scroll far', detail: `On average visitors see ${round(scrollDepth)}% of a page, so content lower down is often missed.`, metric: `${round(scrollDepth)}% seen`, deepLink: 'heatmaps' });
  if (visChange != null && visChange >= 30 && visitorsPrev >= 20) alerts.push({ id: 'traffic-up', severity: 'success', category: 'Visitors', title: 'More visitors than last period', detail: `Visitors rose ${visChange}% compared with the previous period. A good moment to keep doing what's working.`, metric: `+${visChange}% visitors` });
  const sevRank: Record<Severity, number> = { critical: 0, warning: 1, info: 2, success: 3 };
  alerts.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  // ── prioritized improvement actions (rule-based) ────────────────────────────
  const conf = confidenceFor(visitors || cSessions);
  const actions: Action[] = [];
  if (formOpens > 0 && formSubs === 0) actions.push({ id: 'fix-form', priority: 'critical', category: 'Enquiries', issue: 'The enquiry form may not be sending', supportingMetric: `${formOpens} opened · 0 sent`, why: 'People are trying to enquire but none get through, so these are enquiries you could be missing.', fix: 'Send a test enquiry yourself. If it does not arrive, ask your web team to check the form.', expectedOutcome: 'Enquiries get through again', effort: 'medium', confidence: conf });
  if (biggestDrop && biggestDrop.pct >= 60 && biggestDrop.from !== 'Booked') actions.push({ id: 'dropoff', priority: 'high', category: 'Enquiry steps', issue: `Many people stop between ${biggestDrop.from.toLowerCase()} and ${biggestDrop.to.toLowerCase()}`, supportingMetric: `${biggestDrop.pct}% stop here`, why: 'This is the step where you lose the most people, so improving it helps the most.', fix: `Look at the ${biggestDrop.to.toLowerCase()} step: is it clear, quick and easy to use on a phone?`, expectedOutcome: 'More people reach the end', effort: 'medium', confidence: conf });
  if (rageRate != null && rageRate >= 5) actions.push({ id: 'rage-fix', priority: 'high', category: 'Ease of use', issue: 'Some buttons or links feel unresponsive', supportingMetric: `${rageRate.toFixed(1)}% of visits`, why: 'Repeated clicking usually means something is slow or not working, which can put people off.', fix: 'Watch a few Clarity recordings of those pages and ask your web team to fix what does not respond.', expectedOutcome: 'Smoother visits, fewer people leaving', effort: 'medium', confidence: conf, deepLink: 'impressions' });
  if (scrollDepth != null && scrollDepth < 40 && cSessions >= 30) actions.push({ id: 'scroll-fix', priority: 'medium', category: 'Engagement', issue: 'Important content is far down the page', supportingMetric: `${round(scrollDepth)}% of a page seen`, why: 'Most visitors leave before reaching the lower sections, so buttons there are rarely seen.', fix: 'Move the main buttons and your strongest selling points higher up the page.', expectedOutcome: 'More clicks on your main buttons', effort: 'easy', confidence: conf, deepLink: 'heatmaps' });
  if (whatsapp === 0 && visitors >= 30) actions.push({ id: 'wa-cta', priority: 'medium', category: 'Enquiries', issue: 'Nobody is tapping WhatsApp yet', supportingMetric: `0 taps · ${visitors} visitors`, why: 'WhatsApp is often the quickest way for travellers to reach you, but visitors are not finding it.', fix: 'Make the WhatsApp button easier to see and label it clearly.', expectedOutcome: 'More WhatsApp conversations', effort: 'easy', confidence: conf });
  if (formOpens >= 10 && formSubs > 0 && rate(formSubs, formOpens) < 30) actions.push({ id: 'form-len', priority: 'medium', category: 'Enquiries', issue: 'Few people finish the enquiry form', supportingMetric: `${round(rate(formSubs, formOpens))}% finish`, why: 'Long or unclear forms lose people who were ready to enquire.', fix: 'Ask for fewer details up front and split the form into short, clear steps.', expectedOutcome: 'More finished enquiries', effort: 'easy', confidence: conf });
  if (deadRate != null && deadRate >= 5) actions.push({ id: 'dead-fix', priority: 'low', category: 'Ease of use', issue: 'People click things that do nothing', supportingMetric: `${deadRate.toFixed(1)}% of visits`, why: 'Visitors expect these to open or do something; a small change removes the confusion.', fix: 'Make those items clickable, or make it clearer that they are not.', expectedOutcome: 'Less confusion', effort: 'easy', confidence: conf, deepLink: 'impressions' });
  const prioRank: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  actions.sort((a, b) => prioRank[a.priority] - prioRank[b.priority]);

  // ── real event timeline (notable day-over-day changes) ──────────────────────
  const timeline: TimelineEvent[] = [];
  const byDay = (timeseries?.byDay ?? []) as Array<{ date: string; visitors: number; events: number; whatsapp: number }>;
  if (byDay.length >= 3) {
    const vals = byDay.map((d) => d.visitors);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    byDay.forEach((d, i) => {
      if (i === 0 || mean < 3) return;
      const prevV = byDay[i - 1].visitors;
      const ch = pctChange(d.visitors, prevV);
      if (ch != null && Math.abs(ch) >= 50 && Math.max(d.visitors, prevV) >= Math.max(5, mean)) {
        timeline.push({ when: d.date, date: d.date, label: ch > 0 ? `Visitors up ${ch}% on the day before` : `Visitors down ${Math.abs(ch)}% on the day before`, detail: `${prevV} → ${d.visitors} visitors`, direction: ch > 0 ? 'up' : 'down' });
      }
    });
  }
  // period-level markers (real, from prev-vs-current)
  if (visChange != null && Math.abs(visChange) >= 15 && visitorsPrev >= 10) timeline.push({ when: 'This period', date: range.toIso.slice(0, 10), label: `Visitors ${visChange > 0 ? 'up' : 'down'} ${Math.abs(visChange)}% on the previous period`, detail: `${visitorsPrev} → ${visitors}`, direction: visChange > 0 ? 'up' : 'down' });
  if (convChange != null && Math.abs(convChange) >= 15 && leadsPrev > 0) timeline.push({ when: 'This period', date: range.toIso.slice(0, 10), label: `Enquiry rate ${convChange > 0 ? 'up' : 'down'} ${Math.abs(convChange)}% on the previous period`, detail: `${convRatePrev}% → ${convRate}%`, direction: convChange > 0 ? 'up' : 'down' });
  timeline.sort((a, b) => b.date.localeCompare(a.date));

  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const topIssue = actions[0]?.issue ?? alerts.find((a) => a.severity === 'critical' || a.severity === 'warning')?.title ?? null;

  const ref = (value: number | null, source: string, change: number | null, status: MetricRef['status'], note?: string): MetricRef => ({ value, source, changePct: change, status, note });
  const ga4Sessions = ga4Cfg ? Number((ga4 as { sessions?: number }).sessions ?? 0) : null;
  const ga4Views = ga4Cfg ? Number((ga4 as { pageViews?: number }).pageViews ?? 0) : null;

  return {
    generatedAt: new Date().toISOString(),
    range: { from: range.fromIso, to: range.toIso, days: range.days, label: range.days === 1 ? 'This day' : `Last ${range.days} days` },
    previousRange: { from: prev.fromIso, to: prev.toIso },
    sources: { firstParty, ga4: ga4Cfg, clarity: cCfg },
    health: {
      score: healthScore,
      status: healthScore != null ? statusFor(healthScore) : 'N/A',
      changePct: null,
      criticalCount,
      basis: 'Derived from website analytics',
      contributing: catScores.filter((s) => s.score != null).map((s) => s.label)
    },
    categoryScores: catScores,
    executive: {
      metrics: {
        visitors: ref(firstParty ? visitors : null, 'website', pctChange(visitors, visitorsPrev), 'direct'),
        sessions: ref(ga4Sessions, 'ga4', null, ga4Cfg ? 'direct' : 'na', ga4Cfg ? undefined : 'Shows once Google Analytics is connected'),
        pageViews: ref(ga4Views, 'ga4', null, ga4Cfg ? 'direct' : 'na', ga4Cfg ? undefined : 'Shows once Google Analytics is connected'),
        interactions: ref(firstParty ? interactions : null, 'website', null, 'direct'),
        leads: ref(firstParty ? leads : null, 'enquiries', pctChange(leads, leadsPrev), 'direct'),
        conversionRate: ref(firstParty ? convRate : null, 'enquiries', pctChange(convRate, convRatePrev), 'derived'),
        formOpens: ref(firstParty ? formOpens : null, 'website', null, 'direct'),
        formSubmissions: ref(firstParty ? formSubs : null, 'website', null, 'direct'),
        bookingRequests: ref(firstParty ? bookingRequests : null, 'enquiries', null, 'direct'),
        whatsappClicks: ref(firstParty ? whatsapp : null, 'website', null, 'direct')
      },
      biggestDropOff,
      topIssue
    },
    alerts,
    actions,
    timeline: timeline.slice(0, 8)
  };
};
