<script lang="ts">
  import { onMount } from 'svelte';
  import * as CmsDialog from '$lib/components/ui/dialog';
  import { Check, Copy, KeyRound, MailOpen, PawPrint, Search, UserPlus } from '@lucide/svelte';
  import { api, type Invite, type PermissionModule, type RoleRecord } from '$lib/admin/api/client';
  import { can, session } from '$lib/admin/access.svelte';
  import { accessSummary } from '$lib/admin/permission-levels';
  import AdminButton from '$lib/admin/components/admin/AdminButton.svelte';
  import ConfirmModal from '$lib/admin/components/admin/ConfirmModal.svelte';
  import ToastStack from '$lib/admin/components/admin/ToastStack.svelte';
  import LoadingState from '$lib/admin/components/public/LoadingState.svelte';
  import ErrorState from '$lib/admin/components/public/ErrorState.svelte';

  /*
   * CMS → Users & invites. Invite people by email with a role (they set their
   * own password from a one-time link), or add an account with a password
   * yourself. Roles decide what each person can see and change; they are
   * edited on Roles & permissions.
   */

  type User = {
    id: string;
    full_name: string;
    email: string;
    phone?: string | null;
    role: string;
    is_active: boolean;
    last_login_at?: string | null;
    created_at?: string;
  };
  type Toast = { id: string; message: string; type: 'error' | 'success' };

  let users = $state<User[]>([]);
  let invites = $state<Invite[]>([]);
  let roles = $state<RoleRecord[]>([]);
  let modules = $state<PermissionModule[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let toasts = $state<Toast[]>([]);

  let search = $state('');
  let roleFilter = $state('all');
  let statusFilter = $state('all');

  const me = $derived(session.user);
  const isSuper = $derived(me?.role === 'super_admin');
  const mine = $derived(new Set(me?.permissions ?? []));
  const roleOf = (key: string) => roles.find((r) => r.key === key);
  const roleName = (key: string) => roleOf(key)?.name ?? key.replace(/_/g, ' ');
  /** Roles this admin may hand out: none that can do more than they can. */
  const withinMine = (key: string) => {
    if (isSuper) return true;
    if (key === 'super_admin') return false;
    const role = roleOf(key);
    return !!role && role.permissions.every((p) => mine.has(p));
  };
  const assignable = $derived(roles.filter((r) => withinMine(r.key)));
  const canInvite = $derived(can('admin_users.create'));
  const canUpdate = $derived(can('admin_users.update'));
  const canDelete = $derived(can('admin_users.delete'));
  const isSelf = (u: User) => u.id === me?.sub;
  const canManage = (u: User) => canUpdate && withinMine(u.role);

  const shown = $derived(
    users.filter((u) => {
      const q = search.trim().toLowerCase();
      if (q && !`${u.full_name} ${u.email} ${u.phone ?? ''}`.toLowerCase().includes(q)) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && String(u.is_active) !== statusFilter) return false;
      return true;
    })
  );
  const openInvites = $derived(invites.filter((i) => i.state === 'pending'));
  const pastInvites = $derived(invites.filter((i) => i.state !== 'pending'));

  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  /** A steady, warm tint per person, so the list is easy to scan. */
  const TINTS = ['bg-[#f6d21b]/70 text-[#2b2722]', 'bg-forest/15 text-forest', 'bg-clay/15 text-clay', 'bg-ink/10 text-ink/75'];
  const tint = (id: string) => TINTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];

  const date = (v?: string | null) => (v ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(v)) : '');
  const dateTime = (v: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(v));

  const toast = (message: string, type: Toast['type'] = 'success') => {
    const id = crypto.randomUUID();
    toasts = [{ id, message, type }, ...toasts].slice(0, 4);
    setTimeout(() => (toasts = toasts.filter((t) => t.id !== id)), 4000);
  };
  const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

  async function load() {
    loadError = '';
    try {
      const [u, r, m, i] = await Promise.all([
        api.users.list({ limit: 200 }),
        api.roles.list(),
        api.roles.modules(),
        api.users.invites().catch(() => ({ data: [] as Invite[] }))
      ]);
      users = u.data.items as unknown as User[];
      roles = r.data;
      modules = m.data;
      invites = i.data;
    } catch (err) {
      loadError = errorText(err, 'Unable to load users.');
    } finally {
      loading = false;
    }
  }

  /* Invite */
  let inviteOpen = $state(false);
  let inviteForm = $state({ email: '', full_name: '', role: '', note: '', send_email: true });
  let inviting = $state(false);
  let inviteError = $state('');
  let made = $state<{ link: string; emailed: boolean; email: string; role: string; renewed?: boolean } | null>(null);
  let copied = $state(false);

  const roleAccess = (key: string) => {
    const role = roleOf(key);
    if (!role) return null;
    if (key === 'super_admin') return { edit: ['everything'], view: [] };
    return accessSummary(modules, new Set(role.permissions));
  };

  function openInvite() {
    inviteForm = { email: '', full_name: '', role: assignable.find((r) => r.key !== 'super_admin' && r.key !== 'admin')?.key ?? assignable[0]?.key ?? '', note: '', send_email: true };
    inviteError = '';
    made = null;
    copied = false;
    inviteOpen = true;
  }

  async function sendInvite(event: SubmitEvent) {
    event.preventDefault();
    if (inviting) return;
    inviting = true;
    inviteError = '';
    try {
      const res = await api.users.invite({
        email: inviteForm.email.trim().toLowerCase(),
        full_name: inviteForm.full_name.trim() || null,
        role: inviteForm.role,
        note: inviteForm.note.trim() || null,
        send_email: inviteForm.send_email,
        origin: location.origin
      });
      made = { link: res.data.link, emailed: res.data.emailed, email: res.data.invite.email, role: res.data.invite.role_name };
      invites = [res.data.invite, ...invites.filter((i) => !(i.email === res.data.invite.email && i.state === 'pending'))];
    } catch (err) {
      inviteError = errorText(err, 'Unable to create the invitation.');
    } finally {
      inviting = false;
    }
  }

  async function renew(invite: Invite) {
    try {
      const res = await api.users.renewInvite(invite.id, { send_email: false, origin: location.origin });
      made = { link: res.data.link, emailed: false, email: invite.email, role: invite.role_name, renewed: true };
      copied = false;
      inviteOpen = true;
      invites = invites.map((i) => (i.id === invite.id ? res.data.invite : i.email === invite.email && i.state === 'pending' ? { ...i, state: 'revoked' } : i));
    } catch (err) {
      toast(errorText(err, 'Unable to make a new link.'), 'error');
    }
  }

  async function copyLink() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.link);
      copied = true;
    } catch {
      toast('Copy did not work here. Select the link and copy it.', 'error');
    }
  }

  let revoking = $state<Invite | null>(null);
  async function revoke() {
    const invite = revoking;
    revoking = null;
    if (!invite) return;
    try {
      await api.users.revokeInvite(invite.id);
      invites = invites.map((i) => (i.id === invite.id ? { ...i, state: 'revoked', revoked_at: new Date().toISOString() } : i));
      toast(`Invitation for ${invite.email} cancelled.`);
    } catch (err) {
      toast(errorText(err, 'Unable to cancel the invitation.'), 'error');
    }
  }

  /* Add or edit a user */
  let editing = $state<User | null>(null);
  let userOpen = $state(false);
  let userForm = $state({ full_name: '', email: '', phone: '', role: '', password: '', is_active: true });
  let savingUser = $state(false);
  let userError = $state('');

  function openCreate() {
    editing = null;
    userForm = { full_name: '', email: '', phone: '', role: assignable.find((r) => r.key === 'viewer')?.key ?? assignable[0]?.key ?? '', password: '', is_active: true };
    userError = '';
    userOpen = true;
  }

  function openEdit(u: User) {
    editing = u;
    userForm = { full_name: u.full_name, email: u.email, phone: u.phone ?? '', role: u.role, password: '', is_active: u.is_active };
    userError = '';
    userOpen = true;
  }

  async function saveUser(event: SubmitEvent) {
    event.preventDefault();
    if (savingUser) return;
    if (!editing && userForm.password.length < 10) { userError = 'Use at least 10 characters for the password.'; return; }
    savingUser = true;
    userError = '';
    const body: Record<string, unknown> = {
      full_name: userForm.full_name.trim(),
      email: userForm.email.trim().toLowerCase(),
      phone: userForm.phone.trim() || null
    };
    if (!editing || editing.role !== userForm.role) body.role = userForm.role;
    try {
      if (editing) {
        await api.users.update(editing.id, body);
        toast(`${body.full_name} saved.`);
      } else {
        await api.users.create({ ...body, role: userForm.role, password: userForm.password, is_active: true });
        toast(`${body.full_name} can sign in now.`);
      }
      userOpen = false;
      await load();
    } catch (err) {
      userError = errorText(err, 'Unable to save.');
    } finally {
      savingUser = false;
    }
  }

  /* Password, status, removal */
  let pwUser = $state<User | null>(null);
  let newPassword = $state('');
  let savingPassword = $state(false);
  async function savePassword(event: SubmitEvent) {
    event.preventDefault();
    if (!pwUser || savingPassword) return;
    if (newPassword.length < 10) { toast('Use at least 10 characters.', 'error'); return; }
    savingPassword = true;
    try {
      await api.users.updatePassword(pwUser.id, { password: newPassword });
      toast(`New password set for ${pwUser.full_name}. Tell them in person or by phone.`);
      pwUser = null;
      newPassword = '';
    } catch (err) {
      toast(errorText(err, 'Unable to set the password.'), 'error');
    } finally {
      savingPassword = false;
    }
  }

  async function toggleActive(u: User) {
    try {
      await api.users.updateStatus(u.id, { is_active: !u.is_active });
      toast(u.is_active ? `${u.full_name} can no longer sign in.` : `${u.full_name} can sign in again.`);
      await load();
    } catch (err) {
      toast(errorText(err, 'Unable to change access.'), 'error');
    }
  }

  let removing = $state<User | null>(null);
  async function remove() {
    const u = removing;
    removing = null;
    if (!u) return;
    try {
      await api.users.remove(u.id);
      toast(`${u.full_name} removed.`);
      await load();
    } catch (err) {
      toast(errorText(err, 'Unable to remove.'), 'error');
    }
  }

  onMount(load);

  const field = 'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:bg-sand/30';
  const labelText = 'text-xs font-medium text-ink/60';
  const card = 'rounded-xl border border-ink/10 bg-surface shadow-sm';
  const linkButton = 'text-sm font-medium text-forest hover:underline disabled:text-ink/35 disabled:no-underline';
  const th = 'px-4 py-2.5 text-xs font-medium text-ink/55';
</script>

<ToastStack {toasts} on:dismiss={(e) => (toasts = toasts.filter((t) => t.id !== e.detail))} />

<section class="grid gap-6">
  <header class="flex w-full flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div class="max-w-3xl">
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Users & invites</h1>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        Invite people with the role that fits their work. They set their own password from the link.
        What each role can see and change is on <a href="/admin/roles" class="font-medium text-forest hover:underline">Roles & permissions</a>.
      </p>
    </div>
    {#if canInvite}
      <div class="flex shrink-0 items-center gap-5 whitespace-nowrap md:ml-auto">
        <button type="button" class={linkButton} onclick={openCreate}>Add with a password</button>
        <AdminButton on:click={openInvite}><UserPlus size={16} /> Invite someone</AdminButton>
      </div>
    {/if}
  </header>

  {#if loading}
    <LoadingState message="Loading users..." />
  {:else if loadError}
    <ErrorState message={loadError} />
  {:else}
    {#if openInvites.length}
      <section class={card} aria-labelledby="open-invites">
        <div class="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 sm:px-5">
          <h2 id="open-invites" class="flex items-center gap-2.5 text-base font-semibold text-ink"><span class="grid size-7 place-items-center rounded-md bg-[#f6d21b]/60 text-[#2b2722]"><MailOpen size={15} /></span>Waiting to join</h2>
          <p class="text-xs text-ink/55">Links work once and expire after 7 days.</p>
        </div>
        <ul class="mt-2 divide-y divide-ink/5">
          {#each openInvites as i (i.id)}
            <li class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-5">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-ink">{i.full_name || i.email}</p>
                <p class="truncate text-xs text-ink/55">{#if i.full_name}{i.email} · {/if}{i.role_name} · until {dateTime(i.expires_at)}{#if i.invited_by_name} · from {i.invited_by_name}{/if}</p>
              </div>
              {#if canInvite && withinMine(i.role)}
                <div class="flex gap-4">
                  <button type="button" class={linkButton} onclick={() => renew(i)}>New link</button>
                  <button type="button" class="text-sm font-medium text-destructive hover:underline" onclick={() => (revoking = i)}>Cancel</button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class={card} aria-labelledby="people">
      <div class="flex flex-wrap items-end justify-between gap-3 px-4 pt-4 sm:px-5">
        <h2 id="people" class="text-base font-semibold text-ink">Team <span class="font-normal text-ink/50">{users.length}</span></h2>
        <div class="flex flex-wrap gap-2">
          <label class="relative w-56">
            <span class="sr-only">Search people</span>
            <Search size={15} class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink/40" />
            <input class="{field} pl-8" type="search" placeholder="Name or email" bind:value={search} />
          </label>
          <label class="w-44">
            <span class="sr-only">Role</span>
            <select class={field} bind:value={roleFilter}>
              <option value="all">All roles</option>
              {#each roles as r (r.key)}<option value={r.key}>{r.name}</option>{/each}
            </select>
          </label>
          <label class="w-36">
            <span class="sr-only">Access</span>
            <select class={field} bind:value={statusFilter}>
              <option value="all">Everyone</option>
              <option value="true">Can sign in</option>
              <option value="false">Turned off</option>
            </select>
          </label>
        </div>
      </div>

      {#if shown.length}
        <div class="mt-3 overflow-x-auto">
          <table class="w-full min-w-[46rem] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b border-ink/10">
                <th scope="col" class={th}>Person</th>
                <th scope="col" class={th}>Role</th>
                <th scope="col" class={th}>Access</th>
                <th scope="col" class={th}>Last sign-in</th>
                <th scope="col" class="{th} text-right"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {#each shown as u (u.id)}
                <tr class="border-b border-ink/5 last:border-0">
                  <td class="px-4 py-3">
                    <div class="flex items-center gap-3">
                      <span class="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold {u.is_active ? tint(u.id) : 'bg-ink/5 text-ink/40'}">{initials(u.full_name)}</span>
                      <div class="min-w-0">
                        <p class="font-medium text-ink">{u.full_name}{#if isSelf(u)}<span class="ml-1.5 font-normal text-ink/45">you</span>{/if}</p>
                        <p class="text-xs text-ink/55">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td class="px-4 py-3 text-ink/80">
                    {#if can('roles.view')}<a href={`/admin/roles?role=${u.role}`} class="hover:underline">{roleName(u.role)}</a>{:else}{roleName(u.role)}{/if}
                  </td>
                  <td class="px-4 py-3">{#if u.is_active}<span class="text-ink/80">Can sign in</span>{:else}<span class="text-clay">Turned off</span>{/if}</td>
                  <td class="px-4 py-3 text-ink/65">{date(u.last_login_at) || 'Never'}</td>
                  <td class="px-4 py-3">
                    {#if canManage(u)}
                      <div class="flex justify-end gap-4 whitespace-nowrap">
                        <button type="button" class={linkButton} onclick={() => openEdit(u)}>Edit</button>
                        <button type="button" class={linkButton} onclick={() => { pwUser = u; newPassword = ''; }}>Password</button>
                        {#if !isSelf(u)}
                          <button type="button" class={linkButton} onclick={() => toggleActive(u)}>{u.is_active ? 'Turn off' : 'Turn on'}</button>
                          {#if canDelete}<button type="button" class="text-sm font-medium text-destructive hover:underline" onclick={() => (removing = u)}>Remove</button>{/if}
                        {/if}
                      </div>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <p class="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-ink/55 sm:px-5"><PawPrint size={20} class="text-ink/30" />No tracks here. Nobody matches that search.</p>
      {/if}
    </section>

    {#if pastInvites.length}
      <details class="{card} px-4 py-3 sm:px-5">
        <summary class="cursor-pointer text-sm font-medium text-ink/70">Earlier invitations, last 30 days ({pastInvites.length})</summary>
        <ul class="mt-2 divide-y divide-ink/5">
          {#each pastInvites as i (i.id)}
            <li class="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5 text-sm">
              <span class="min-w-0 truncate text-ink/80">{i.full_name || i.email} <span class="text-ink/50">· {i.role_name}</span></span>
              <span class="flex items-center gap-4 text-xs text-ink/55">
                {#if i.state === 'accepted'}Joined {date(i.accepted_at)}{:else if i.state === 'revoked'}Cancelled{:else}Expired {date(i.expires_at)}{/if}
                {#if i.state !== 'accepted' && canInvite && withinMine(i.role)}<button type="button" class={linkButton} onclick={() => renew(i)}>Invite again</button>{/if}
              </span>
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  {/if}
</section>

{#if inviteOpen}
  <CmsDialog.Root open={true} onOpenChange={(next) => { if (!next) inviteOpen = false; }}>
    <CmsDialog.Content class="max-h-[92dvh] overflow-y-auto" style="width:min(calc(100vw - 2rem),34rem);max-width:none">
      {#if made}
        <span class="grid size-12 place-items-center rounded-full bg-[#f6d21b] text-[#2b2722] shadow-[0_8px_22px_rgb(246_210_27/0.4)]" aria-hidden="true"><KeyRound size={22} /></span>
        <CmsDialog.Title>{made.renewed ? 'New link ready' : made.emailed ? 'Invitation sent' : 'Invitation ready'}</CmsDialog.Title>
        <CmsDialog.Description>
          {#if made.emailed}We emailed {made.email} a link to join as {made.role}. You can also send them this link yourself.
          {:else}Send this link to {made.email} by email or WhatsApp. They join as {made.role}.{/if}
          {#if made.renewed} Earlier links for them no longer work.{/if}
        </CmsDialog.Description>
        <div class="mt-2 grid gap-2">
          <label class="grid gap-1">
            <span class={labelText}>Invitation link</span>
            <input class="{field} font-mono text-xs" readonly value={made.link} onfocus={(e) => e.currentTarget.select()} />
          </label>
          <p class="text-xs text-ink/55">It is shown only now, works once, and expires in 7 days. Lost it? Use New link.</p>
        </div>
        <CmsDialog.Footer class="mt-4">
          <AdminButton variant="secondary" on:click={() => (inviteOpen = false)}>Done</AdminButton>
          <AdminButton on:click={copyLink}>{#if copied}<Check size={16} /> Copied{:else}<Copy size={16} /> Copy link{/if}</AdminButton>
        </CmsDialog.Footer>
      {:else}
        <span class="grid size-12 place-items-center rounded-full bg-[#f6d21b] text-[#2b2722] shadow-[0_8px_22px_rgb(246_210_27/0.4)]" aria-hidden="true"><UserPlus size={22} /></span>
        <CmsDialog.Title>Invite someone</CmsDialog.Title>
        <CmsDialog.Description>They get a link to set their own password and start with this role.</CmsDialog.Description>
        <form class="mt-2 grid gap-4" onsubmit={sendInvite}>
          <div class="grid gap-4 sm:grid-cols-2">
            <label class="grid gap-1">
              <span class={labelText}>Email</span>
              <input class={field} type="email" required autocomplete="off" bind:value={inviteForm.email} placeholder="name@key2africasafaris.com" />
            </label>
            <label class="grid gap-1">
              <span class={labelText}>Name <span class="font-normal text-ink/45">(optional)</span></span>
              <input class={field} autocomplete="off" maxlength="120" bind:value={inviteForm.full_name} />
            </label>
          </div>
          <label class="grid gap-1">
            <span class={labelText}>Role</span>
            <select class={field} bind:value={inviteForm.role} required>
              {#each assignable as r (r.key)}<option value={r.key}>{r.name}</option>{/each}
            </select>
          </label>
          {#if roleOf(inviteForm.role)}
            {@const access = roleAccess(inviteForm.role)}
            <div class="rounded-lg bg-sand/35 px-3.5 py-3 text-sm leading-6 text-ink/75">
              {#if roleOf(inviteForm.role)?.description}<p>{roleOf(inviteForm.role)?.description}</p>{/if}
              {#if access?.edit.length}<p><span class="font-medium text-ink">Can change:</span> {access.edit.join(', ')}</p>{/if}
              {#if access?.view.length}<p><span class="font-medium text-ink">Can view:</span> {access.view.join(', ')}</p>{/if}
              {#if access && !access.edit.length && !access.view.length}<p>This role has no access yet.</p>{/if}
              {#if can('roles.view')}<a href={`/admin/roles?role=${inviteForm.role}`} class="font-medium text-forest hover:underline">Change what this role can do</a>{/if}
            </div>
          {/if}
          <label class="grid gap-1">
            <span class={labelText}>Note for them <span class="font-normal text-ink/45">(optional)</span></span>
            <textarea class="{field} h-auto min-h-16 py-2" rows="2" maxlength="500" bind:value={inviteForm.note} placeholder="You'll keep the Serengeti camp rates up to date."></textarea>
          </label>
          <label class="inline-flex items-center gap-2 text-sm text-ink/80">
            <input type="checkbox" class="size-4" bind:checked={inviteForm.send_email} />
            Email them the invitation
          </label>
          {#if inviteError}<p class="text-sm text-destructive" role="alert">{inviteError}</p>{/if}
          <CmsDialog.Footer>
            <AdminButton variant="secondary" type="button" on:click={() => (inviteOpen = false)}>Cancel</AdminButton>
            <AdminButton type="submit" disabled={inviting || !inviteForm.role}>{inviting ? 'Creating…' : inviteForm.send_email ? 'Send invitation' : 'Create link'}</AdminButton>
          </CmsDialog.Footer>
        </form>
      {/if}
    </CmsDialog.Content>
  </CmsDialog.Root>
{/if}

{#if userOpen}
  <CmsDialog.Root open={true} onOpenChange={(next) => { if (!next) userOpen = false; }}>
    <CmsDialog.Content class="max-h-[92dvh] overflow-y-auto" style="width:min(calc(100vw - 2rem),34rem);max-width:none">
      <CmsDialog.Title>{editing ? editing.full_name : 'Add with a password'}</CmsDialog.Title>
      <CmsDialog.Description>
        {editing ? 'Details and role. People get a role change within a minute.' : 'For someone you will give the password to yourself. Inviting is usually better: they choose their own.'}
      </CmsDialog.Description>
      <form class="mt-2 grid gap-4" onsubmit={saveUser}>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="grid gap-1">
            <span class={labelText}>Name</span>
            <input class={field} required minlength="2" maxlength="120" bind:value={userForm.full_name} />
          </label>
          <label class="grid gap-1">
            <span class={labelText}>Email</span>
            <input class={field} type="email" required bind:value={userForm.email} />
          </label>
          <label class="grid gap-1">
            <span class={labelText}>Phone <span class="font-normal text-ink/45">(optional)</span></span>
            <input class={field} type="tel" maxlength="40" bind:value={userForm.phone} />
          </label>
          <label class="grid gap-1">
            <span class={labelText}>Role</span>
            <select class={field} bind:value={userForm.role} disabled={!!editing && isSelf(editing)} title={editing && isSelf(editing) ? 'You cannot change your own role.' : undefined}>
              {#each roles.filter((r) => withinMine(r.key) || r.key === userForm.role) as r (r.key)}<option value={r.key} disabled={!withinMine(r.key)}>{r.name}</option>{/each}
            </select>
          </label>
          {#if !editing}
            <label class="grid gap-1 sm:col-span-2">
              <span class={labelText}>Password</span>
              <input class={field} type="password" autocomplete="new-password" required minlength="10" bind:value={userForm.password} />
              <span class="text-xs text-ink/55">At least 10 characters.</span>
            </label>
          {/if}
        </div>
        {#if userError}<p class="text-sm text-destructive" role="alert">{userError}</p>{/if}
        <CmsDialog.Footer>
          <AdminButton variant="secondary" type="button" on:click={() => (userOpen = false)}>Cancel</AdminButton>
          <AdminButton type="submit" disabled={savingUser}>{savingUser ? 'Saving…' : editing ? 'Save' : 'Add person'}</AdminButton>
        </CmsDialog.Footer>
      </form>
    </CmsDialog.Content>
  </CmsDialog.Root>
{/if}

{#if pwUser}
  <CmsDialog.Root open={true} onOpenChange={(next) => { if (!next) pwUser = null; }}>
    <CmsDialog.Content style="width:min(calc(100vw - 2rem),26rem);max-width:none">
      <CmsDialog.Title>New password for {pwUser.full_name}</CmsDialog.Title>
      <CmsDialog.Description>Their current password stops working. Tell them the new one in person or by phone.</CmsDialog.Description>
      <form class="mt-2 grid gap-4" onsubmit={savePassword}>
        <label class="grid gap-1">
          <span class={labelText}>Password</span>
          <input class={field} type="password" autocomplete="new-password" required minlength="10" bind:value={newPassword} />
          <span class="text-xs text-ink/55">At least 10 characters.</span>
        </label>
        <CmsDialog.Footer>
          <AdminButton variant="secondary" type="button" on:click={() => (pwUser = null)}>Cancel</AdminButton>
          <AdminButton type="submit" disabled={savingPassword}>{savingPassword ? 'Saving…' : 'Set password'}</AdminButton>
        </CmsDialog.Footer>
      </form>
    </CmsDialog.Content>
  </CmsDialog.Root>
{/if}

<ConfirmModal
  open={!!revoking}
  title="Cancel this invitation?"
  message={`The link sent to ${revoking?.email ?? ''} will stop working.`}
  on:confirm={revoke}
  on:cancel={() => (revoking = null)}
/>
<ConfirmModal
  open={!!removing}
  title={`Remove ${removing?.full_name ?? ''}?`}
  message="They lose access to the CMS straight away. Their past changes stay in the audit log."
  on:confirm={remove}
  on:cancel={() => (removing = null)}
/>
