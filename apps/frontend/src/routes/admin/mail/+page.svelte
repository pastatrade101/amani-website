<script lang="ts">
  /*
   * CMS → Mail: the business's own mailboxes (IMAP/SMTP), synced on the
   * server. Left: one inbox across the mailboxes, and each mailbox's folders.
   * Middle: conversations (threaded by Message-ID, In-Reply-To and References,
   * never by subject), with search and bulk actions. Right: the conversation.
   * What is done here (read, flag, archive, move, delete) is written back to
   * the mailbox; what is done in webmail or on a phone shows up here.
   * Ported from Zamunda's mail app; no AI reads any of it.
   */
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { replaceState } from '$app/navigation';
  import {
    Archive,
    CircleAlert,
    FileText,
    Files,
    Flag,
    ChevronDown,
    ChevronRight,
    Folder as FolderIcon,
    Inbox,
    Link2,
    ListFilter,
    Mail,
    MailOpen,
    Menu,
    Paperclip,
    PenLine,
    RefreshCw,
    Search,
    Send,
    Settings,
    ShieldAlert,
    Trash2,
    UserRound,
    X
  } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import { can, session } from '$lib/admin/access.svelte';
  import {
    BOXES,
    errorText,
    isNotSetUp,
    maybeSent,
    shortWhen,
    type Box,
    type MailAction,
    type MailAssignee,
    type MailOverview,
    type MailTemplate,
    type OutboxItem,
    type ThreadSummary
  } from '$lib/admin/mail';
  import Composer, { type ComposeStart } from '$lib/admin/components/admin/mail/Composer.svelte';
  import ThreadPane from '$lib/admin/components/admin/mail/ThreadPane.svelte';
  import MailConfirm from '$lib/admin/components/admin/mail/MailConfirm.svelte';
  import MailNotReady from '$lib/admin/components/admin/mail/MailNotReady.svelte';
  import { ask } from '$lib/admin/components/admin/mail/confirm.svelte';
  import { btnGold, btnSecondary, btnSm, btnSmGhost, btnSmPrimary, card, field, fieldSm, iconBtn, tag, type Tone } from '$lib/admin/components/admin/mail/ui';
  import ToastStack from '$lib/admin/components/admin/ToastStack.svelte';

  type Toast = { id: string; message: string; type: 'error' | 'success' };

  // ── the page's data ─────────────────────────────────────────────────────
  let phase = $state<'loading' | 'ready' | 'not_set_up' | 'error'>('loading');
  let loadError = $state('');
  let overview = $state<MailOverview>({ configured: true, can_send: false, accounts: [], folders: [], outbox: {} });
  let templates = $state<MailTemplate[]>([]);
  let assignees = $state<MailAssignee[]>([]);
  const accounts = $derived(overview.accounts);
  const sendable = $derived(accounts.filter((a) => a.can_send));
  const canManage = $derived(overview.can_manage ?? can('mail.manage'));
  const me = $derived({ id: session.user?.sub ?? '', name: session.user?.name ?? '' });

  let toasts = $state<Toast[]>([]);
  /** Mailboxes whose own folders are unfolded in the rail (the boxes above already cover Inbox, Sent…). */
  let openAccounts = $state<Set<string>>(new Set());
  function toggleAccount(id: string) {
    const next = new Set(openAccounts);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    openAccounts = next;
  }
  function toast(message: string, type: Toast['type'] = 'success') {
    const id = crypto.randomUUID();
    toasts = [{ id, message, type }, ...toasts].slice(0, 4);
    setTimeout(() => (toasts = toasts.filter((t) => t.id !== id)), type === 'error' ? 7000 : 4000);
  }

  // ── where we are ────────────────────────────────────────────────────────
  const params = page.url.searchParams;
  const startBox = params.get('box') as Box | null;
  let box = $state<Box>(startBox && BOXES.some((b) => b.box === startBox) ? startBox : 'inbox');
  let folderId = $state<string | null>(params.get('folder'));
  let current = $state<string | null>(params.get('t'));
  let q = $state(params.get('q') ?? '');
  let filtersOpen = $state(false);
  const blankFilters = () => ({ from: '', to: '', subject: '', attachment: '', after: '', before: '', unread: false, flagged: false, has_attachments: false, status: '' });
  let filters = $state(blankFilters());
  const activeFilters = $derived(Object.values(filters).filter((v) => v !== '' && v !== false).length);

  let threads = $state<ThreadSummary[]>([]);
  let next = $state<string | null>(null);
  let loading = $state(true);
  let listError = $state<string | null>(null);
  let picked = $state<Set<string>>(new Set());
  let railOpen = $state(false);
  let threadVersion = $state(0);

  const folder = $derived(folderId ? (overview.folders.find((f) => f.id === folderId) ?? null) : null);
  const viewName = $derived(
    folder ? `${folder.name} · ${accounts.find((a) => a.id === folder.account_id)?.display_name ?? ''}` : (BOXES.find((b) => b.box === box)?.label ?? 'Inbox')
  );
  const viewUse = $derived(folder ? folder.special_use : ['inbox', 'sent', 'drafts', 'archive', 'junk', 'trash'].includes(box) ? box : null);
  const unreadInbox = $derived(accounts.reduce((s, a) => s + (a.unread ?? 0), 0));

  function syncUrl() {
    const url = new URL(page.url.href);
    for (const k of ['box', 'folder', 't', 'q']) url.searchParams.delete(k);
    if (folderId) url.searchParams.set('folder', folderId);
    else if (box !== 'inbox') url.searchParams.set('box', box);
    if (q.trim()) url.searchParams.set('q', q.trim());
    if (current) url.searchParams.set('t', current);
    try {
      replaceState(url, page.state);
    } catch {
      // Before the router is ready; the address catches up on the next change.
    }
  }

  async function loadPage() {
    phase = 'loading';
    loadError = '';
    try {
      const o = await api.mail.overview();
      overview = o.data;
      const [t, p] = await Promise.all([
        api.mail.templates().catch(() => null),
        api.mail.assignees().catch(() => null)
      ]);
      templates = t?.data?.templates ?? [];
      assignees = p?.data?.people ?? [];
      phase = 'ready';
      if (overview.accounts.length) void loadThreads();
    } catch (e) {
      if (isNotSetUp(e)) phase = 'not_set_up';
      else {
        loadError = errorText(e, 'Mail could not be loaded. Check the connection and try again.');
        phase = 'error';
      }
    }
  }

  let ctrl: AbortController | null = null;
  async function loadThreads(o: { more?: boolean; quiet?: boolean } = {}) {
    ctrl?.abort();
    const mine = (ctrl = new AbortController());
    if (!o.quiet) loading = true;
    listError = null;
    try {
      const r = await api.mail.threads(
        {
          box: folderId ? 'all' : box,
          folder_id: folderId,
          q: q.trim(),
          from: filters.from.trim(),
          to: filters.to.trim(),
          subject: filters.subject.trim(),
          attachment: filters.attachment.trim(),
          after: filters.after,
          before: filters.before,
          unread: filters.unread || undefined,
          flagged: filters.flagged || undefined,
          has_attachments: filters.has_attachments || undefined,
          status: filters.status,
          cursor: o.more ? next : undefined,
          limit: 40
        },
        mine.signal
      );
      const got = r.data?.threads ?? [];
      threads = o.more ? [...threads, ...got.filter((t) => !threads.some((x) => x.id === t.id))] : got;
      next = r.data?.next_cursor ?? null;
      if (!o.more) picked = new Set([...picked].filter((id) => threads.some((t) => t.id === id)));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') listError = errorText(e, 'The conversations could not be loaded.');
    } finally {
      if (ctrl === mine) loading = false;
    }
  }

  async function refreshOverview() {
    try {
      overview = (await api.mail.overview()).data;
    } catch {
      // The next poll tries again.
    }
  }

  function changed() {
    void refreshOverview();
    void loadThreads({ quiet: true });
  }

  function choose(b: Box) {
    box = b;
    folderId = null;
    current = null;
    picked = new Set();
    railOpen = false;
    syncUrl();
    void loadThreads();
  }
  function chooseFolder(id: string) {
    folderId = id;
    current = null;
    picked = new Set();
    railOpen = false;
    syncUrl();
    void loadThreads();
  }
  function openThread(id: string) {
    current = id;
    syncUrl();
  }
  function closeThread() {
    current = null;
    syncUrl();
  }

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  function searchSoon() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      syncUrl();
      void loadThreads();
    }, 300);
  }
  function clearFilters() {
    filters = blankFilters();
    q = '';
    syncUrl();
    void loadThreads();
  }

  onMount(() => {
    void loadPage();
    // New mail arrives through the server's sync (IMAP IDLE or polling); the page looks again every 45 seconds.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && phase === 'ready' && accounts.length) changed();
    }, 45_000);
    const onVisible = () => document.visibilityState === 'visible' && phase === 'ready' && accounts.length && changed();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      clearTimeout(searchTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });

  // ── bulk actions ────────────────────────────────────────────────────────
  const allPicked = $derived(threads.length > 0 && threads.every((t) => picked.has(t.id)));
  function togglePick(id: string) {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    picked = n;
  }
  async function bulk(action: MailAction, done: string) {
    const ids = [...picked];
    if (!ids.length) return;
    if (
      action === 'delete' &&
      !(await ask(`Delete ${ids.length} conversation${ids.length === 1 ? '' : 's'} for good? They are removed from the mailbox on the server too. This cannot be undone.`, {
        title: 'Delete for good',
        confirmLabel: 'Delete for good',
        danger: true
      }))
    )
      return;
    try {
      await api.mail.act({ action, thread_ids: ids, ...(folderId ? { from_folder_id: folderId } : {}) });
      picked = new Set();
      if (current && ids.includes(current) && !['read', 'unread', 'flag', 'unflag'].includes(action)) current = null;
      toast(done);
      changed();
      threadVersion++;
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  // ── accounts ────────────────────────────────────────────────────────────
  async function syncNow(id: string) {
    try {
      await api.mail.syncAccount(id);
      toast('Checking the mailbox now. New mail appears in a moment.');
      setTimeout(changed, 4000);
      setTimeout(changed, 12000);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  const statusDot = (s: string) => (s === 'connected' ? 'bg-emerald-500' : s === 'error' ? 'bg-red-500' : s === 'paused' ? 'bg-ink/25' : 'bg-amber-400');
  const statusWord = (s: string) => (s === 'connected' ? 'Connected' : s === 'error' ? 'Needs attention' : s === 'paused' ? 'Paused' : 'Connecting');
  const FOLDER_ICON: Record<string, typeof Inbox> = { inbox: Inbox, sent: Send, drafts: FileText, archive: Archive, junk: ShieldAlert, trash: Trash2 };
  const BOX_ICON: Record<Box, typeof Inbox> = { inbox: Inbox, flagged: Flag, assigned: UserRound, drafts: FileText, sent: Send, archive: Archive, junk: ShieldAlert, trash: Trash2, all: Files };

  // ── writing ─────────────────────────────────────────────────────────────
  let composeStart = $state<ComposeStart | null>(null);
  function compose() {
    const a = sendable.find((x) => x.is_default) ?? sendable[0];
    if (!a) return;
    composeStart = { mode: 'new', account_id: a.id, thread_id: null, to: [], cc: [], bcc: [], subject: '', quote: '', forward_attachments: [] };
  }

  /** Queued → sent or not sent. "Sent" only once the outbox says the mail server accepted it. */
  async function watchSend(id: string) {
    toast('Sending…');
    changed();
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, i < 4 ? 1500 : 4000));
      try {
        const { data } = await api.mail.outbox();
        const o = data.items.find((x) => x.id === id);
        if (o?.status === 'sent') {
          toast(o.error ? `Sent. ${o.error}` : 'Sent.');
          changed();
          threadVersion++;
          return;
        }
        if (o?.status === 'failed') {
          toast(`Not sent: ${o.error ?? 'the mail server refused it'}. Open the Outbox to try again.`, 'error');
          changed();
          threadVersion++;
          return;
        }
      } catch {
        // Keep watching.
      }
    }
    toast('Still in the Outbox; it goes as soon as the mail server answers.');
    changed();
  }

  // ── outbox ──────────────────────────────────────────────────────────────
  let outboxDialog = $state<HTMLDialogElement>();
  let outbox = $state<OutboxItem[]>([]);
  const waiting = $derived((overview.outbox?.queued ?? 0) + (overview.outbox?.sending ?? 0));
  const failedCount = $derived(overview.outbox?.failed ?? 0);
  const draftCount = $derived(overview.outbox?.draft ?? 0);
  async function openOutbox() {
    try {
      outbox = (await api.mail.outbox()).data.items;
      outboxDialog?.showModal();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  async function outboxDo(o: OutboxItem, what: 'retry' | 'cancel' | 'delete' | 'edit') {
    try {
      if (what === 'edit') {
        outboxDialog?.close();
        composeStart = {
          mode: o.mode,
          account_id: o.account_id,
          thread_id: o.thread_id,
          reply_to_message_id: o.reply_to_message_id ?? undefined,
          to: o.to_list,
          cc: o.cc_list,
          bcc: o.bcc_list,
          subject: o.subject,
          quote: '',
          draft_body: o.body_text,
          draft_id: o.id,
          uploads: o.uploads,
          forward_attachments: o.forward_attachment_ids.map((id) => ({ id, filename: 'Forwarded attachment', size_bytes: null }))
        };
        return;
      }
      if (what === 'retry') {
        const maybe = maybeSent(o.error);
        if (
          maybe &&
          !(await ask('This message may already have reached the recipient: the connection broke while it was being sent. Check the Sent folder first. Send it again anyway?', {
            title: 'It may have been sent',
            confirmLabel: 'Send again'
          }))
        )
          return;
        await api.mail.retry(o.id, maybe);
        void watchSend(o.id);
      } else if (what === 'cancel') {
        await api.mail.cancel(o.id);
      } else {
        if (!(await ask('Delete this draft? It is removed here and from the Drafts folder.', { title: 'Delete draft', confirmLabel: 'Delete draft', danger: true }))) return;
        await api.mail.discardDraft(o.id);
      }
      outbox = (await api.mail.outbox()).data.items;
      changed();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  const OUT_STATUS: Record<OutboxItem['status'], { label: string; tone: Tone }> = {
    draft: { label: 'Draft', tone: 'neutral' },
    queued: { label: 'Queued', tone: 'warn' },
    sending: { label: 'Sending', tone: 'warn' },
    sent: { label: 'Sent', tone: 'good' },
    failed: { label: 'Not sent', tone: 'bad' },
    cancelled: { label: 'Cancelled', tone: 'neutral' }
  };
</script>

<svelte:head><title>Mail{unreadInbox ? ` (${unreadInbox})` : ''} | Key2africa CMS</title></svelte:head>

<ToastStack {toasts} on:dismiss={(e) => (toasts = toasts.filter((t) => t.id !== e.detail))} />
<MailConfirm />

<section class="grid gap-5">
  <header class="flex w-full flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div class="max-w-3xl">
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Mail</h1>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">The business mailboxes, read and answered here. Changes sync with the mailbox at its host, so webmail and phones stay the same.</p>
    </div>
    {#if phase === 'ready'}
      <div class="flex shrink-0 items-center gap-3">
        {#if canManage}<a class={btnSecondary} href="/admin/mail/accounts"><Settings size={15} />Mailboxes</a>{/if}
        {#if sendable.length}<button type="button" class={btnGold} onclick={compose}><PenLine size={16} />Compose</button>{/if}
      </div>
    {/if}
  </header>

  {#if phase === 'loading'}
    <div class="mail-shell {card} grid overflow-hidden lg:grid-cols-[14rem_minmax(0,1fr)]" aria-busy="true" aria-label="Loading mail">
      <div class="hidden gap-2 border-r border-ink/10 bg-sand/25 p-3 lg:grid lg:content-start">
        {#each [1, 2, 3, 4, 5, 6] as i (i)}<div class="h-7 animate-pulse rounded-md bg-sand/80"></div>{/each}
      </div>
      <div class="grid content-start gap-px border-r border-ink/10">
        {#each [1, 2, 3, 4, 5, 6] as i (i)}<div class="h-[4.75rem] animate-pulse bg-sand/40"></div>{/each}
      </div>
      <div class="hidden lg:block"></div>
    </div>
  {:else if phase === 'not_set_up'}
    <MailNotReady onretry={loadPage} />
  {:else if phase === 'error'}
    <section class="{card} grid place-items-center gap-3 px-6 py-14 text-center" role="alert">
      <span class="grid size-12 place-items-center rounded-full bg-red-50 text-red-600"><CircleAlert size={22} /></span>
      <h2 class="text-lg font-semibold text-ink">Mail could not be loaded</h2>
      <p class="max-w-md text-sm text-ink/60">{loadError}</p>
      <button type="button" class={btnSecondary} onclick={loadPage}><RefreshCw size={15} />Try again</button>
    </section>
  {:else}
    {#if !overview.configured}
      <p class="{card} flex items-start gap-3 border-amber-200 bg-amber-50/60 p-4 text-sm text-ink/80" role="status">
        <CircleAlert size={18} class="mt-0.5 shrink-0 text-amber-600" />
        Mail is not switched on for this server yet: it needs its encryption key (MAIL_SECRET_KEY) before a mailbox can be connected.
      </p>
    {/if}

    {#if !accounts.length}
      <section class="{card} grid place-items-center gap-3 px-6 py-14 text-center">
        <span class="grid size-12 place-items-center rounded-full bg-[#f6d21b] text-[#2b2722]"><Mail size={22} /></span>
        <h2 class="text-lg font-semibold text-ink">No mailbox here yet</h2>
        <p class="max-w-md text-sm leading-6 text-ink/60">
          {#if canManage}Connect the business mailboxes with their existing settings. Nothing changes at the email host: mail stays where it is and keeps arriving there.{:else}A manager connects the mailboxes and chooses who can read each one.{/if}
        </p>
        {#if canManage}<a class={btnSmPrimary} href="/admin/mail/accounts">Connect a mailbox</a>{/if}
      </section>
    {:else}
      <div class="mail-shell {card} grid overflow-hidden lg:grid-cols-[14rem_minmax(0,1fr)]">
        <!-- Mailboxes and folders -->
        <nav class="{railOpen ? 'flex' : 'hidden'} min-h-0 flex-col overflow-y-auto border-r border-ink/10 bg-sand/25 p-3 lg:flex" aria-label="Mailboxes and folders">
          <ul class="grid gap-0.5">
            {#each BOXES as b (b.box)}
              {@const Icon = BOX_ICON[b.box]}
              {@const on = !folderId && box === b.box}
              <li>
                <button type="button" class="rail-item {on ? 'is-active' : ''}" aria-current={on ? 'page' : undefined} onclick={() => choose(b.box)}>
                  <Icon size={15} /><span class="flex-1 truncate">{b.label}</span>
                  {#if b.box === 'inbox' && unreadInbox}<span class="text-xs font-semibold tabular-nums">{unreadInbox}</span>{/if}
                </button>
              </li>
            {/each}
          </ul>

          {#each accounts as a (a.id)}
            {@const unfolded = openAccounts.has(a.id) || overview.folders.some((f) => f.account_id === a.id && f.id === folderId)}
            <div class="mt-4 border-t border-ink/10 pt-3">
              <div class="mb-1 flex items-center gap-1 pr-1">
                <button type="button" class="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-ink/[0.06]" aria-expanded={unfolded} title={a.status === 'error' && a.last_error ? a.last_error : 'Show this mailbox’s folders'} onclick={() => toggleAccount(a.id)}>
                  {#if unfolded}<ChevronDown size={13} class="shrink-0 text-ink/45" />{:else}<ChevronRight size={13} class="shrink-0 text-ink/45" />{/if}
                  <span class="size-2 shrink-0 rounded-full {statusDot(a.status)}" aria-hidden="true"></span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-xs font-semibold text-ink">{a.display_name}</span>
                    <span class="block truncate text-[11px] text-ink/55">{a.email_address}</span>
                  </span>
                </button>
                <button type="button" class="grid size-7 shrink-0 place-items-center rounded-md text-ink/45 hover:bg-surface hover:text-ink" title="Check for new mail now" aria-label="Check {a.email_address} for new mail now" onclick={() => syncNow(a.id)}><RefreshCw size={13} class={a.syncing ? 'animate-spin' : ''} /></button>
              </div>
              {#if a.status === 'error' && a.last_error}
                <p class="mx-2 mb-2 text-[11px] text-red-700" title={a.last_error}>Needs attention{#if canManage} · <a class="font-semibold text-red-800 underline-offset-2 hover:underline" href="/admin/mail/accounts">Fix</a>{/if}</p>
              {:else if a.status === 'pending'}
                <p class="mx-2 mb-2 text-[11px] text-ink/55">Reading the mailbox for the first time…</p>
              {:else if a.status === 'paused'}
                <p class="mx-2 mb-2 text-[11px] text-ink/55">Paused: no syncing or sending.</p>
              {:else if a.backfill_done === false && a.status === 'connected'}
                <p class="mx-2 mb-2 text-[11px] text-ink/55">Still bringing in older mail…</p>
              {/if}
              {#if unfolded}
              <ul class="grid gap-0.5 pl-3">
                {#each overview.folders.filter((f) => f.account_id === a.id) as f (f.id)}
                  {@const Icon = FOLDER_ICON[f.special_use ?? ''] ?? FolderIcon}
                  <li>
                    <button type="button" class="rail-item {folderId === f.id ? 'is-active' : ''}" aria-current={folderId === f.id ? 'page' : undefined} onclick={() => chooseFolder(f.id)}>
                      <Icon size={14} /><span class="flex-1 truncate">{f.name}</span>
                      {#if f.unread && f.special_use !== 'sent' && f.special_use !== 'trash' && f.special_use !== 'junk'}<span class="text-xs font-semibold tabular-nums">{f.unread}</span>{/if}
                    </button>
                  </li>
                {/each}
              </ul>
              {/if}
            </div>
          {/each}

          <button type="button" class="rail-item mt-4 border-t border-ink/10 pt-3 {waiting || failedCount || draftCount ? '' : 'text-ink/50'}" onclick={openOutbox}>
            <Send size={14} /><span class="flex-1 truncate">Outbox</span>
            {#if failedCount}<span class={tag('bad')}>{failedCount} not sent</span>
            {:else if waiting}<span class={tag('warn')}>{waiting} waiting</span>
            {:else if draftCount}<span class="text-xs text-ink/55 tabular-nums">{draftCount} draft{draftCount === 1 ? '' : 's'}</span>{/if}
          </button>
        </nav>

        <!-- Conversations -->
        <section class="{current ? 'hidden' : 'flex'} min-h-0 flex-col" aria-label="Conversations">
          <div class="grid gap-2 border-b border-ink/10 p-3">
            <div class="flex items-center gap-2">
              <button type="button" class="grid size-9 shrink-0 place-items-center rounded-md border border-ink/10 text-ink/55 lg:hidden" aria-label="Mailboxes and folders" aria-expanded={railOpen} onclick={() => (railOpen = !railOpen)}><Menu size={16} /></button>
              <label class="relative min-w-0 flex-1">
                <span class="sr-only">Search mail</span>
                <Search size={15} class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink/40" />
                <input class="{field} bg-sand/30 pl-8" type="search" placeholder="Search {viewName.toLowerCase()}" bind:value={q} oninput={searchSoon} />
              </label>
              <button type="button" class="relative grid size-9 shrink-0 place-items-center rounded-md border {filtersOpen || activeFilters ? 'border-ink/40 text-ink' : 'border-ink/10 text-ink/55'}" aria-label="Filters" title="Filters" aria-expanded={filtersOpen} onclick={() => (filtersOpen = !filtersOpen)}>
                <ListFilter size={16} />
                {#if activeFilters}<span class="absolute -top-1.5 -right-1.5 grid size-4 place-items-center rounded-full bg-[#38332c] text-[10px] text-white tabular-nums">{activeFilters}</span>{/if}
              </button>
            </div>
            {#if filtersOpen}
              <form class="grid gap-2 rounded-lg bg-sand/40 p-3 text-sm" onsubmit={(e) => { e.preventDefault(); syncUrl(); void loadThreads(); }}>
                <div class="grid grid-cols-2 gap-2">
                  <label class="grid gap-0.5 text-xs text-ink/60"><span>From</span><input class="{fieldSm} w-full" bind:value={filters.from} placeholder="Name or address" /></label>
                  <label class="grid gap-0.5 text-xs text-ink/60"><span>To</span><input class="{fieldSm} w-full" bind:value={filters.to} placeholder="Name or address" /></label>
                  <label class="grid gap-0.5 text-xs text-ink/60"><span>Subject</span><input class="{fieldSm} w-full" bind:value={filters.subject} /></label>
                  <label class="grid gap-0.5 text-xs text-ink/60"><span>Attachment name</span><input class="{fieldSm} w-full" bind:value={filters.attachment} /></label>
                  <label class="grid gap-0.5 text-xs text-ink/60"><span>After</span><input class="{fieldSm} w-full" type="date" bind:value={filters.after} /></label>
                  <label class="grid gap-0.5 text-xs text-ink/60"><span>Before</span><input class="{fieldSm} w-full" type="date" bind:value={filters.before} /></label>
                </div>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink/75">
                  <label class="flex items-center gap-1.5"><input type="checkbox" class="size-3.5 accent-[#38332c]" bind:checked={filters.unread} />Unread</label>
                  <label class="flex items-center gap-1.5"><input type="checkbox" class="size-3.5 accent-[#38332c]" bind:checked={filters.flagged} />Flagged</label>
                  <label class="flex items-center gap-1.5"><input type="checkbox" class="size-3.5 accent-[#38332c]" bind:checked={filters.has_attachments} />Has attachments</label>
                  <label class="flex items-center gap-1.5">
                    Status
                    <select class="{fieldSm} h-7 py-0" bind:value={filters.status}>
                      <option value="">Any</option><option value="open">Open</option><option value="pending">Waiting</option><option value="closed">Done</option>
                    </select>
                  </label>
                </div>
                <div class="flex gap-2">
                  <button class={btnSmPrimary}>Apply</button>
                  <button type="button" class={btnSmGhost} onclick={clearFilters}>Clear</button>
                </div>
              </form>
            {/if}

            <div class="flex min-h-8 items-center gap-2 pl-0.5">
              <input type="checkbox" class="size-4 accent-[#38332c]" aria-label="Select all shown" checked={allPicked} indeterminate={picked.size > 0 && !allPicked} onchange={() => (picked = allPicked ? new Set() : new Set(threads.map((t) => t.id)))} />
              {#if picked.size}
                <span class="text-xs font-semibold text-ink tabular-nums">{picked.size} selected</span>
                <span class="flex flex-1 flex-wrap justify-end gap-0.5">
                  <button type="button" class={iconBtn} title="Mark read" aria-label="Mark read" onclick={() => bulk('read', 'Marked read.')}><MailOpen size={15} /></button>
                  <button type="button" class={iconBtn} title="Mark unread" aria-label="Mark unread" onclick={() => bulk('unread', 'Marked unread.')}><Mail size={15} /></button>
                  <button type="button" class={iconBtn} title="Flag" aria-label="Flag" onclick={() => bulk('flag', 'Flagged.')}><Flag size={15} /></button>
                  {#if viewUse === 'trash' || viewUse === 'junk'}
                    <button type="button" class="{iconBtn} !text-destructive" title="Delete for good" aria-label="Delete for good" onclick={() => bulk('delete', 'Deleted for good.')}><Trash2 size={15} /></button>
                  {:else}
                    {#if viewUse !== 'archive'}<button type="button" class={iconBtn} title="Archive" aria-label="Archive" onclick={() => bulk('archive', 'Archived.')}><Archive size={15} /></button>{/if}
                    <button type="button" class={iconBtn} title="Report junk" aria-label="Move to Junk" onclick={() => bulk('spam', 'Moved to Junk.')}><ShieldAlert size={15} /></button>
                    <button type="button" class={iconBtn} title="Move to Trash" aria-label="Move to Trash" onclick={() => bulk('trash', 'Moved to Trash.')}><Trash2 size={15} /></button>
                  {/if}
                </span>
              {:else}
                <h2 class="flex-1 truncate text-sm font-semibold text-ink">{viewName}</h2>
                <button type="button" class="grid size-7 place-items-center rounded-md text-ink/45 hover:bg-sand/60 hover:text-ink" aria-label="Refresh" title="Refresh" onclick={() => changed()}><RefreshCw size={14} class={loading ? 'animate-spin' : ''} /></button>
              {/if}
            </div>
          </div>

          <div class="min-h-0 flex-1 overflow-y-auto">
            {#if listError}
              <div class="m-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                <span class="flex-1">{listError}</span>
                <button type="button" class="font-medium text-red-800" onclick={() => loadThreads()}>Try again</button>
              </div>
            {:else if loading && !threads.length}
              <ul class="grid gap-px" aria-busy="true" aria-label="Loading conversations">
                {#each [1, 2, 3, 4, 5] as i (i)}<li class="h-[4.75rem] animate-pulse bg-sand/40"></li>{/each}
              </ul>
            {:else if !threads.length}
              <div class="grid place-items-center gap-2 px-6 py-14 text-center text-sm text-ink/55">
                <Inbox size={24} class="text-ink/25" />
                <p>{q || activeFilters ? 'Nothing matches this search.' : box === 'inbox' && !folderId ? 'The inbox is empty.' : 'No conversations here.'}</p>
                {#if q || activeFilters}<button type="button" class="text-xs font-medium text-forest hover:text-ink" onclick={clearFilters}>Clear the search</button>{/if}
              </div>
            {:else}
              <ul aria-label="{viewName}: conversations">
                {#each threads as t (t.id)}
                  {@const unread = t.unread_count > 0}
                  <li class="row relative border-b border-ink/[0.07] {current === t.id ? 'is-current' : ''} {unread ? 'is-unread' : ''} {picked.has(t.id) ? 'is-picked' : ''}">
                    <input type="checkbox" class="absolute top-3 left-3 z-10 size-4 accent-[#38332c] md:top-1/2 md:-translate-y-1/2" aria-label="Select {t.subject || 'conversation'}" checked={picked.has(t.id)} onchange={() => togglePick(t.id)} />
                    <button type="button" class="grid w-full gap-x-4 gap-y-0.5 py-2.5 pr-4 pl-10 text-left md:grid-cols-[13rem_minmax(0,1fr)_auto] md:items-center md:py-2" onclick={() => openThread(t.id)} aria-current={current === t.id ? 'true' : undefined}>
                      <span class="flex min-w-0 items-baseline gap-1.5">
                        <span class="min-w-0 truncate text-sm {unread ? 'font-semibold text-ink' : 'text-ink/75'}">{t.participants.join(', ') || '(no one)'}</span>
                        {#if t.message_count > 1}<span class="shrink-0 text-xs text-ink/50 tabular-nums">{t.message_count}</span>{/if}
                      </span>
                      <span class="min-w-0 truncate text-sm">
                        <span class={unread ? 'font-semibold text-ink' : 'text-ink/80'}>{t.subject || '(no subject)'}</span>
                        {#if t.snippet}<span class="text-ink/45"> – {t.snippet}</span>{/if}
                      </span>
                      <span class="flex items-center gap-1.5 md:justify-end">
                        {#if accounts.length > 1 && !folderId}<span class={tag('neutral')}>{t.account_name}</span>{/if}
                        {#if t.assigned_name}<span class={tag('gold')}>{t.assigned_name}</span>{/if}
                        {#if t.status === 'pending'}<span class={tag('warn')}>Waiting</span>{:else if t.status === 'closed'}<span class={tag('good')}>Done</span>{/if}
                        {#if t.flagged}<Flag size={12} class="shrink-0 text-[#c9a200]" fill="currentColor" aria-label="Flagged" />{/if}
                        {#if t.has_attachments}<Paperclip size={12} class="shrink-0 text-ink/45" aria-label="Has attachments" />{/if}
                        {#if t.links}<Link2 size={12} class="shrink-0 text-ink/60" aria-label="Linked to a booking or quotation" />{/if}
                        <span class="ml-auto shrink-0 text-xs tabular-nums md:ml-1 md:w-14 md:text-right {unread ? 'font-semibold text-ink' : 'text-ink/50'}">{shortWhen(t.last_message_at)}</span>
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
              {#if next}
                <div class="p-3 text-center"><button type="button" class={btnSm} disabled={loading} onclick={() => loadThreads({ more: true })}>{loading ? 'Loading…' : 'Show older'}</button></div>
              {/if}
            {/if}
          </div>
        </section>

        <!-- The conversation -->
        <section class="{current ? 'flex' : 'hidden'} min-h-0 flex-col" aria-label="Conversation">
          {#if current}
            {#key `${current}:${threadVersion}`}
              <ThreadPane
                threadId={current}
                {box}
                {folderId}
                {accounts}
                folders={overview.folders}
                {assignees}
                {me}
                onchange={changed}
                oncompose={(s) => (composeStart = s)}
                onclose={closeThread}
                ontoast={toast}
              />
            {/key}
          {/if}
        </section>
      </div>
    {/if}
  {/if}
</section>

<Composer
  start={composeStart}
  {accounts}
  {templates}
  onclose={() => (composeStart = null)}
  onqueued={(id) => void watchSend(id)}
  onsaved={(text) => { toast(text); changed(); }}
/>

<dialog bind:this={outboxDialog} class="mail-dialog mail-dialog-md" aria-labelledby="outbox-title">
  <div class="flex max-h-[80dvh] flex-col">
    <header class="flex items-start gap-3 border-b border-ink/10 p-5">
      <div class="flex-1">
        <h2 id="outbox-title" class="text-lg font-semibold text-ink">Outbox</h2>
        <p class="text-sm text-ink/60">Your drafts, messages waiting to go, and the last two days of sent mail. "Sent" means the mail server accepted it.</p>
      </div>
      <button type="button" class={iconBtn} aria-label="Close" onclick={() => outboxDialog?.close()}><X size={18} /></button>
    </header>
    <div class="overflow-y-auto">
      {#if outbox.length}
        <ul>
          {#each outbox as o (o.id)}
            <li class="flex flex-wrap items-start gap-3 border-b border-ink/[0.07] px-5 py-3 last:border-0">
              <span class="mt-0.5 {tag(OUT_STATUS[o.status]?.tone ?? 'neutral')}">{OUT_STATUS[o.status]?.label ?? o.status}</span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-ink">{o.subject || '(no subject)'}</p>
                <p class="truncate text-xs text-ink/55">To {o.to_list.map((a) => a.name || a.address).join(', ') || '(no one yet)'} · from {o.account_address} · {shortWhen(o.sent_at ?? o.updated_at)}</p>
                {#if o.error}<p class="mt-1 text-xs {o.status === 'failed' ? 'text-red-700' : 'text-ink/55'}">{o.error}</p>{/if}
              </div>
              <div class="flex gap-1.5">
                {#if o.status === 'draft'}
                  <button type="button" class={btnSm} onclick={() => outboxDo(o, 'edit')}>Edit</button>
                  <button type="button" class={btnSmGhost} onclick={() => outboxDo(o, 'delete')}>Delete</button>
                {:else if o.status === 'failed'}
                  <button type="button" class={btnSm} onclick={() => outboxDo(o, 'retry')}>Try again</button>
                {:else if o.status === 'queued'}
                  <button type="button" class={btnSmGhost} onclick={() => outboxDo(o, 'cancel')}>Cancel</button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="p-8 text-center text-sm text-ink/55">Nothing waiting, and no drafts.</p>
      {/if}
    </div>
  </div>
</dialog>

<style>
  .mail-shell {
    height: calc(100dvh - 15rem);
    min-height: 34rem;
  }
  .rail-item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.625rem;
    border-radius: 0.5rem;
    padding: 0.4rem 0.625rem;
    text-align: left;
    font-size: 0.8125rem;
    color: rgb(var(--c-ink) / 0.8);
  }
  .rail-item:hover {
    background: rgb(var(--c-ink) / 0.06);
    color: rgb(var(--c-ink));
  }
  .rail-item.is-active {
    background: #38332c;
    color: #fff;
    font-weight: 500;
  }
  .rail-item.is-active :global(svg) {
    color: #f6d21b;
  }
  .row:hover {
    background: rgb(var(--c-sand) / 0.45);
  }
  .row.is-picked {
    background: rgb(246 210 27 / 0.12);
  }
  .row.is-current {
    background: rgb(246 210 27 / 0.22);
  }
  .row:not(.is-unread) {
    background-color: color-mix(in srgb, rgb(var(--c-sand)) 18%, transparent);
  }
  .row:not(.is-unread):hover {
    background: rgb(var(--c-sand) / 0.55);
  }
  .row.is-current:not(.is-unread),
  .row.is-picked:not(.is-unread) {
    background: rgb(246 210 27 / 0.18);
  }
</style>
