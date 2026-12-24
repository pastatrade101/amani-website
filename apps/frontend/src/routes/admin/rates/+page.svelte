<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Plus, Pencil, Trash2, ArrowRight, Check } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';
  import {
    BASIS_LABEL,
    CATEGORY_LABEL,
    PRICE_COLUMNS,
    RATE_CURRENCIES,
    SERVICE_BASES,
    SERVICE_CATEGORIES,
    formatMoney,
    formatSpan,
    gridPrices,
    gridProblems,
    priceGrid,
    readiness,
    seasonMonths,
    type ReadyStep,
    type PriceGridRow,
    type RatesOverview,
    type ServiceBasis,
    type ServiceCategory,
    type ServiceRate
  } from '$lib/rates';

  /*
   * CMS → Rates. Every rate that costs a safari, seen through one site season
   * at a time: which hotels, parks, activities and services are priced for
   * those dates, and what is missing. Hotel rates, park fees and activity
   * costs are edited on their own pages (each row links there); transport and
   * service rates and the costing defaults are edited here.
   */

  const thisYear = new Date().getFullYear();
  const years = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2];

  let data = $state<RatesOverview | null>(null);
  let loading = $state(true);
  let loadError = $state('');
  let seasonId = $state('');
  // Null until known: the first load opens on the year the rates are for.
  let year = $state<number | null>(null);
  let hotelSearch = $state('');
  let showUnpriced = $state(false);

  const currentSeason = (seasons: RatesOverview['seasons']) => {
    const month = new Date().getMonth() + 1;
    return seasons.find((s) => (s.start_month <= s.end_month ? month >= s.start_month && month <= s.end_month : month >= s.start_month || month <= s.end_month));
  };

  const load = async () => {
    loading = !data;
    loadError = '';
    try {
      data = (await api.rates.overview(seasonId || 'all', year)).data;
      year = data.year;
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Unable to load the rates.';
    } finally {
      loading = false;
    }
  };

  const choose = async (season: string, nextYear = year) => {
    seasonId = season;
    year = nextYear;
    const url = new URL(page.url);
    url.searchParams.set('season', season || 'all');
    if (nextYear) url.searchParams.set('year', String(nextYear));
    await goto(url, { replaceState: true, keepFocus: true, noScroll: true });
    await load();
  };

  onMount(async () => {
    const asked = page.url.searchParams.get('season');
    const askedYear = Number(page.url.searchParams.get('year'));
    if (years.includes(askedYear)) year = askedYear;
    seasonId = asked && asked !== 'all' ? asked : '';
    await load();
    if (!asked && data) {
      const now = currentSeason(data.seasons);
      if (now) await choose(now.id);
    }
    // Links from the checklist, the quotation builder and elsewhere: ?add=vehicle opens the add form, ?edit=<id> a rate.
    const add = page.url.searchParams.get('add');
    const edit = page.url.searchParams.get('edit');
    if (data?.migrated && add && (SERVICE_CATEGORIES as readonly string[]).includes(add)) openEditor(null, add as ServiceCategory);
    else if (data && edit) {
      const rate = data.services.find((s) => s.id === edit);
      if (rate) openEditor(rate);
    }
  });

  const steps = $derived(data ? readiness(data) : []);
  const doneCount = $derived(steps.filter((s) => s.done).length);
  const nextStep = $derived(steps.find((s) => !s.done) ?? null);
  const runStep = (step: ReadyStep) => {
    if (step.action === 'defaults') {
      const box = document.getElementById('defaults-box');
      box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      box?.querySelector('input')?.focus({ preventScroll: true });
    } else if (step.action?.startsWith('add:')) openEditor(null, step.action.slice(4) as ServiceCategory);
  };
  const DEFAULT_BASIS: Record<ServiceCategory, ServiceBasis> = {
    vehicle: 'per_vehicle', transfer: 'per_vehicle', flight: 'per_person', meal: 'per_person', crater: 'per_vehicle', guide: 'per_day', area_fee: 'per_person', other: 'per_group'
  };
  const NAME_HINT: Record<ServiceCategory, string> = {
    vehicle: 'For example Land Cruiser with driver guide, per day',
    transfer: 'For example Kilimanjaro airport to Arusha',
    flight: 'For example Arusha to Zanzibar, one way',
    meal: 'For example Lunch box',
    crater: 'For example Ngorongoro crater service fee',
    area_fee: 'For example Burunge WMA fee, per guest per night',
    guide: 'For example Walking guide',
    other: 'What it is'
  };

  const statusText = { full: 'All dates', partial: 'Some dates', none: 'No rates' } as const;
  const statusClass = { full: 'text-forest', partial: 'text-[#8a5a00]', none: 'text-ink/45' } as const;

  const hotelsShown = $derived.by(() => {
    if (!data) return [];
    const term = hotelSearch.trim().toLowerCase();
    return data.hotels
      .filter((h) => showUnpriced || h.status !== 'none')
      .filter((h) => !term || `${h.name} ${h.destination ?? ''}`.toLowerCase().includes(term))
      .sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'full' ? -1 : b.status === 'full' ? 1 : a.status === 'partial' ? -1 : 1));
  });
  const figures = $derived.by(() => {
    if (!data) return [];
    const published = data.activities.filter((a) => a.activity_status === 'published');
    return [
      { label: 'Lodges priced for every date', value: data.hotels.filter((h) => h.status === 'full').length, of: data.hotels.length },
      { label: 'Parks with entry fees for every date', value: data.parks.filter((p) => p.entry.status === 'full').length, of: data.parks.length },
      { label: 'Published activities costed', value: published.filter((a) => a.status === 'full').length, of: published.length },
      { label: 'Service rates priced', value: data.services.filter((s) => s.in_season.source !== 'none').length, of: data.services.length }
    ];
  });
  const costedActivities = $derived(data ? data.activities.filter((a) => a.costs.length) : []);
  const servicesByCategory = $derived.by(() => {
    if (!data) return [];
    return SERVICE_CATEGORIES.map((c) => ({ category: c, rates: data!.services.filter((s) => s.category === c) })).filter((g) => g.rates.length);
  });

  // Service rate editor
  let dialog = $state<HTMLDialogElement | null>(null);
  let editingId = $state<string | null>(null);
  let form = $state({ name: '', category: 'vehicle' as ServiceCategory, basis: 'per_vehicle' as ServiceBasis, currency: 'USD', supplier: '', notes: '', auto_fill: false, sort_order: 0 });
  let grid = $state<PriceGridRow[]>([]);
  let saving = $state(false);
  let formError = $state('');
  let notice = $state('');
  const problems = $derived([...(form.name.trim() ? [] : ['Name the rate.']), ...gridProblems(grid)]);

  const openEditor = (rate: ServiceRate | null, category: ServiceCategory = 'vehicle') => {
    if (!data) return;
    editingId = rate?.id ?? null;
    const isNew = !rate;
    form = {
      name: rate?.name ?? '',
      category: rate?.category ?? category,
      basis: rate?.basis ?? DEFAULT_BASIS[category],
      currency: rate?.currency ?? 'USD',
      supplier: rate?.supplier ?? '',
      notes: rate?.notes ?? '',
      auto_fill: rate?.auto_fill ?? (isNew && ['vehicle', 'meal'].includes(category) && !data.services.some((s) => s.category === category)),
      sort_order: rate?.sort_order ?? 0
    };
    grid = priceGrid(data.seasons, rate?.prices ?? []);
    formError = '';
    dialog?.showModal();
  };

  const saveRate = async () => {
    if (problems.length) {
      formError = problems[0];
      return;
    }
    saving = true;
    formError = '';
    const body = { ...form, supplier: form.supplier || null, notes: form.notes || null, prices: gridPrices(grid) };
    try {
      if (editingId) await api.rates.updateService(editingId, body);
      else await api.rates.createService(body);
      dialog?.close();
      notice = `${form.name} saved.`;
      await load();
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Unable to save the rate.';
    } finally {
      saving = false;
    }
  };

  const deleteRate = async () => {
    if (!editingId || !confirm(`Delete ${form.name}? It stops showing here and in quotes.`)) return;
    saving = true;
    try {
      await api.rates.deleteService(editingId);
      dialog?.close();
      notice = `${form.name} deleted.`;
      await load();
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Unable to delete the rate.';
    } finally {
      saving = false;
    }
  };

  // Costing defaults
  let defaults = $state({ markup_percent: '0', commission_percent: '0', round_to: '1', vehicle_capacity: '6' });
  let defaultsSaving = $state(false);
  let defaultsNote = $state('');
  $effect(() => {
    const s = data?.settings;
    if (s) defaults = { markup_percent: String(s.markup_percent), commission_percent: String(s.commission_percent), round_to: String(s.round_to), vehicle_capacity: String(s.vehicle_capacity) };
  });
  const saveDefaults = async () => {
    defaultsSaving = true;
    defaultsNote = '';
    try {
      await api.rates.saveSettings({
        markup_percent: Number(defaults.markup_percent) || 0,
        commission_percent: Number(defaults.commission_percent) || 0,
        round_to: Math.max(1, Number(defaults.round_to) || 1),
        vehicle_capacity: Math.max(1, Math.round(Number(defaults.vehicle_capacity) || 6))
      });
      defaultsNote = 'Saved.';
      await load();
    } catch (error) {
      defaultsNote = error instanceof Error ? error.message : 'Unable to save.';
    } finally {
      defaultsSaving = false;
    }
  };

  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-white px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
  const labelText = 'text-xs font-medium text-ink/60';
  const card = 'rounded-xl border border-ink/10 bg-surface p-4 shadow-sm sm:p-5';
  const th = 'px-2 py-2 text-left text-xs font-medium text-ink/55';
  const td = 'px-2 py-2.5 align-top';
  const link = 'inline-flex items-center gap-1 text-sm font-medium text-forest hover:underline';
</script>

<svelte:head><title>Rates · Admin</title></svelte:head>

<section class="grid gap-6">
  <header class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
    <div class="max-w-3xl">
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Rates</h1>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        Everything a safari costs us, for one season at a time: hotels, park fees, activities, transport and services, with what is still missing for those dates. Pick a season, then fix the gaps. Internal costs only; nothing here shows on the website.
      </p>
    </div>
    <label class="grid w-full gap-1 sm:w-40">
      <span class={labelText}>Year</span>
      <select class={field} value={year} onchange={(e) => choose(seasonId, Number(e.currentTarget.value))}>
        {#each years as y (y)}<option value={y}>{y}</option>{/each}
      </select>
    </label>
  </header>

  {#if loading}
    <LoadingState message="Loading rates..." />
  {:else if loadError}
    <ErrorState message={loadError} />
  {:else if data}
    <details class={card} open={doneCount < steps.length}>
      <summary class="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 class="text-base font-semibold text-ink">Ready to quote</h2>
        <span class="text-sm text-ink/60">{doneCount} of {steps.length} done</span>
        {#if nextStep}<span class="text-sm text-ink/60">Next: <span class="font-medium text-ink">{nextStep.label}</span></span>{:else}<span class="text-sm text-forest">Everything the quotation builder needs is in place.</span>{/if}
      </summary>
      <p class="mt-2 max-w-3xl text-sm leading-6 text-ink/60">The quotation builder prices each day from these rates. Work down the list; each step opens the page where it is done. Quotes still work while steps are open: rows without a rate are flagged and can take a typed price.</p>
      <ol class="mt-3 grid gap-px overflow-hidden rounded-lg border border-ink/10 bg-ink/10">
        {#each steps as step, i (step.key)}
          <li class={`grid gap-2 bg-surface px-3 py-3 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:items-center ${step === nextStep ? 'bg-[#FFFAE8]' : ''}`}>
            <span class={`grid size-7 place-items-center rounded-full text-xs font-semibold ${step.done ? 'bg-forest text-white' : 'border border-ink/20 text-ink/60'}`} aria-hidden="true">{#if step.done}<Check size={14} />{:else}{i + 1}{/if}</span>
            <div class="min-w-0">
              <p class="text-sm font-medium text-ink">{step.label}{#if step.progress}<span class="ml-2 font-normal text-ink/55">{step.progress}</span>{/if}<span class="sr-only">{step.done ? ', done' : ', to do'}</span></p>
              <p class="text-xs leading-5 text-ink/55">{step.hint}</p>
            </div>
            {#if step.href}
              <a class={`${link} justify-self-start sm:justify-self-end`} href={step.href}>{step.cta} <ArrowRight size={14} /></a>
            {:else}
              <button type="button" class={`${link} justify-self-start disabled:text-ink/35 sm:justify-self-end`} onclick={() => runStep(step)} disabled={!data.migrated}>{step.done && step.action?.startsWith('add:') ? 'Add another' : step.cta} <ArrowRight size={14} /></button>
            {/if}
          </li>
        {/each}
      </ol>
    </details>

    <nav class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" aria-label="Season">
      {#each data.seasons as s (s.id)}
        <button
          type="button"
          class={`rounded-md border px-3 py-2.5 text-left transition ${seasonId === s.id ? 'border-forest bg-forest text-white' : 'border-ink/10 bg-surface text-ink hover:border-ink/25'}`}
          aria-pressed={seasonId === s.id}
          onclick={() => choose(s.id)}
        >
          <span class="block text-sm font-semibold">{s.name}</span>
          <span class={`block text-xs ${seasonId === s.id ? 'text-white/75' : 'text-ink/55'}`}>{seasonMonths(s)}</span>
        </button>
      {/each}
      <button
        type="button"
        class={`rounded-md border px-3 py-2.5 text-left transition ${!seasonId ? 'border-forest bg-forest text-white' : 'border-ink/10 bg-surface text-ink hover:border-ink/25'}`}
        aria-pressed={!seasonId}
        onclick={() => choose('')}
      >
        <span class="block text-sm font-semibold">All year</span>
        <span class={`block text-xs ${!seasonId ? 'text-white/75' : 'text-ink/55'}`}>January – December</span>
      </button>
    </nav>

    <p class="-mt-2 text-sm text-ink/65">
      {data.season ? data.season.name : 'All year'}: {formatSpan({ valid_from: data.window.from, valid_to: data.window.to })}, {data.window.days} days.
      Seasons are set in <a class="text-forest hover:underline" href="/admin/seasons">Seasons</a>.
    </p>

    {#if !data.migrated}
      <p class="rounded-md bg-[#FFF6D6] px-4 py-3 text-sm text-[#5c4300]">
        Transport and service rates and the costing defaults need the 2026-12-23 service rates migration before they can be saved. Hotels, park fees and activities below already work.
      </p>
    {/if}
    {#if notice}<p class="rounded-md bg-[#E8F3EA] px-4 py-3 text-sm text-[#2F6B3C]" role="status">{notice}</p>{/if}

    <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10 lg:grid-cols-4">
      {#each figures as f (f.label)}
        <div class="bg-surface px-4 py-3.5">
          <dt class="text-xs text-ink/60">{f.label}</dt>
          <dd class="mt-1 text-2xl font-semibold tabular-nums text-ink">{f.value}<span class="text-base font-normal text-ink/45"> of {f.of}</span></dd>
        </div>
      {/each}
    </dl>

    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div class="grid min-w-0 gap-6">
        <section class={card} aria-labelledby="hotels">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 id="hotels" class="text-base font-semibold text-ink">Hotels and camps</h2>
              <p class="text-sm text-ink/60">Lowest price per person sharing a double, from each lodge's rate seasons on these dates.</p>
            </div>
            <a class={`${link} shrink-0 whitespace-nowrap pt-0.5`} href="/admin/lodge-rates">Hotel Rates <ArrowRight size={14} /></a>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-3">
            <input class={`${field} sm:max-w-xs`} type="search" bind:value={hotelSearch} placeholder="Find a lodge or destination" aria-label="Find a lodge" />
            <label class="flex items-center gap-2 text-sm text-ink/70"><input type="checkbox" bind:checked={showUnpriced} /> Show lodges with no rates</label>
          </div>
          {#if hotelsShown.length}
            <div class="mt-3 overflow-x-auto">
              <table class="w-full min-w-[40rem] text-sm">
                <thead><tr class="border-b border-ink/10"><th class={th}>Lodge</th><th class={th}>Rates on these dates</th><th class={th}>Their seasons</th><th class={`${th} text-right`}>From, per person</th></tr></thead>
                <tbody>
                  {#each hotelsShown as h (h.id)}
                    <tr class="border-b border-ink/5">
                      <td class={td}><a class="font-medium text-ink hover:text-forest" href={`/admin/lodge-rates?lodge=${h.id}`}>{h.name}</a><span class="block text-xs text-ink/50">{h.destination ?? 'No destination'}</span></td>
                      <td class={td}><span class={statusClass[h.status]}>{statusText[h.status]}</span>{#if h.gap && h.status === 'partial'}<span class="block text-xs text-ink/50">Missing {formatSpan(h.gap)}</span>{/if}</td>
                      <td class={`${td} text-xs text-ink/65`}>{#each h.seasons as s, i (i)}<span class="block">{s.name}, {formatSpan(s)}</span>{:else}—{/each}</td>
                      <td class={`${td} text-right tabular-nums`}>{#if h.from_pp != null}{formatMoney(h.from_pp, h.currency ?? 'USD')}<span class="block text-xs text-ink/50">{h.meal_plan}</span>{:else}—{/if}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="mt-3 text-sm text-ink/60">
              {hotelSearch ? 'No lodge matches that search.' : `No lodge has rates for these dates yet. Open Hotel Rates and enter each lodge's contract seasons and room prices.`}
            </p>
          {/if}
        </section>

        <section class={card} aria-labelledby="parks">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 id="parks" class="text-base font-semibold text-ink">Park fees</h2>
              <p class="text-sm text-ink/60">Fees that apply on these dates, by traveller and age.</p>
            </div>
            <a class={`${link} shrink-0 whitespace-nowrap pt-0.5`} href="/admin/park-fees">Park Fees <ArrowRight size={14} /></a>
          </div>
          {#each data.parks as p (p.id)}
            <div class="mt-4 border-t border-ink/10 pt-3">
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <a class="font-medium text-ink hover:text-forest" href={`/admin/park-fees?destination=${p.id}`}>{p.name}</a>
                <span class={`text-sm ${statusClass[p.entry.status]}`}>Non-resident entry: {statusText[p.entry.status].toLowerCase()}</span>
              </div>
              {#if p.rates.length}
                <div class="overflow-x-auto">
                  <table class="mt-1 w-full min-w-[34rem] text-sm">
                    <tbody>
                      {#each p.rates as r (r.id)}
                        <tr class="border-b border-ink/5">
                          <td class={`${td} capitalize`}>{r.fee_kind}</td>
                          <td class={td}>{r.traveller_category.replace('_', '-')}</td>
                          <td class={`${td} text-ink/65`}>{r.min_age}–{r.max_age} yrs</td>
                          <td class={`${td} text-ink/65`}>{r.charging_unit === 'per_night' ? 'per night' : 'per permit'}</td>
                          <td class={`${td} text-xs text-ink/55`}>{formatSpan(r)}</td>
                          <td class={`${td} text-right font-medium tabular-nums`}>{formatMoney(r.amount, r.currency)}</td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              {:else}
                <p class="text-sm text-ink/55">No fees cover these dates.</p>
              {/if}
            </div>
          {:else}
            <p class="mt-3 text-sm text-ink/60">No park fees yet. Open Park Fees, pick a park and enter its fees from the official tariff.</p>
          {/each}
        </section>

        <section class={card} aria-labelledby="services">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 id="services" class="text-base font-semibold text-ink">Transport and services</h2>
              <p class="text-sm text-ink/60">Vehicles, transfers, flights, meals, crater service and guides, with a price per season or all year.</p>
            </div>
            <AdminButton on:click={() => openEditor(null)} disabled={!data.migrated}><Plus size={15} /> Add rate</AdminButton>
          </div>
          {#each servicesByCategory as g (g.category)}
            <h3 class="mt-4 text-sm font-semibold text-ink">{CATEGORY_LABEL[g.category]}</h3>
            <div class="overflow-x-auto">
              <table class="mt-1 w-full min-w-[34rem] text-sm">
                <tbody>
                  {#each g.rates as s (s.id)}
                    <tr class="border-b border-ink/5">
                      <td class={td}><span class="font-medium text-ink">{s.name}</span>{#if s.supplier}<span class="block text-xs text-ink/50">{s.supplier}</span>{/if}{#if s.auto_fill}<span class="block text-xs text-ink/50">Fills new quote days</span>{/if}</td>
                      <td class={`${td} text-ink/65`}>{BASIS_LABEL[s.basis]}</td>
                      <td class={`${td} text-right tabular-nums`}>
                        {#if s.in_season.price?.amount != null}
                          <span class="font-medium">{formatMoney(s.in_season.price.amount, s.currency)}</span>
                          <span class="block text-xs text-ink/50">{s.in_season.source === 'season' ? 'This season' : 'All-year price'}</span>
                        {:else}<span class="text-[#8a5a00]">No price</span>{/if}
                      </td>
                      <td class={`${td} w-10`}><button type="button" class="grid size-8 place-items-center rounded-md text-ink/55 hover:bg-ink/5 hover:text-ink" aria-label={`Edit ${s.name}`} onclick={() => openEditor(s)}><Pencil size={15} /></button></td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="mt-3 text-sm text-ink/60">No transport or service rates yet. Add the safari vehicle with driver guide, airport transfers and lunch boxes first: most quote days use them.</p>
          {/each}
        </section>

        <section class={card} aria-labelledby="activities">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 id="activities" class="text-base font-semibold text-ink">Activities</h2>
              <p class="text-sm text-ink/60">What each activity costs us on these dates.</p>
            </div>
            <a class={`${link} shrink-0 whitespace-nowrap pt-0.5`} href="/admin/activity-costs">Activity Costs <ArrowRight size={14} /></a>
          </div>
          {#if costedActivities.length}
            <div class="overflow-x-auto">
              <table class="mt-3 w-full min-w-[30rem] text-sm">
                <tbody>
                  {#each costedActivities as a (a.id)}
                    <tr class="border-b border-ink/5">
                      <td class={td}><span class="font-medium text-ink">{a.name}</span><span class="block text-xs text-ink/50">{a.destination ?? ''}</span></td>
                      <td class={td}><span class={statusClass[a.status]}>{statusText[a.status]}</span></td>
                      <td class={`${td} text-right tabular-nums`}>{#each a.costs as c (c.id)}<span class="block">{formatMoney(c.amount, c.currency)} <span class="text-xs text-ink/50">{c.basis.replace('per_', 'per ')}{c.child_amount !== null ? `, child ${formatMoney(c.child_amount, c.currency)}` : ''}{c.place ? `, ${c.place}` : ''}</span></span>{/each}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="mt-3 text-sm text-ink/60">No activity has a cost for these dates yet.</p>
          {/if}
        </section>
      </div>

      <aside class="order-first grid gap-6 xl:order-none">
        <section class={card} aria-labelledby="gaps">
          <h2 id="gaps" class="text-base font-semibold text-ink">Missing for {data.season ? data.season.name : 'the year'}</h2>
          {#if data.gaps.length}
            <ul class="mt-2 grid gap-2.5">
              {#each data.gaps as g, i (i)}
                <li class="text-sm leading-5">
                  <span class={g.level === 'missing' ? 'text-ink' : g.level === 'partial' ? 'text-[#7a5200]' : 'text-ink/65'}>{g.text}</span>
                  {#if g.href}<a class="ml-1 text-forest hover:underline" href={g.href}>Fix</a>{/if}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="mt-2 text-sm text-forest">Everything is priced for these dates.</p>
          {/if}
        </section>

        <section class={card} aria-labelledby="tours">
          <h2 id="tours" class="text-base font-semibold text-ink">Tour selling prices</h2>
          <p class="mt-1 text-sm text-ink/65">{data.tours.priced} of {data.tours.published} published tours have prices. {data.tours.undated ? `${data.tours.undated} pricing seasons have no dates.` : ''}</p>
          {#if data.tours.in_window.length}
            <ul class="mt-2 grid gap-1.5 text-sm">
              {#each data.tours.in_window as t (t.id)}<li><span class="font-medium">{t.tour}</span><span class="block text-xs text-ink/55">{t.season_name}{t.safari_style ? `, ${t.safari_style}` : ''}</span></li>{/each}
            </ul>
          {/if}
        </section>

        <section class={card} aria-labelledby="defaults" id="defaults-box">
          <h2 id="defaults" class="text-base font-semibold text-ink">Costing defaults</h2>
          <p class="mt-1 text-sm text-ink/60">What a new quote starts with. Each quote can change its own.</p>
          <div class="mt-3 grid grid-cols-2 gap-3">
            <label class="grid gap-1"><span class={labelText}>Markup %</span><input class={field} inputmode="decimal" bind:value={defaults.markup_percent} disabled={!data.migrated} /></label>
            <label class="grid gap-1"><span class={labelText}>Agent commission %</span><input class={field} inputmode="decimal" bind:value={defaults.commission_percent} disabled={!data.migrated} /></label>
            <label class="grid gap-1"><span class={labelText}>Round per person up to</span><input class={field} inputmode="decimal" bind:value={defaults.round_to} disabled={!data.migrated} /></label>
            <label class="grid gap-1"><span class={labelText}>People per vehicle</span><input class={field} inputmode="numeric" bind:value={defaults.vehicle_capacity} disabled={!data.migrated} /></label>
          </div>
          <div class="mt-3 flex items-center gap-3">
            <AdminButton on:click={saveDefaults} disabled={defaultsSaving || !data.migrated}>{defaultsSaving ? 'Saving…' : 'Save defaults'}</AdminButton>
            {#if defaultsNote}<span class="text-sm text-ink/65" role="status">{defaultsNote}</span>{/if}
          </div>
        </section>
      </aside>
    </div>
  {/if}
</section>

<dialog bind:this={dialog} class="mail-dialog mail-dialog-lg rounded-xl p-0 shadow-xl" aria-labelledby="rate-title">
  <form class="grid gap-4 p-5" onsubmit={(e) => { e.preventDefault(); saveRate(); }}>
    <h2 id="rate-title" class="text-lg font-semibold text-ink">{editingId ? 'Edit rate' : 'Add a rate'}</h2>
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="grid gap-1 sm:col-span-2"><span class={labelText}>Name</span><input class={field} bind:value={form.name} placeholder={NAME_HINT[form.category]} required /></label>
      <label class="grid gap-1"><span class={labelText}>Kind</span>
        <select class={field} bind:value={form.category}>{#each SERVICE_CATEGORIES as c (c)}<option value={c}>{CATEGORY_LABEL[c]}</option>{/each}</select>
      </label>
      <label class="grid gap-1"><span class={labelText}>Charged</span>
        <select class={field} bind:value={form.basis}>{#each SERVICE_BASES as b (b)}<option value={b}>{BASIS_LABEL[b]}</option>{/each}</select>
      </label>
      <label class="grid gap-1"><span class={labelText}>Currency</span>
        <select class={field} bind:value={form.currency}>{#each RATE_CURRENCIES as c (c)}<option value={c}>{c}</option>{/each}</select>
      </label>
      <label class="grid gap-1"><span class={labelText}>Supplier</span><input class={field} bind:value={form.supplier} /></label>
      <label class="flex items-start gap-2 text-sm text-ink sm:col-span-2"><input class="mt-1" type="checkbox" bind:checked={form.auto_fill} /> <span>Add this rate to every new quote day<span class="block text-xs text-ink/55">For the vehicle and lunch box most days use. One rate per kind can do this.</span></span></label>
    </div>
    <div>
      <p class={labelText}>Prices in {form.currency}. Leave a season blank to use the all-year price; leave child or resident blank to use the adult price.</p>
      <div class="mt-2 overflow-x-auto">
        <table class="w-full min-w-[34rem] text-sm">
          <thead><tr><th class={th}>Season</th>{#each PRICE_COLUMNS as c (c.key)}<th class={`${th} text-right`}>{c.label}</th>{/each}</tr></thead>
          <tbody>
            {#each grid as row (row.season_id ?? 'all')}
              <tr>
                <td class="whitespace-nowrap px-2 py-1 text-ink/75">{row.label}</td>
                {#each PRICE_COLUMNS as c (c.key)}
                  <td class="px-1 py-1"><input class={`${field} text-right tabular-nums`} inputmode="decimal" bind:value={row.values[c.key]} aria-label={`${row.label} ${c.label}`} /></td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
    <label class="grid gap-1"><span class={labelText}>Notes</span><textarea class={`${field} h-auto min-h-16 py-2`} bind:value={form.notes} rows="2"></textarea></label>
    {#if formError}<p class="text-sm text-destructive" role="alert">{formError}</p>{/if}
    <div class="flex flex-wrap items-center gap-2">
      {#if editingId}<button type="button" class="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-destructive hover:bg-destructive/10" onclick={deleteRate} disabled={saving}><Trash2 size={15} /> Delete</button>{/if}
      <span class="flex-1"></span>
      <button type="button" class="rounded-md px-3 py-2 text-sm text-ink/70 hover:bg-ink/5" onclick={() => dialog?.close()}>Cancel</button>
      <AdminButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save rate'}</AdminButton>
    </div>
  </form>
</dialog>
