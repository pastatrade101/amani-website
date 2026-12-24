<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { Plus, Trash2 } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';
  import { BASIS_LABEL, CURRENCIES, EXPERIENCE_BASES, experienceRateProblems, type ActivityCosts, type ExperienceRate } from '$lib/park-fees';

  /*
   * CMS → Activity Costs. Every activity on one page with what it costs us:
   * balloon flights, walks, canoeing. The quotation builder prices activity
   * rows from here. The same costs also show per park in Park Fees. Internal
   * only: nothing here appears on the website.
   */

  let items = $state<ActivityCosts[]>([]);
  let saved = $state<Record<string, string>>({});
  let loading = $state(true);
  let loadError = $state('');
  let saving = $state(false);
  let saveError = $state('');
  let notice = $state('');

  // A first price covers quotes from today to the end of next year.
  const today = new Date().toISOString().slice(0, 10);
  const untilNextYear = `${Number(today.slice(0, 4)) + 1}-12-31`;
  const blank = (): ExperienceRate => ({ amount: '', currency: 'USD', basis: 'per_participant', valid_from: today, valid_to: untilNextYear });

  const isBlank = (r: ExperienceRate) => String(r.amount ?? '').trim() === '';
  /** What would be saved: rows with a price. An empty price row means no cost yet. */
  const filled = (a: ActivityCosts) =>
    a.rates.filter((r) => !isBlank(r)).map(({ amount, currency, basis, valid_from, valid_to }) => ({ amount: Number(amount), currency, basis, valid_from, valid_to }));
  const print = (a: ActivityCosts) => JSON.stringify(filled(a));
  const changed = $derived(items.filter((a) => print(a) !== saved[a.id]));
  const problems = $derived(experienceRateProblems(items.map((a) => ({ ...a, rates: a.rates.filter((r) => !isBlank(r)) }))));
  const costed = $derived(items.filter((a) => saved[a.id] && saved[a.id] !== '[]').length);

  const take = (a: ActivityCosts): ActivityCosts => ({ ...a, rates: a.rates.length ? a.rates : [blank()] });

  const load = async () => {
    loading = true;
    loadError = '';
    try {
      items = (await api.rates.activityCosts()).data.map(take);
      saved = Object.fromEntries(items.map((a) => [a.id, print(a)]));
    } catch (e) {
      loadError = e instanceof Error ? e.message : 'Unable to load the activity costs.';
    } finally {
      loading = false;
    }
    // ?activity=<id> (from the quotation builder or Activities): straight to its price.
    const asked = page.url.searchParams.get('activity');
    if (asked) {
      await tick();
      const row = document.getElementById(`activity-${asked}`);
      row?.scrollIntoView({ block: 'center' });
      row?.querySelector('input')?.focus({ preventScroll: true });
    }
  };

  /** The next version starts the day after the last one ends. */
  const addRate = (a: ActivityCosts) => {
    const last = [...a.rates].sort((x, y) => x.valid_to.localeCompare(y.valid_to)).at(-1);
    if (!last?.valid_to) return a.rates.push(blank());
    const next = new Date(`${last.valid_to}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const from = next.toISOString().slice(0, 10);
    a.rates.push({ amount: '', currency: last.currency, basis: last.basis, valid_from: from, valid_to: `${from.slice(0, 4)}-12-31` });
  };
  const removeRate = (a: ActivityCosts, r: ExperienceRate) => {
    a.rates = a.rates.filter((x) => x !== r);
    if (!a.rates.length) a.rates = [blank()];
  };

  const save = async () => {
    if (saving || problems.length || !changed.length) return;
    saving = true;
    saveError = '';
    notice = '';
    const todo = changed.map((a) => a.id);
    try {
      for (const id of todo) {
        const at = items.findIndex((a) => a.id === id);
        const fresh = take((await api.rates.saveActivityCosts(id, filled(items[at]))).data);
        items[at] = fresh;
        saved[id] = print(fresh);
      }
      notice = 'Saved. Quotes use these costs now.';
    } catch (e) {
      saveError = e instanceof Error ? e.message : 'Unable to save the activity costs.';
    } finally {
      saving = false;
    }
  };

  beforeNavigate(({ type, cancel }) => {
    if (!changed.length) return;
    if (type === 'leave') cancel();
    else if (!confirm('Leave this page without saving your changes?')) cancel();
  });

  onMount(load);

  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-white px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
  const labelText = 'text-xs font-medium text-ink/60';
</script>

<svelte:head><title>Activity costs · Admin</title></svelte:head>

<section class="grid gap-6">
  <header class="max-w-3xl">
    <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Activity costs</h1>
    <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
      What each activity costs us, before markup. Type the price, check how it is charged and the dates, then save. The Quote Builder fills it in when you add the activity to a day. These costs never show on the website.
    </p>
  </header>

  {#if loading}
    <LoadingState message="Loading activity costs..." />
  {:else if loadError}
    <ErrorState message={loadError} />
  {:else if !items.length}
    <p class="rounded-xl border border-ink/10 bg-surface p-5 text-sm shadow-sm">No activities yet. <a class="font-medium text-forest hover:underline" href="/admin/activities">Add them in Activities</a>, then enter what they cost here.</p>
  {:else}
    <div>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <p class="text-sm text-ink/60">{costed} of {items.length} activities have a cost</p>
        <a class="text-sm font-medium text-forest hover:underline" href="/admin/activities">Add or edit activities</a>
      </div>
      <ul class="mt-3 divide-y divide-ink/10 rounded-xl border border-ink/10 bg-surface shadow-sm">
        {#each items as a (a.id)}
          <li id={`activity-${a.id}`} class="grid gap-3 p-4 sm:p-5 2xl:grid-cols-[15rem_minmax(0,1fr)]">
            <div>
              <h2 class="text-base font-semibold text-ink">{a.name}</h2>
              <p class="mt-0.5 text-sm text-ink/60">{a.destinations.join(', ') || 'Not linked to a destination'}</p>
              {#if a.status !== 'published'}<p class="mt-0.5 text-sm text-ink/50">Not on the website</p>{/if}
              {#if saved[a.id] === '[]'}<p class="mt-1 text-sm text-[#8a5a00]">No cost yet</p>{/if}
            </div>
            <div class="grid min-w-0 gap-3">
              {#each a.rates as r, i (r)}
                <div class="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(6.5rem,1fr)_5.5rem_minmax(10.5rem,1.2fr)_9.25rem_9.25rem_2.25rem] lg:items-end">
                  <label class="grid gap-1"><span class={labelText}>Price</span>
                    <input class={field} type="number" min="0" step="0.01" inputmode="decimal" bind:value={r.amount} placeholder="Enter price" aria-label={`${a.name} price ${i + 1}`} />
                  </label>
                  <label class="grid gap-1"><span class={labelText}>Currency</span>
                    <select class={field} bind:value={r.currency}>{#each CURRENCIES as c (c)}<option value={c}>{c}</option>{/each}</select>
                  </label>
                  <label class="col-span-2 grid gap-1 lg:col-span-1"><span class={labelText}>Charged</span>
                    <select class={field} bind:value={r.basis}>{#each EXPERIENCE_BASES as b (b)}<option value={b}>{BASIS_LABEL[b]}</option>{/each}</select>
                  </label>
                  <label class="grid gap-1"><span class={labelText}>From</span><input class={field} type="date" bind:value={r.valid_from} /></label>
                  <label class="grid gap-1"><span class={labelText}>To</span><input class={field} type="date" bind:value={r.valid_to} /></label>
                  <button type="button" class="col-span-2 grid size-9 place-items-center justify-self-end rounded-md text-ink/50 hover:bg-destructive/10 hover:text-destructive disabled:hidden lg:col-span-1 lg:disabled:invisible lg:disabled:grid" aria-label={`Remove ${a.name} price ${i + 1}`} disabled={a.rates.length === 1 && isBlank(r)} onclick={() => removeRate(a, r)}><Trash2 size={16} /></button>
                </div>
              {/each}
              {#if !isBlank(a.rates[a.rates.length - 1])}
                <button type="button" class="inline-flex items-center gap-1.5 justify-self-start text-sm font-medium text-forest hover:underline" onclick={() => addRate(a)}><Plus size={14} /> Price for later dates</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </div>

    <div class="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-ink/10 bg-background/95 px-1 py-3 backdrop-blur">
      <AdminButton on:click={save} disabled={saving || !changed.length || problems.length > 0}>{saving ? 'Saving…' : 'Save activity costs'}</AdminButton>
      <span class="text-sm" role="status">
        {#if saveError}<span class="text-destructive">{saveError}</span>
        {:else if problems.length}<span class="text-clay">{problems[0]}{problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}</span>
        {:else if changed.length}<span class="text-ink/60">Not saved yet: {changed.map((a) => a.name).join(', ')}</span>
        {:else if notice}<span class="text-forest">{notice}</span>{/if}
      </span>
    </div>
  {/if}
</section>
