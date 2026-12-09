<script lang="ts">
  /**
   * The calm state for a server where mail isn't there yet (the API answers
   * 404 or 503: no mail routes or tables). Managers get the way to Mailboxes.
   */
  import { Mail } from '@lucide/svelte';
  import { can } from '$lib/admin/access.svelte';
  import { btnPrimary, card } from './ui';

  let { onretry, onmailboxes = true }: { onretry?: () => void; onmailboxes?: boolean } = $props();
</script>

<section class="{card} grid place-items-center gap-3 px-6 py-14 text-center" role="status">
  <span class="grid size-12 place-items-center rounded-full bg-[#f6d21b] text-[#2b2722]"><Mail size={22} /></span>
  <h2 class="text-lg font-semibold text-ink">Mail isn't set up yet</h2>
  <p class="max-w-md text-sm leading-6 text-ink/60">
    The business mailboxes will show here once mail is switched on for this site.
    {#if can('mail.manage')}Then connect the first mailbox with its existing settings; nothing changes at the email host.{:else}A manager connects the mailboxes and chooses who can use each one.{/if}
  </p>
  <div class="mt-1 flex flex-wrap justify-center gap-3">
    {#if can('mail.manage') && onmailboxes}<a class={btnPrimary} href="/admin/mail/accounts">Go to Mailboxes</a>{/if}
    {#if onretry}<button type="button" class="text-sm font-medium text-forest hover:text-ink" onclick={onretry}>Check again</button>{/if}
  </div>
</section>
