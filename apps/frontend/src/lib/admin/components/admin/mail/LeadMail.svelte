<script lang="ts">
  /**
   * On a booking: the mailbox conversations linked to it (linked by hand in
   * Mail, or when the enquiry was made from an email). Shown only to people
   * who can read mail, and only conversations in mailboxes they may open. It
   * renders nothing when the API says can_read is false, or when mail is not
   * there at all.
   */
  import { onMount } from 'svelte';
  import { Mail } from '@lucide/svelte';
  import { api } from '$lib/admin/api/client';
  import { can } from '$lib/admin/access.svelte';
  import { shortWhen, type LinkedThread } from '$lib/admin/mail';

  let { leadId }: { leadId: string } = $props();

  let threads = $state<LinkedThread[]>([]);
  let phase = $state<'loading' | 'ready' | 'hidden'>('loading');
  const VIA: Record<string, string> = { booking: 'this booking', lead: 'this booking', quotation: 'a quotation', customer: 'the customer' };

  onMount(async () => {
    if (!can('mail.view')) {
      phase = 'hidden';
      return;
    }
    try {
      const r = await api.mail.linked(leadId);
      threads = r.data?.threads ?? [];
      phase = r.data?.can_read ? 'ready' : 'hidden';
    } catch {
      phase = 'hidden';
    }
  });
</script>

{#if phase !== 'hidden'}
  <section class="rounded-2xl border border-ink/10 bg-surface p-4" aria-labelledby="lead-mail-{leadId}">
    <div class="flex items-center gap-2">
      <h3 id="lead-mail-{leadId}" class="flex flex-1 items-center gap-2 text-sm font-semibold text-ink"><Mail size={15} class="text-ink/50" />Mailbox conversations</h3>
      <a class="text-xs font-medium text-forest hover:text-ink" href="/admin/mail">Open Mail</a>
    </div>
    {#if phase === 'loading'}
      <div class="mt-2 h-10 animate-pulse rounded-md bg-sand/60" aria-busy="true"></div>
    {:else if threads.length}
      <ul class="mt-2 grid gap-1">
        {#each threads as t (t.thread_id)}
          <li>
            <a class="-mx-2 block rounded-md px-2 py-1.5 hover:bg-sand/50" href="/admin/mail?t={t.thread_id}">
              <span class="flex items-center gap-2 text-sm">
                <span class="size-1.5 shrink-0 rounded-full {t.unread_count ? 'bg-[#e0b800]' : 'bg-transparent'}" aria-hidden="true"></span>
                <span class="min-w-0 flex-1 truncate {t.unread_count ? 'font-semibold text-ink' : 'text-ink/80'}">{t.subject || '(no subject)'}</span>
                <span class="shrink-0 text-xs text-ink/50 tabular-nums">{shortWhen(t.last_message_at)}</span>
              </span>
              <span class="mt-0.5 block truncate pl-3.5 text-xs text-ink/55">{t.message_count} message{t.message_count === 1 ? '' : 's'} · {t.account_address}{t.via && VIA[t.via] ? ` · via ${VIA[t.via]}` : ''}</span>
            </a>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="mt-1 text-sm text-ink/55">None linked yet. Link a conversation from Mail.</p>
    {/if}
  </section>
{/if}
