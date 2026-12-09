<script lang="ts">
  /** The mail screens' confirmation dialog; ask() in confirm.svelte.ts opens it. */
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import { TriangleAlert, CircleHelp } from '@lucide/svelte';
  import { answer, pending } from './confirm.svelte';
  import { btnPrimary, btnSecondary } from './ui';

  const q = $derived(pending.q);
</script>

<AlertDialog.Root open={!!q} onOpenChange={(next) => { if (!next) answer(false); }}>
  <AlertDialog.Content>
    {#if q}
      <div class="flex size-11 items-center justify-center rounded-xl {q.danger ? 'bg-destructive/10 text-destructive' : 'bg-[#f6d21b]/35 text-[#2b2722]'}">
        {#if q.danger}<TriangleAlert size={21} />{:else}<CircleHelp size={21} />{/if}
      </div>
      <AlertDialog.Header>
        <AlertDialog.Title>{q.title}</AlertDialog.Title>
        <AlertDialog.Description>{q.message}</AlertDialog.Description>
      </AlertDialog.Header>
      <AlertDialog.Footer>
        <button type="button" class={btnSecondary} onclick={() => answer(false)}>Cancel</button>
        <button type="button" class="{btnPrimary} {q.danger ? '!bg-destructive hover:!bg-destructive/90' : ''}" onclick={() => answer(true)}>{q.confirmLabel}</button>
      </AlertDialog.Footer>
    {/if}
  </AlertDialog.Content>
</AlertDialog.Root>
