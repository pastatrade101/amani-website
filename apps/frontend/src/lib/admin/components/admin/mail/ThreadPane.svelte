<script lang="ts">
  /**
   * One conversation: its messages (HTML in sandboxed frames, pictures from
   * the web held back until asked), reply / reply all / forward, the actions
   * that are written back to the mailbox, and the team's side: links to
   * bookings and quotations (by hand, or suggested by exact address), a
   * booking enquiry made from the email, assignment, status and notes.
   */
  import { untrack } from 'svelte';
  import {
    Archive,
    ArrowLeft,
    CircleAlert,
    Download,
    Flag,
    Forward,
    Image as ImageIcon,
    Inbox,
    Link2,
    MailOpen,
    PanelRight,
    Paperclip,
    Pencil,
    Reply,
    ReplyAll,
    ShieldAlert,
    StickyNote,
    Trash2,
    UserPlus,
    X
  } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import { can } from '$lib/admin/access.svelte';
  import {
    errorCode,
    errorDetail,
    errorText,
    fileSize,
    formatAddr,
    forwardSubject,
    longWhen,
    maybeSent,
    replySubject,
    shortAddr,
    shortWhen,
    splitQuoted,
    type Addr,
    type Box,
    type EntityType,
    type MailAccount,
    type MailAction,
    type MailAssignee,
    type MailFolder,
    type MessageView,
    type ThreadDetail,
    type ThreadStatus
  } from '$lib/admin/mail';
  import MailFrame from './MailFrame.svelte';
  import type { ComposeStart } from './Composer.svelte';
  import { ask } from './confirm.svelte';
  import { area, btnPrimary, btnSecondary, btnSm, btnSmGhost, card, field, fieldSm, iconBtn, labelText, tag } from './ui';

  let {
    threadId,
    box,
    folderId,
    accounts,
    folders,
    assignees,
    me,
    onchange,
    oncompose,
    onclose,
    ontoast
  }: {
    threadId: string;
    box: Box;
    folderId: string | null;
    accounts: MailAccount[];
    folders: MailFolder[];
    assignees: MailAssignee[];
    me: { id: string; name: string };
    onchange: () => void;
    oncompose: (s: ComposeStart) => void;
    onclose: () => void;
    ontoast: (text: string, type?: 'success' | 'error') => void;
  } = $props();

  /** Links and team notes, in a side panel opened from the toolbar (closed by default, like Gmail). */
  let sideOpen = $state(false);
  let detail = $state<ThreadDetail | null>(null);
  let loading = $state(true);
  let failed = $state<string | null>(null);
  let images = $state<Set<string>>(new Set());
  let expanded = $state<Set<string>>(new Set());
  let quotes = $state<Set<string>>(new Set());
  let busy = $state<string | null>(null);

  const thread = $derived(detail?.thread ?? null);
  const accountFolders = $derived(thread ? folders.filter((f) => f.account_id === thread.account_id) : []);
  const own = $derived(new Set(accounts.map((a) => a.email_address.toLowerCase())));
  const isOwn = (address: string | null | undefined) => own.has((address ?? '').toLowerCase());
  /** The folder this conversation was opened from, for actions that move it out of there. */
  const contextFolder = $derived.by(() => {
    if (!thread) return undefined;
    if (folderId && accountFolders.some((f) => f.id === folderId)) return folderId;
    if (['inbox', 'sent', 'drafts', 'archive', 'junk', 'trash'].includes(box)) return accountFolders.find((f) => f.special_use === box)?.id;
    return undefined;
  });
  const contextUse = $derived(accountFolders.find((f) => f.id === contextFolder)?.special_use ?? null);
  const flagged = $derived(thread?.messages.some((m) => m.flagged) ?? false);
  const canLink = $derived(can('bookings.view')); // the API asks bookings.view for every link, plus quotations.view for a quotation
  const canEnquire = $derived(can('bookings.view'));

  async function load(id: string, o: { quiet?: boolean } = {}) {
    if (!o.quiet) loading = true;
    failed = null;
    try {
      const r = await api.mail.thread(id, [...images]);
      if (id !== threadId) return;
      detail = r.data;
      if (!o.quiet) {
        // The newest message and every unread one open; the rest show as one line.
        const msgs = r.data.thread.messages;
        expanded = new Set([...msgs.filter((m) => !m.seen).map((m) => m.id), ...(msgs.length ? [msgs.at(-1)!.id] : [])]);
        if (msgs.some((m) => !m.seen && !m.outbound)) void markRead(id);
      }
    } catch (e) {
      failed = errorText(e, 'This conversation could not be opened. Try again.');
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const id = threadId;
    untrack(() => {
      detail = null;
      images = new Set();
      quotes = new Set();
      void load(id);
    });
  });

  async function markRead(id: string) {
    try {
      await api.mail.act({ action: 'read', thread_ids: [id] });
      onchange();
    } catch {
      // Reading still works; the unread mark stays until the next try.
    }
  }

  async function act(action: MailAction, o: { target?: string; from?: string; leaves?: boolean; done?: string } = {}) {
    if (!thread) return;
    busy = action;
    try {
      await api.mail.act({
        action,
        thread_ids: [thread.id],
        ...(o.target ? { target_folder_id: o.target } : {}),
        ...(o.from ? { from_folder_id: o.from } : {})
      });
      onchange();
      if (o.done) ontoast(o.done);
      if (o.leaves) onclose();
      else await load(thread.id, { quiet: true });
    } catch (e) {
      ontoast(errorText(e), 'error');
    } finally {
      busy = null;
    }
  }

  async function deleteForever() {
    if (!(await ask('Delete this conversation for good? It is removed from the mailbox on the server too. This cannot be undone.', { title: 'Delete for good', confirmLabel: 'Delete for good', danger: true }))) return;
    await act('delete', { from: contextFolder, leaves: true, done: 'Deleted for good.' });
  }

  // ── replies ─────────────────────────────────────────────────────────────
  const uniq = (list: Addr[]) => list.filter((a, i) => list.findIndex((b) => b.address === a.address) === i);
  const sender = (m: MessageView) => (m.from_name ? `${m.from_name} <${m.from_address}>` : (m.from_address ?? 'someone'));

  function reply(m: MessageView, mode: 'reply' | 'reply_all') {
    if (!thread) return;
    const mine = m.outbound || isOwn(m.from_address);
    const to = mine ? m.to : m.reply_to.length ? m.reply_to : [{ name: m.from_name ?? '', address: m.from_address ?? '' }];
    const cc =
      mode === 'reply_all'
        ? uniq([...(mine ? [] : m.to), ...m.cc]).filter((a) => !isOwn(a.address) && !to.some((t) => t.address === a.address))
        : [];
    oncompose({
      mode,
      account_id: thread.account_id,
      thread_id: thread.id,
      reply_to_message_id: m.id,
      to: uniq(to.filter((a) => a.address)),
      cc,
      bcc: [],
      subject: replySubject(m.subject || thread.subject),
      quote: `On ${longWhen(m.sent_at ?? m.received_at)}, ${sender(m)} wrote:\n${m.body_text.split('\n').map((l) => `> ${l}`).join('\n')}`,
      forward_attachments: []
    });
  }

  function forward(m: MessageView) {
    if (!thread) return;
    const head = [
      '---------- Forwarded message ----------',
      `From: ${sender(m)}`,
      `Date: ${longWhen(m.sent_at ?? m.received_at)}`,
      `Subject: ${m.subject}`,
      `To: ${m.to.map(formatAddr).join(', ')}`,
      ...(m.cc.length ? [`Cc: ${m.cc.map(formatAddr).join(', ')}`] : [])
    ].join('\n');
    oncompose({
      mode: 'forward',
      account_id: thread.account_id,
      thread_id: thread.id,
      reply_to_message_id: m.id,
      to: [],
      cc: [],
      bcc: [],
      subject: forwardSubject(m.subject || thread.subject),
      quote: `${head}\n\n${m.body_text}`,
      forward_attachments: m.attachments.filter((a) => !a.inline).map((a) => ({ id: a.id, filename: a.filename, size_bytes: a.size_bytes }))
    });
  }

  async function editDraft(outboxId: string) {
    try {
      const { data } = await api.mail.outbox();
      const d = data.items.find((i) => i.id === outboxId && i.status === 'draft');
      if (!d) {
        ontoast('That draft was sent or deleted already.', 'error');
        return;
      }
      const names = new Map(thread?.messages.flatMap((m) => m.attachments.map((a) => [a.id, a] as const)) ?? []);
      oncompose({
        mode: d.mode,
        account_id: d.account_id,
        thread_id: d.thread_id,
        reply_to_message_id: d.reply_to_message_id ?? undefined,
        to: d.to_list,
        cc: d.cc_list,
        bcc: d.bcc_list,
        subject: d.subject,
        quote: '',
        draft_body: d.body_text,
        draft_id: d.id,
        uploads: d.uploads,
        forward_attachments: d.forward_attachment_ids.map((id) => ({ id, filename: names.get(id)?.filename ?? 'Attachment', size_bytes: names.get(id)?.size_bytes ?? null }))
      });
    } catch (e) {
      ontoast(errorText(e), 'error');
    }
  }

  async function showImages(id: string) {
    images = new Set([...images, id]);
    if (thread) await load(thread.id, { quiet: true });
  }

  function toggle(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded = next;
  }

  async function download(a: MessageView['attachments'][number]) {
    busy = `file:${a.id}`;
    try {
      const { blob, filename } = await api.mail.attachment(a.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || a.filename || 'attachment';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      ontoast(errorText(e, 'The attachment could not be downloaded.'), 'error');
    } finally {
      busy = null;
    }
  }

  // ── outbox for this conversation ────────────────────────────────────────
  async function retry(id: string, error: string | null) {
    const maybe = maybeSent(error);
    if (
      maybe &&
      !(await ask('This message may already have reached the recipient: the connection broke while it was being sent. Check the Sent folder first. Send it again anyway?', {
        title: 'It may have been sent',
        confirmLabel: 'Send again'
      }))
    )
      return;
    try {
      await api.mail.retry(id, maybe);
      ontoast('Queued to send again.');
      if (thread) await load(thread.id, { quiet: true });
    } catch (e) {
      ontoast(errorText(e), 'error');
    }
  }

  // ── business links ──────────────────────────────────────────────────────
  let linkType = $state<EntityType>('booking');
  let linkRef = $state('');
  let linkError = $state<string | null>(null);

  async function link(entityType: EntityType, entity: string) {
    if (!thread || !entity.trim()) return;
    busy = 'link';
    linkError = null;
    try {
      const r = await api.mail.link(thread.id, entityType, entity.trim());
      if (detail) detail = { ...detail, links: r.data.links };
      linkRef = '';
      onchange();
      await load(thread.id, { quiet: true });
    } catch (e) {
      linkError = errorText(e);
    } finally {
      busy = null;
    }
  }

  async function unlink(id: string) {
    if (!thread) return;
    try {
      const r = await api.mail.unlink(thread.id, id);
      if (detail) detail = { ...detail, links: r.data.links };
      onchange();
      await load(thread.id, { quiet: true });
    } catch (e) {
      ontoast(errorText(e), 'error');
    }
  }

  // A booking enquiry from the email: only what the person confirms here.
  let leadDialog = $state<HTMLDialogElement>();
  let leadName = $state('');
  let leadEmail = $state('');
  let leadMessage = $state('');
  let leadError = $state<string | null>(null);
  let leadExisting = $state<{ ref: string; label: string } | null>(null);

  function openLead() {
    const first = thread?.messages.find((m) => !m.outbound && !isOwn(m.from_address));
    leadName = first?.from_name ?? '';
    leadEmail = first?.from_address ?? '';
    leadMessage = first ? splitQuoted(first.body_text).body.slice(0, 5000) : '';
    leadError = null;
    leadExisting = null;
    leadDialog?.showModal();
  }

  async function createLead(allowSecond = false) {
    if (!thread) return;
    busy = 'lead';
    leadError = null;
    try {
      const r = await api.mail.makeEnquiry(thread.id, { full_name: leadName, email: leadEmail, message: leadMessage, allow_second: allowSecond });
      leadDialog?.close();
      ontoast(r.data?.reference ? `Booking enquiry ${r.data.reference} made and linked to this conversation.` : 'Booking enquiry made and linked to this conversation.');
      onchange();
      await load(thread.id, { quiet: true });
    } catch (e) {
      if (errorCode(e) === 'open_lead_exists') {
        const d = errorDetail(e) ?? {};
        const pick = (...keys: string[]) => keys.map((k) => d[k]).find((v) => typeof v === 'string' && v) as string | undefined;
        const ref = pick('reference', 'booking_code', 'lead_reference', 'lead_id', 'booking_id', 'id');
        leadExisting = { ref: ref ?? '', label: pick('reference', 'booking_code', 'lead_reference') ?? 'the open enquiry' };
      } else leadExisting = null;
      leadError = errorText(e);
    } finally {
      busy = null;
    }
  }

  // ── shared inbox: status, assignment, notes ─────────────────────────────
  async function update(body: { status?: ThreadStatus; assigned_user_id?: string | null }) {
    if (!thread) return;
    try {
      await api.mail.updateThread(thread.id, body);
      onchange();
      await load(thread.id, { quiet: true });
    } catch (e) {
      ontoast(errorText(e), 'error');
    }
  }

  let note = $state('');
  async function addNote() {
    if (!thread || !note.trim()) return;
    busy = 'note';
    try {
      const r = await api.mail.addNote(thread.id, note);
      if (detail) detail = { ...detail, notes: r.data.notes };
      note = '';
    } catch (e) {
      ontoast(errorText(e), 'error');
    } finally {
      busy = null;
    }
  }

  const ENTITY: Record<string, string> = { booking: 'Booking', quotation: 'Quotation', lead: 'Booking', customer: 'Customer' };
  const initial = (m: MessageView) => (m.from_name || m.from_address || '?').trim().slice(0, 1).toUpperCase();
  const suggestionChips = (s: ThreadDetail['suggestions'][number]) => [
    ...(s.bookings ?? []).map((b) => ({ type: 'booking' as const, id: b.id, label: `Booking ${b.reference ?? b.label ?? ''}`.trim() })),
    ...(s.leads ?? []).map((l) => ({ type: 'booking' as const, id: l.id, label: `Booking ${l.reference}` })),
    ...(s.quotations ?? []).map((q) => ({ type: 'quotation' as const, id: q.id, label: `Quote ${q.reference}` }))
  ];
</script>

<div class="flex h-full min-h-0 flex-col">
  <!-- Toolbar -->
  <div class="flex min-h-12 flex-wrap items-center gap-0.5 border-b border-ink/10 px-2 py-1.5">
    <button type="button" class={iconBtn} title="Back to the list" aria-label="Back to the list" onclick={onclose}><ArrowLeft size={17} /></button>
    <span class="mx-1.5 h-5 w-px bg-ink/10" aria-hidden="true"></span>
    {#if thread}
      {#if contextUse === 'trash'}
        <button type="button" class={iconBtn} title="Move to Inbox" aria-label="Move to Inbox" disabled={!!busy} onclick={() => { const inbox = accountFolders.find((f) => f.special_use === 'inbox'); if (inbox) void act('move', { target: inbox.id, from: contextFolder, leaves: true, done: 'Moved to Inbox.' }); }}><Inbox size={17} /></button>
        <button type="button" class="{iconBtn} text-destructive" title="Delete for good" aria-label="Delete for good" disabled={!!busy} onclick={deleteForever}><Trash2 size={17} /></button>
      {:else}
        {#if contextUse !== 'archive'}
          <button type="button" class={iconBtn} title="Archive" aria-label="Archive" disabled={!!busy} onclick={() => act('archive', { from: contextFolder, leaves: true, done: 'Archived.' })}><Archive size={17} /></button>
        {/if}
        {#if contextUse === 'junk'}
          <button type="button" class={iconBtn} title="Not junk: back to Inbox" aria-label="Not junk" disabled={!!busy} onclick={() => act('not_spam', { leaves: true, done: 'Moved back to Inbox.' })}><Inbox size={17} /></button>
        {:else}
          <button type="button" class={iconBtn} title="Report junk" aria-label="Move to Junk" disabled={!!busy} onclick={() => act('spam', { from: contextFolder, leaves: true, done: 'Moved to Junk.' })}><ShieldAlert size={17} /></button>
        {/if}
        <button type="button" class={iconBtn} title="Move to Trash" aria-label="Move to Trash" disabled={!!busy} onclick={() => act('trash', { leaves: true, done: 'Moved to Trash.' })}><Trash2 size={17} /></button>
      {/if}
      <span class="mx-1.5 h-5 w-px bg-ink/10" aria-hidden="true"></span>
      <button type="button" class={iconBtn} title="Mark unread" aria-label="Mark unread" disabled={!!busy} onclick={() => act('unread', { leaves: true })}><MailOpen size={17} /></button>
      <button type="button" class="{iconBtn} {flagged ? '!text-[#b08d00]' : ''}" title={flagged ? 'Remove flag' : 'Flag'} aria-label={flagged ? 'Remove flag' : 'Flag'} aria-pressed={flagged} disabled={!!busy} onclick={() => act(flagged ? 'unflag' : 'flag')}><Flag size={17} fill={flagged ? 'currentColor' : 'none'} /></button>
      <label class="ml-1">
        <span class="sr-only">Move to folder</span>
        <select class={fieldSm} disabled={!!busy} onchange={(e) => { const el = e.currentTarget; const target = el.value; el.value = ''; if (target) void act('move', { target, from: contextFolder, leaves: true, done: 'Moved.' }); }}>
          <option value="">Move to…</option>
          {#each accountFolders.filter((f) => f.id !== contextFolder) as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
        </select>
      </label>
      <span class="flex-1"></span>
      <label>
        <span class="sr-only">Status</span>
        <select class={fieldSm} value={thread.status} onchange={(e) => update({ status: e.currentTarget.value as ThreadStatus })}>
          <option value="open">Open</option>
          <option value="pending">Waiting</option>
          <option value="closed">Done</option>
        </select>
      </label>
      <label class="ml-1">
        <span class="sr-only">Assigned to</span>
        <select class="{fieldSm} max-w-[10rem]" value={thread.assigned_user_id ?? ''} onchange={(e) => update({ assigned_user_id: e.currentTarget.value || null })}>
          <option value="">Unassigned</option>
          {#each assignees as p (p.user_id)}<option value={p.user_id}>{p.user_id === me.id ? `Me (${p.full_name})` : p.full_name}</option>{/each}
        </select>
      </label>
      {@const sideCount = (detail?.links.length ?? 0) + (detail?.notes.length ?? 0)}
      <button type="button" class="{iconBtn} relative ml-1 {sideOpen ? '!bg-ink/[0.08] !text-ink' : ''}" title="Links and team notes" aria-label="Links and team notes" aria-pressed={sideOpen} onclick={() => (sideOpen = !sideOpen)}>
        <PanelRight size={17} />
        {#if sideCount && !sideOpen}<span class="absolute -top-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-[#f6d21b] text-[10px] font-semibold text-ink tabular-nums">{sideCount}</span>{/if}
      </button>
    {/if}
  </div>

  <div class="min-h-0 flex-1 overflow-y-auto">
    {#if loading && !detail}
      <div class="grid gap-3 p-6" aria-busy="true" aria-label="Opening the conversation">
        <div class="h-7 w-2/3 animate-pulse rounded bg-sand/70"></div>
        <div class="h-24 animate-pulse rounded-lg bg-sand/60"></div>
        <div class="h-24 animate-pulse rounded-lg bg-sand/50"></div>
      </div>
    {:else if failed}
      <div class="m-6 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
        <CircleAlert size={16} class="mt-0.5 shrink-0" />
        <span class="flex-1">{failed}</span>
        <button type="button" class="font-medium text-red-800 hover:text-red-950" onclick={() => load(threadId)}>Try again</button>
      </div>
    {:else if thread && detail}
      <div class="grid gap-6 p-4 sm:p-6 {sideOpen ? 'xl:grid-cols-[minmax(0,1fr)_18rem]' : ''}">
        <article class="min-w-0 {sideOpen ? '' : 'mx-auto w-full max-w-4xl'}">
          <header class="mb-4">
            <h2 class="text-xl font-semibold tracking-tight break-words text-ink">{thread.subject || '(no subject)'}</h2>
            <p class="mt-1 text-xs text-ink/55">{thread.account_name} · {thread.account_address} · {thread.messages.length} message{thread.messages.length === 1 ? '' : 's'}</p>
          </header>

          {#each detail.outbox as o (o.id)}
            <div class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm {o.status === 'failed' ? 'border-red-200 bg-red-50 text-red-800' : 'border-ink/10 bg-sand/40 text-ink/80'}" role="status">
              <span class={tag(o.status === 'failed' ? 'bad' : 'warn')}>{o.status === 'failed' ? 'Not sent' : o.status === 'sending' ? 'Sending' : 'Queued'}</span>
              <span class="min-w-0 flex-1 truncate">{o.subject || '(no subject)'}{o.error ? ` · ${o.error}` : ''}</span>
              {#if o.status === 'failed'}
                <button type="button" class={btnSm} onclick={() => retry(o.id, o.error)}>Try again</button>
              {/if}
            </div>
          {/each}

          <ol class="grid gap-2">
            {#each thread.messages as m (m.id)}
              {@const open = expanded.has(m.id)}
              {@const mine = m.outbound || isOwn(m.from_address)}
              <li class="overflow-hidden rounded-lg border {m.draft ? 'border-dashed border-ink/25' : 'border-ink/10'} bg-surface">
                <button type="button" class="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-sand/30" aria-expanded={open} onclick={() => toggle(m.id)}>
                  <span class="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold {mine ? 'bg-[#38332c] text-[#f6d21b]' : 'bg-[#f6d21b]/60 text-[#2b2722]'}" aria-hidden="true">{initial(m)}</span>
                  <span class="min-w-0 flex-1">
                    <span class="flex flex-wrap items-baseline gap-x-2">
                      <span class="text-sm {m.seen ? 'font-medium' : 'font-semibold'} text-ink">{m.from_name || m.from_address || 'Unknown sender'}</span>
                      {#if m.from_name && open}<span class="truncate text-xs text-ink/50">&lt;{m.from_address}&gt;</span>{/if}
                      {#if m.draft}<span class={tag('warn')}>Draft</span>{/if}
                      {#if m.auto_generated}<span class={tag('neutral')}>Automatic</span>{/if}
                    </span>
                    {#if open}
                      <span class="block text-xs text-ink/55">to {m.to.map(shortAddr).join(', ') || '(no one)'}{m.cc.length ? ` · cc ${m.cc.map(shortAddr).join(', ')}` : ''}{m.bcc.length ? ` · bcc ${m.bcc.map(shortAddr).join(', ')}` : ''}</span>
                    {:else}
                      <span class="block truncate text-sm text-ink/55">{m.body_text.replace(/\s+/g, ' ').slice(0, 160)}</span>
                    {/if}
                  </span>
                  {#if m.attachments.length}<Paperclip size={14} class="mt-0.5 shrink-0 text-ink/45" aria-label="Has attachments" />{/if}
                  <span class="shrink-0 text-xs text-ink/55 tabular-nums" title={longWhen(m.sent_at ?? m.received_at)}>{shortWhen(m.sent_at ?? m.received_at)}</span>
                </button>

                {#if open}
                  <div class="px-4 pb-4 sm:pl-16">
                    {#if m.html}
                      {#if m.remote_images && !m.images_shown}
                        <p class="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-sand/50 px-3 py-2 text-xs text-ink/65">
                          <ImageIcon size={14} />Pictures from the web are hidden, so the sender can’t see that this was opened.
                          <button type="button" class="font-semibold text-ink hover:text-[#8a6d00]" onclick={() => showImages(m.id)}>Show pictures</button>
                        </p>
                      {/if}
                      <MailFrame html={m.html} remoteImages={m.images_shown} title="Message from {m.from_name || m.from_address || 'unknown sender'}" />
                    {:else}
                      {@const parts = splitQuoted(m.body_text)}
                      <div class="text-sm leading-relaxed break-words whitespace-pre-wrap text-ink">{parts.body || (parts.quoted ? '' : '(no text)')}</div>
                      {#if parts.quoted}
                        {#if quotes.has(m.id)}
                          <div class="mt-3 border-l-2 border-ink/15 pl-3 text-sm leading-relaxed break-words whitespace-pre-wrap text-ink/55">{parts.quoted}</div>
                        {:else}
                          <button type="button" class="mt-2 rounded bg-sand/80 px-2 text-xs font-semibold leading-5 text-ink/60 hover:text-ink" title="Show quoted text" onclick={() => (quotes = new Set([...quotes, m.id]))} aria-label="Show quoted text">•••</button>
                        {/if}
                      {/if}
                    {/if}

                    {#if m.attachments.length}
                      <ul class="mt-4 flex flex-wrap gap-2" aria-label="Attachments">
                        {#each m.attachments as a (a.id)}
                          <li>
                            <button type="button" class="inline-flex max-w-[18rem] items-center gap-2 rounded-md border border-ink/10 px-3 py-1.5 text-xs hover:border-ink/25 hover:bg-sand/40 disabled:opacity-60" disabled={busy === `file:${a.id}`} onclick={() => download(a)}>
                              <Download size={13} class="text-ink/50" /><span class="truncate font-medium text-ink">{a.filename}</span><span class="shrink-0 text-ink/50">{busy === `file:${a.id}` ? 'Downloading…' : fileSize(a.size_bytes)}</span>
                            </button>
                          </li>
                        {/each}
                      </ul>
                    {/if}

                    <div class="mt-4 flex flex-wrap items-center gap-2">
                      {#if m.draft && m.outbox_draft_id}
                        <button type="button" class={btnSm} onclick={() => editDraft(m.outbox_draft_id!)}><Pencil size={14} />Edit draft</button>
                      {:else if detail.can_send && !m.draft}
                        <button type="button" class={btnSm} onclick={() => reply(m, 'reply')}><Reply size={14} />Reply</button>
                        {#if m.to.length + m.cc.length > 1}<button type="button" class={btnSm} onclick={() => reply(m, 'reply_all')}><ReplyAll size={14} />Reply all</button>{/if}
                        <button type="button" class={btnSm} onclick={() => forward(m)}><Forward size={14} />Forward</button>
                      {/if}
                      <span class="ml-auto text-xs text-ink/45">{m.folders.map((f) => f.name).join(', ')}</span>
                    </div>
                  </div>
                {/if}
              </li>
            {/each}
          </ol>
          {#if !detail.can_send}<p class="mt-4 text-xs text-ink/55">You can read this mailbox but not send from it. A manager can change that in Mailboxes.</p>{/if}
        </article>

        <!-- The team's side of the conversation -->
        {#if sideOpen}
        <aside class="grid content-start gap-4 text-sm" aria-label="Links and notes">
          <section class="{card} p-4">
            <h3 class="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><Link2 size={15} class="text-ink/50" />Linked records</h3>
            {#if detail.links.length}
              <ul class="grid gap-2">
                {#each detail.links as l (l.id)}
                  <li class="flex items-start gap-2">
                    <span class="min-w-0 flex-1">
                      <span class="text-xs text-ink/50">{ENTITY[l.entity_type] ?? l.entity_type}</span>
                      <span class="block truncate font-medium text-ink">{l.label}</span>
                      {#if l.detail}<span class="block truncate text-xs text-ink/55">{l.detail}</span>{/if}
                    </span>
                    {#if canLink}<button type="button" class="grid size-6 shrink-0 place-items-center rounded text-ink/45 hover:bg-sand hover:text-ink" aria-label="Unlink {l.label}" title="Unlink" onclick={() => unlink(l.id)}><X size={13} /></button>{/if}
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="text-xs text-ink/55">Not linked to a booking or quotation.</p>
            {/if}

            {#if canLink && detail.suggestions.length}
              <div class="mt-3 border-t border-ink/10 pt-3">
                <p class="mb-1.5 text-xs font-medium text-ink/55">Same email address on file</p>
                {#each detail.suggestions as s (s.email + (s.customer_id ?? ''))}
                  {@const chips = suggestionChips(s)}
                  {#if chips.length}
                    <div class="mb-2 rounded-md bg-sand/50 p-2.5">
                      <p class="truncate font-medium text-ink">{s.name ?? s.email}</p>
                      <p class="truncate text-xs text-ink/55">{s.email}</p>
                      <div class="mt-1.5 flex flex-wrap gap-1.5">
                        {#each chips as c (c.type + c.id)}
                          <button type="button" class="rounded-md border border-ink/15 bg-surface px-2 py-0.5 text-xs font-medium text-ink hover:border-ink/40" disabled={busy === 'link'} onclick={() => link(c.type, c.id)}>Link {c.label}</button>
                        {/each}
                      </div>
                    </div>
                  {/if}
                {/each}
              </div>
            {/if}

            {#if canLink}
              <form class="mt-3 grid gap-1.5 border-t border-ink/10 pt-3" onsubmit={(e) => { e.preventDefault(); void link(linkType, linkRef); }}>
                <span class={labelText}>Link by reference</span>
                <div class="flex gap-1.5">
                  <select class={fieldSm} bind:value={linkType} aria-label="Record type">
                    <option value="booking">Booking</option>
                    <option value="quotation">Quotation</option>
                  </select>
                  <input class="{fieldSm} flex-1" placeholder={linkType === 'booking' ? 'Booking code' : 'Quotation reference'} bind:value={linkRef} aria-label="Reference" />
                </div>
                {#if linkError}<p class="text-xs text-destructive">{linkError}</p>{/if}
                <button class="{btnSm} justify-self-start" disabled={!linkRef.trim() || busy === 'link'}>Link</button>
              </form>
            {/if}

            {#if canEnquire}
              <button type="button" class="{btnSm} mt-3 w-full" onclick={openLead}><UserPlus size={14} />Make a booking enquiry</button>
            {/if}
          </section>

          <section class="{card} p-4">
            <h3 class="mb-1 flex items-center gap-2 text-sm font-semibold text-ink"><StickyNote size={15} class="text-ink/50" />Team notes</h3>
            <p class="mb-2 text-xs text-ink/55">Only the team sees these; they are never sent.</p>
            {#if detail.notes.length}
              <ul class="mb-3 grid gap-2">
                {#each detail.notes as n (n.id)}
                  <li class="rounded-md bg-[#f6d21b]/15 p-2.5">
                    <p class="text-sm break-words whitespace-pre-wrap text-ink">{n.body}</p>
                    <p class="mt-1 text-[11px] text-ink/50">{n.author_name ?? 'Someone'} · {shortWhen(n.created_at)}</p>
                  </li>
                {/each}
              </ul>
            {/if}
            <form class="grid gap-2" onsubmit={(e) => { e.preventDefault(); void addNote(); }}>
              <label class="sr-only" for="note-{thread.id}">Add a note</label>
              <textarea id="note-{thread.id}" class={area} rows="2" maxlength="5000" placeholder="Add a note for the team" bind:value={note}></textarea>
              <button class="{btnSm} justify-self-start" disabled={!note.trim() || busy === 'note'}>Add note</button>
            </form>
          </section>
        </aside>
        {/if}
      </div>
    {/if}
  </div>
</div>

<dialog bind:this={leadDialog} class="mail-dialog mail-dialog-sm" aria-labelledby="lead-title">
  <form class="grid gap-4 p-5" onsubmit={(e) => { e.preventDefault(); void createLead(false); }}>
    <header class="flex items-start gap-3">
      <div class="flex-1">
        <h2 id="lead-title" class="text-lg font-semibold text-ink">Make a booking enquiry from this email</h2>
        <p class="text-sm text-ink/60">Check the name, address and message. Nothing else is filled in for you.</p>
      </div>
      <button type="button" class={iconBtn} aria-label="Close" onclick={() => leadDialog?.close()}><X size={18} /></button>
    </header>
    <label class="grid gap-1"><span class={labelText}>Name</span><input class={field} maxlength="200" bind:value={leadName} /></label>
    <label class="grid gap-1"><span class={labelText}>Email</span><input class={field} type="email" required maxlength="320" bind:value={leadEmail} /></label>
    <label class="grid gap-1"><span class={labelText}>Message</span><textarea class={area} rows="6" maxlength="20000" bind:value={leadMessage}></textarea></label>
    {#if leadError}
      <div class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
        <p>{leadError}</p>
        {#if leadExisting}
          {@const existing = leadExisting}
          <div class="mt-2 flex flex-wrap gap-2">
            {#if existing.ref}<button type="button" class={btnSm} onclick={() => { leadDialog?.close(); void link('booking', existing.ref); }}>Link {existing.label} instead</button>{/if}
            <button type="button" class={btnSmGhost} onclick={() => createLead(true)}>Make a second enquiry</button>
          </div>
        {/if}
      </div>
    {/if}
    <div class="flex justify-end gap-2">
      <button type="button" class={btnSecondary} onclick={() => leadDialog?.close()}>Cancel</button>
      <button class={btnPrimary} disabled={busy === 'lead' || !leadEmail.trim()}>{busy === 'lead' ? 'Making…' : 'Make enquiry'}</button>
    </div>
  </form>
</dialog>
