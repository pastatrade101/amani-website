<script lang="ts">
  /**
   * A To / Cc / Bcc field: addresses as chips, typed or picked from people
   * seen in mail (exact prefix matches from the API). Enter, comma, semicolon,
   * Tab or leaving the field turns text into a chip.
   */
  import { X } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import type { Addr, MailContact } from '$lib/admin/mail';

  let { label, value = $bindable([]), id }: { label: string; value: Addr[]; id: string } = $props();

  let text = $state('');
  let options = $state<MailContact[]>([]);
  let active = $state(-1);
  let open = $state(false);
  let problem = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ctrl: AbortController | null = null;

  const ADDRESS = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;

  function parse(raw: string): Addr | null {
    const s = raw.trim().replace(/[,;]+$/, '');
    if (!s) return null;
    const m = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(s);
    const address = (m ? m[2]! : s).trim().toLowerCase();
    if (!ADDRESS.test(address)) return null;
    return { name: m ? m[1]!.trim() : '', address };
  }

  function add(a: Addr) {
    if (!value.some((v) => v.address === a.address)) value = [...value, a];
    text = '';
    options = [];
    open = false;
    active = -1;
    problem = null;
  }

  function commit(): boolean {
    if (!text.trim()) return true;
    const parts = text.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
    const bad: string[] = [];
    for (const p of parts) {
      const a = parse(p);
      if (a) add(a);
      else bad.push(p);
    }
    text = bad.join(', ');
    problem = bad.length ? `${bad[0]} is not an email address` : null;
    return !bad.length;
  }

  function search() {
    clearTimeout(timer);
    const q = text.trim();
    if (q.length < 2) {
      options = [];
      open = false;
      return;
    }
    timer = setTimeout(async () => {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const r = await api.mail.contacts(q, ctrl.signal);
        options = (r.data?.contacts ?? []).filter((c) => !value.some((v) => v.address === c.address));
        open = options.length > 0;
        active = -1;
      } catch {
        // A slow or aborted lookup only means no suggestions.
      }
    }, 180);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' && open) {
      e.preventDefault();
      active = Math.min(active + 1, options.length - 1);
    } else if (e.key === 'ArrowUp' && open) {
      e.preventDefault();
      active = Math.max(active - 1, 0);
    } else if (e.key === 'Enter' || e.key === ',' || e.key === ';' || e.key === 'Tab') {
      if (open && active >= 0) {
        e.preventDefault();
        const c = options[active]!;
        add({ name: c.name ?? '', address: c.address });
      } else if (text.trim()) {
        if (e.key !== 'Tab') e.preventDefault();
        commit();
      }
    } else if (e.key === 'Backspace' && !text && value.length) {
      value = value.slice(0, -1);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      e.preventDefault();
      open = false;
    }
  }

  /** For the composer before sending: turn what is still typed into chips; false if some of it is not an address. */
  export function flush(): boolean {
    return commit();
  }
</script>

<div class="relative">
  <div class="flex min-h-9 flex-wrap items-center gap-1.5 border-b border-ink/10 px-1 py-1 focus-within:border-ink/40">
    <label for={id} class="w-8 shrink-0 text-xs text-ink/50">{label}</label>
    {#each value as a (a.address)}
      <span class="inline-flex max-w-full items-center gap-1 rounded-md bg-sand/70 py-0.5 pr-0.5 pl-2 text-xs text-ink" title={a.address}>
        <span class="truncate">{a.name || a.address}</span>
        <button type="button" class="grid size-5 place-items-center rounded text-ink/50 hover:bg-ink/10 hover:text-ink" aria-label="Remove {a.address}" onclick={() => (value = value.filter((v) => v.address !== a.address))}><X size={12} /></button>
      </span>
    {/each}
    <input
      {id}
      class="min-w-[10rem] flex-1 border-0 bg-transparent px-1 py-1 text-sm text-ink shadow-none outline-none focus:ring-0"
      type="text"
      autocomplete="off"
      spellcheck="false"
      role="combobox"
      aria-expanded={open}
      aria-controls="{id}-list"
      aria-autocomplete="list"
      aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
      bind:value={text}
      oninput={search}
      onkeydown={onKey}
      onblur={() => setTimeout(() => { open = false; commit(); }, 150)}
      onpaste={() => setTimeout(commit, 0)}
    />
  </div>
  {#if problem}<p class="mt-1 text-xs text-destructive">{problem}</p>{/if}
  {#if open}
    <ul id="{id}-list" role="listbox" class="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-lg border border-ink/10 bg-surface py-1 shadow-lg">
      {#each options as c, i (c.address)}
        <li id="{id}-opt-{i}" role="option" aria-selected={i === active}>
          <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm {i === active ? 'bg-sand/70' : 'hover:bg-sand/50'}" onmousedown={(e) => { e.preventDefault(); add({ name: c.name ?? '', address: c.address }); }}>
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium text-ink">{c.name || c.address}</span>
              {#if c.name}<span class="block truncate text-xs text-ink/55">{c.address}</span>{/if}
            </span>
            {#if c.source && c.source !== 'mail'}<span class="rounded bg-[#f6d21b]/35 px-1.5 py-0.5 text-[11px] font-medium text-[#2b2722]">{c.source === 'customer' ? 'Customer' : c.source === 'booking' ? 'Booking' : c.source}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
