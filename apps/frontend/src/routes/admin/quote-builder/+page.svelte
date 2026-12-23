<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { ArrowRight, Search } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import { quotationMoney, quotationStatusLabel } from '$lib/admin/quotations';

  /*
   * CMS → Quote Builder. The way in: start a new quote for a traveller (a draft
   * quotation is created, then the builder opens on it) or reopen one to cost
   * it day by day. Nothing reaches the traveller until it is sent from
   * Quotations.
   */

  type Row = Record<string, any>;
  let rows = $state<Row[]>([]);
  let loading = $state(true);
  let listError = $state('');
  let search = $state('');

  let name = $state('');
  let email = $state('');
  let phone = $state('');
  let title = $state('');
  let travelDate = $state('');
  let adults = $state(2);
  let children = $state(0);
  let creating = $state(false);
  let createError = $state('');

  const load = async () => {
    listError = '';
    try {
      rows = (await api.quotations.list({ limit: 30, search: search.trim() || undefined })).data ?? [];
    } catch (error) {
      listError = error instanceof Error ? error.message : 'Unable to load quotations.';
    } finally {
      loading = false;
    }
  };
  onMount(load);

  let searchTimer: ReturnType<typeof setTimeout>;
  const onSearch = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(load, 300);
  };

  const start = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      createError = "Add the traveller's name.";
      return;
    }
    creating = true;
    createError = '';
    try {
      const created = await api.quotations.create({
        title: title.trim() || 'Safari quotation',
        customer_name: name.trim(),
        customer_email: email.trim() || null,
        customer_phone: phone.trim() || null,
        travel_date: travelDate || null,
        adults: Number(adults) || 1,
        children: Number(children) || 0,
        currency: 'USD',
        total_amount: 0,
        items: []
      });
      await goto(`/admin/quotations/${created.data.id}/costing`);
    } catch (error) {
      createError = error instanceof Error ? error.message : 'Unable to start the quote.';
      creating = false;
    }
  };

  const settled = (row: Row) => ['accepted', 'declined'].includes(String(row.status));
  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-white px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
  const labelText = 'text-xs font-medium text-ink/60';
  const card = 'rounded-xl border border-ink/10 bg-surface p-4 shadow-sm sm:p-5';
</script>

<svelte:head><title>Quote Builder · Admin</title></svelte:head>

<section class="grid gap-6">
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">Quote Builder</h1>
      <p class="mt-1 max-w-3xl text-sm leading-6 text-ink/60">Cost a safari day by day from your rates: lodges, park and WMA fees, vehicles, activities. The selling price per person follows, after markup. Nothing is sent to the traveller until you send it from Quotations.</p>
    </div>
    <a href="/admin/rates" class="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-forest hover:underline">Check rates are ready <ArrowRight size={14} /></a>
  </header>

  <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
    <form class={card} onsubmit={start} aria-labelledby="new-quote">
      <h2 id="new-quote" class="text-base font-semibold text-ink">Start a new quote</h2>
      <p class="mt-1 text-xs leading-5 text-ink/55">Who it is for and when. You can change all of it in the builder.</p>
      <div class="mt-3 grid gap-3">
        <label class="grid gap-1"><span class={labelText}>Traveller's name</span><input class={field} bind:value={name} autocomplete="off" required /></label>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="grid gap-1"><span class={labelText}>Email (optional)</span><input class={field} type="email" bind:value={email} autocomplete="off" /></label>
          <label class="grid gap-1"><span class={labelText}>Phone (optional)</span><input class={field} type="tel" bind:value={phone} autocomplete="off" /></label>
        </div>
        <label class="grid gap-1"><span class={labelText}>Trip name</span><input class={field} bind:value={title} placeholder="For example 7-day northern circuit" /></label>
        <div class="grid grid-cols-3 gap-3">
          <label class="col-span-3 grid gap-1 sm:col-span-1"><span class={labelText}>Start date</span><input class={field} type="date" bind:value={travelDate} /></label>
          <label class="grid gap-1"><span class={labelText}>Adults</span><input class={field} type="number" min="1" bind:value={adults} /></label>
          <label class="grid gap-1"><span class={labelText}>Children</span><input class={field} type="number" min="0" bind:value={children} /></label>
        </div>
      </div>
      {#if createError}<p class="mt-3 rounded-md bg-[#FBE6E3] px-3 py-2 text-sm text-[#8A2E25]" role="alert">{createError}</p>{/if}
      <button type="submit" class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md bg-forest px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest/90 disabled:opacity-60" disabled={creating}>
        {creating ? 'Starting…' : 'Start building'} <ArrowRight size={15} />
      </button>
      <p class="mt-2 text-xs leading-5 text-ink/55">This saves a draft in Quotations so the work is never lost.</p>
    </form>

    <section class={card} aria-labelledby="open-quote">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="open-quote" class="text-base font-semibold text-ink">Open a quote</h2>
        <label class="relative w-full sm:w-64">
          <Search size={15} class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink/40" />
          <input class={`${field} pl-8`} bind:value={search} oninput={onSearch} placeholder="Code, traveller or trip" aria-label="Search quotations" />
        </label>
      </div>
      {#if loading}
        <p class="mt-4 text-sm text-ink/55">Loading quotations…</p>
      {:else if listError}
        <p class="mt-4 text-sm text-[#8A2E25]">{listError}</p>
      {:else if !rows.length}
        <p class="mt-4 text-sm leading-6 text-ink/60">{search ? 'No quotation matches that search.' : 'No quotations yet. Start one on the left; it appears here and in Quotations.'}</p>
      {:else}
        <ul class="mt-3 divide-y divide-ink/10">
          {#each rows as row (row.id)}
            <li>
              <a href={`/admin/quotations/${row.id}/costing`} class="grid gap-1 py-3 hover:bg-ink/[.02] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                <span class="min-w-0">
                  <span class="block truncate text-sm font-medium text-ink">{row.title || 'Untitled quote'}</span>
                  <span class="block truncate text-xs text-ink/55">{row.quote_code} · {row.customer_name || 'No traveller name'}{row.travel_date ? ` · ${new Date(`${String(row.travel_date).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : ''}</span>
                </span>
                <span class="flex items-center gap-3 text-xs text-ink/60 sm:justify-end">
                  <span>{quotationStatusLabel(String(row.status))}</span>
                  <span class="tabular-nums text-ink">{row.costing ? quotationMoney(Number(row.total_amount ?? 0), String(row.currency ?? 'USD')) : 'Not costed yet'}</span>
                  <span class="inline-flex items-center gap-1 font-medium text-forest">{settled(row) ? 'View' : row.costing ? 'Continue' : 'Build'} <ArrowRight size={13} /></span>
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</section>
