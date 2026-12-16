<script lang="ts">
  /*
   * CMS → Mail → Mailboxes (managers). A mailbox is connected with the
   * settings it already has at its email host (IMAP to read, SMTP to send):
   * nothing moves, MX records stay as they are, and mail keeps arriving at the
   * host. The password is typed here, sent once to the API, stored encrypted,
   * and never shown again. Server names are checked on the server (public
   * names only, certificates always verified). Ported from Zamunda.
   */
  import { onMount } from 'svelte';
  import {
    ArrowLeft,
    Check,
    CircleAlert,
    KeyRound,
    Mail,
    Pause,
    Pencil,
    Play,
    Plus,
    RefreshCw,
    Star,
    Trash2,
    TriangleAlert,
    Users,
    X
  } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import {
    DEFAULT_WINDOWS,
    PRESETS,
    SECURITY_LABEL,
    WINDOW_LABEL,
    defaultSignatureCard,
    errorText,
    isNotSetUp,
    longWhen,
    presetFor,
    usernameWarning,
    type AccountBody,
    type ConnectionTest,
    type MailAccount,
    type MailAccountSettings,
    type MailMembers,
    type MailSetup,
    type MailTemplate,
    type PresetKey,
    type Security,
    type SignatureCard,
    type SyncWindow
  } from '$lib/admin/mail';
  import MailConfirm from '$lib/admin/components/admin/mail/MailConfirm.svelte';
  import MailNotReady from '$lib/admin/components/admin/mail/MailNotReady.svelte';
  import { ask } from '$lib/admin/components/admin/mail/confirm.svelte';
  import {
    area,
    btnGhost,
    btnPrimary,
    btnSecondary,
    btnSm,
    btnSmDanger,
    btnSmGhost,
    card,
    field,
    fieldSm,
    iconBtn,
    labelText,
    tag,
    type Tone
  } from '$lib/admin/components/admin/mail/ui';
  import ToastStack from '$lib/admin/components/admin/ToastStack.svelte';

  type Toast = { id: string; message: string; type: 'error' | 'success' };
  /** A mailbox card: the overview's account, with its server settings when the API gave them. */
  type Row = MailAccount & Partial<MailAccountSettings>;

  let phase = $state<'loading' | 'ready' | 'not_set_up' | 'error'>('loading');
  let loadError = $state('');
  let rows = $state<Row[]>([]);
  let setup = $state<MailSetup>({ configured: true, site_mailboxes: [], windows: DEFAULT_WINDOWS });
  let templates = $state<MailTemplate[]>([]);
  let placeholders = $state<string[]>([]);
  let toasts = $state<Toast[]>([]);
  let busy = $state<string | null>(null);

  function toast(message: string, type: Toast['type'] = 'success') {
    const id = crypto.randomUUID();
    toasts = [{ id, message, type }, ...toasts].slice(0, 4);
    setTimeout(() => (toasts = toasts.filter((t) => t.id !== id)), type === 'error' ? 7000 : 4500);
  }

  async function load(quiet = false) {
    if (!quiet) phase = 'loading';
    loadError = '';
    try {
      const [o, s, t] = await Promise.all([api.mail.overview(), api.mail.setup(), api.mail.templates().catch(() => null)]);
      setup = { ...s.data, windows: s.data.windows?.length ? s.data.windows : DEFAULT_WINDOWS, site_mailboxes: s.data.site_mailboxes ?? [] };
      templates = t?.data?.templates ?? [];
      placeholders = t?.data?.placeholders ?? [];
      // The overview is the phone's shape (no server settings); the managers' list adds them.
      const accounts = o.data.accounts;
      const full = await api.mail
        .accounts()
        .then((r) => r.data.accounts)
        .catch(() => Promise.all(accounts.map((a) => api.mail.account(a.id).then((r) => r.data.account).catch(() => null))));
      rows = accounts.map((a) => ({ ...a, ...(full.find((x) => x?.id === a.id) ?? {}) }));
      phase = 'ready';
    } catch (e) {
      if (isNotSetUp(e)) phase = 'not_set_up';
      else {
        loadError = errorText(e, 'The mailboxes could not be loaded.');
        phase = 'error';
      }
    }
  }

  onMount(() => {
    void load();
  });

  const STATUS: Record<MailAccount['status'], { label: string; tone: Tone }> = {
    connected: { label: 'Connected', tone: 'good' },
    pending: { label: 'Connecting', tone: 'warn' },
    error: { label: 'Needs attention', tone: 'bad' },
    paused: { label: 'Paused', tone: 'neutral' }
  };

  // ── the account form ────────────────────────────────────────────────────
  let formDialog = $state<HTMLDialogElement>();
  let editing = $state<Row | null>(null);
  let preset = $state<PresetKey>(PRESETS[0].key);
  let f = $state(blank());

  // ── designed signature ──────────────────────────────────────────────────
  let useCard = $state(false);
  let sig = $state<SignatureCard>(defaultSignatureCard());
  let cardPreview = $state<{ html: string; text: string } | null>(null);
  let cardErrors = $state<Record<string, string>>({});
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  // The preview comes from the API, so it is exactly what will be sent.
  $effect(() => {
    if (!useCard) return;
    const snapshot = $state.snapshot(sig);
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      try {
        cardPreview = (await api.mail.signaturePreview(snapshot)).data;
        cardErrors = {};
      } catch (e) {
        const list = ((e as { errors?: unknown[] } | null)?.errors ?? []) as { path?: (string | number)[]; message?: string }[];
        cardErrors = Object.fromEntries(list.filter((i) => i.path?.length && i.message).map((i) => [String(i.path!.at(-1)), i.message!]));
      }
    }, 350);
    return () => clearTimeout(previewTimer);
  });
  const CARD_LINKS: [keyof SignatureCard, string][] = [
    ['website_url', 'Website'],
    ['whatsapp_url', 'WhatsApp link'],
    ['reviews_url', 'Reviews link'],
    ['plan_url', 'Plan a Safari link'],
    ['packages_url', 'View Packages link'],
    ['directions_url', 'Directions link'],
    ['instagram_url', 'Instagram'],
    ['facebook_url', 'Facebook'],
    ['logo_url', 'Logo image']
  ];
  let usernameTouched = $state(false);
  let fieldErrors = $state<Record<string, string>>({});
  let formError = $state<string | null>(null);
  let test = $state<ConnectionTest | null>(null);

  const presetInfo = $derived(PRESETS.find((p) => p.key === preset));
  const userWarning = $derived(usernameWarning(f.username, presetInfo?.usernameIsAddress ?? false));

  function blank() {
    const p = PRESETS[0];
    return {
      display_name: '',
      email_address: '',
      username: '',
      password: '',
      imap_host: p.imap_host as string,
      imap_port: p.imap_port as number,
      imap_security: p.imap_security as Security,
      smtp_host: p.smtp_host as string,
      smtp_port: p.smtp_port as number,
      smtp_security: p.smtp_security as Security,
      sync_window: '90d' as SyncWindow,
      signature_text: ''
    };
  }

  function reset() {
    fieldErrors = {};
    cardErrors = {};
    formError = null;
    test = null;
  }

  function openNew() {
    editing = null;
    preset = PRESETS[0].key;
    f = blank();
    useCard = false;
    sig = defaultSignatureCard();
    cardPreview = null;
    usernameTouched = false;
    reset();
    formDialog?.showModal();
  }

  function openEdit(a: Row) {
    if (!a.imap_host) {
      toast('This mailbox’s settings could not be loaded. Reload the page and try again.', 'error');
      return;
    }
    editing = a;
    const s = {
      imap_host: a.imap_host ?? '',
      imap_port: a.imap_port ?? 993,
      imap_security: a.imap_security ?? 'tls',
      smtp_host: a.smtp_host ?? '',
      smtp_port: a.smtp_port ?? 465,
      smtp_security: a.smtp_security ?? 'tls'
    };
    preset = presetFor(s);
    f = {
      display_name: a.display_name,
      email_address: a.email_address,
      username: a.username ?? '',
      password: '',
      ...s,
      sync_window: a.sync_window ?? '90d',
      signature_text: a.signature_text ?? ''
    };
    useCard = !!a.signature_card;
    sig = { ...defaultSignatureCard(a.display_name), ...(a.signature_card ?? {}) };
    cardPreview = null;
    usernameTouched = true;
    reset();
    formDialog?.showModal();
  }

  function closeForm() {
    f.password = '';
    formDialog?.close();
  }

  function applyPreset(key: string) {
    preset = key as PresetKey;
    const p = PRESETS.find((x) => x.key === key);
    if (!p) return;
    f.imap_host = p.imap_host;
    f.imap_port = p.imap_port;
    f.imap_security = p.imap_security;
    f.smtp_host = p.smtp_host;
    f.smtp_port = p.smtp_port;
    f.smtp_security = p.smtp_security;
    test = null;
  }

  /** Editing any server field means these are no longer the preset's settings. */
  function serverEdited() {
    preset = 'custom';
    test = null;
  }

  // The usual port for each kind of encryption, when the port was the other usual one.
  function security(kind: 'imap' | 'smtp', value: Security) {
    serverEdited();
    if (kind === 'imap') {
      if ((value === 'tls' && Number(f.imap_port) === 143) || (value === 'starttls' && Number(f.imap_port) === 993)) f.imap_port = value === 'tls' ? 993 : 143;
      f.imap_security = value;
    } else {
      if ((value === 'tls' && Number(f.smtp_port) === 587) || (value === 'starttls' && Number(f.smtp_port) === 465)) f.smtp_port = value === 'tls' ? 465 : 587;
      f.smtp_security = value;
    }
  }

  /** The username is the full address at most hosts: it follows the address until someone edits it. */
  function onAddress() {
    if (!usernameTouched) f.username = f.email_address.trim().toLowerCase();
    if (!f.display_name.trim() && f.email_address.includes('@')) {
      const local = f.email_address.split('@')[0]!;
      f.display_name = local.charAt(0).toUpperCase() + local.slice(1);
    }
  }

  const FIELD_NAMES = new Set(['display_name', 'email_address', 'username', 'password', 'imap_host', 'imap_port', 'imap_security', 'smtp_host', 'smtp_port', 'smtp_security', 'sync_window', 'signature_text']);
  function showError(e: unknown) {
    const list = ((e as { errors?: unknown[] } | null)?.errors ?? []) as { path?: (string | number)[]; field?: string; message?: string }[];
    const next: Record<string, string> = {};
    const nextCard: Record<string, string> = {};
    for (const item of list) {
      const key = item.field ?? (item.path?.length ? String(item.path.at(-1)) : '');
      if (item.path?.[0] === 'signature_card' && key && item.message) nextCard[key] = item.message;
      else if (key && FIELD_NAMES.has(key) && item.message) next[key] = item.message;
    }
    fieldErrors = next;
    cardErrors = nextCard;
    formError = Object.keys(next).length || Object.keys(nextCard).length ? 'Check the fields marked below.' : errorText(e);
  }

  async function runTest() {
    reset();
    busy = 'test';
    try {
      const r = await api.mail.testAccount({
        email_address: f.email_address.trim(),
        username: f.username.trim(),
        imap_host: f.imap_host.trim(),
        imap_port: Number(f.imap_port),
        imap_security: f.imap_security,
        smtp_host: f.smtp_host.trim(),
        smtp_port: Number(f.smtp_port),
        smtp_security: f.smtp_security,
        ...(f.password ? { password: f.password } : {}),
        ...(editing ? { account_id: editing.id } : {})
      });
      test = r.data;
    } catch (e) {
      showError(e);
    } finally {
      busy = null;
    }
  }

  async function save() {
    fieldErrors = {};
    formError = null;
    busy = 'save';
    const body: AccountBody = {
      display_name: f.display_name.trim(),
      email_address: f.email_address.trim().toLowerCase(),
      username: f.username.trim(),
      imap_host: f.imap_host.trim(),
      imap_port: Number(f.imap_port),
      imap_security: f.imap_security,
      smtp_host: f.smtp_host.trim(),
      smtp_port: Number(f.smtp_port),
      smtp_security: f.smtp_security,
      sync_window: f.sync_window,
      signature_text: f.signature_text,
      signature_card: useCard ? $state.snapshot(sig) : null,
      // Left empty on an edit, the stored password stays.
      ...(f.password ? { password: f.password } : {})
    };
    try {
      if (editing) {
        const { email_address: _ignored, ...changes } = body;
        await api.mail.updateAccount(editing.id, changes);
      } else await api.mail.createAccount(body);
      const wasEditing = !!editing;
      closeForm();
      toast(wasEditing ? 'Saved. The mailbox is checked again with these settings.' : 'Connected. The mailbox is being read now; mail appears in Mail as it comes in.');
      await load(true);
    } catch (e) {
      showError(e);
    } finally {
      busy = null;
    }
  }

  // ── account actions ─────────────────────────────────────────────────────
  async function run(label: string, fn: () => Promise<unknown>, done: string) {
    busy = label;
    try {
      await fn();
      toast(done);
      await load(true);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      busy = null;
    }
  }
  const syncNow = (a: Row) => run(`sync:${a.id}`, () => api.mail.syncAccount(a.id), `Checking ${a.email_address} now.`);
  const pause = (a: Row, paused: boolean) =>
    run(`state:${a.id}`, () => api.mail.setPaused(a.id, paused), paused ? `${a.email_address} is paused: no syncing or sending until you resume it.` : `${a.email_address} is syncing again.`);
  const makeDefault = (a: Row) => run(`default:${a.id}`, () => api.mail.makeDefault(a.id), `${a.email_address} is now the default for new messages.`);
  async function remove(a: Row) {
    const ok = await ask(
      `Remove ${a.email_address} from the CMS? This deletes only the CMS's copy of its mail, notes and links. The mailbox itself and all its mail at the email host stay exactly as they are; nothing on the mail server is deleted.`,
      { title: 'Remove this mailbox from the CMS?', confirmLabel: 'Remove from the CMS', danger: true }
    );
    if (!ok) return;
    await run(`remove:${a.id}`, () => api.mail.removeAccount(a.id), `${a.email_address} removed from the CMS. The mailbox at the host is unchanged.`);
  }

  // ── who may use a mailbox ───────────────────────────────────────────────
  let membersDialog = $state<HTMLDialogElement>();
  let membersFor = $state<Row | null>(null);
  let candidates = $state<MailMembers['candidates']>([]);
  let access = $state<Record<string, 'none' | 'read' | 'send'>>({});
  async function openMembers(a: Row) {
    busy = `members:${a.id}`;
    try {
      const r = await api.mail.members(a.id);
      membersFor = a;
      // Members who no longer hold mail.view still show, so they can be taken off.
      const extra = r.data.members
        .filter((m) => !r.data.candidates.some((c) => c.user_id === m.user_id))
        .map((m) => ({ user_id: m.user_id, full_name: m.full_name ?? 'Former member', email: m.email ?? '' }));
      candidates = [...r.data.candidates, ...extra];
      access = Object.fromEntries(candidates.map((c) => [c.user_id, 'none' as const]));
      for (const m of r.data.members) access[m.user_id] = m.can_send ? 'send' : 'read';
      membersDialog?.showModal();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      busy = null;
    }
  }
  async function saveMembers() {
    if (!membersFor) return;
    busy = 'members';
    try {
      const members = Object.entries(access)
        .filter(([, v]) => v !== 'none')
        .map(([user_id, v]) => ({ user_id, can_send: v === 'send' }));
      await api.mail.setMembers(membersFor.id, members);
      membersDialog?.close();
      toast(`Saved who can use ${membersFor.email_address}.`);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      busy = null;
    }
  }

  // ── templates ───────────────────────────────────────────────────────────
  let tplDialog = $state<HTMLDialogElement>();
  let tpl = $state<{ id: string | null; name: string; subject: string; body_text: string }>({ id: null, name: '', subject: '', body_text: '' });
  let tplError = $state<string | null>(null);
  let tplBody = $state<HTMLTextAreaElement>();
  function openTemplate(t: MailTemplate | null) {
    tpl = t ? { id: t.id, name: t.name, subject: t.subject ?? '', body_text: t.body_text } : { id: null, name: '', subject: '', body_text: '' };
    tplError = null;
    tplDialog?.showModal();
  }
  function insertPlaceholder(p: string) {
    const el = tplBody;
    const token = `{{${p}}}`;
    if (!el) {
      tpl.body_text += token;
      return;
    }
    const at = el.selectionStart ?? tpl.body_text.length;
    tpl.body_text = tpl.body_text.slice(0, at) + token + tpl.body_text.slice(el.selectionEnd ?? at);
    queueMicrotask(() => {
      el.focus();
      el.setSelectionRange(at + token.length, at + token.length);
    });
  }
  async function saveTemplate() {
    busy = 'tpl';
    tplError = null;
    try {
      const body = { name: tpl.name, subject: tpl.subject, body_text: tpl.body_text };
      if (tpl.id) await api.mail.updateTemplate(tpl.id, body);
      else await api.mail.createTemplate(body);
      tplDialog?.close();
      toast('Template saved.');
      await load(true);
    } catch (e) {
      tplError = errorText(e);
    } finally {
      busy = null;
    }
  }
  async function deleteTemplate(t: MailTemplate) {
    if (!(await ask(`Delete the template “${t.name}”?`, { title: 'Delete template', confirmLabel: 'Delete template', danger: true }))) return;
    await run(`tpl:${t.id}`, () => api.mail.deleteTemplate(t.id), 'Template deleted.');
  }
  const PLACEHOLDER_LABEL: Record<string, string> = {
    customer_name: 'Customer’s name',
    first_name: 'First name',
    lead_reference: 'Booking reference',
    booking_reference: 'Booking reference',
    quotation_reference: 'Quotation reference',
    my_name: 'My name',
    mailbox_name: 'Mailbox name',
    company_name: 'Company name',
    today: 'Today’s date'
  };
</script>

<ToastStack {toasts} on:dismiss={(e) => (toasts = toasts.filter((t) => t.id !== e.detail))} />
<MailConfirm />

<section class="grid gap-6">
  <header class="flex w-full flex-col gap-4 md:flex-row md:items-end md:justify-between">
    <div class="max-w-3xl">
      <a href="/admin/mail" class="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-ink/55 hover:text-ink"><ArrowLeft size={14} />Mail</a>
      <h1 class="text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Mailboxes</h1>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">The business email accounts shown in Mail. They keep their email host, addresses and history; the CMS reads and sends with their existing settings.</p>
    </div>
    {#if phase === 'ready'}
      <div class="flex shrink-0 items-center gap-3">
        <button type="button" class={btnPrimary} onclick={openNew} disabled={!setup.configured}><Plus size={16} />Connect a mailbox</button>
      </div>
    {/if}
  </header>

  {#if phase === 'loading'}
    <div class="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading mailboxes">
      {#each [1, 2] as i (i)}<div class="{card} h-56 animate-pulse bg-sand/30"></div>{/each}
    </div>
  {:else if phase === 'not_set_up'}
    <MailNotReady onretry={() => load()} onmailboxes={false} />
  {:else if phase === 'error'}
    <section class="{card} grid place-items-center gap-3 px-6 py-14 text-center" role="alert">
      <span class="grid size-12 place-items-center rounded-full bg-red-50 text-red-600"><CircleAlert size={22} /></span>
      <h2 class="text-lg font-semibold text-ink">The mailboxes could not be loaded</h2>
      <p class="max-w-md text-sm text-ink/60">{loadError}</p>
      <button type="button" class={btnSecondary} onclick={() => load()}><RefreshCw size={15} />Try again</button>
    </section>
  {:else}
    {#if !setup.configured}
      <p class="{card} flex items-start gap-3 border-amber-200 bg-amber-50/60 p-4 text-sm text-ink/80" role="status">
        <CircleAlert size={18} class="mt-0.5 shrink-0 text-amber-600" />
        Mail needs its encryption key on the server (MAIL_SECRET_KEY) before a mailbox can be connected. Passwords are only ever stored encrypted with it.
      </p>
    {/if}

    <section aria-labelledby="mailboxes">
      <h2 id="mailboxes" class="sr-only">Connected mailboxes</h2>
      {#if rows.length}
        <div class="grid gap-4 lg:grid-cols-2">
          {#each rows as a (a.id)}
            <article class="{card} flex flex-col p-5">
              <header class="flex items-start gap-3">
                <span class="grid size-10 shrink-0 place-items-center rounded-full bg-[#f6d21b] text-[#2b2722]"><Mail size={18} /></span>
                <div class="min-w-0 flex-1">
                  <h3 class="flex flex-wrap items-center gap-2 font-semibold text-ink">
                    <span class="truncate">{a.display_name}</span>
                    <span class={tag(STATUS[a.status]?.tone ?? 'neutral')}>{STATUS[a.status]?.label ?? a.status}</span>
                    {#if a.is_default}<span class={tag('gold')}>Default</span>{/if}
                  </h3>
                  <p class="truncate text-sm text-ink/60">{a.email_address}</p>
                </div>
              </header>
              {#if a.last_error && (a.status === 'error' || a.status === 'pending')}
                <p class="mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"><CircleAlert size={16} class="mt-0.5 shrink-0" /><span>{a.last_error}{a.last_error_at ? ` (${longWhen(a.last_error_at)})` : ''}</span></p>
              {/if}
              <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div class="min-w-0">
                  <dt class="text-xs text-ink/55">Incoming (IMAP)</dt>
                  <dd class="truncate font-medium text-ink">{#if a.imap_host}{a.imap_host}:{a.imap_port} · {SECURITY_LABEL[a.imap_security ?? 'tls']}{:else}<span class="text-ink/45">Not loaded</span>{/if}</dd>
                </div>
                <div class="min-w-0">
                  <dt class="text-xs text-ink/55">Outgoing (SMTP)</dt>
                  <dd class="truncate font-medium text-ink">{#if a.smtp_host}{a.smtp_host}:{a.smtp_port} · {SECURITY_LABEL[a.smtp_security ?? 'tls']}{:else}<span class="text-ink/45">Not loaded</span>{/if}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink/55">Brings in</dt>
                  <dd class="font-medium text-ink">{#if a.sync_window}Mail from {WINDOW_LABEL[a.sync_window]}{a.backfill_done === false ? ' (still reading)' : ''}{:else}<span class="text-ink/45">Not loaded</span>{/if}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink/55">Last checked</dt>
                  <dd class="font-medium text-ink tabular-nums">{a.last_synced_at ? longWhen(a.last_synced_at) : 'Not yet'}</dd>
                </div>
              </dl>
              <div class="mt-4 flex flex-wrap gap-2 border-t border-ink/10 pt-4">
                <button type="button" class={btnSm} onclick={() => openEdit(a)}><Pencil size={14} />{a.status === 'error' ? 'Fix settings' : 'Edit'}</button>
                <button type="button" class={btnSm} disabled={busy === `members:${a.id}`} onclick={() => openMembers(a)}><Users size={14} />Who can use it</button>
                {#if a.status !== 'paused'}<button type="button" class={btnSm} disabled={busy === `sync:${a.id}`} onclick={() => syncNow(a)}><RefreshCw size={14} class={busy === `sync:${a.id}` ? 'animate-spin' : ''} />Check now</button>{/if}
                {#if !a.is_default}<button type="button" class={btnSmGhost} disabled={busy === `default:${a.id}`} onclick={() => makeDefault(a)}><Star size={14} />Make default</button>{/if}
                {#if a.status === 'paused'}
                  <button type="button" class={btnSmGhost} disabled={busy === `state:${a.id}`} onclick={() => pause(a, false)}><Play size={14} />Resume</button>
                {:else}
                  <button type="button" class={btnSmGhost} disabled={busy === `state:${a.id}`} onclick={() => pause(a, true)}><Pause size={14} />Pause</button>
                {/if}
                <button type="button" class={btnSmDanger} disabled={busy === `remove:${a.id}`} onclick={() => remove(a)}><Trash2 size={14} />Remove</button>
              </div>
            </article>
          {/each}
        </div>
      {:else}
        <div class="{card} grid place-items-center gap-3 px-6 py-14 text-center">
          <span class="grid size-12 place-items-center rounded-full bg-[#f6d21b] text-[#2b2722]"><Mail size={22} /></span>
          <h3 class="text-lg font-semibold text-ink">Connect the first mailbox</h3>
          <p class="max-w-lg text-sm leading-6 text-ink/60">Use the mailbox’s own address and password. The email host, the MX records and all existing mail stay as they are.</p>
          <button type="button" class={btnPrimary} onclick={openNew} disabled={!setup.configured}><Plus size={16} />Connect a mailbox</button>
        </div>
      {/if}
    </section>

    <section aria-labelledby="templates">
      <div class="mb-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="templates" class="text-base font-semibold text-ink">Reply templates</h2>
          <p class="max-w-2xl text-sm text-ink/60">Text to start a message with. Placeholders such as {'{{first_name}}'} are filled from the linked booking or the sender; one that is not known stays visible so you can fill it in.</p>
        </div>
        <button type="button" class={btnSecondary} onclick={() => openTemplate(null)}><Plus size={15} />New template</button>
      </div>
      {#if templates.length}
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {#each templates as t (t.id)}
            <article class="{card} flex flex-col p-4">
              <h3 class="font-semibold text-ink">{t.name}</h3>
              {#if t.subject}<p class="mt-0.5 truncate text-xs text-ink/55">Subject: {t.subject}</p>{/if}
              <p class="mt-2 line-clamp-4 flex-1 text-sm whitespace-pre-line text-ink/75">{t.body_text}</p>
              <div class="mt-3 flex gap-2">
                <button type="button" class={btnSm} onclick={() => openTemplate(t)}><Pencil size={14} />Edit</button>
                <button type="button" class={btnSmDanger} onclick={() => deleteTemplate(t)}><Trash2 size={14} />Delete</button>
              </div>
            </article>
          {/each}
        </div>
      {:else}
        <p class="{card} p-6 text-center text-sm text-ink/55">No templates yet.</p>
      {/if}
    </section>
  {/if}
</section>

<!-- Connect or edit a mailbox -->
<dialog bind:this={formDialog} class="mail-dialog mail-dialog-lg" aria-labelledby="account-title" onclose={() => (f.password = '')}>
  <form class="flex max-h-[calc(100dvh-2rem)] flex-col" onsubmit={(e) => { e.preventDefault(); void save(); }} autocomplete="off">
    <header class="flex items-start gap-3 border-b border-ink/10 p-5">
      <div class="flex-1">
        <h2 id="account-title" class="text-lg font-semibold text-ink">{editing ? `Edit ${editing.email_address}` : 'Connect a mailbox'}</h2>
        <p class="text-sm text-ink/60">The settings the mailbox already uses at its email host. Test them before saving.</p>
      </div>
      <button type="button" class={iconBtn} aria-label="Close" onclick={closeForm}><X size={18} /></button>
    </header>

    <div class="grid flex-1 gap-5 overflow-y-auto p-5">
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="grid gap-1">
          <span class={labelText}>Email address</span>
          <input class={field} type="email" required maxlength="320" list="site-mailboxes" spellcheck="false" bind:value={f.email_address} oninput={onAddress} disabled={!!editing} placeholder="info@key2africasafaris.com" />
          {#if fieldErrors.email_address}<span class="text-xs text-destructive">{fieldErrors.email_address}</span>{/if}
          <datalist id="site-mailboxes">{#each setup.site_mailboxes as m (m.address)}<option value={m.address}>{m.kind}</option>{/each}</datalist>
        </label>
        <label class="grid gap-1">
          <span class={labelText}>Name shown to recipients</span>
          <input class={field} required maxlength="120" bind:value={f.display_name} placeholder="Key2africa Safaris" />
          {#if fieldErrors.display_name}<span class="text-xs text-destructive">{fieldErrors.display_name}</span>{/if}
        </label>
        <label class="grid gap-1">
          <span class={labelText}>Username</span>
          <input class={field} required maxlength="320" spellcheck="false" autocomplete="off" bind:value={f.username} oninput={() => { usernameTouched = true; test = null; }} />
          {#if userWarning}
            <span class="flex items-start gap-1 text-xs text-amber-700"><TriangleAlert size={12} class="mt-0.5 shrink-0" />{userWarning}</span>
          {:else}
            <span class="text-xs text-ink/55">Usually the full email address.</span>
          {/if}
          {#if fieldErrors.username}<span class="text-xs text-destructive">{fieldErrors.username}</span>{/if}
        </label>
        <label class="grid gap-1">
          <span class={labelText}>{editing ? 'New password (leave empty to keep)' : 'Password'}</span>
          <input class={field} type="password" maxlength="1024" autocomplete="new-password" spellcheck="false" bind:value={f.password} oninput={() => (test = null)} required={!editing} />
          <span class="flex items-start gap-1 text-xs text-ink/55"><KeyRound size={12} class="mt-0.5 shrink-0" />Stored encrypted. Never shown again, not even to administrators.</span>
          {#if fieldErrors.password}<span class="text-xs text-destructive">{fieldErrors.password}</span>{/if}
        </label>
      </div>

      <fieldset class="grid gap-3 rounded-lg border border-ink/10 p-4">
        <legend class="px-1 text-sm font-semibold text-ink">Email host</legend>
        <label class="grid gap-1">
          <span class={labelText}>Provider</span>
          <select class={field} value={preset} onchange={(e) => applyPreset(e.currentTarget.value)}>
            {#each PRESETS as p (p.key)}<option value={p.key}>{p.label}</option>{/each}
            <option value="custom">Custom: enter the host's settings</option>
          </select>
          {#if presetInfo}<span class="text-xs text-ink/55">{presetInfo.note}</span>{/if}
        </label>
        <div class="grid gap-3 sm:grid-cols-[1fr_6rem_8rem]">
          <label class="grid gap-1"><span class={labelText}>Incoming server (IMAP)</span><input class={field} required maxlength="253" spellcheck="false" bind:value={f.imap_host} oninput={serverEdited} />{#if fieldErrors.imap_host}<span class="text-xs text-destructive">{fieldErrors.imap_host}</span>{/if}</label>
          <label class="grid gap-1"><span class={labelText}>Port</span><input class={field} type="number" min="1" max="65535" required bind:value={f.imap_port} oninput={serverEdited} />{#if fieldErrors.imap_port}<span class="text-xs text-destructive">{fieldErrors.imap_port}</span>{/if}</label>
          <label class="grid gap-1"><span class={labelText}>Encryption</span><select class={field} value={f.imap_security} onchange={(e) => security('imap', e.currentTarget.value as Security)}><option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option></select></label>
        </div>
        <div class="grid gap-3 sm:grid-cols-[1fr_6rem_8rem]">
          <label class="grid gap-1"><span class={labelText}>Outgoing server (SMTP)</span><input class={field} required maxlength="253" spellcheck="false" bind:value={f.smtp_host} oninput={serverEdited} />{#if fieldErrors.smtp_host}<span class="text-xs text-destructive">{fieldErrors.smtp_host}</span>{/if}</label>
          <label class="grid gap-1"><span class={labelText}>Port</span><input class={field} type="number" min="1" max="65535" required bind:value={f.smtp_port} oninput={serverEdited} />{#if fieldErrors.smtp_port}<span class="text-xs text-destructive">{fieldErrors.smtp_port}</span>{/if}</label>
          <label class="grid gap-1"><span class={labelText}>Encryption</span><select class={field} value={f.smtp_security} onchange={(e) => security('smtp', e.currentTarget.value as Security)}><option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option></select></label>
        </div>
        <p class="text-xs text-ink/55">Certificates are always checked. Only public server names are accepted.</p>
      </fieldset>

      <div class="flex flex-wrap items-start gap-3">
        <button type="button" class={btnSecondary} disabled={busy === 'test' || !f.email_address || !f.username || (!f.password && !editing)} onclick={runTest}>
          <RefreshCw size={15} class={busy === 'test' ? 'animate-spin' : ''} />{busy === 'test' ? 'Testing…' : 'Test connection'}
        </button>
        {#if test}
          <ul class="grid min-w-0 flex-1 gap-1.5 text-sm" aria-live="polite">
            {#each [['Receiving', test.incoming], ['Sending', test.outgoing]] as const as [label, r] (label)}
              <li class="flex items-start gap-2 rounded-lg px-3 py-2 {r.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}">
                {#if r.ok}<Check size={16} class="mt-0.5 shrink-0" />{:else}<CircleAlert size={16} class="mt-0.5 shrink-0" />{/if}
                <span><span class="font-semibold">{label}:</span> {r.message}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="min-w-0 flex-1 self-center text-xs text-ink/55">Receiving (IMAP) and sending (SMTP) are tested separately.</p>
        {/if}
      </div>

      <fieldset class="grid gap-2">
        <legend class="mb-1 text-sm font-semibold text-ink">Mail to bring in</legend>
        <div class="flex flex-wrap gap-2">
          {#each setup.windows as w (w.value)}
            <label class="flex cursor-pointer items-center gap-2 rounded-md border border-ink/10 px-3 py-2 text-sm text-ink/80 has-[:checked]:border-ink/50 has-[:checked]:bg-sand/40 has-[:checked]:font-medium has-[:checked]:text-ink">
              <input type="radio" name="window" value={w.value} bind:group={f.sync_window} class="accent-[#38332c]" />{w.label}
            </label>
          {/each}
        </div>
        <p class="text-xs text-ink/55">Newest first. New mail always comes in; this only sets how far back the first reading goes.</p>
      </fieldset>

      <fieldset class="grid gap-3">
        <legend class="mb-1 text-sm font-semibold text-ink">Signature</legend>
        <label class="flex cursor-pointer items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" bind:checked={useCard} class="mt-0.5 accent-[#38332c]" />
          <span><span class="font-medium">Use the designed signature card</span><span class="block text-xs text-ink/55">Logo, contact links, planning links, office and social icons, sent under new messages and replies.</span></span>
        </label>

        {#if useCard}
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="grid gap-1">
              <span class={labelText}>Name</span>
              <input class={field} maxlength="80" bind:value={sig.name} placeholder="Amani Mahewa" />
              {#if cardErrors.name}<span class="text-xs text-red-700">{cardErrors.name}</span>{/if}
            </label>
            <label class="grid gap-1">
              <span class={labelText}>Role</span>
              <input class={field} maxlength="120" bind:value={sig.role} placeholder="Managing Director · Key2africa Safaris" />
            </label>
          </div>
          <label class="grid gap-1">
            <span class={labelText}>Office address</span>
            <textarea class={area} rows="2" maxlength="240" bind:value={sig.office_address}></textarea>
            <span class="text-xs text-ink/55">Two lines read best. Leave empty to drop the office panel.</span>
          </label>
          <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <label class="grid gap-1">
              <span class={labelText}>News line</span>
              <input class={field} maxlength="120" bind:value={sig.banner_text} />
            </label>
            <label class="grid gap-1">
              <span class={labelText}>Its button</span>
              <input class={field} maxlength="30" bind:value={sig.banner_link_text} />
            </label>
          </div>
          <label class="grid gap-1">
            <span class={labelText}>Countries</span>
            <input class={field} maxlength="160" bind:value={sig.countries} />
          </label>
          <details class="rounded-lg border border-ink/10 px-3 py-2" open={CARD_LINKS.some(([k]) => cardErrors[k]) || !!cardErrors.banner_url}>
            <summary class="cursor-pointer text-sm font-medium text-ink">Links</summary>
            <div class="mt-3 grid gap-3">
              {#each [...CARD_LINKS, ['banner_url', 'News line link'] as [keyof SignatureCard, string]] as [key, label] (key)}
                <label class="grid gap-1">
                  <span class={labelText}>{label}</span>
                  <input class={field} type="url" maxlength="600" spellcheck="false" bind:value={sig[key]} />
                  {#if cardErrors[key]}<span class="text-xs text-red-700">{cardErrors[key]}</span>{/if}
                </label>
              {/each}
              <p class="text-xs text-ink/55">Leave a link empty to leave its line or icon out.</p>
            </div>
          </details>

          <div class="grid gap-1">
            <span class={labelText}>Preview</span>
            {#if cardPreview}
              <iframe
                title="Signature preview"
                class="w-full rounded-lg border border-ink/10 bg-white"
                style="height: 30rem"
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                srcdoc={`<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:16px;background:#fff">${cardPreview.html}</body></html>`}
              ></iframe>
              <span class="text-xs text-ink/55">Mail apps that block pictures until asked still show every word and link. The plain-text part of each email reads:</span>
              <pre class="whitespace-pre-wrap rounded-lg bg-sand/40 px-3 py-2 text-xs text-ink/80">{cardPreview.text}</pre>
            {:else}
              <p class="text-sm text-ink/55">Building the preview…</p>
            {/if}
          </div>
        {:else}
          <label class="grid gap-1">
            <span class="sr-only">Plain signature</span>
            <textarea class={area} rows="4" maxlength="4000" bind:value={f.signature_text} placeholder={'Kind regards,\nKey2africa Safaris'}></textarea>
            <span class="text-xs text-ink/55">Added under new messages and replies from this mailbox.</span>
          </label>
        {/if}
      </fieldset>

      {#if formError}<p class="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"><CircleAlert size={16} class="mt-0.5 shrink-0" />{formError}</p>{/if}
    </div>

    <footer class="flex flex-wrap justify-end gap-2 border-t border-ink/10 p-4">
      <button type="button" class={btnGhost} onclick={closeForm}>Cancel</button>
      <button class={btnPrimary} disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : editing ? 'Save changes' : 'Connect mailbox'}</button>
    </footer>
  </form>
</dialog>

<!-- Who can use a mailbox -->
<dialog bind:this={membersDialog} class="mail-dialog mail-dialog-lg" aria-labelledby="members-title">
  {#if membersFor}
    <div class="flex max-h-[calc(100dvh-2rem)] flex-col">
      <header class="flex items-start gap-3 border-b border-ink/10 p-5">
        <div class="flex-1">
          <h2 id="members-title" class="text-lg font-semibold text-ink">Who can use {membersFor.email_address}</h2>
          <p class="text-sm text-ink/60">People who manage mail see every mailbox. Everyone else sees only the mailboxes listed for them here.</p>
        </div>
        <button type="button" class={iconBtn} aria-label="Close" onclick={() => membersDialog?.close()}><X size={18} /></button>
      </header>
      <div class="overflow-y-auto p-5">
        {#if candidates.length}
          <ul class="grid gap-2">
            {#each candidates as c (c.user_id)}
              <li class="flex flex-wrap items-center gap-3 rounded-lg border border-ink/10 px-3 py-2.5">
                <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium text-ink">{c.full_name}</span><span class="block truncate text-xs text-ink/55">{c.email}</span></span>
                <select class={fieldSm} bind:value={access[c.user_id]} aria-label="Access for {c.full_name}">
                  <option value="none">No access</option>
                  <option value="read">Can read</option>
                  <option value="send">Can read and send</option>
                </select>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="text-sm text-ink/60">Nobody else can open Mail yet. Give a role the Mail permission on <a class="font-medium text-forest hover:text-ink" href="/admin/roles">Roles &amp; permissions</a> first.</p>
        {/if}
      </div>
      <footer class="flex justify-end gap-2 border-t border-ink/10 p-4">
        <button type="button" class={btnGhost} onclick={() => membersDialog?.close()}>Cancel</button>
        <button type="button" class={btnPrimary} disabled={busy === 'members'} onclick={saveMembers}>{busy === 'members' ? 'Saving…' : 'Save'}</button>
      </footer>
    </div>
  {/if}
</dialog>

<!-- A template -->
<dialog bind:this={tplDialog} class="mail-dialog mail-dialog-lg" aria-labelledby="tpl-title">
  <form class="flex max-h-[calc(100dvh-2rem)] flex-col" onsubmit={(e) => { e.preventDefault(); void saveTemplate(); }}>
    <header class="flex items-start gap-3 border-b border-ink/10 p-5">
      <h2 id="tpl-title" class="flex-1 text-lg font-semibold text-ink">{tpl.id ? 'Edit template' : 'New template'}</h2>
      <button type="button" class={iconBtn} aria-label="Close" onclick={() => tplDialog?.close()}><X size={18} /></button>
    </header>
    <div class="grid gap-4 overflow-y-auto p-5">
      <label class="grid gap-1"><span class={labelText}>Name</span><input class={field} required maxlength="120" bind:value={tpl.name} placeholder="Quote follow-up" /></label>
      <label class="grid gap-1"><span class={labelText}>Subject <span class="font-normal text-ink/45">(optional)</span></span><input class={field} maxlength="300" bind:value={tpl.subject} /></label>
      <label class="grid gap-1"><span class={labelText}>Text</span><textarea bind:this={tplBody} class={area} rows="10" required maxlength="20000" bind:value={tpl.body_text}></textarea></label>
      {#if placeholders.length}
        <div>
          <p class="mb-1.5 text-xs font-medium text-ink/55">Insert a placeholder</p>
          <div class="flex flex-wrap gap-1.5">
            {#each placeholders as p (p)}<button type="button" class="rounded-md border border-ink/15 px-2 py-0.5 text-xs font-medium text-ink hover:border-ink/40" onclick={() => insertPlaceholder(p)}>{PLACEHOLDER_LABEL[p] ?? p}</button>{/each}
          </div>
        </div>
      {/if}
      {#if tplError}<p class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{tplError}</p>{/if}
    </div>
    <footer class="flex justify-end gap-2 border-t border-ink/10 p-4">
      <button type="button" class={btnGhost} onclick={() => tplDialog?.close()}>Cancel</button>
      <button class={btnPrimary} disabled={busy === 'tpl'}>{busy === 'tpl' ? 'Saving…' : 'Save template'}</button>
    </footer>
  </form>
</dialog>
