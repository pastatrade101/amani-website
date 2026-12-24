<script lang="ts">
  import { onMount } from 'svelte';
  import { tick } from 'svelte';
  import { beforeNavigate, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { Plus, Trash2 } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';
  import {
    BASIS_LABEL,
    CATEGORY_LABEL,
    CURRENCIES,
    EXPERIENCE_BASES,
    FEE_KINDS,
    FEE_KIND_LABEL,
    CHARGING_UNITS,
    DEFAULT_UNIT,
    UNIT_LABEL,
    experienceRateProblems,
    rateOn,
    TRAVELLER_CATEGORIES,
    experienceQuote,
    feeQuote,
    formatMoney,
    rateProblems,
    type Experience,
    type ExperienceChoice,
    type FeeKind,
    type ParkFeeRate,
    type ParkSummary,
    type Travellers
  } from '$lib/park-fees';

  /*
   * CMS → Park Fees. One destination at a time: who sets its fees, the rates
   * by fee kind, traveller category, dates and ages, and what the activities
   * done there cost us. The side panel tries the rates on a group of
   * travellers before anyone quotes with them. Internal costs only: nothing
   * here appears on the public site.
   */

  let parks = $state<ParkSummary[]>([]);
  let parkId = $state('');
  let loadingList = $state(true);
  let loadingPark = $state(false);
  let listError = $state('');
  let parkError = $state('');
  let saving = $state(false);
  let notice = $state('');
  let saveError = $state('');

  let parkName = $state('');
  let authority = $state('');
  let source = $state('');
  let rates = $state<ParkFeeRate[]>([]);
  let experiences = $state<Experience[]>([]);
  let kind = $state<FeeKind>('entry');
  let snapshot = $state('');

  // The test panel: never saved.
  let date = $state(new Date().toISOString().slice(0, 10));
  let travellers = $state<Travellers[]>([
    { category: 'non_resident', age: 35, count: 2 },
    { category: 'non_resident', age: 10, count: 1 }
  ]);
  let participants = $state<number | string>(2);
  let choices = $state<Record<string, ExperienceChoice>>({});

  const fingerprint = () => JSON.stringify({ authority, source, rates, experiences: experiences.map((e) => [e.id, e.rates]) });
  const dirty = $derived(Boolean(parkId) && snapshot !== '' && fingerprint() !== snapshot);
  const kindRates = $derived(rates.filter((r) => r.fee_kind === kind));
  const problems = $derived([...rateProblems(rates), ...experienceRateProblems(experiences)]);
  const feeResult = $derived(feeQuote(rates, kind, date, travellers));
  const experienceResult = $derived(experienceQuote(experiences, choices, participants, date));
  const countOf = (k: FeeKind) => rates.filter((r) => r.fee_kind === k).length;

  const loadList = async () => {
    loadingList = true;
    listError = '';
    try {
      parks = (await api.parkFees.list()).data;
      // ?destination=<id> (from Destinations or Activities) opens that park.
      const asked = page.url.searchParams.get('destination');
      const withRates = parks.find((p) => p.rate_count > 0);
      const first = parks.find((p) => p.id === asked) ?? withRates ?? parks[0];
      if (!parkId && first) await openPark(first.id);
    } catch (e) {
      listError = e instanceof Error ? e.message : 'Unable to load destinations.';
    } finally {
      loadingList = false;
    }
    // #experiences (from Activities): jump there once the page is drawn.
    if (page.url.hash) {
      await tick();
      document.getElementById(page.url.hash.slice(1))?.scrollIntoView({ block: 'start' });
    }
  };

  const openPark = async (id: string) => {
    if (dirty && !confirm('Leave this park without saving your changes?')) return;
    parkId = id;
    const url = new URL(page.url);
    url.searchParams.set('destination', id);
    replaceState(url, {});
    loadingPark = true;
    parkError = '';
    notice = '';
    saveError = '';
    try {
      apply((await api.parkFees.get(id)).data);
    } catch (e) {
      parkError = e instanceof Error ? e.message : 'Unable to load this park.';
    } finally {
      loadingPark = false;
    }
  };

  const apply = (d: Awaited<ReturnType<typeof api.parkFees.get>>['data']) => {
    parkName = d.destination.name;
    authority = d.authority ?? '';
    source = d.source_reference ?? '';
    rates = d.rates.map(({ fee_kind, traveller_category, currency, valid_from, valid_to, min_age, max_age, charging_unit, amount }) => ({
      fee_kind, traveller_category, currency, valid_from, valid_to, min_age, max_age, charging_unit, amount
    }));
    experiences = d.experiences.map((e) => ({
      ...e,
      rates: e.rates.map(({ amount, currency, basis, valid_from, valid_to }) => ({ amount, currency, basis, valid_from, valid_to }))
    }));
    const next: Record<string, ExperienceChoice> = {};
    for (const e of experiences) next[e.id] = choices[e.id] ?? { mode: 'optional', selected: false, units: 1 };
    choices = next;
    snapshot = fingerprint();
  };

  const addRate = () => {
    const year = new Date().getFullYear();
    rates.push({ fee_kind: kind, traveller_category: 'non_resident', currency: 'USD', valid_from: `${year}-01-01`, valid_to: `${year}-12-31`, min_age: 0, max_age: 120, charging_unit: DEFAULT_UNIT[kind], amount: '' });
  };
  const removeRate = (rate: ParkFeeRate) => {
    rates = rates.filter((r) => r !== rate);
  };
  /** A new version starts the day after the latest one ends, keeping its price basis. */
  const addExperienceRate = (e: Experience) => {
    const last = [...e.rates].sort((a, b) => (a.valid_to < b.valid_to ? -1 : 1)).at(-1);
    const year = new Date().getFullYear();
    let from = `${year}-01-01`;
    let to = `${year}-12-31`;
    if (last?.valid_to) {
      const next = new Date(`${last.valid_to}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      from = next.toISOString().slice(0, 10);
      to = `${from.slice(0, 4)}-12-31`;
    }
    e.rates.push({ amount: '', currency: last?.currency ?? 'USD', basis: last?.basis ?? 'per_participant', valid_from: from, valid_to: to });
  };

  const save = async () => {
    if (problems.length || saving) return;
    saving = true;
    notice = '';
    saveError = '';
    try {
      const body = {
        authority: authority.trim() || null,
        source_reference: source.trim() || null,
        rates: rates.map((r) => ({ ...r, min_age: Number(r.min_age), max_age: Number(r.max_age), amount: Number(r.amount) }))
      };
      await api.parkFees.save(parkId, body);
      const res = await api.parkFees.saveExperiences(
        parkId,
        experiences.flatMap((e) => e.rates.map((r) => ({ activity_id: e.id, ...r, amount: Number(r.amount) })))
      );
      apply(res.data);
      const count = rates.length;
      parks = parks.map((p) => (p.id === parkId ? { ...p, rate_count: count, authority: authority || null } : p));
      notice = 'Saved.';
    } catch (e) {
      saveError = e instanceof Error ? e.message : 'Unable to save.';
    } finally {
      saving = false;
    }
  };

  // Closing or reloading the tab: cancel() raises the browser's own prompt
  // (a confirm() there is blocked). Moving within the CMS: ask in words.
  beforeNavigate(({ type, cancel }) => {
    if (!dirty) return;
    if (type === 'leave') cancel();
    else if (!confirm('Leave this page without saving your changes?')) cancel();
  });

  onMount(loadList);

  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
  const labelText = 'text-xs font-medium text-ink/60';
  const card = 'rounded-xl border border-ink/10 bg-surface p-4 shadow-sm sm:p-5';
</script>

<svelte:head><title>Park fees · Admin</title></svelte:head>

<section class="grid gap-6">
  <header class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div class="max-w-3xl">
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Park fees & experiences</h1>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        What each park charges, by traveller category, age and date, and what the activities done there cost us. Enter the amounts from the authority's current tariff; these are internal costs and never show on the website.
      </p>
    </div>
    {#if parks.length}
      <label class="grid w-full gap-1 md:w-80">
        <span class={labelText}>Park or destination</span>
        <select class={field} value={parkId} onchange={(e) => openPark(e.currentTarget.value)} disabled={loadingPark || saving}>
          {#each parks as p (p.id)}
            <option value={p.id}>{p.name}{p.rate_count ? ` · ${p.rate_count} ${p.rate_count === 1 ? 'rate' : 'rates'}` : ''}</option>
          {/each}
        </select>
      </label>
    {/if}
  </header>

  {#if loadingList}
    <LoadingState message="Loading parks..." />
  {:else if listError}
    <ErrorState message={listError} />
  {:else if !parks.length}
    <p class={card}>Add destinations first, then enter their park fees here.</p>
  {:else if loadingPark}
    <LoadingState message="Loading park fees..." />
  {:else if parkError}
    <ErrorState message={parkError} />
  {:else}
    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="grid min-w-0 gap-6">
        <section class={card} aria-labelledby="park-details">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="park-details" class="text-base font-semibold text-ink">{parkName}</h2>
            <a href={`/admin/destinations?edit=${parkId}&q=${encodeURIComponent(parkName)}`} class="text-sm font-medium text-forest hover:underline">Edit destination</a>
          </div>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <label class="grid gap-1">
              <span class={labelText}>Authority</span>
              <input class={field} bind:value={authority} maxlength="120" placeholder="e.g. TANAPA" />
            </label>
            <label class="grid gap-1">
              <span class={labelText}>Rate source or reference</span>
              <input class={field} bind:value={source} maxlength="500" placeholder="Tariff document or page" />
            </label>
          </div>
        </section>

        <section class={card} aria-labelledby="fees">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 id="fees" class="text-base font-semibold text-ink">Park fees</h2>
            <div class="inline-flex rounded-lg border border-ink/10 bg-sand/40 p-0.5" role="tablist" aria-label="Fee type">
              {#each FEE_KINDS as k (k)}
                <button
                  type="button"
                  role="tab"
                  aria-selected={kind === k}
                  class="rounded-md px-3 py-1.5 text-sm font-medium transition {kind === k ? 'bg-surface text-ink shadow-sm' : 'text-ink/60 hover:text-ink'}"
                  onclick={() => (kind = k)}
                >
                  {FEE_KIND_LABEL[k]}<span class="ml-1.5 text-xs text-ink/45">{countOf(k)}</span>
                </button>
              {/each}
            </div>
          </div>
          <p class="mt-3 max-w-[70ch] text-sm text-ink/60">
            The final amount per traveller, tax included, charged per permit (entry) or per night inside the park (camping, concession). Dates and ages include both ends. Enter 0 for free entry. Two rates for the same traveller category may not cover the same day and age.
          </p>

          {#if kindRates.length}
            <div class="mt-4 hidden xl:grid-cols-[1.25fr_0.75fr_1.15fr_1.15fr_0.6fr_0.6fr_1.3fr_0.9fr_2.25rem] gap-2 px-1 xl:grid" aria-hidden="true">
              {#each ['Traveller category', 'Currency', 'Valid from', 'Valid through', 'Min age', 'Max age', 'Charged', 'Amount', ''] as h}
                <span class={labelText}>{h}</span>
              {/each}
            </div>
            <ol class="mt-2 grid gap-3 lg:gap-2">
              {#each kindRates as rate, i (rate)}
                <li class="grid grid-cols-2 gap-2 rounded-lg border border-ink/10 p-3 sm:grid-cols-4 xl:grid-cols-[1.25fr_0.75fr_1.15fr_1.15fr_0.6fr_0.6fr_1.3fr_0.9fr_2.25rem] xl:items-center xl:border-0 xl:p-1">
                  <label class="col-span-2 grid gap-1 sm:col-span-2 xl:col-span-1">
                    <span class="{labelText} xl:sr-only">Traveller category</span>
                    <select class={field} bind:value={rate.traveller_category} aria-label="Rate {i + 1} traveller category">
                      {#each TRAVELLER_CATEGORIES as c (c)}<option value={c}>{CATEGORY_LABEL[c]}</option>{/each}
                    </select>
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Currency</span>
                    <select class={field} bind:value={rate.currency} aria-label="Rate {i + 1} currency">
                      {#each CURRENCIES as c (c)}<option value={c}>{c}</option>{/each}
                    </select>
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Valid from</span>
                    <input class={field} type="date" bind:value={rate.valid_from} aria-label="Rate {i + 1} valid from" />
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Valid through</span>
                    <input class={field} type="date" bind:value={rate.valid_to} aria-label="Rate {i + 1} valid through" />
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Minimum age</span>
                    <input class={field} type="number" min="0" max="120" step="1" bind:value={rate.min_age} aria-label="Rate {i + 1} minimum age" />
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Maximum age</span>
                    <input class={field} type="number" min="0" max="120" step="1" bind:value={rate.max_age} aria-label="Rate {i + 1} maximum age" />
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Charged</span>
                    <select class={field} bind:value={rate.charging_unit} aria-label="Rate {i + 1} charging unit">
                      {#each CHARGING_UNITS as u (u)}<option value={u}>{UNIT_LABEL[u]}</option>{/each}
                    </select>
                  </label>
                  <label class="grid gap-1">
                    <span class="{labelText} xl:sr-only">Amount</span>
                    <input class={field} type="number" min="0" step="0.01" inputmode="decimal" bind:value={rate.amount} aria-label="Rate {i + 1} amount" />
                  </label>
                  <div class="col-span-2 flex justify-end sm:col-span-4 xl:col-span-1">
                    <button type="button" class="grid size-9 place-items-center rounded-md text-ink/50 hover:bg-destructive/10 hover:text-destructive" aria-label="Remove rate {i + 1}" onclick={() => removeRate(rate)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </li>
              {/each}
            </ol>
          {:else}
            <p class="mt-4 rounded-lg border border-dashed border-ink/15 px-4 py-6 text-center text-sm text-ink/55">No {FEE_KIND_LABEL[kind].toLowerCase()} rates for this park yet.</p>
          {/if}
          <div class="mt-4">
            <AdminButton variant="secondary" size="sm" on:click={addRate}><Plus size={15} /> Add {FEE_KIND_LABEL[kind].toLowerCase()} rate</AdminButton>
          </div>
        </section>

        <section class={card} aria-labelledby="experiences">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="experiences" class="text-base font-semibold text-ink">Experiences at this park</h2>
            <a href="/admin/activity-costs" class="text-sm font-medium text-forest hover:underline">All activity costs</a>
          </div>
          <p class="mt-2 max-w-[70ch] text-sm text-ink/60">Activities linked to this destination, with what each costs us. Add a new dated rate when a price changes rather than editing the old one, so quotes for earlier dates keep their price. An experience linked to several destinations shows the same rates on each.</p>
          {#if experiences.length}
            <ul class="mt-4 grid gap-3">
              {#each experiences as e (e.id)}
                <li class="rounded-lg border border-ink/10 p-3">
                  <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <p class="text-sm font-medium text-ink">{e.name}{#if e.status !== 'published'}<span class="ml-2 text-xs font-normal text-ink/50">Not published</span>{/if}</p>
                    {#if !e.rates.length}<span class="text-xs text-clay">No rate yet</span>{/if}
                  </div>
                  {#each e.rates as r, j (r)}
                    <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_0.7fr_1.2fr_1.15fr_1.15fr_2.25rem] sm:items-end">
                      <label class="grid gap-1">
                        <span class={labelText}>Amount</span>
                        <input class={field} type="number" min="0" step="0.01" inputmode="decimal" bind:value={r.amount} aria-label="{e.name} rate {j + 1} amount" />
                      </label>
                      <label class="grid gap-1">
                        <span class={labelText}>Currency</span>
                        <select class={field} bind:value={r.currency} aria-label="{e.name} rate {j + 1} currency">{#each CURRENCIES as c (c)}<option value={c}>{c}</option>{/each}</select>
                      </label>
                      <label class="col-span-2 grid gap-1 sm:col-span-1">
                        <span class={labelText}>Charged</span>
                        <select class={field} bind:value={r.basis} aria-label="{e.name} rate {j + 1} charging unit">{#each EXPERIENCE_BASES as b (b)}<option value={b}>{BASIS_LABEL[b]}</option>{/each}</select>
                      </label>
                      <label class="grid gap-1">
                        <span class={labelText}>Valid from</span>
                        <input class={field} type="date" bind:value={r.valid_from} aria-label="{e.name} rate {j + 1} valid from" />
                      </label>
                      <label class="grid gap-1">
                        <span class={labelText}>Valid through</span>
                        <input class={field} type="date" bind:value={r.valid_to} aria-label="{e.name} rate {j + 1} valid through" />
                      </label>
                      <div class="col-span-2 flex justify-end sm:col-span-1">
                        <button type="button" class="grid size-9 place-items-center rounded-md text-ink/50 hover:bg-destructive/10 hover:text-destructive" aria-label="Remove {e.name} rate {j + 1}" onclick={() => (e.rates = e.rates.filter((x) => x !== r))}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  {/each}
                  <button type="button" class="mt-2 text-sm font-medium text-forest hover:underline" onclick={() => addExperienceRate(e)}>Add rate</button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="mt-4 rounded-lg border border-dashed border-ink/15 px-4 py-6 text-center text-sm text-ink/55">No activities are linked to {parkName} yet. Link them from Activities.</p>
          {/if}
        </section>

        <div class="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-ink/10 bg-background/95 px-1 py-3 backdrop-blur">
          <AdminButton on:click={save} disabled={saving || !dirty || problems.length > 0}>{saving ? 'Saving…' : 'Save park fees'}</AdminButton>
          <span class="text-sm" role="status">
            {#if saveError}<span class="text-destructive">{saveError}</span>
            {:else if problems.length}<span class="text-clay">{problems[0]}{problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}</span>
            {:else if dirty}<span class="text-ink/60">Unsaved changes</span>
            {:else if notice}<span class="text-forest">{notice}</span>{/if}
          </span>
        </div>
      </div>

      <aside class="grid gap-6 xl:sticky xl:top-4">
        <section class={card} aria-labelledby="test-fee">
          <h2 id="test-fee" class="text-base font-semibold text-ink">Try the {FEE_KIND_LABEL[kind].toLowerCase()} fee</h2>
          <p class="mt-1 text-sm text-ink/60">One {kind === 'entry' ? 'permit' : 'night'} per traveller, with the rates on this page, saved or not.</p>
          <label class="mt-4 grid gap-1">
            <span class={labelText}>{kind === 'entry' ? 'Entry date' : 'Night of'}</span>
            <input class={field} type="date" bind:value={date} />
          </label>
          <ul class="mt-3 grid gap-2">
            {#each travellers as t, i (t)}
              <li class="grid grid-cols-[1fr_4rem_4rem_2rem] items-end gap-2">
                <label class="grid gap-1">
                  {#if i === 0}<span class={labelText}>Category</span>{/if}
                  <select class={field} bind:value={t.category} aria-label="Travellers {i + 1} category">
                    {#each TRAVELLER_CATEGORIES as c (c)}<option value={c}>{CATEGORY_LABEL[c]}</option>{/each}
                  </select>
                </label>
                <label class="grid gap-1">
                  {#if i === 0}<span class={labelText}>Age</span>{/if}
                  <input class={field} type="number" min="0" max="120" bind:value={t.age} aria-label="Travellers {i + 1} age" />
                </label>
                <label class="grid gap-1">
                  {#if i === 0}<span class={labelText}>How many</span>{/if}
                  <input class={field} type="number" min="1" max="1000" bind:value={t.count} aria-label="Travellers {i + 1} quantity" />
                </label>
                <button type="button" class="grid size-9 place-items-center rounded-md text-ink/50 hover:text-destructive" aria-label="Remove travellers {i + 1}" onclick={() => (travellers = travellers.filter((x) => x !== t))}>
                  <Trash2 size={15} />
                </button>
              </li>
            {/each}
          </ul>
          <button type="button" class="mt-2 text-sm font-medium text-forest hover:underline" onclick={() => travellers.push({ category: 'non_resident', age: '', count: 1 })}>Add travellers</button>
          <div class="mt-4 rounded-lg bg-sand/50 p-3 text-sm" aria-live="polite">
            {#if feeResult.ok}
              <p class="font-semibold text-ink">{feeResult.totals.map((x) => formatMoney(x.currency, x.cents)).join(' + ')}</p>
              <ul class="mt-1 grid gap-0.5 text-ink/65">{#each feeResult.lines as line}<li>{line}</li>{/each}</ul>
            {:else}
              <p class="text-ink/65">{feeResult.message}</p>
            {/if}
          </div>
        </section>

        {#if experiences.length}
          <section class={card} aria-labelledby="test-experiences">
            <h2 id="test-experiences" class="text-base font-semibold text-ink">Try a day's experiences</h2>
            <label class="mt-4 grid gap-1">
              <span class={labelText}>Participants</span>
              <input class={field} type="number" min="1" max="1000" bind:value={participants} />
            </label>
            <ul class="mt-3 grid gap-3">
              {#each experiences as e (e.id)}
                {@const c = choices[e.id]}
                {@const found = rateOn(e.rates, date)}
                {@const current = 'rate' in found ? found.rate : null}
                {#if c}
                  <li class="grid gap-2 rounded-lg border border-ink/10 p-3">
                    <p class="text-sm font-medium text-ink">{e.name}</p>
                    <div class="grid grid-cols-[1fr_auto] items-end gap-2">
                      <label class="grid gap-1">
                        <span class={labelText}>In the tour</span>
                        <select class={field} bind:value={c.mode}>
                          <option value="included">Included</option>
                          <option value="optional">Optional</option>
                          <option value="not_offered">Not offered</option>
                        </select>
                      </label>
                      {#if current && (current.basis === 'per_vehicle' || current.basis === 'per_boat')}
                        <label class="grid w-20 gap-1">
                          <span class={labelText}>{current.basis === 'per_boat' ? 'Boats' : 'Vehicles'}</span>
                          <input class={field} type="number" min="1" max="1000" bind:value={c.units} />
                        </label>
                      {/if}
                    </div>
                    {#if c.mode === 'optional'}
                      <label class="flex items-center gap-2 text-sm text-ink/70"><input type="checkbox" bind:checked={c.selected} /> Traveller takes it</label>
                    {/if}
                  </li>
                {/if}
              {/each}
            </ul>
            <div class="mt-4 rounded-lg bg-sand/50 p-3 text-sm" aria-live="polite">
              <p class="font-semibold text-ink">
                Included {experienceResult.included.map((x) => formatMoney(x.currency, x.cents)).join(' + ') || '0.00'}
                · Extras {experienceResult.extras.map((x) => formatMoney(x.currency, x.cents)).join(' + ') || '0.00'}
              </p>
              <ul class="mt-1 grid gap-0.5 text-ink/65">{#each experienceResult.lines as line}<li>{line.name} · {line.text}</li>{/each}</ul>
              {#if experienceResult.missing.length}<p class="mt-1 text-clay">Needs a rate: {experienceResult.missing.join(', ')}</p>{/if}
            </div>
          </section>
        {/if}
      </aside>
    </div>
  {/if}
</section>
