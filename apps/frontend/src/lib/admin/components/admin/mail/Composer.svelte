<script lang="ts" module>
  import type { Addr, ComposeMode } from '$lib/admin/mail';

  export interface ComposeStart {
    mode: ComposeMode;
    account_id: string;
    thread_id: string | null;
    reply_to_message_id?: string;
    to: Addr[];
    cc: Addr[];
    bcc: Addr[];
    subject: string;
    /** For a reply or forward: the quoted message, placed under the signature. For a draft: empty. */
    quote: string;
    forward_attachments: { id: string; filename: string; size_bytes: number | null }[];
    draft_id?: string;
    /** A saved draft's text as it is (no signature added). */
    draft_body?: string;
    uploads?: { id: string; filename: string; size_bytes: number }[];
  }
</script>

<script lang="ts">
  /**
   * Writing a message: new, reply, reply to all, forward, or a saved draft.
   * Plain text (the API also sends an HTML copy of it). Sending only queues the
   * message; the outbox says "sent" once the mail server has accepted it. One
   * idempotency key per open composer, so a double click or a retried request
   * is never a second email. Files upload first; send carries their ids.
   * Closing with unsaved words keeps them as a draft.
   */
  import { untrack } from 'svelte';
  import { CircleAlert, Paperclip, Send, Trash2, X } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import {
    BLOCKED_FILES,
    MAX_MESSAGE_BYTES,
    MAX_UPLOAD_BYTES,
    errorText,
    fileSize,
    signatureBlock,
    type ComposeBody,
    type MailAccount,
    type MailTemplate
  } from '$lib/admin/mail';
  import AddressField from './AddressField.svelte';
  import { ask } from './confirm.svelte';
  import { btnGhost, btnGold, btnSecondary, btnDanger, iconBtn } from './ui';

  let {
    start,
    accounts,
    templates,
    onclose,
    onqueued,
    onsaved
  }: {
    start: ComposeStart | null;
    accounts: MailAccount[];
    templates: MailTemplate[];
    onclose: () => void;
    onqueued: (id: string) => void;
    onsaved: (text: string) => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let accountId = $state('');
  let to = $state<Addr[]>([]);
  let cc = $state<Addr[]>([]);
  let bcc = $state<Addr[]>([]);
  let showCc = $state(false);
  let subject = $state('');
  let bodyText = $state('');
  let uploads = $state<{ id: string; filename: string; size_bytes: number }[]>([]);
  let forwards = $state<{ id: string; filename: string; size_bytes: number | null }[]>([]);
  let draftId = $state<string | undefined>(undefined);
  let key = $state('');
  let busy = $state<null | 'send' | 'draft' | 'upload' | 'template'>(null);
  let error = $state<string | null>(null);
  let savedSnapshot = $state('');
  let toField = $state<AddressField>();
  let ccField = $state<AddressField>();
  let bccField = $state<AddressField>();
  let fileInput = $state<HTMLInputElement>();
  let body = $state<HTMLTextAreaElement>();
  let lastAccount = '';

  const sendable = $derived(accounts.filter((a) => a.can_send));
  const account = $derived(accounts.find((a) => a.id === accountId));
  const title = $derived(
    start?.mode === 'reply' ? 'Reply' : start?.mode === 'reply_all' ? 'Reply to all' : start?.mode === 'forward' ? 'Forward' : draftId ? 'Draft' : 'New message'
  );
  const snapshot = () =>
    JSON.stringify({ accountId, to, cc, bcc, subject, bodyText, uploads: uploads.map((u) => u.id), forwards: forwards.map((f) => f.id) });
  const dirty = $derived(snapshot() !== savedSnapshot);
  const totalBytes = $derived(uploads.reduce((s, u) => s + u.size_bytes, 0) + forwards.reduce((s, f) => s + (f.size_bytes ?? 0), 0));

  const sigOf = (id: string) => signatureBlock(accounts.find((a) => a.id === id)?.signature_text);

  $effect(() => {
    const s = start;
    if (s) untrack(() => open(s));
  });

  function open(s: ComposeStart) {
    accountId = sendable.some((a) => a.id === s.account_id) ? s.account_id : ((sendable.find((a) => a.is_default) ?? sendable[0])?.id ?? s.account_id);
    to = [...s.to];
    cc = [...s.cc];
    bcc = [...s.bcc];
    showCc = cc.length > 0 || bcc.length > 0;
    subject = s.subject;
    // The signature goes under the new text, and the quoted message under the signature. A draft keeps its text as it is.
    bodyText = s.draft_body ?? `\n${sigOf(accountId)}${s.quote ? `\n\n${s.quote}` : ''}`;
    uploads = [...(s.uploads ?? [])];
    forwards = [...s.forward_attachments];
    draftId = s.draft_id;
    lastAccount = accountId;
    // One idempotency key for as long as this composer is open.
    key = crypto.randomUUID();
    error = null;
    savedSnapshot = s.draft_id
      ? snapshot()
      : JSON.stringify({ accountId, to: s.to, cc: s.cc, bcc: s.bcc, subject: s.subject, bodyText, uploads: [], forwards: forwards.map((f) => f.id) });
    if (!dialog?.open) dialog?.showModal();
    queueMicrotask(() => {
      if (s.mode === 'new' && !s.to.length) document.getElementById('compose-to')?.focus();
      else {
        body?.focus();
        body?.setSelectionRange(0, 0);
        body?.scrollTo({ top: 0 });
      }
    });
  }

  $effect(() => {
    // The signature follows the mailbox chosen in From.
    const id = accountId;
    untrack(() => swapSignature(id));
  });
  function swapSignature(id: string) {
    if (lastAccount && lastAccount !== id) {
      const before = sigOf(lastAccount);
      const after = sigOf(id);
      if (before && bodyText.includes(before)) bodyText = bodyText.replace(before, after);
      else if (!before && after && !bodyText.includes(after)) bodyText = bodyText.replace(/^\n?/, `\n${after}\n`);
    }
    lastAccount = id;
  }

  function payload(): ComposeBody {
    return {
      account_id: accountId,
      idempotency_key: key,
      mode: start!.mode,
      ...(start!.reply_to_message_id ? { reply_to_message_id: start!.reply_to_message_id } : {}),
      to,
      cc,
      bcc,
      subject,
      body_text: bodyText,
      upload_ids: uploads.map((u) => u.id),
      forward_attachment_ids: forwards.map((f) => f.id),
      ...(draftId ? { draft_id: draftId } : {})
    };
  }

  async function send() {
    if (busy) return;
    error = null;
    const okTo = toField?.flush() ?? true;
    const okCc = ccField?.flush() ?? true;
    const okBcc = bccField?.flush() ?? true;
    if (!okTo || !okCc || !okBcc) {
      error = 'Fix the addresses marked in red first.';
      return;
    }
    if (!to.length && !cc.length && !bcc.length) {
      error = 'Add at least one recipient.';
      return;
    }
    if (totalBytes > MAX_MESSAGE_BYTES) {
      error = `Attachments come to ${fileSize(totalBytes)}; the limit is 20 MB. Leave some out or share a link instead.`;
      return;
    }
    if (!subject.trim() && !(await ask('Send this message without a subject?', { title: 'No subject', confirmLabel: 'Send' }))) return;
    busy = 'send';
    try {
      const r = await api.mail.send(payload());
      savedSnapshot = snapshot();
      dialog?.close();
      onqueued(r.data.id);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = null;
    }
  }

  async function saveDraft(quiet = false): Promise<boolean> {
    toField?.flush();
    ccField?.flush();
    bccField?.flush();
    busy = 'draft';
    try {
      const r = await api.mail.saveDraft(payload());
      draftId = r.data.id;
      savedSnapshot = snapshot();
      if (!quiet) onsaved('Draft saved here and in the mailbox’s Drafts folder.');
      return true;
    } catch (e) {
      error = errorText(e);
      return false;
    } finally {
      busy = null;
    }
  }

  async function discard() {
    if (draftId) {
      if (!(await ask('Delete this draft? It is removed here and from the Drafts folder.', { title: 'Delete draft', confirmLabel: 'Delete draft', danger: true }))) return;
      try {
        await api.mail.discardDraft(draftId);
      } catch (e) {
        error = errorText(e);
        return;
      }
      onsaved('Draft deleted.');
    }
    savedSnapshot = snapshot();
    dialog?.close();
  }

  /** Closing keeps unsent words as a draft. */
  async function close() {
    const written = bodyText.replace(sigOf(accountId), '').trim() !== (start?.quote ?? '').trim();
    const meaningful = to.length || cc.length || subject.trim() || written || uploads.length;
    if (dirty && meaningful && busy !== 'send') {
      const ok = await saveDraft(true);
      if (!ok) return;
      onsaved('Saved in Drafts.');
    }
    dialog?.close();
  }

  async function attach(files: FileList | null) {
    if (!files?.length) return;
    error = null;
    busy = 'upload';
    try {
      for (const f of Array.from(files)) {
        if (BLOCKED_FILES.test(f.name)) {
          error = `${f.name} can’t be attached: programs and scripts are refused. Put it in a zip file or share a link.`;
          continue;
        }
        if (f.size > MAX_UPLOAD_BYTES) {
          error = `${f.name} is larger than 15 MB. Share a link to it instead.`;
          continue;
        }
        const r = await api.mail.upload(f);
        uploads = [...uploads, { id: r.data.id, filename: r.data.filename, size_bytes: r.data.size_bytes }];
      }
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = null;
      if (fileInput) fileInput.value = '';
    }
  }

  async function useTemplate(id: string) {
    if (!id) return;
    busy = 'template';
    error = null;
    try {
      const r = await api.mail.renderTemplate(id, { account_id: accountId, thread_id: start?.thread_id ?? null });
      if (r.data.subject && !subject.trim()) subject = r.data.subject;
      bodyText = `${r.data.body_text.trimEnd()}\n${bodyText.startsWith('\n') ? bodyText : `\n${bodyText}`}`;
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = null;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="mail-dialog mail-compose"
  aria-labelledby="compose-title"
  onclose={() => onclose()}
  oncancel={(e) => { e.preventDefault(); void close(); }}
>
  {#if start}
    <form class="flex h-full flex-col" onsubmit={(e) => { e.preventDefault(); void send(); }}>
      <header class="flex items-center gap-2 bg-[#38332c] py-2 pr-2 pl-4 text-white">
        <h2 id="compose-title" class="flex-1 text-sm font-medium">{title}</h2>
        {#if draftId && !dirty}<span class="text-xs text-white/60">Draft saved</span>{/if}
        <button type="button" class="grid size-8 place-items-center rounded-md text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close and keep as draft" title="Close (kept as a draft)" onclick={() => void close()}><X size={17} /></button>
      </header>

      <div class="grid flex-1 content-start gap-1 overflow-y-auto px-4 pt-2 pb-3">
        <div class="flex flex-wrap items-center gap-2 border-b border-ink/10 px-1 py-1">
          <label for="compose-from" class="w-8 shrink-0 text-xs text-ink/50">From</label>
          <select id="compose-from" class="min-w-0 flex-1 border-0 bg-transparent py-1 text-sm text-ink outline-none" bind:value={accountId} disabled={!!start.reply_to_message_id && sendable.length <= 1}>
            {#each sendable as a (a.id)}<option value={a.id}>{a.display_name} &lt;{a.email_address}&gt;</option>{/each}
          </select>
          {#if templates.length}
            <label class="flex items-center">
              <span class="sr-only">Insert a template</span>
              <select class="h-7 rounded-md border border-ink/10 bg-surface px-2 text-xs text-ink/75 outline-none" onchange={(e) => { const el = e.currentTarget; void useTemplate(el.value); el.value = ''; }} disabled={busy === 'template'}>
                <option value="">Insert template…</option>
                {#each templates as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
              </select>
            </label>
          {/if}
        </div>

        <div class="relative">
          <AddressField bind:this={toField} id="compose-to" label="To" bind:value={to} />
          {#if !showCc}
            <button type="button" class="absolute top-2 right-1 text-xs text-ink/55 hover:text-ink" onclick={() => (showCc = true)}>Cc Bcc</button>
          {/if}
        </div>
        {#if showCc}
          <AddressField bind:this={ccField} id="compose-cc" label="Cc" bind:value={cc} />
          <AddressField bind:this={bccField} id="compose-bcc" label="Bcc" bind:value={bcc} />
        {/if}

        <label class="block border-b border-ink/10 px-1">
          <span class="sr-only">Subject</span>
          <input class="w-full border-0 bg-transparent py-2 text-sm text-ink shadow-none outline-none placeholder:text-ink/40 focus:ring-0" placeholder="Subject" maxlength="998" bind:value={subject} />
        </label>

        <label class="block">
          <span class="sr-only">Message</span>
          <textarea bind:this={body} class="mt-1 min-h-[16rem] w-full resize-y border-0 bg-transparent px-1 py-2 text-sm leading-relaxed text-ink shadow-none outline-none focus:ring-0" rows="14" bind:value={bodyText}></textarea>
        </label>
        {#if account?.designed_signature && bodyText.includes(sigOf(accountId).trim())}
          <p class="px-1 text-xs text-ink/55">The signature is sent as this mailbox’s designed card. Edit or remove it here to send plain text instead.</p>
        {/if}

        {#if uploads.length || forwards.length}
          <ul class="flex flex-wrap gap-2" aria-label="Attachments">
            {#each forwards as f (f.id)}
              <li class="inline-flex items-center gap-2 rounded-md border border-ink/10 bg-sand/40 py-1 pr-1 pl-2.5 text-xs">
                <Paperclip size={13} class="text-ink/50" /><span class="max-w-[14rem] truncate text-ink">{f.filename}</span><span class="text-ink/50">{fileSize(f.size_bytes)}</span>
                <button type="button" class="grid size-6 place-items-center rounded text-ink/50 hover:bg-ink/10 hover:text-ink" aria-label="Leave out {f.filename}" onclick={() => (forwards = forwards.filter((x) => x.id !== f.id))}><X size={12} /></button>
              </li>
            {/each}
            {#each uploads as u (u.id)}
              <li class="inline-flex items-center gap-2 rounded-md border border-ink/10 bg-sand/40 py-1 pr-1 pl-2.5 text-xs">
                <Paperclip size={13} class="text-ink/50" /><span class="max-w-[14rem] truncate text-ink">{u.filename}</span><span class="text-ink/50">{fileSize(u.size_bytes)}</span>
                <button type="button" class="grid size-6 place-items-center rounded text-ink/50 hover:bg-ink/10 hover:text-ink" aria-label="Remove {u.filename}" onclick={() => (uploads = uploads.filter((x) => x.id !== u.id))}><X size={12} /></button>
              </li>
            {/each}
          </ul>
          {#if totalBytes > MAX_MESSAGE_BYTES}<p class="text-xs text-destructive">Attachments come to {fileSize(totalBytes)}; the limit is 20 MB.</p>{/if}
        {/if}

        {#if error}<p class="mt-2 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"><CircleAlert size={16} class="mt-0.5 shrink-0" />{error}</p>{/if}
      </div>

      <footer class="flex flex-wrap items-center gap-2 border-t border-ink/10 px-4 py-3">
        <button class="{btnGold} h-9 px-6" disabled={!!busy || !sendable.length} aria-busy={busy === 'send'}><Send size={15} />{busy === 'send' ? 'Queuing…' : 'Send'}</button>
        <input bind:this={fileInput} type="file" multiple class="sr-only" id="compose-file" onchange={(e) => attach(e.currentTarget.files)} />
        <label for="compose-file" class="{iconBtn} size-9 cursor-pointer {busy === 'upload' ? 'pointer-events-none opacity-50' : ''}" title={busy === 'upload' ? 'Uploading…' : 'Attach files'}>
          <Paperclip size={17} /><span class="sr-only">{busy === 'upload' ? 'Uploading…' : 'Attach files'}</span>
        </label>
        {#if busy === 'upload'}<span class="text-xs text-ink/55">Uploading…</span>{/if}
        <button type="button" class={btnGhost} disabled={!!busy} onclick={() => saveDraft()}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
        <span class="flex-1"></span>
        <button type="button" class={draftId ? btnDanger : btnSecondary} disabled={!!busy} onclick={discard} title={draftId ? 'Delete draft' : 'Discard'}><Trash2 size={15} />{draftId ? 'Delete draft' : 'Discard'}</button>
      </footer>
    </form>
  {/if}
</dialog>
