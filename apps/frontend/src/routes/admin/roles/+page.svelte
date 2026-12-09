<script lang="ts">
  import { onMount } from 'svelte';
  import { beforeNavigate, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { Eye, Lock, Pencil, Plus, SlidersHorizontal } from '@lucide/svelte';
  import { api, type PermissionModule, type RoleRecord } from '$lib/admin/api/client';
  import { can, session } from '$lib/admin/access.svelte';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import ConfirmModal from '$lib/admin/components/admin/ConfirmModal.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';
  import { LEVEL_LABEL, accessSummary, actionLabel, groupModules, levelOf, levelsFor, withLevel, type Level } from '$lib/admin/permission-levels';

  /*
   * CMS → Roles & Permissions. A role is a set of permissions; here each
   * module shows as No access / View / Edit, with its single actions behind
   * "Actions". Users get a role on the Users page or when they are invited.
   */

  type Draft = { key: string | null; name: string; description: string; permissions: Set<string> };

  let roles = $state<RoleRecord[]>([]);
  let modules = $state<PermissionModule[]>([]);
  let loading = $state(true);
  let loadError = $state('');

  let selected = $state<string | null>(null);
  let draft = $state<Draft | null>(null);
  let baseline = $state('');
  let saving = $state(false);
  let saveError = $state('');
  let notice = $state('');
  let openModules = $state<string[]>([]);
  let confirmDelete = $state(false);
  let startFrom = $state('');

  const grouped = $derived(groupModules(modules));
  const me = $derived(session.user);
  const isSuper = $derived(me?.role === 'super_admin');
  const mine = $derived(new Set(isSuper ? modules.flatMap((m) => [...m.read, ...m.write]) : (me?.permissions ?? [])));
  const mayEdit = $derived(can('roles.update'));
  const current = $derived(roles.find((r) => r.key === selected) ?? null);
  const locked = $derived(
    !mayEdit || current?.key === 'super_admin' || (!!current && current.key === me?.role && !isSuper)
  );
  const lockReason = $derived(
    current?.key === 'super_admin'
      ? 'The super admin role always has every permission.'
      : current && current.key === me?.role && !isSuper
        ? 'This is your own role. Someone with more access has to change it.'
        : !mayEdit
          ? 'You can look at roles but not change them.'
          : ''
  );
  const snapshot = (d: Draft | null) => (d ? JSON.stringify([d.name.trim(), d.description.trim(), [...d.permissions].sort()]) : '');
  const dirty = $derived(!!draft && snapshot(draft) !== baseline);
  const summary = (perms: Iterable<string>) => accessSummary(modules, new Set(perms));

  const load = async (keep?: string | null) => {
    loading = !roles.length;
    loadError = '';
    try {
      const [r, m] = await Promise.all([api.roles.list(), api.roles.modules()]);
      roles = r.data;
      modules = m.data;
      const wanted = keep ?? page.url.searchParams.get('role') ?? roles.find((x) => x.key !== 'super_admin')?.key ?? roles[0]?.key ?? null;
      pick(roles.some((x) => x.key === wanted) ? wanted : (roles[0]?.key ?? null));
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Unable to load roles.';
    } finally {
      loading = false;
    }
  };

  function pick(key: string | null) {
    const role = roles.find((r) => r.key === key);
    selected = role?.key ?? null;
    draft = role ? { key: role.key, name: role.name, description: role.description ?? '', permissions: new Set(role.permissions) } : null;
    baseline = snapshot(draft);
    saveError = '';
    openModules = [];
    if (role) {
      const url = new URL(page.url);
      url.searchParams.set('role', role.key);
      replaceState(url, page.state);
    }
  }

  function choose(key: string) {
    if (dirty && !confirm('Leave this role without saving your changes?')) return;
    notice = '';
    pick(key);
  }

  function newRole() {
    if (dirty && !confirm('Leave this role without saving your changes?')) return;
    selected = null;
    notice = '';
    startFrom = '';
    draft = { key: null, name: '', description: '', permissions: new Set() };
    baseline = snapshot({ key: null, name: '', description: '', permissions: new Set() });
    saveError = '';
  }

  /** A new role can start as a copy of another one's access. */
  function copyFrom(key: string) {
    startFrom = key;
    if (!draft) return;
    const from = roles.find((r) => r.key === key);
    draft.permissions = new Set((from?.permissions ?? []).filter((k) => mine.has(k)));
  }

  /** How much of the CMS a set of permissions reaches, module by module. */
  const coverage = (perms: Iterable<string>) => {
    const set = new Set(perms);
    let edit = 0;
    let view = 0;
    for (const m of modules) {
      const level = levelOf(m, set);
      if (level === 'write' || (level === 'read' && !m.write.length) || level === 'custom') {
        if (level === 'read') view += 1;
        else edit += 1;
      } else if (level === 'read') view += 1;
    }
    const total = modules.length || 1;
    return { edit, view, none: modules.length - edit - view, editPct: (edit / total) * 100, viewPct: (view / total) * 100 };
  };

  const initials = (name: string) => name.split(/[\s&]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '·';

  /** A level the editor may choose: only with permissions they hold themselves. */
  const levelAllowed = (m: PermissionModule, level: Level) => {
    if (level === 'none') return true;
    const keys = level === 'read' ? m.read : [...m.read, ...m.write];
    return keys.every((k) => mine.has(k));
  };

  function setLevel(m: PermissionModule, level: Exclude<Level, 'custom'>) {
    if (!draft || locked && draft.key !== null) return;
    draft.permissions = withLevel(m, draft.permissions, level);
  }

  function toggleKey(key: string, on: boolean) {
    if (!draft) return;
    const next = new Set(draft.permissions);
    if (on) next.add(key);
    else next.delete(key);
    draft.permissions = next;
  }

  function setGroup(label: string, level: Exclude<Level, 'custom'>) {
    if (!draft) return;
    let next = draft.permissions;
    for (const m of grouped.find((g) => g.label === label)?.modules ?? []) {
      if (levelsFor(m).includes(level) && levelAllowed(m, level)) next = withLevel(m, next, level);
    }
    draft.permissions = next;
  }

  async function save() {
    if (!draft || saving) return;
    if (draft.name.trim().length < 2) { saveError = 'Give the role a name.'; return; }
    saving = true;
    saveError = '';
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || null, permissions: [...draft.permissions] };
      if (draft.key === null) {
        const res = await api.roles.create(body);
        notice = `${body.name} created. Give it to people on the Users page.`;
        await load(res.data.key);
      } else {
        await api.roles.update(draft.key, body);
        notice = 'Saved. People with this role get the change within a minute.';
        await load(draft.key);
      }
    } catch (err) {
      saveError = err instanceof Error ? err.message : 'Unable to save the role.';
    } finally {
      saving = false;
    }
  }

  async function remove() {
    confirmDelete = false;
    if (!current) return;
    try {
      await api.roles.remove(current.key);
      notice = `${current.name} deleted.`;
      await load(null);
    } catch (err) {
      saveError = err instanceof Error ? err.message : 'Unable to delete the role.';
    }
  }

  beforeNavigate(({ cancel, type }) => {
    if (!dirty) return;
    if (type === 'leave') cancel();
    else if (!confirm('Leave this page without saving your role?')) cancel();
  });

  onMount(() => load());

  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:bg-sand/30 disabled:text-ink/60';
  const labelText = 'text-xs font-medium text-ink/60';
  const card = 'rounded-xl border border-ink/10 bg-surface p-4 shadow-sm sm:p-5';
  const linkButton = 'inline-flex items-center gap-1.5 text-sm font-medium text-forest hover:underline disabled:text-ink/35 disabled:no-underline';
</script>

{#snippet meter(perms: Iterable<string>, everything = false)}
  {@const c = coverage(perms)}
  <span class="flex h-1.5 w-full overflow-hidden rounded-[2px] bg-ink/8" aria-hidden="true">
    {#if everything}<span class="h-full w-full bg-forest"></span>
    {:else}
      <span class="h-full bg-forest" style={`width:${c.editPct}%`}></span>
      <span class="h-full bg-forest/35" style={`width:${c.viewPct}%`}></span>
    {/if}
  </span>
{/snippet}

<section class="grid gap-8">
  <header class="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
    <div class="max-w-2xl">
      <h1 class="text-[28px] font-semibold tracking-[-0.02em] text-ink sm:text-[34px]">Roles & permissions</h1>
      <p class="mt-2 text-[15px] leading-7 text-ink/62">
        Each role is a job in the office. Decide what it can open and change, then hand it to people on
        <a href="/admin/users" class="font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">Users & invites</a>.
      </p>
    </div>
    {#if mayEdit}<AdminButton on:click={newRole}><Plus size={16} /> New role</AdminButton>{/if}
  </header>

  {#if loading}
    <LoadingState message="Loading roles..." />
  {:else if loadError}
    <ErrorState message={loadError} />
  {:else}
    <div class="grid items-start gap-8 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <nav aria-label="Roles" class="lg:sticky lg:top-4">
        <ul class="grid gap-1">
          {#each roles as r (r.key)}
            {@const c = coverage(r.permissions)}
            {@const on = selected === r.key}
            <li>
              <button
                type="button"
                class="group grid w-full grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition {on ? 'bg-surface shadow-[0_1px_2px_rgb(40_36_30/0.06),0_0_0_1px_rgb(40_36_30/0.08)]' : 'hover:bg-surface/70'}"
                aria-current={on ? 'true' : undefined}
                onclick={() => choose(r.key)}
              >
                <span class="grid size-9 place-items-center rounded-md text-[12px] font-semibold tracking-wide {on ? 'bg-forest text-white' : 'bg-ink/[0.06] text-ink/70 group-hover:bg-ink/10'}">{initials(r.name)}</span>
                <span class="grid min-w-0 gap-1.5">
                  <span class="flex items-baseline justify-between gap-2">
                    <span class="truncate text-sm font-medium text-ink">{r.name}</span>
                    <span class="shrink-0 text-xs tabular-nums text-ink/45">{r.user_count || ''}</span>
                  </span>
                  {@render meter(r.permissions, r.key === 'super_admin')}
                  <span class="truncate text-[11.5px] text-ink/50">
                    {#if r.key === 'super_admin'}Everything{:else if !c.edit && !c.view}No access yet{:else}Edits {c.edit} · views {c.view}{/if}{#if !r.is_system} · yours{/if}
                  </span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
        <p class="mt-4 flex items-center gap-4 px-2.5 text-[11.5px] text-ink/50">
          <span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-forest"></span>Edit</span>
          <span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-forest/35"></span>View</span>
          <span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-ink/10"></span>No access</span>
        </p>
      </nav>

      {#if draft}
        {@const d = draft}
        {@const readOnly = d.key !== null && locked}
        {@const c = coverage(d.permissions)}
        <div class="grid min-w-0 gap-6">
          <section class="overflow-hidden rounded-xl border border-ink/10 bg-surface shadow-[0_1px_2px_rgb(40_36_30/0.05)]" aria-label="Role">
            <div class="grid gap-5 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_15rem] md:gap-8">
              <div class="grid min-w-0 gap-2">
                <label class="sr-only" for="role-name">Role name</label>
                <input
                  id="role-name"
                  class="w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 py-1 -mx-2 text-[22px] font-semibold tracking-[-0.01em] text-ink outline-none placeholder:text-ink/30 hover:border-ink/10 focus:border-ring focus:ring-3 focus:ring-ring/40 disabled:hover:border-transparent"
                  bind:value={draft.name}
                  maxlength="60"
                  placeholder="Name the role, e.g. Rates desk"
                  disabled={readOnly}
                />
                <label class="sr-only" for="role-description">What it's for</label>
                <textarea
                  id="role-description"
                  rows="2"
                  class="w-full min-w-0 resize-none rounded-md border border-transparent bg-transparent px-2 py-1 -mx-2 text-sm leading-6 text-ink/65 outline-none placeholder:text-ink/30 hover:border-ink/10 focus:border-ring focus:ring-3 focus:ring-ring/40 disabled:hover:border-transparent"
                  bind:value={draft.description}
                  maxlength="300"
                  placeholder="What this person does, e.g. keeps hotel rates and park fees current"
                  disabled={readOnly}
                ></textarea>
                {#if readOnly && lockReason}<p class="flex items-center gap-1.5 text-xs text-ink/55"><Lock size={13} /> {lockReason}</p>{/if}
                {#if d.key === null}
                  <label class="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink/65">
                    Copy access from
                    <select class="{field} w-44" value={startFrom} onchange={(e) => copyFrom(e.currentTarget.value)}>
                      <option value="">Nothing, start empty</option>
                      {#each roles.filter((r) => r.key !== 'super_admin') as r (r.key)}<option value={r.key}>{r.name}</option>{/each}
                    </select>
                  </label>
                {/if}
              </div>
              <dl class="grid content-start gap-3 border-t border-ink/8 pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-8">
                {#if d.key === 'super_admin'}
                  <div><dt class="text-xs text-ink/50">Reach</dt><dd class="mt-1 text-sm font-medium text-ink">Every page, always</dd></div>
                {:else}
                  <div class="grid gap-2">
                    <dt class="text-xs text-ink/50">Reach across {modules.length} areas</dt>
                    <dd>{@render meter(d.permissions)}</dd>
                  </div>
                  <div class="grid grid-cols-3 gap-2 text-center">
                    <div><dd class="text-lg font-semibold tabular-nums text-ink">{c.edit}</dd><dt class="text-[11px] text-ink/50">edit</dt></div>
                    <div><dd class="text-lg font-semibold tabular-nums text-ink">{c.view}</dd><dt class="text-[11px] text-ink/50">view</dt></div>
                    <div><dd class="text-lg font-semibold tabular-nums text-ink/40">{c.none}</dd><dt class="text-[11px] text-ink/50">hidden</dt></div>
                  </div>
                {/if}
                {#if current}<div class="text-xs text-ink/50">{current.user_count === 1 ? '1 person has' : `${current.user_count} people have`} this role · <a class="text-ink/70 underline decoration-ink/20 underline-offset-2 hover:decoration-ink" href="/admin/users">Users</a></div>{/if}
              </dl>
            </div>
          </section>

          {#if d.key !== 'super_admin'}
            <section class="overflow-hidden rounded-xl border border-ink/10 bg-surface shadow-[0_1px_2px_rgb(40_36_30/0.05)]" aria-label="Access by area">
              {#each grouped as g, gi (g.label)}
                <div class={gi ? 'border-t border-ink/8' : ''}>
                  <div class="flex flex-wrap items-center justify-between gap-2 bg-ink/[0.025] px-5 py-3 sm:px-6">
                    <h2 class="text-sm font-semibold text-ink">{g.label}</h2>
                    {#if !readOnly}
                      <p class="flex items-center gap-1 text-xs">
                        <span class="mr-1 text-ink/45">Set all</span>
                        {#each [['none', 'None'], ['read', 'View'], ['write', 'Edit']] as [lv, label] (lv)}
                          <button type="button" class="rounded px-2 py-1 font-medium text-ink/60 transition hover:bg-ink/[0.06] hover:text-ink" onclick={() => setGroup(g.label, lv as Exclude<Level, 'custom'>)}>{label}</button>
                        {/each}
                      </p>
                    {/if}
                  </div>
                  <ul>
                    {#each g.modules as m (m.key)}
                      {@const level = levelOf(m, d.permissions)}
                      {@const expanded = openModules.includes(m.key)}
                      <li class="border-t border-ink/[0.05] px-5 py-3 first:border-t-0 sm:px-6">
                        <div class="grid items-center gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto_2rem]">
                          <div class="min-w-0">
                            <p class="text-sm text-ink {level === 'none' ? 'text-ink/55' : 'font-medium'}">{m.label}</p>
                            {#if level === 'custom'}<p class="mt-0.5 text-xs text-clay">Only: {[...m.read, ...m.write].filter((k) => d.permissions.has(k)).map(actionLabel).join(', ')}</p>{/if}
                          </div>
                          <div class="inline-flex w-fit rounded-md bg-ink/[0.05] p-[3px] sm:justify-self-end" role="radiogroup" aria-label={`${m.label} access`}>
                            {#each levelsFor(m) as lv (lv)}
                              {@const isOn = level === lv}
                              {@const allowed = levelAllowed(m, lv)}
                              <button
                                type="button"
                                role="radio"
                                aria-checked={isOn}
                                disabled={readOnly || (!allowed && !isOn)}
                                title={!allowed ? 'You can only give access you have yourself.' : undefined}
                                class="inline-flex min-w-[4.5rem] items-center justify-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed
                                  {isOn && lv === 'write' ? 'bg-forest text-white shadow-sm' : ''}
                                  {isOn && lv === 'read' ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(40_36_30/0.12)]' : ''}
                                  {isOn && lv === 'none' ? 'bg-surface/70 text-ink/60' : ''}
                                  {!isOn ? 'text-ink/50 hover:text-ink disabled:text-ink/25 disabled:hover:text-ink/25' : ''}"
                                onclick={() => setLevel(m, lv as Exclude<Level, 'custom'>)}
                              >
                                {#if lv === 'read'}<Eye size={13} />{:else if lv === 'write'}<Pencil size={13} />{/if}{lv === 'none' ? 'None' : LEVEL_LABEL[lv]}
                              </button>
                            {/each}
                          </div>
                          <button
                            type="button"
                            class="hidden size-8 place-items-center rounded-md text-ink/45 transition hover:bg-ink/[0.06] hover:text-ink sm:grid {expanded ? 'bg-ink/[0.06] text-ink' : ''}"
                            aria-expanded={expanded}
                            aria-controls={`actions-${m.key}`}
                            aria-label={`${m.label}: single actions`}
                            title="Single actions"
                            onclick={() => (openModules = expanded ? openModules.filter((k) => k !== m.key) : [...openModules, m.key])}
                          ><SlidersHorizontal size={15} /></button>
                        </div>
                        {#if expanded}
                          <div id={`actions-${m.key}`} class="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-dashed border-ink/10 pt-3">
                            {#each [...m.read, ...m.write] as key (key)}
                              <label class="inline-flex items-center gap-2 text-sm capitalize text-ink/75">
                                <input
                                  type="checkbox"
                                  class="size-4 rounded-[3px] accent-[#3a352f]"
                                  checked={d.permissions.has(key)}
                                  disabled={readOnly || (!mine.has(key) && !d.permissions.has(key))}
                                  onchange={(e) => toggleKey(key, e.currentTarget.checked)}
                                />
                                {actionLabel(key)}
                              </label>
                            {/each}
                          </div>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                </div>
              {/each}
            </section>
          {:else}
            <p class="text-sm leading-6 text-ink/62">Super admins open and change everything, including users, roles and the audit log. Keep this role to one or two people.</p>
          {/if}

          {#if notice && !dirty && !saveError}<p class="text-sm text-forest" role="status">{notice}</p>{/if}
        {#if !readOnly && current && !current.is_system}
          <p class="text-sm"><button type="button" class="font-medium text-destructive/80 hover:text-destructive hover:underline" onclick={() => (confirmDelete = true)}>Delete this role</button></p>
        {/if}
        {#if !readOnly && d.key !== 'super_admin' && (dirty || d.key === null || saveError)}
          <div class="sticky bottom-5 z-30 flex justify-center">
            <div class="flex w-full max-w-xl items-center gap-4 rounded-xl border border-ink/10 bg-surface px-4 py-3 shadow-[0_12px_32px_rgb(40_36_30/0.16)]" role="region" aria-label="Save role">
              <span class="min-w-0 flex-1 truncate text-sm" role="status">
                {#if saveError}<span class="text-destructive">{saveError}</span>
                {:else if d.key === null}<span class="text-ink/70">New role · edits {c.edit}, views {c.view}</span>
                {:else}<span class="text-ink/70">Unsaved changes to {d.name || 'this role'}</span>{/if}
              </span>
              {#if d.key === null}
                <button type="button" class="text-sm font-medium text-ink/60 hover:text-ink" onclick={() => pick(roles.find((r) => r.key !== 'super_admin')?.key ?? null)}>Cancel</button>
              {:else}
                <button type="button" class="text-sm font-medium text-ink/60 hover:text-ink" onclick={() => pick(d.key)}>Discard</button>
              {/if}
              <AdminButton on:click={save} disabled={saving}>{saving ? 'Saving…' : d.key === null ? 'Create role' : 'Save'}</AdminButton>
            </div>
          </div>
        {/if}

        </div>
      {/if}
    </div>
  {/if}
</section>

<ConfirmModal
  open={confirmDelete}
  title={`Delete ${current?.name ?? 'this role'}?`}
  message="Only roles nobody has can be deleted. This cannot be undone."
  on:confirm={remove}
  on:cancel={() => (confirmDelete = false)}
/>
