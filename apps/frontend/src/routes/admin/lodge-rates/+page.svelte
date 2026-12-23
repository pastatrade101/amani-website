<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { beforeNavigate, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { ExternalLink, Plus, RefreshCw, Trash2 } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';
  import {
    MEAL_LABEL,
    MEAL_PLANS,
    OCCUPANCIES,
    OCCUPANCY_LABEL,
    RATE_CURRENCIES,
    cellKey,
    formatMoney,
    fromDetail,
    nextDay,
    seasonGaps,
    sheetProblems,
    stayQuote,
    toBody,
    type ChildRate,
    type FeeZone,
    type LodgeRateSummary,
    type LodgeRatesDetail,
    type MealPlan,
    type RateSheet,
    type StayRoom
  } from '$lib/lodge-rates';

  /*
   * CMS → Hotel Rates. One lodge or camp at a time: its dated seasons, named
   * room types, total nightly room prices by adults in the room and meal plan,
   * and fixed child charges. The side panel prices a stay night by night with
   * the rates on the page before anyone quotes with them. Internal costs only.
   */

  const emptySheet = (): RateSheet => ({
    currency: 'USD',
    source_reference: '',
    notes: '',
    fee_zone: '',
    fee_destination_id: '',
    fee_service_rate_id: '',
    fees_included: false,
    room_types: [],
    seasons: [],
    prices: {},
    child_rates: []
  });

  // Where the lodge stands: the nightly fee each guest pays on top of the room.
  const ZONES: Array<{ id: FeeZone; label: string; hint: string }> = [
    { id: 'national_park', label: 'Inside a national park or reserve', hint: "Each guest pays the park's concession fee every night (TANAPA, KWS, UWA)." },
    { id: 'conservation_area', label: 'Inside a conservation area', hint: "Ngorongoro: each guest pays the conservation area's fee every night." },
    { id: 'wma', label: 'In a Wildlife Management Area (WMA)', hint: 'Each guest pays the WMA bed-night fee every night, usually far below a park concession fee.' },
    { id: 'outside', label: 'Outside protected areas', hint: 'No nightly fee. Park entry is paid on the days the group goes in.' }
  ];
  let feeReady = $state(true);
  let feeHint = $state<NonNullable<LodgeRatesDetail['fee_hint']> | null>(null);
  let feeOptions = $state<NonNullable<LodgeRatesDetail['fee_options']>>({ parks: [], area_fees: [] });
  let refreshingFees = $state(false);
  const refreshFeeOptions = async () => {
    refreshingFees = true;
    try {
      const d = (await api.lodgeRates.get(lodgeId)).data;
      feeOptions = d.fee_options ?? feeOptions;
    } finally {
      refreshingFees = false;
    }
  };
  const useHint = () => {
    if (!feeHint?.zone) return;
    sheet.fee_zone = feeHint.zone;
    if ((feeHint.zone === 'national_park' || feeHint.zone === 'conservation_area') && feeHint.destination_id) sheet.fee_destination_id = feeHint.destination_id;
  };

  let lodges = $state<LodgeRateSummary[]>([]);
  let lodgeId = $state('');
  let search = $state('');
  let loadingList = $state(true);
  let loadingLodge = $state(false);
  let listError = $state('');
  let lodgeError = $state('');
  let saving = $state(false);
  let notice = $state('');
  let saveError = $state('');

  let lodgeName = $state('');
  let lodgeSlug = $state('');
  let updatedAt = $state<string | null>(null);
  let lodgeRooms = $state<string[]>([]);
  let sheet = $state<RateSheet>(emptySheet());
  let roomKey = $state('');
  let seasonKey = $state('');
  let snapshot = $state('');
  let counter = 0;

  // The test panel: never saved.
  const today = new Date().toISOString().slice(0, 10);
  let checkIn = $state(today);
  let checkOut = $state(nextDay(nextDay(today)));
  let meal = $state<MealPlan>('FB');
  // One age per child, chosen from a list; '' until picked.
  type TryRoom = Omit<StayRoom, 'children'> & { ages: string[] };
  let stayRooms = $state<TryRoom[]>([{ room: '', adults: 2, ages: [] }]);
  const CHILD_COUNTS = [0, 1, 2, 3, 4];
  const CHILD_AGES = Array.from({ length: 18 }, (_, n) => n);
  const setChildCount = (r: TryRoom, n: number) => {
    r.ages = Array.from({ length: n }, (_, k) => r.ages[k] ?? '');
  };

  const fingerprint = () => {
    const body = toBody(sheet);
    const sortKey = (r: (typeof body.rates)[number]) => `${r.season}|${r.room}|${r.occupancy}|${r.meal_plan}`;
    return JSON.stringify({ ...body, rates: [...body.rates].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1)) });
  };
  const dirty = $derived(Boolean(lodgeId) && snapshot !== '' && fingerprint() !== snapshot);
  const problems = $derived(sheetProblems(sheet));
  const gaps = $derived(seasonGaps(sheet.seasons));
  const dated = $derived(sheet.seasons.filter((s) => s.valid_from && s.valid_to).sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1)));
  const lastNight = $derived(dated.reduce((m, s) => (s.valid_to > m ? s.valid_to : m), ''));
  const roomName = $derived(sheet.room_types.find((r) => r.key === roomKey)?.name.trim() || 'this room type');
  const seasonName = $derived(sheet.seasons.find((s) => s.key === seasonKey)?.name.trim() || 'this season');
  const children = $derived(sheet.child_rates.filter((c) => c.season === seasonKey && c.room === roomKey));
  const suggestions = $derived(lodgeRooms.filter((n) => !sheet.room_types.some((r) => r.name.trim().toLowerCase() === n.trim().toLowerCase())));
  const shown = $derived(
    search.trim()
      ? lodges.filter((l) => l.id === lodgeId || `${l.name} ${l.destination ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))
      : lodges
  );
  const quote = $derived.by(() => {
    const missing = stayRooms.findIndex((r) => r.ages.includes(''));
    if (missing >= 0) return { ok: false as const, message: `Room ${missing + 1}: choose each child's age.` };
    const rooms = stayRooms.map(({ ages, ...r }) => ({ ...r, children: ages.join(', ') }));
    return stayQuote(sheet, { check_in: checkIn, check_out: checkOut, meal_plan: meal, rooms });
  });

  const day = (iso: string) =>
    iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const blank = (v: unknown) => v === '' || v === null || v === undefined;
  const perAdult = (v: unknown, occupancy: number) => {
    if (occupancy < 2 || blank(v) || !Number.isFinite(Number(v)) || Number(v) < 0) return '';
    return `${formatMoney(sheet.currency, Math.round((Number(v) * 100) / occupancy))} per adult`;
  };
  const optionLabel = (l: LodgeRateSummary) => {
    const bits = [l.name];
    if (l.destination) bits.push(l.destination);
    if (l.season_count) bits.push(`${l.season_count} ${l.season_count === 1 ? 'season' : 'seasons'}${l.rates_until ? ` to ${day(l.rates_until)}` : ''}`);
    return bits.join(' · ');
  };

  const loadList = async () => {
    loadingList = true;
    listError = '';
    try {
      lodges = (await api.lodgeRates.list()).data;
      // ?lodge=<id> (from Lodges & Camps) opens that lodge.
      const asked = page.url.searchParams.get('lodge');
      const withRates = lodges.find((l) => l.season_count > 0);
      const first = lodges.find((l) => l.id === asked) ?? withRates ?? lodges[0];
      if (!lodgeId && first) await openLodge(first.id);
    } catch (e) {
      listError = e instanceof Error ? e.message : 'Unable to load lodges.';
    } finally {
      loadingList = false;
    }
  };

  const openLodge = async (id: string) => {
    if (dirty && !confirm('Leave this lodge without saving your changes?')) return;
    lodgeId = id;
    const url = new URL(page.url);
    url.searchParams.set('lodge', id);
    replaceState(url, {});
    loadingLodge = true;
    lodgeError = '';
    notice = '';
    saveError = '';
    try {
      apply((await api.lodgeRates.get(id)).data);
    } catch (e) {
      lodgeError = e instanceof Error ? e.message : 'Unable to load this lodge.';
    } finally {
      loadingLodge = false;
    }
  };

  /** Load a rate sheet; keep the selected room type and season by position across a save. */
  const apply = (d: LodgeRatesDetail) => {
    const roomAt = sheet.room_types.findIndex((r) => r.key === roomKey);
    const seasonAt = sheet.seasons.findIndex((s) => s.key === seasonKey);
    const sameLodge = d.lodge.id === lodgeId && lodgeName === d.lodge.name;
    lodgeName = d.lodge.name;
    lodgeSlug = d.lodge.slug;
    updatedAt = d.updated_at;
    lodgeRooms = d.lodge_rooms;
    sheet = fromDetail(d);
    feeReady = d.fee_ready !== false;
    feeHint = d.fee_hint ?? null;
    feeOptions = d.fee_options ?? { parks: [], area_fees: [] };
    roomKey = sheet.room_types[sameLodge && roomAt >= 0 ? Math.min(roomAt, sheet.room_types.length - 1) : 0]?.key ?? '';
    seasonKey = sheet.seasons[sameLodge && seasonAt >= 0 ? Math.min(seasonAt, sheet.seasons.length - 1) : 0]?.key ?? '';
    const keys = new Set(sheet.room_types.map((r) => r.key));
    stayRooms = stayRooms.map((r) => ({ ...r, room: keys.has(r.room) ? r.room : (sheet.room_types[0]?.key ?? '') }));
    if (!sameLodge && sheet.seasons.length) {
      const current = sheet.seasons.find((s) => s.valid_from <= today && today <= s.valid_to) ?? dated[0];
      if (current && !(current.valid_from <= checkIn && checkIn <= current.valid_to)) {
        checkIn = current.valid_from;
        checkOut = nextDay(nextDay(current.valid_from));
      }
    }
    snapshot = fingerprint();
  };

  const newKey = () => `new-${(counter += 1)}`;

  /** Put the cursor in the row just added. */
  const focusLast = async (first: string, last: string) => {
    await tick();
    const fields = document.querySelectorAll<HTMLInputElement>(`input[aria-label^="${first}"][aria-label$="${last}"]`);
    fields[fields.length - 1]?.focus();
  };

  const addRoomType = (name = '') => {
    const key = newKey();
    sheet.room_types.push({ key, name });
    roomKey = key;
    if (!stayRooms.some((r) => r.room)) stayRooms = stayRooms.map((r) => ({ ...r, room: key }));
    if (!name) void focusLast('Room type', ' name');
  };
  const hasPrices = (field: 'room' | 'season', key: string) =>
    Object.entries(sheet.prices).some(([k, v]) => !blank(v) && k.split('|')[field === 'season' ? 0 : 1] === key) ||
    sheet.child_rates.some((c) => c[field] === key);
  const dropPrices = (field: 'room' | 'season', key: string) => {
    const prices: RateSheet['prices'] = {};
    for (const [k, v] of Object.entries(sheet.prices)) if (k.split('|')[field === 'season' ? 0 : 1] !== key) prices[k] = v;
    sheet.prices = prices;
    sheet.child_rates = sheet.child_rates.filter((c) => c[field] !== key);
  };
  const removeRoomType = (key: string) => {
    const name = sheet.room_types.find((r) => r.key === key)?.name.trim() || 'this room type';
    if (hasPrices('room', key) && !confirm(`Remove ${name} and all its prices?`)) return;
    dropPrices('room', key);
    sheet.room_types = sheet.room_types.filter((r) => r.key !== key);
    if (roomKey === key) roomKey = sheet.room_types[0]?.key ?? '';
    stayRooms = stayRooms.map((r) => (r.room === key ? { ...r, room: sheet.room_types[0]?.key ?? '' } : r));
  };

  /** A new season starts the night after the latest one ends; staff enter its last night. */
  const addSeason = () => {
    const key = newKey();
    sheet.seasons.push({ key, name: '', valid_from: lastNight ? nextDay(lastNight) : '', valid_to: '' });
    seasonKey = key;
    void focusLast('Season', ' name');
  };
  const removeSeason = (key: string) => {
    const name = sheet.seasons.find((s) => s.key === key)?.name.trim() || 'this season';
    if (hasPrices('season', key) && !confirm(`Remove ${name} and all its prices?`)) return;
    dropPrices('season', key);
    sheet.seasons = sheet.seasons.filter((s) => s.key !== key);
    if (seasonKey === key) seasonKey = sheet.seasons[0]?.key ?? '';
  };

  const priceOf = (occupancy: number, m: MealPlan) => sheet.prices[cellKey(seasonKey, roomKey, occupancy, m)] ?? '';
  const setPrice = (occupancy: number, m: MealPlan, value: string) => {
    sheet.prices[cellKey(seasonKey, roomKey, occupancy, m)] = value;
  };

  /** Copy this room type's prices and child rates from another season into the one shown. */
  const copyFrom = (from: string) => {
    if (!from || from === seasonKey) return;
    const source = sheet.seasons.find((s) => s.key === from)?.name.trim() || 'that season';
    const filled = OCCUPANCIES.some((o) => MEAL_PLANS.some((m) => !blank(priceOf(o, m)))) || children.length > 0;
    if (filled && !confirm(`Replace the ${roomName} prices in ${seasonName} with those from ${source}?`)) return;
    for (const o of OCCUPANCIES) for (const m of MEAL_PLANS) setPrice(o, m, String(sheet.prices[cellKey(from, roomKey, o, m)] ?? ''));
    sheet.child_rates = [
      ...sheet.child_rates.filter((c) => !(c.season === seasonKey && c.room === roomKey)),
      ...sheet.child_rates.filter((c) => c.season === from && c.room === roomKey).map((c) => ({ ...c, season: seasonKey }))
    ];
  };

  const addChildRate = () => {
    const rate: ChildRate = { season: seasonKey, room: roomKey, min_age: '', max_age: '', adults_sharing: 2, meal_plan: meal, amount: '' };
    sheet.child_rates.push(rate);
    void focusLast('Child rate', ' age from');
  };

  const save = async () => {
    if (problems.length || saving) return;
    saving = true;
    notice = '';
    saveError = '';
    try {
      const body = toBody(sheet);
      if (!feeReady) delete (body as Partial<typeof body>).fee_zone;
      const res = await api.lodgeRates.save(lodgeId, body);
      apply(res.data);
      lodges = lodges.map((l) =>
        l.id === lodgeId
          ? { ...l, season_count: sheet.seasons.length, room_type_count: sheet.room_types.length, rates_until: lastNight || null, updated_at: res.data.updated_at }
          : l
      );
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
  const linkButton = 'inline-flex items-center gap-1.5 text-sm font-medium text-forest hover:underline disabled:text-ink/35 disabled:no-underline';
  const removeButton = 'grid size-9 shrink-0 place-items-center rounded-md text-ink/50 hover:bg-destructive/10 hover:text-destructive';
</script>

<svelte:head><title>Hotel rates · Admin</title></svelte:head>

<section class="grid gap-6">
  <header class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
    <div class="max-w-3xl">
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Hotel & camp rates</h1>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        What each property charges us, by season, room type, adults in the room and meal plan, with fixed child charges. Enter the total room price per night from the lodge's contract. These are internal costs and never show on the website.
      </p>
    </div>
    {#if lodges.length}
      <div class="grid w-full gap-2 sm:grid-cols-2 lg:w-[34rem]">
        <label class="grid gap-1">
          <span class={labelText}>Find a lodge</span>
          <input class={field} type="search" bind:value={search} placeholder="Name or destination" />
        </label>
        <label class="grid gap-1">
          <span class={labelText}>Lodge or camp</span>
          <select class={field} value={lodgeId} onchange={(e) => openLodge(e.currentTarget.value)} disabled={loadingLodge || saving}>
            {#each shown as l (l.id)}<option value={l.id}>{optionLabel(l)}</option>{/each}
          </select>
        </label>
      </div>
    {/if}
  </header>

  {#if loadingList}
    <LoadingState message="Loading lodges..." />
  {:else if listError}
    <ErrorState message={listError} />
  {:else if !lodges.length}
    <p class={card}>Add lodges and camps first, then enter their rates here.</p>
  {:else if loadingLodge}
    <LoadingState message="Loading rates..." />
  {:else if lodgeError}
    <ErrorState message={lodgeError} />
  {:else}
    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
      <div class="grid min-w-0 gap-6">
        <section class={card} aria-labelledby="sheet">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="sheet" class="text-base font-semibold text-ink">
              {lodgeName}
              <a href={`/admin/lodges?edit=${lodgeSlug}`} class="ml-2 text-sm font-medium text-forest hover:underline">Edit lodge page</a>
            </h2>
            <p class="text-xs text-ink/55">
              {#if lastNight && lastNight < today}<span class="text-clay">Rates ended {day(lastNight)}. </span>
              {:else if lastNight}Rates to {day(lastNight)}. {/if}
              {#if updatedAt}Last saved {new Date(updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.{/if}
            </p>
          </div>
          <div class="mt-4 grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <label class="grid gap-1">
              <span class={labelText}>Currency</span>
              <select class={field} bind:value={sheet.currency}>{#each RATE_CURRENCIES as c (c)}<option value={c}>{c}</option>{/each}</select>
            </label>
            <label class="grid gap-1">
              <span class={labelText}>Contract or rate sheet</span>
              <input class={field} bind:value={sheet.source_reference} maxlength="500" placeholder="e.g. 2027 STO contract, net rates" />
            </label>
            <label class="grid gap-1 sm:col-span-2">
              <span class={labelText}>Notes for the team</span>
              <textarea class="{field} h-auto min-h-16 py-2" rows="2" bind:value={sheet.notes} maxlength="2000" placeholder="Park fees included or not, minimum stays, payment terms"></textarea>
            </label>
          </div>
        </section>

        <section class={card} aria-labelledby="fee-zone">
          <h2 id="fee-zone" class="text-base font-semibold text-ink">Where the lodge stands</h2>
          <p class="mt-1 max-w-3xl text-sm leading-6 text-ink/60">The quotation builder adds the nightly fee for this location to every night here, per guest. Lodges inside a park pay its concession fee; lodges in a WMA pay the lower WMA fee.</p>
          {#if !feeReady}
            <p class="mt-3 rounded-md bg-[#FFF6D6] px-3 py-2 text-sm text-[#5c4300]">This needs the database update database/migrations/2026-12-23-lodge-fee-zone.sql before it can be saved.</p>
          {:else}
            {#if !sheet.fee_zone && feeHint?.zone}
              <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-[#FFFAE8] px-3 py-2 text-sm text-ink/80">
                <span>The lodge page says “{feeHint.park_area}”, which looks {ZONES.find((z) => z.id === feeHint?.zone)?.label.toLowerCase()}.</span>
                <button type="button" class="font-medium text-forest hover:underline" onclick={useHint}>Use this</button>
              </div>
            {:else if !sheet.fee_zone}
              <p class="mt-3 rounded-md bg-[#FFFAE8] px-3 py-2 text-sm text-ink/80">Not set yet. Until it is, quotes add no park or WMA fee for nights here and say so.</p>
            {/if}
            <fieldset class="mt-3 grid gap-2 sm:grid-cols-2">
              <legend class="sr-only">Location</legend>
              {#each ZONES as z (z.id)}
                <label class={`flex cursor-pointer gap-2.5 rounded-lg border p-3 text-sm ${sheet.fee_zone === z.id ? 'border-forest bg-forest/[.04]' : 'border-ink/10 hover:border-ink/25'}`}>
                  <input class="mt-0.5" type="radio" name="fee-zone" value={z.id} bind:group={sheet.fee_zone} />
                  <span><span class="font-medium text-ink">{z.label}</span><span class="mt-0.5 block text-xs leading-5 text-ink/55">{z.hint}</span></span>
                </label>
              {/each}
            </fieldset>

            {#if sheet.fee_zone === 'national_park' || sheet.fee_zone === 'conservation_area'}
              <div class="mt-3 grid gap-1 sm:max-w-md">
                <label class={labelText} for="fee-park">Whose fee applies</label>
                <select id="fee-park" class={field} bind:value={sheet.fee_destination_id}>
                  <option value="">Choose the park or area…</option>
                  {#each feeOptions.parks as p (p.id)}<option value={p.id}>{p.name}{p.authority ? ` (${p.authority})` : ''}</option>{/each}
                </select>
                <p class="flex flex-wrap items-center gap-x-3 text-xs text-ink/55">
                  {#if !feeOptions.parks.length}<span>No park has fees yet.</span>{/if}
                  <a class="inline-flex items-center gap-1 font-medium text-forest hover:underline" href={sheet.fee_destination_id ? `/admin/park-fees?destination=${sheet.fee_destination_id}` : '/admin/park-fees'} target="_blank" rel="noopener">{feeOptions.parks.length ? 'Check its concession fee in Park Fees' : 'Add them in Park Fees'} <ExternalLink size={11} /></a>
                  <button type="button" class="inline-flex items-center gap-1 font-medium text-forest hover:underline disabled:opacity-50" onclick={refreshFeeOptions} disabled={refreshingFees}><RefreshCw size={11} /> Refresh list</button>
                </p>
              </div>
            {:else if sheet.fee_zone === 'wma'}
              <div class="mt-3 grid gap-1 sm:max-w-md">
                <label class={labelText} for="fee-wma">WMA fee</label>
                <select id="fee-wma" class={field} bind:value={sheet.fee_service_rate_id}>
                  <option value="">Choose the WMA fee…</option>
                  {#each feeOptions.area_fees as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
                </select>
                <p class="flex flex-wrap items-center gap-x-3 text-xs text-ink/55">
                  {#if !feeOptions.area_fees.length}<span>No WMA fee yet. Add it once in Rates as an Area fee, per person per night, with the child and resident prices.</span>{/if}
                  <a class="inline-flex items-center gap-1 font-medium text-forest hover:underline" href={sheet.fee_service_rate_id ? `/admin/rates?edit=${sheet.fee_service_rate_id}` : '/admin/rates?add=area_fee'} target="_blank" rel="noopener">{sheet.fee_service_rate_id ? 'Check it in Rates' : 'Add a WMA fee in Rates'} <ExternalLink size={11} /></a>
                  <button type="button" class="inline-flex items-center gap-1 font-medium text-forest hover:underline disabled:opacity-50" onclick={refreshFeeOptions} disabled={refreshingFees}><RefreshCw size={11} /> Refresh list</button>
                </p>
              </div>
            {/if}
            {#if sheet.fee_zone && sheet.fee_zone !== 'outside'}
              <label class="mt-3 flex items-start gap-2 text-sm text-ink"><input class="mt-1" type="checkbox" bind:checked={sheet.fees_included} /> <span>These room prices already include this fee<span class="block text-xs text-ink/55">Some contracts quote inclusive of concession fees. Tick it so quotes do not charge the fee twice.</span></span></label>
            {/if}
          {/if}
        </section>

        <div class="grid gap-6 lg:grid-cols-2">
          <section class={card} aria-labelledby="room-types">
            <h2 id="room-types" class="text-base font-semibold text-ink">Room types</h2>
            <p class="mt-1 text-sm text-ink/60">The rooms or tents the property sells, by the names on its contract.</p>
            {#if sheet.room_types.length}
              <ul class="mt-4 grid gap-2">
                {#each sheet.room_types as r, i (r.key)}
                  <li class="flex items-center gap-2">
                    <input class={field} bind:value={r.name} maxlength="120" placeholder="e.g. Luxury Tent" aria-label="Room type {i + 1} name" />
                    <button type="button" class={removeButton} aria-label="Remove {r.name || `room type ${i + 1}`}" onclick={() => removeRoomType(r.key)}><Trash2 size={16} /></button>
                  </li>
                {/each}
              </ul>
            {/if}
            <button type="button" class="{linkButton} mt-3" onclick={() => addRoomType()}><Plus size={15} /> Add room type</button>
            {#if suggestions.length}
              <p class="mt-3 text-sm text-ink/60">
                From the lodge page:
                {#each suggestions as name, i (name)}{#if i > 0}, {/if}<button type="button" class="font-medium text-forest hover:underline" onclick={() => addRoomType(name)}>{name}</button>{/each}
              </p>
            {/if}
          </section>

          <section class={card} aria-labelledby="seasons">
            <h2 id="seasons" class="text-base font-semibold text-ink">Seasons</h2>
            <p class="mt-1 text-sm text-ink/60">First and last night of each season, both included. Seasons may not overlap.</p>
            {#if sheet.seasons.length}
              <ul class="@container mt-4 grid gap-3">
                {#each sheet.seasons as s, i (s.key)}
                  <li class="grid grid-cols-2 items-end gap-2 border-b border-ink/10 pb-3 last:border-0 last:pb-0 @lg:grid-cols-[minmax(0,1fr)_8.5rem_8.5rem_2.25rem] @lg:border-0 @lg:pb-0">
                    <div class="col-span-2 flex items-end gap-2 @lg:contents">
                      <label class="grid min-w-0 flex-1 gap-1">
                        <span class="{labelText} {i > 0 ? '@lg:sr-only' : ''}">Season name</span>
                        <input class={field} bind:value={s.name} maxlength="120" placeholder="e.g. High" aria-label="Season {i + 1} name" />
                      </label>
                      <div class="flex justify-end @lg:order-last">
                        <button type="button" class={removeButton} aria-label="Remove {s.name || `season ${i + 1}`}" onclick={() => removeSeason(s.key)}><Trash2 size={16} /></button>
                      </div>
                    </div>
                    <label class="grid min-w-0 gap-1">
                      <span class="{labelText} {i > 0 ? '@lg:sr-only' : ''}">First night</span>
                      <input class={field} type="date" bind:value={s.valid_from} aria-label="Season {i + 1} first night" />
                    </label>
                    <label class="grid min-w-0 gap-1">
                      <span class="{labelText} {i > 0 ? '@lg:sr-only' : ''}">Last night</span>
                      <input class={field} type="date" bind:value={s.valid_to} aria-label="Season {i + 1} last night" />
                    </label>
                  </li>
                {/each}
              </ul>
            {/if}
            <button type="button" class="{linkButton} mt-3" onclick={addSeason}><Plus size={15} /> Add season</button>
            {#if gaps.length}
              <p class="mt-3 text-sm text-clay">No season covers {gaps.map((g) => (g.from === g.to ? day(g.from) : `${day(g.from)} – ${day(g.to)}`)).join(', ')}.</p>
            {/if}
          </section>
        </div>

        <section class={card} aria-labelledby="prices">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="prices" class="text-base font-semibold text-ink">Room prices per night</h2>
              <p class="mt-1 max-w-[62ch] text-sm text-ink/60">
                The total for the room, not per person: a double at {sheet.currency} 150 per adult sharing is {sheet.currency} 300. Enter 0 if free; leave blank where the room is not sold that way.
              </p>
            </div>
            {#if sheet.room_types.length && sheet.seasons.length}
              <div class="flex flex-wrap gap-2">
                <label class="grid w-44 gap-1">
                  <span class={labelText}>Season</span>
                  <select class={field} bind:value={seasonKey}>
                    {#each sheet.seasons as s, i (s.key)}<option value={s.key}>{s.name.trim() || `Season ${i + 1}`}{s.valid_from ? ` · ${day(s.valid_from)}` : ''}</option>{/each}
                  </select>
                </label>
                {#if sheet.seasons.length > 1}
                  <label class="grid w-44 gap-1">
                    <span class={labelText}>Copy from</span>
                    <select class={field} value="" onchange={(e) => { copyFrom(e.currentTarget.value); e.currentTarget.value = ''; }}>
                      <option value="">Another season…</option>
                      {#each sheet.seasons.filter((s) => s.key !== seasonKey) as s, i (s.key)}<option value={s.key}>{s.name.trim() || `Season ${i + 1}`}</option>{/each}
                    </select>
                  </label>
                {/if}
              </div>
            {/if}
          </div>

          {#if !sheet.room_types.length || !sheet.seasons.length}
            <p class="mt-4 rounded-lg border border-dashed border-ink/15 px-4 py-6 text-center text-sm text-ink/55">
              Add {!sheet.room_types.length ? 'a room type' : ''}{!sheet.room_types.length && !sheet.seasons.length ? ' and ' : ''}{!sheet.seasons.length ? 'a season' : ''} to enter prices.
            </p>
          {:else}
            <div class="mt-4 flex flex-wrap gap-1 rounded-lg border border-ink/10 bg-sand/40 p-0.5" role="tablist" aria-label="Room type">
              {#each sheet.room_types as r, i (r.key)}
                <button
                  type="button"
                  role="tab"
                  aria-selected={roomKey === r.key}
                  class="rounded-md px-3 py-1.5 text-sm font-medium transition {roomKey === r.key ? 'bg-surface text-ink shadow-sm' : 'text-ink/60 hover:text-ink'}"
                  onclick={() => (roomKey = r.key)}
                >
                  {r.name.trim() || `Room type ${i + 1}`}
                </button>
              {/each}
            </div>

            <div class="mt-4 overflow-x-auto">
              <table class="w-full min-w-[34rem] border-collapse text-left text-sm">
                <caption class="sr-only">{roomName} prices in {seasonName}, per room per night in {sheet.currency}</caption>
                <thead>
                  <tr class="border-b border-ink/10">
                    <th scope="col" class="w-40 py-2 pr-3 {labelText}">Adults in the room</th>
                    {#each MEAL_PLANS as m (m)}<th scope="col" class="px-1.5 py-2 {labelText}">{MEAL_LABEL[m]} ({m})</th>{/each}
                  </tr>
                </thead>
                <tbody>
                  {#each OCCUPANCIES as o (o)}
                    <tr class="border-b border-ink/5 align-top">
                      <th scope="row" class="py-2.5 pr-3 font-medium text-ink">{OCCUPANCY_LABEL[o]}<span class="ml-1 font-normal text-ink/45">{o}</span></th>
                      {#each MEAL_PLANS as m (m)}
                        <td class="px-1.5 py-1.5">
                          <input
                            class={field}
                            type="number"
                            min="0"
                            step="0.01"
                            inputmode="decimal"
                            value={priceOf(o, m)}
                            oninput={(e) => setPrice(o, m, e.currentTarget.value)}
                            aria-label="{roomName}, {OCCUPANCY_LABEL[o]}, {MEAL_LABEL[m]}, {seasonName}"
                          />
                          <span class="mt-0.5 block min-h-4 text-xs text-ink/45">{perAdult(priceOf(o, m), o)}</span>
                        </td>
                      {/each}
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </section>

        {#if sheet.room_types.length && sheet.seasons.length}
          <section class={card} aria-labelledby="child-rates">
            <h2 id="child-rates" class="text-base font-semibold text-ink">Child rates · {roomName}, {seasonName}</h2>
            <p class="mt-1 max-w-[70ch] text-sm text-ink/60">
              A fixed amount per child per night, added to the room price for the adults sharing with the child. Ages include both ends. Enter 0 for a free stay. Two rates for the same adults and meal plan may not cover the same age.
            </p>
            {#if children.length}
              <ul class="mt-4 grid gap-2">
                {#each children as c, i (c)}
                  <li class="grid grid-cols-2 gap-2 rounded-lg border border-ink/10 p-3 sm:grid-cols-[5.5rem_5.5rem_minmax(0,1fr)_minmax(0,1fr)_7.5rem_2.25rem] sm:items-end sm:border-0 sm:p-0">
                    <label class="grid gap-1">
                      <span class="{labelText} {i > 0 ? 'sm:sr-only' : ''}">Age from</span>
                      <input class={field} type="number" min="0" max="17" step="1" bind:value={c.min_age} aria-label="Child rate {i + 1} age from" />
                    </label>
                    <label class="grid gap-1">
                      <span class="{labelText} {i > 0 ? 'sm:sr-only' : ''}">Age through</span>
                      <input class={field} type="number" min="0" max="17" step="1" bind:value={c.max_age} aria-label="Child rate {i + 1} age through" />
                    </label>
                    <label class="grid gap-1">
                      <span class="{labelText} {i > 0 ? 'sm:sr-only' : ''}">Sharing with</span>
                      <select class={field} bind:value={c.adults_sharing} aria-label="Child rate {i + 1} adults sharing">
                        {#each OCCUPANCIES as o (o)}<option value={o}>{o} {o === 1 ? 'adult' : 'adults'}</option>{/each}
                      </select>
                    </label>
                    <label class="grid gap-1">
                      <span class="{labelText} {i > 0 ? 'sm:sr-only' : ''}">Meal plan</span>
                      <select class={field} bind:value={c.meal_plan} aria-label="Child rate {i + 1} meal plan">
                        {#each MEAL_PLANS as m (m)}<option value={m}>{MEAL_LABEL[m]}</option>{/each}
                      </select>
                    </label>
                    <label class="grid gap-1">
                      <span class="{labelText} {i > 0 ? 'sm:sr-only' : ''}">Per night ({sheet.currency})</span>
                      <input class={field} type="number" min="0" step="0.01" inputmode="decimal" bind:value={c.amount} aria-label="Child rate {i + 1} amount" />
                    </label>
                    <div class="flex justify-end">
                      <button type="button" class={removeButton} aria-label="Remove child rate {i + 1}" onclick={() => (sheet.child_rates = sheet.child_rates.filter((x) => x !== c))}><Trash2 size={16} /></button>
                    </div>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="mt-4 text-sm text-ink/55">No child rates for {roomName} in {seasonName}. A stay with children here will need review.</p>
            {/if}
            <button type="button" class="{linkButton} mt-3" onclick={addChildRate}><Plus size={15} /> Add child rate</button>
          </section>
        {/if}

        <div class="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-ink/10 bg-background/95 px-1 py-3 backdrop-blur">
          <AdminButton on:click={save} disabled={saving || !dirty || problems.length > 0}>{saving ? 'Saving…' : 'Save rates'}</AdminButton>
          <span class="text-sm" role="status">
            {#if saveError}<span class="text-destructive">{saveError}</span>
            {:else if problems.length}<span class="text-clay">{problems[0]}{problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}</span>
            {:else if dirty}<span class="text-ink/60">Unsaved changes</span>
            {:else if notice}<span class="text-forest">{notice}</span>{/if}
          </span>
        </div>
      </div>

      <aside class="xl:sticky xl:top-4">
        <section class={card} aria-labelledby="test-stay">
          <h2 id="test-stay" class="text-base font-semibold text-ink">Try a stay</h2>
          <p class="mt-1 text-sm text-ink/60">Each night is priced from its own season, with the rates on this page, saved or not.</p>
          <div class="mt-4 grid grid-cols-2 gap-2">
            <label class="grid gap-1">
              <span class={labelText}>Check-in</span>
              <input class={field} type="date" bind:value={checkIn} />
            </label>
            <label class="grid gap-1">
              <span class={labelText}>Check-out</span>
              <input class={field} type="date" bind:value={checkOut} />
            </label>
            <label class="col-span-2 grid gap-1">
              <span class={labelText}>Meal plan</span>
              <select class={field} bind:value={meal}>{#each MEAL_PLANS as m (m)}<option value={m}>{MEAL_LABEL[m]}</option>{/each}</select>
            </label>
          </div>
          <ul class="mt-3 grid gap-3">
            {#each stayRooms as r, i (r)}
              <li class="grid gap-2 border-t border-ink/10 pt-3">
                <div class="flex items-center justify-between">
                  <span class="text-sm font-medium text-ink">Room {i + 1}</span>
                  {#if stayRooms.length > 1}
                    <button type="button" class="text-xs text-ink/55 hover:text-destructive" onclick={() => (stayRooms = stayRooms.filter((x) => x !== r))}>Remove</button>
                  {/if}
                </div>
                <label class="grid gap-1">
                  <span class="sr-only">Room {i + 1} type</span>
                  <select class={field} bind:value={r.room}>
                    {#if !sheet.room_types.length}<option value="">No room types yet</option>{/if}
                    {#each sheet.room_types as t, j (t.key)}<option value={t.key}>{t.name.trim() || `Room type ${j + 1}`}</option>{/each}
                  </select>
                </label>
                <div class="grid grid-cols-2 gap-2">
                  <label class="grid gap-1">
                    <span class={labelText}>Adults</span>
                    <select class={field} bind:value={r.adults}>{#each OCCUPANCIES as o (o)}<option value={o}>{o}</option>{/each}</select>
                  </label>
                  <label class="grid gap-1">
                    <span class={labelText}>Children</span>
                    <select class={field} value={r.ages.length} onchange={(e) => setChildCount(r, Number(e.currentTarget.value))}>
                      {#each CHILD_COUNTS as n (n)}<option value={n}>{n}</option>{/each}
                    </select>
                  </label>
                </div>
                {#if r.ages.length}
                  <div class="grid grid-cols-2 gap-2">
                    {#each r.ages as _, k (k)}
                      <label class="grid gap-1">
                        <span class={labelText}>Child {k + 1} age</span>
                        <select class={field} bind:value={r.ages[k]}>
                          <option value="" disabled>Choose age</option>
                          {#each CHILD_AGES as a (a)}<option value={String(a)}>{a === 0 ? 'Under 1' : a === 1 ? '1 year' : `${a} years`}</option>{/each}
                        </select>
                      </label>
                    {/each}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
          <button type="button" class="{linkButton} mt-2" onclick={() => stayRooms.push({ room: sheet.room_types[0]?.key ?? '', adults: 2, ages: [] })}>
            <Plus size={15} /> Add room
          </button>
          <div class="mt-4 rounded-lg bg-sand/50 p-3 text-sm" aria-live="polite">
            {#if quote.ok}
              <p class="font-semibold text-ink">{formatMoney(sheet.currency, quote.cents)}<span class="font-normal text-ink/60"> · {quote.nights} {quote.nights === 1 ? 'night' : 'nights'}</span></p>
              <ul class="mt-2 grid gap-1.5 text-ink/65">
                {#each quote.lines as line (line.date)}
                  <li>
                    <span class="text-ink">{day(line.date)} · {line.season} · {formatMoney(sheet.currency, line.cents)}</span>
                    <span class="block text-xs">{line.text}</span>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="text-clay">{quote.message}</p>
            {/if}
          </div>
        </section>
      </aside>
    </div>
  {/if}
</section>
