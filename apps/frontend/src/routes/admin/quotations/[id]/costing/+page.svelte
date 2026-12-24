<script lang="ts">
  import { onMount } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { ArrowDown, ArrowLeft, ArrowUp, Copy, ExternalLink, Plus, RefreshCw, Trash2, X } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';
  import {
    BASES,
    FEE_KIND_LABEL,
    LINE_KINDS,
    RESIDENCY_LABEL,
    MEAL_LABEL,
    addDays,
    cloneDays,
    fixFor,
    groupScale,
    inCurrency,
    isCosting,
    newCosting,
    newDay,
    newLine,
    quoteItems,
    startThatFits,
    totals,
    uid,
    type Catalog,
    type CostLine,
    type Costing,
    type FeeKind,
    type LineKind,
    type MealPlan
  } from '$lib/quote-builder';

  /*
   * CMS → Quotations → Build costing. The quote day by day: each day's date
   * picks the rates in force (lodge season, park fee, activity cost, the site
   * season's service price), the group sets the quantities, and the selling
   * price per adult, per child and per single supplement follows, after
   * markup and commission. Saving writes the costing (internal) and the
   * selling total and per-person lines the traveller sees.
   */

  const id = page.params.id as string;
  let quotation = $state<Record<string, any> | null>(null);
  let catalog = $state<Catalog | null>(null);
  let loading = $state(true);
  let loadError = $state('');
  let saving = $state(false);
  let saveError = $state('');
  let notice = $state('');
  let saved = $state('');

  let title = $state('');
  let travelDate = $state('');
  let adults = $state(2);
  let children = $state(0);
  let currency = $state('USD');
  let costing = $state<Costing>(newCosting(null));
  let opt = $state(0);

  onMount(async () => {
    try {
      const [q, c] = await Promise.all([api.quotations.get(id), api.rates.catalog()]);
      quotation = q.data;
      catalog = c.data;
      title = String(quotation.title ?? '');
      travelDate = String(quotation.travel_date ?? '').slice(0, 10);
      adults = Number(quotation.adults ?? 2);
      children = Number(quotation.children ?? 0);
      currency = String(quotation.currency ?? 'USD');
      costing = isCosting(quotation.costing) ? quotation.costing : newCosting(catalog);
      opt = Math.min(costing.active ?? 0, costing.options.length - 1);
      saved = snapshot();
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Unable to load the quotation.';
    } finally {
      loading = false;
    }
  });

  // After fixing a rate in another tab, pick it up without losing this quote.
  let reloading = $state(false);
  const reloadRates = async () => {
    reloading = true;
    try {
      catalog = (await api.rates.catalog()).data;
      notice = 'Rates reloaded.';
    } catch (error) {
      saveError = error instanceof Error ? error.message : 'Unable to reload the rates.';
    } finally {
      reloading = false;
    }
  };

  // Every rate in this quote's currency.
  const inQuote = $derived(catalog ? inCurrency(catalog, currency) : null);
  const priced = $derived(inQuote?.catalog ?? null);

  /** What still stands between this quote and a full price, each with where to fix it. */
  const todo = $derived.by(() => {
    if (!catalog) return [];
    const list: Array<{ text: string; href?: string; cta?: string; act?: () => void }> = [];
    if (!travelDate) list.push({ text: 'Set the start date. Each day takes its rates and season from its date.' });
    if (!adults && !children) list.push({ text: 'Add the travellers. Quantities and per-person prices follow the group.' });
    if (betterStart) list.push({
      text: `This trip starts ${niceDate(travelDate)}, but some of the rates it uses start later. From ${niceDate(betterStart)} they all apply.`,
      act: () => { travelDate = betterStart; },
      cta: `Start on ${niceDate(betterStart)}`
    });
    if (inQuote?.leftOut.length) list.push({ text: `Rates in ${inQuote.leftOut.join(', ')} are left out: there is no exchange rate to ${currency}.`, href: '/admin/exchange-rates', cta: 'Open Exchange Rates' });
    if (!catalog.services.length) list.push({ text: 'No transport or service rates yet: the vehicle, transfers and lunch boxes.', href: '/admin/rates?add=vehicle', cta: 'Add in Rates' });
    if (!catalog.parks.some((p) => p.rates.length)) list.push({ text: 'No park has fees yet.', href: '/admin/park-fees', cta: 'Open Park Fees' });
    if (!catalog.lodges.some((l) => l.seasons.length)) list.push({ text: 'No lodge has rates yet. Hotel rows can take a typed price per person until then.', href: '/admin/lodge-rates', cta: 'Open Hotel Rates' });
    if (!catalog.settings.markup_percent && !costing.markup_percent) list.push({ text: 'Markup is 0%, so this quote sells at cost. Set it below for this quote, or as the default in Rates.', href: '/admin/rates', cta: 'Open Rates' });
    return list;
  });

  const snapshot = () => JSON.stringify({ title, travelDate, adults, children, currency, costing });
  const dirty = $derived(!loading && !!quotation && snapshot() !== saved);
  beforeNavigate(({ cancel }) => {
    if (dirty && !confirm('Leave without saving the costing?')) cancel();
  });

  const settled = $derived(['accepted', 'declined'].includes(String(quotation?.status ?? '')));
  const sent = $derived(['sent', 'viewed'].includes(String(quotation?.status ?? '')));
  const option = $derived(costing.options[opt] ?? costing.options[0]);
  const T = $derived(priced && option ? totals(option, costing, adults, children, travelDate, priced) : null);
  const allTotals = $derived(priced ? costing.options.map((o) => totals(o, costing, adults, children, travelDate, priced)) : []);
  const betterStart = $derived.by(() => {
    const fits = T && travelDate ? startThatFits(T.days) : '';
    return fits > travelDate ? fits : '';
  });
  const feeWarnings = $derived(T ? T.days.reduce((n, d) => n + d.lines.filter((l) => l.warn).length, 0) : 0);
  const scale = $derived(priced && option ? groupScale(option, costing, travelDate, priced) : []);

  /** Rates entered in another currency are converted: say from what, and as of when. */
  const converted = $derived(T ? [...new Set(T.days.flatMap((d) => d.lines.flatMap((l) => l.from)).filter((c) => c && c !== currency))] : []);

  const money = (n: number) => {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n || 0);
    } catch {
      return `${currency} ${n}`;
    }
  };
  const niceDate = (iso: string) =>
    iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

  /** The parks an activity has its own price for. */
  const parksPriced = (id: string) => {
    const priced = new Set(catalog?.activities.find((a) => a.id === id)?.costs.map((c) => c.destination_id));
    return (catalog?.destinations ?? []).filter((d) => priced.has(d.id));
  };

  // Editing
  const days = () => option.days;
  const addDay = (after?: number) => {
    const d = newDay(catalog);
    if (after === undefined) days().push(d);
    else days().splice(after + 1, 0, d);
  };
  const moveDay = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= days().length) return;
    const list = days();
    [list[i], list[j]] = [list[j], list[i]];
  };
  const removeDay = (i: number) => {
    if (days().length === 1) return;
    if (confirm(`Delete day ${i + 1}${days()[i].title ? ` (${days()[i].title})` : ''}?`)) days().splice(i, 1);
  };
  const setKind = (line: CostLine, kind: LineKind) => {
    line.kind = kind;
    line.ref_id = '';
    line.room_type_id = undefined;
    line.meal_plan = undefined;
    line.fee_kind = kind === 'park' ? 'entry' : undefined;
    line.place_id = undefined;
    line.basis = 'per_group';
  };
  const setRef = (line: CostLine, ref: string) => {
    line.ref_id = ref;
    line.room_type_id = undefined;
    line.meal_plan = undefined;
    line.place_id = undefined;
  };
  const copyOption = () => {
    costing.options.push({ id: uid(), name: `${option.name || 'Option'} copy`, days: cloneDays(option.days) });
    opt = costing.options.length - 1;
  };
  const blankOption = () => {
    costing.options.push({ id: uid(), name: `Option ${String.fromCharCode(65 + costing.options.length)}`, days: option.days.map((d) => ({ ...newDay(catalog), title: d.title, description: d.description })) });
    opt = costing.options.length - 1;
  };
  const removeOption = () => {
    if (costing.options.length === 1 || !confirm(`Delete ${option.name} and its days?`)) return;
    costing.options.splice(opt, 1);
    opt = 0;
  };

  const save = async () => {
    if (!T || settled) return;
    saving = true;
    saveError = '';
    notice = '';
    costing.active = opt;
    const body = {
      title: title.trim() || 'Safari quotation',
      travel_date: travelDate || null,
      adults,
      children,
      currency,
      costing: $state.snapshot(costing),
      total_amount: T.gross,
      items: costing.options.length > 1 ? quoteItems(T, option.name, currency) : quoteItems(T, '', currency)
    };
    try {
      if (sent) await api.quotations.revise(id, { ...body, reason: 'Costing changed in the builder' });
      else await api.quotations.update(id, body);
      const fresh = await api.quotations.get(id);
      quotation = fresh.data;
      saved = snapshot();
      notice = sent ? 'Saved as a new draft version. Send it from Quotations when it is ready.' : 'Costing saved. The quotation now shows this price.';
    } catch (error) {
      saveError = error instanceof Error ? error.message : 'Unable to save the costing.';
    } finally {
      saving = false;
    }
  };

  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-white px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60';
  const labelText = 'text-xs font-medium text-ink/60';
  const card = 'rounded-xl border border-ink/10 bg-surface p-4 shadow-sm sm:p-5';
  const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-md text-ink/55 hover:bg-ink/5 hover:text-ink disabled:opacity-30';
  const smallBtn = 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-forest hover:bg-forest/5';
</script>

<svelte:head><title>Build costing · Admin</title></svelte:head>

{#if loading}
  <LoadingState message="Loading the quotation and rates..." />
{:else if loadError}
  <ErrorState message={loadError} />
{:else if quotation && catalog && T}
  <section class="grid gap-5">
    <header class="flex flex-wrap items-center gap-3">
      <a href="/admin/quotations" class="inline-flex items-center gap-1.5 text-sm font-medium text-ink/65 hover:text-ink"><ArrowLeft size={15} /> Quotations</a>
      <span class="text-sm tabular-nums text-ink/55">{quotation.quote_code}{quotation.revision > 1 ? `, version ${quotation.revision}` : ''}</span>
      <span class="text-sm text-ink/55">{quotation.customer_name || 'No traveller name'}</span>
      <span class="flex-1"></span>
      <button type="button" class="inline-flex items-center gap-1.5 text-sm font-medium text-forest hover:underline disabled:opacity-50" onclick={reloadRates} disabled={reloading} title="Pick up rates changed in another tab"><RefreshCw size={14} /> {reloading ? 'Reloading…' : 'Reload rates'}</button>
      <a href="/admin/rates" class="text-sm font-medium text-forest hover:underline">Rates</a>
    </header>

    <input class="w-full rounded-md bg-transparent px-2 py-1 text-2xl font-semibold tracking-tight text-ink outline-none hover:bg-ink/[.03] focus:bg-white focus:ring-2 focus:ring-ring/40 sm:text-[28px]" bind:value={title} placeholder="Name this trip, for example 6-day northern circuit" aria-label="Trip name" disabled={settled} />

    {#if settled}<p class="rounded-md bg-[#FBE6E3] px-4 py-3 text-sm text-[#8A2E25]">This quotation was {quotation.status}, so its costing is locked. Duplicate it from Quotations to price a new version.</p>{/if}
    {#if sent}<p class="rounded-md bg-[#FFF6D6] px-4 py-3 text-sm text-[#5c4300]">The traveller has this quotation. Saving keeps their version and starts a new draft version; nothing is sent until you send it.</p>{/if}

    {#if !settled && todo.length}
      <section class="rounded-xl border border-[#E8D9A8] bg-[#FFFAE8] p-4" aria-labelledby="todo">
        <div class="flex flex-wrap items-center gap-3">
          <h2 id="todo" class="text-sm font-semibold text-ink">Before this quote can be fully priced</h2>
        </div>
        <ul class="mt-2 grid gap-1.5 text-sm text-ink/80">
          {#each todo as t, i (i)}
            <li class="flex flex-wrap items-baseline gap-x-2">
              <span>{t.text}</span>
              {#if t.href}<a class="inline-flex items-center gap-1 font-medium text-forest hover:underline" href={t.href} target="_blank" rel="noopener">{t.cta} <ExternalLink size={12} /></a>{/if}
              {#if t.act}<button type="button" class="font-medium text-forest hover:underline" onclick={t.act}>{t.cta}</button>{/if}
            </li>
          {/each}
        </ul>
        <p class="mt-2 text-xs text-ink/55">Links open in a new tab so this quote stays as it is. Add the rate there, then come back and press Reload rates at the top.</p>
      </section>
    {/if}

    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="grid min-w-0 gap-5">
        <section class={card} aria-labelledby="group">
          <h2 id="group" class="text-base font-semibold text-ink">Dates and group</h2>
          <div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label class="grid gap-1"><span class={labelText}>Start date</span><input class={field} type="date" bind:value={travelDate} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Adults</span><input class={field} type="number" min="0" bind:value={adults} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Children</span><input class={field} type="number" min="0" bind:value={children} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Adults in single rooms</span><input class={field} type="number" min="0" bind:value={costing.singles} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Residency</span>
              <select class={field} bind:value={costing.residency} disabled={settled}>{#each Object.entries(RESIDENCY_LABEL) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select>
            </label>
            <label class="grid gap-1"><span class={labelText}>Vehicles</span><input class={field} inputmode="numeric" bind:value={costing.vehicles} placeholder={`Auto: ${T.group.vehicles}`} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Rooms</span><input class={field} inputmode="numeric" bind:value={costing.rooms} placeholder={`Auto: ${T.group.rooms}`} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Currency</span>
              <select class={field} bind:value={currency} disabled={settled}>{#each ['USD', 'EUR', 'TZS', 'KES'] as c (c)}<option value={c}>{c}</option>{/each}</select>
            </label>
            <label class="grid gap-1"><span class={labelText}>Markup %</span><input class={field} inputmode="decimal" bind:value={costing.markup_percent} placeholder={`Default ${catalog.settings.markup_percent}`} disabled={settled} /></label>
            <label class="grid gap-1"><span class={labelText}>Agent commission %</span><input class={field} inputmode="decimal" bind:value={costing.commission_percent} placeholder={`Default ${catalog.settings.commission_percent}`} disabled={settled} /></label>
          </div>
          <p class="mt-3 text-xs leading-5 text-ink/55">Leave vehicles and rooms empty to work them out: {catalog.settings.vehicle_capacity} people per vehicle, two adults per room. Each day's date picks its rates, so set the start date first.</p>
        </section>

        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap gap-1 rounded-md border border-ink/10 bg-surface p-1" role="group" aria-label="Options">
            {#each costing.options as o, i (o.id)}
              <button type="button" class={`rounded px-3 py-1.5 text-sm font-medium ${i === opt ? 'bg-forest text-white' : 'text-ink/70 hover:bg-ink/5'}`} aria-pressed={i === opt} onclick={() => (opt = i)}>{o.name || `Option ${i + 1}`}</button>
            {/each}
          </div>
          {#if !settled}
            <button type="button" class={smallBtn} onclick={copyOption}><Copy size={14} /> Copy as new option</button>
            <button type="button" class={smallBtn} onclick={blankOption}><Plus size={14} /> Blank option</button>
          {/if}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <input class={`${field} max-w-sm font-medium`} bind:value={option.name} aria-label="Option name" placeholder="Name this option, for example Mid-range lodges" disabled={settled} />
          {#if costing.options.length > 1 && !settled}<button type="button" class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-destructive hover:bg-destructive/10" onclick={removeOption}><Trash2 size={14} /> Delete option</button>{/if}
        </div>

        {#each option.days as day, di (day.id)}
          {@const dt = T.days[di]}
          <article class={card} aria-label={`Day ${di + 1}`}>
            <div class="flex items-start gap-3">
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-forest text-sm font-semibold text-white">{di + 1}</span>
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap gap-x-3 text-xs text-ink/55">
                  <span>Day {di + 1}</span>
                  <span>{dt.date ? niceDate(dt.date) : 'Set a start date to see dates'}</span>
                  {#if dt.season}<span class="font-medium text-forest">{dt.season}</span>{/if}
                </p>
                <input class="mt-0.5 w-full rounded-md bg-transparent px-1.5 py-1 text-base font-semibold text-ink outline-none hover:bg-ink/[.03] focus:bg-white focus:ring-2 focus:ring-ring/40" bind:value={day.title} placeholder="Where the day goes, for example Arusha to Tarangire" aria-label={`Day ${di + 1} plan`} disabled={settled} />
              </div>
              {#if !settled}
                <div class="flex shrink-0">
                  <button type="button" class={iconBtn} aria-label="Move day up" disabled={di === 0} onclick={() => moveDay(di, -1)}><ArrowUp size={15} /></button>
                  <button type="button" class={iconBtn} aria-label="Move day down" disabled={di === option.days.length - 1} onclick={() => moveDay(di, 1)}><ArrowDown size={15} /></button>
                  <button type="button" class={iconBtn} aria-label="Duplicate day" onclick={() => option.days.splice(di + 1, 0, ...cloneDays([day]))}><Copy size={15} /></button>
                  <button type="button" class={`${iconBtn} hover:text-destructive`} aria-label="Delete day" disabled={option.days.length === 1} onclick={() => removeDay(di)}><Trash2 size={15} /></button>
                </div>
              {/if}
            </div>
            <textarea class={`${field} mt-2 h-auto min-h-14 py-2`} rows="2" bind:value={day.description} placeholder="What the traveller does today. Shown on the quotation." aria-label={`Day ${di + 1} description`} disabled={settled}></textarea>

            {#if di === 0 && !settled}<p class="mt-2 text-xs leading-5 text-ink/55">Pick an item and its price fills in from Rates for this day's date and season. Leave Qty and Price empty to use the group and the rate; type in them only to change this one row.</p>{/if}
            <div class="mt-3 grid gap-2">
              {#each day.lines as line, li (line.id)}
                {@const r = dt.lines[li]}
                <div class={`grid gap-2 rounded-md p-2 md:grid-cols-[9rem_minmax(0,1fr)_5.5rem_6.5rem_7rem_2rem] md:items-start ${r.missing ? 'bg-[#FBE6E3]/60' : 'bg-ink/[.025]'}`}>
                  <select class={field} value={line.kind} onchange={(e) => setKind(line, e.currentTarget.value as LineKind)} aria-label="Kind of cost" disabled={settled}>
                    {#each LINE_KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
                  </select>
                  <div class="grid min-w-0 gap-2">
                    {#if line.kind === 'custom'}
                      <input class={field} bind:value={line.label} placeholder="What it is" aria-label="Item" disabled={settled} />
                      <select class={field} bind:value={line.basis} aria-label="How it is charged" disabled={settled}>{#each BASES as b (b.id)}<option value={b.id}>{b.label}</option>{/each}</select>
                    {:else}
                      <select class={field} value={line.ref_id} onchange={(e) => setRef(line, e.currentTarget.value)} aria-label="Item" disabled={settled}>
                        <option value="">Choose…</option>
                        {#if line.kind === 'hotel'}
                          {#each catalog.lodges as l (l.id)}<option value={l.id}>{l.name}{l.destination ? `, ${l.destination}` : ''}{l.seasons.length ? '' : ' (no rates)'}</option>{/each}
                        {:else if line.kind === 'park'}
                          {#each catalog.parks as p (p.id)}<option value={p.id}>{p.name}{p.rates.length ? '' : ' (no fees yet)'}</option>{/each}
                        {:else if line.kind === 'activity'}
                          {#each catalog.activities as a (a.id)}<option value={a.id}>{a.name}{a.costs.length ? '' : ' (no cost yet)'}</option>{/each}
                        {:else}
                          {#each catalog.services as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
                        {/if}
                      </select>
                      {#if line.kind === 'hotel' && line.ref_id}
                        {@const lodge = catalog.lodges.find((l) => l.id === line.ref_id)}
                        {#if lodge?.room_types.length}
                          <div class="grid grid-cols-2 gap-2">
                            <select class={field} value={line.room_type_id ?? lodge.room_types[0].id} onchange={(e) => (line.room_type_id = e.currentTarget.value)} aria-label="Room type" disabled={settled}>
                              {#each lodge.room_types as rt (rt.id)}<option value={rt.id}>{rt.name}</option>{/each}
                            </select>
                            <select class={field} value={line.meal_plan ?? ''} onchange={(e) => (line.meal_plan = (e.currentTarget.value || undefined) as MealPlan | undefined)} aria-label="Meal plan" disabled={settled}>
                              <option value="">Best available</option>
                              {#each Object.entries(MEAL_LABEL) as [k, v] (k)}<option value={k}>{v}</option>{/each}
                            </select>
                          </div>
                        {/if}
                      {/if}
                      {#if line.kind === 'activity' && line.ref_id}
                        {@const places = parksPriced(line.ref_id)}
                        {#if places.length}
                          <select class={field} value={line.place_id ?? ''} onchange={(e) => (line.place_id = e.currentTarget.value || undefined)} aria-label="Where" disabled={settled}>
                            <option value="">{line.place_id ? "Follow the day's park" : r.place ? `${r.place} (this day's park)` : "Follow the day's park"}</option>
                            {#each places as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
                            <option value="any">Somewhere else</option>
                          </select>
                        {/if}
                      {/if}
                      {#if line.kind === 'park' && line.ref_id}
                        <select class={field} value={line.fee_kind ?? 'entry'} onchange={(e) => (line.fee_kind = e.currentTarget.value as FeeKind)} aria-label="Fee" disabled={settled}>
                          {#each Object.entries(FEE_KIND_LABEL) as [k, v] (k)}<option value={k}>{v} fee</option>{/each}
                        </select>
                      {/if}
                    {/if}
                    {#if r.missing}
                      {@const fix = fixFor(line, r, catalog)}
                      <p class="text-xs text-[#8A2E25]">
                        {r.note || 'Needs a price'}.
                        {#if fix?.href}<a class="ml-1 inline-flex items-center gap-0.5 font-medium text-forest underline-offset-2 hover:underline" href={fix.href} target="_blank" rel="noopener">{fix.text} <ExternalLink size={11} /></a>{:else if fix}<span class="ml-1">{fix.text}.</span>{/if}
                      </p>
                    {:else if r.note}<p class="text-xs text-ink/50">{r.note}</p>{/if}
                    {#if r.warn}<p class="text-xs text-[#8a5a00]">{r.warn}.{#if r.warnHref} <a class="inline-flex items-center gap-0.5 font-medium text-forest hover:underline" href={r.warnHref} target="_blank" rel="noopener">Fix it <ExternalLink size={11} /></a>{/if}</p>{/if}
                    {#if line.kind === 'activity' && !line.ref_id && !catalog.activities.some((a) => a.costs.length)}<p class="text-xs text-ink/55">No activity has a cost yet. <a class="font-medium text-forest hover:underline" href="/admin/activity-costs" target="_blank" rel="noopener">Add them in Activity Costs</a>, then reload rates.</p>{/if}
                    {#if !line.ref_id && line.kind === 'park' && !catalog.parks.some((p) => p.rates.length)}<p class="text-xs text-ink/55">No park has fees yet. <a class="font-medium text-forest hover:underline" href="/admin/park-fees" target="_blank" rel="noopener">Add them in Park Fees</a>, then reload rates.</p>{/if}
                    {#if !line.ref_id && line.kind === 'service' && !catalog.services.length}<p class="text-xs text-ink/55">No transport rates yet. <a class="font-medium text-forest hover:underline" href="/admin/rates?add=vehicle" target="_blank" rel="noopener">Add them in Rates</a>, then reload rates.</p>{/if}
                    {#if line.kind === 'hotel' && line.ref_id && !catalog.lodges.find((l) => l.id === line.ref_id)?.seasons.length}<p class="text-xs text-ink/55">Type the price per person sharing per night in Price, or <a class="font-medium text-forest hover:underline" href={`/admin/lodge-rates?lodge=${line.ref_id}`} target="_blank" rel="noopener">enter the lodge's rates</a>.</p>{/if}
                  </div>
                  <input class={`${field} text-right tabular-nums`} inputmode="decimal" bind:value={line.qty} placeholder={r.auto || '1'} aria-label="Quantity" title="Leave empty to work it out from the group" disabled={settled} />
                  <input class={`${field} text-right tabular-nums`} inputmode="decimal" bind:value={line.unit_price} placeholder={r.unit != null ? String(r.unit) : 'Price'} aria-label="Unit price" title="Leave empty to use the rate" disabled={settled} />
                  <p class="self-center text-right text-sm font-semibold tabular-nums text-ink">{r.used ? money(r.amount) : '–'}</p>
                  {#if !settled}<button type="button" class={`${iconBtn} self-center`} aria-label="Remove this row" onclick={() => day.lines.splice(li, 1)}><X size={15} /></button>{/if}
                </div>
              {/each}
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-1">
              {#if !settled}
                {#each LINE_KINDS as k (k.id)}
                  <button type="button" class={smallBtn} onclick={() => day.lines.push(k.id === 'park' ? { ...newLine('park'), fee_kind: 'entry' } : newLine(k.id))}><Plus size={13} /> {k.label}</button>
                {/each}
                <button type="button" class={smallBtn} onclick={() => addDay(di)}><Plus size={13} /> Day after this</button>
              {/if}
              <span class="ml-auto text-sm text-ink/60">Day total <b class="ml-1 text-base tabular-nums text-ink">{money(dt.total)}</b></span>
            </div>
          </article>
        {/each}
        {#if !settled}<div><AdminButton on:click={() => addDay()}><Plus size={15} /> Add day</AdminButton></div>{/if}
      </div>

      <aside class="xl:sticky xl:top-4">
        <section class="rounded-xl bg-[#1f3a2c] p-5 text-white shadow-sm" aria-labelledby="price">
          <h2 id="price" class="text-sm font-medium text-white/75">{option.name} selling price</h2>
          <p class="mt-1 text-[34px] font-semibold leading-none tabular-nums">{money(T.gross)}</p>
          <p class="mt-2 text-sm leading-6 text-white/80">
            {#if T.group.adults}{money(T.perAdult)} per adult{/if}
            {#if T.group.children}<br />{money(T.perChild)} per child{/if}
            {#if T.group.singles}<br />plus {money(T.singleSupplement)} single supplement each{/if}
          </p>
          <dl class="mt-4 grid gap-1.5 border-t border-white/15 pt-3 text-sm tabular-nums">
            {#each T.days as d, i (i)}<div class="flex justify-between gap-3 text-white/75"><dt>Day {i + 1}{d.season ? `, ${d.season}` : ''}</dt><dd>{money(d.total)}</dd></div>{/each}
            <div class="mt-1 flex justify-between gap-3 border-t border-white/15 pt-2"><dt>Net cost</dt><dd>{money(T.cost)}</dd></div>
            <div class="flex justify-between gap-3"><dt>Markup {Math.round(T.markupRate * 1000) / 10}%</dt><dd>{money(T.markup)}</dd></div>
            {#if T.commissionRate}<div class="flex justify-between gap-3"><dt>Commission {Math.round(T.commissionRate * 1000) / 10}%</dt><dd>{money(T.commission)}</dd></div>{/if}
            <div class="flex justify-between gap-3 font-semibold"><dt>Selling price</dt><dd>{money(T.gross)}</dd></div>
            <div class="flex justify-between gap-3 text-white/75"><dt>Our profit</dt><dd>{money(T.profit)}</dd></div>
          </dl>
          {#if T.missing}<p class="mt-3 rounded-md bg-white/10 px-3 py-2 text-sm">{T.missing} {T.missing === 1 ? 'row has' : 'rows have'} no price, so {T.missing === 1 ? 'it counts' : 'they count'} as zero. Add the rate in Rates or type a price in the row.</p>{/if}
          {#if feeWarnings}<p class="mt-3 rounded-md bg-white/10 px-3 py-2 text-sm">{feeWarnings} hotel {feeWarnings === 1 ? 'night has' : 'nights have'} no park or WMA fee added yet. Each says why in its row.</p>{/if}
          {#if converted.length}<p class="mt-3 rounded-md bg-white/10 px-3 py-2 text-sm">Rates in {converted.join(', ')} are converted to {currency}{catalog.exchange?.as_of ? ` with the exchange rate of ${niceDate(catalog.exchange.as_of.slice(0, 10))}` : ''}.</p>{/if}
          {#if costing.options.length > 1}
            <table class="mt-4 w-full text-sm tabular-nums">
              <thead><tr class="text-white/60"><th class="py-1 text-left font-medium">Option</th><th class="py-1 text-right font-medium">Total</th><th class="py-1 text-right font-medium">Per adult</th></tr></thead>
              <tbody>{#each costing.options as o, i (o.id)}<tr class="border-t border-white/10"><td class="py-1">{o.name}</td><td class="py-1 text-right">{money(allTotals[i]?.gross ?? 0)}</td><td class="py-1 text-right">{money(allTotals[i]?.perAdult ?? 0)}</td></tr>{/each}</tbody>
            </table>
          {/if}
          <details class="mt-4 text-sm">
            <summary class="cursor-pointer font-medium text-white/85">Per adult by group size</summary>
            <table class="mt-2 w-full tabular-nums">
              <tbody>{#each scale as s (s.people)}<tr class={`border-t border-white/10 ${s.people === adults && !children ? 'font-semibold' : 'text-white/80'}`}><td class="py-1">{s.people} {s.people === 1 ? 'adult' : 'adults'}</td><td class="py-1 text-right">{money(s.perAdult)}</td><td class="py-1 text-right">{money(s.total)}</td></tr>{/each}</tbody>
            </table>
          </details>
          {#if !settled}
            <button type="button" class="mt-5 w-full rounded-md bg-[#FFCC00] px-4 py-2.5 text-sm font-semibold text-[#1a1606] hover:bg-[#ffd84a] disabled:opacity-60" onclick={save} disabled={saving || !dirty}>
              {saving ? 'Saving…' : dirty ? (sent ? 'Save as new version' : 'Save costing') : 'Saved'}
            </button>
          {/if}
          {#if notice}<p class="mt-2 text-sm text-white/85" role="status">{notice}</p>{/if}
          {#if saveError}<p class="mt-2 rounded-md bg-[#FBE6E3] px-3 py-2 text-sm text-[#8A2E25]" role="alert">{saveError}</p>{/if}
        </section>
      </aside>
    </div>
  </section>
{/if}
