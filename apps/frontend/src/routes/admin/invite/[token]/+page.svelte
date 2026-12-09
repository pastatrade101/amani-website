<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { ArrowLeft, Binoculars, Eye, EyeOff, KeyRound, LoaderCircle, PawPrint } from '@lucide/svelte';
  import { PHOTO } from '$lib/media-photos';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Label } from '$lib/components/ui/label';
  import { api, type InviteView } from '$lib/admin/api/client';
  import { safeUrl } from '$lib/home-content';

  /*
   * /admin/invite/<token>: someone invited to the CMS sets their name and
   * password here and is signed straight in with the role they were given.
   */

  const token = $derived(page.params.token ?? '');
  const logo = $derived(safeUrl(page.data.branding?.logo_url, ''));

  let invite = $state<InviteView | null>(null);
  let loadError = $state('');
  let loading = $state(true);

  let fullName = $state('');
  let phone = $state('');
  let password = $state('');
  let confirm = $state('');
  let show = $state(false);
  let saving = $state(false);
  let error = $state('');

  const expires = $derived(invite ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(invite.expires_at)) : '');
  const tooShort = $derived(password.length > 0 && password.length < 10);
  const mismatch = $derived(confirm.length > 0 && confirm !== password);

  onMount(async () => {
    try {
      const res = await api.auth.invite(token);
      invite = res.data;
      fullName = res.data.full_name ?? '';
    } catch (cause) {
      loadError = cause instanceof Error ? cause.message : 'This invitation link is not valid any more.';
    } finally {
      loading = false;
    }
  });

  async function accept(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    if (password.length < 10) { error = 'Use at least 10 characters for your password.'; return; }
    if (password !== confirm) { error = 'The two passwords are different.'; return; }
    saving = true;
    error = '';
    try {
      const res = await api.auth.acceptInvite(token, { full_name: fullName.trim(), password, phone: phone.trim() || null });
      ['admin_token', 'admin_user', 'admin_permissions'].forEach((key) => localStorage.removeItem(key));
      localStorage.setItem('admin_token', res.data.token);
      localStorage.setItem('admin_user', JSON.stringify(res.data.user));
      password = '';
      confirm = '';
      await goto('/admin', { replaceState: true });
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Something went wrong. Please try again.';
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head>
  <title>Accept your invitation | Key2africa CMS</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

{#snippet badge(kind: 'key' | 'lost')}
  <!-- A brand-gold medallion; paw prints wander off it, as if something walked by. -->
  <div class="relative mb-8 h-[92px] w-[190px]" aria-hidden="true">
    <span class="badge-ring absolute top-0 left-0 grid size-[92px] place-items-center rounded-full bg-[#f6d21b] text-[#2b2722] shadow-[0_10px_30px_rgb(246_210_27/0.45)]">
      <span class="grid size-[72px] place-items-center rounded-full border-2 border-dashed border-[#2b2722]/25">
        {#if kind === 'key'}<KeyRound size={34} strokeWidth={1.8} class="key-wiggle" />{:else}<Binoculars size={34} strokeWidth={1.8} class="peek" />{/if}
      </span>
    </span>
    {#each [[104, 58, 70, 0], [128, 34, 95, 1], [150, 56, 80, 2], [172, 30, 105, 3]] as [x, y, r, n] (n)}
      <PawPrint size={15} class="paw absolute text-[#2b2722]" style={`left:${x}px;top:${y}px;transform:rotate(${r}deg);animation-delay:${n * 180}ms;opacity:${0.8 - n * 0.14}`} />
    {/each}
  </div>
{/snippet}

<main class="grid min-h-dvh bg-[#fbfaf9] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
  <aside class="relative hidden overflow-hidden lg:block" aria-hidden="true">
    <img src={PHOTO.vehiclesAcacia} alt="" class="absolute inset-0 size-full object-cover" />
    <div class="absolute inset-0 bg-[linear-gradient(180deg,rgb(27_25_22/0.35),rgb(27_25_22/0.15)_35%,rgb(27_25_22/0.85))]"></div>
    <div class="absolute inset-x-12 bottom-14 max-w-md text-white">
      <p class="text-[34px] leading-tight font-semibold tracking-[-0.02em]">Every great safari starts with a good team.</p>
      <p class="mt-4 text-sm leading-7 text-white/75">Rates, quotes, guests and stories, kept in one place by the people who know Africa best.</p>
    </div>
  </aside>

  <section class="relative flex flex-col justify-center px-6 py-16 sm:px-12">
    <a href="/" class="absolute top-8 left-6 inline-flex items-center gap-2 text-xs text-ink/55 hover:text-ink sm:left-12"><ArrowLeft size={14} /> Back to the website</a>
    <div class="mx-auto w-full max-w-[25rem]">
      {#if logo}<a href="/" class="mb-10 block w-fit" aria-label="Key2africa Safaris home"><img src={logo} alt="Key2africa Tours and Safaris" class="h-14 w-auto" width="243" height="140" /></a>{/if}

      {#if loading}
        <p class="text-sm text-ink/60" role="status"><LoaderCircle class="mr-2 inline size-4 animate-spin" />Following the tracks to your invitation…</p>
      {:else if loadError}
        {@render badge('lost')}
        <h1 class="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-ink">This invitation has wandered off</h1>
        <p class="mt-3 text-[15px] leading-7 text-ink/62">We scanned the whole savannah and couldn't find it. Links work once and expire after 7 days, so ask whoever invited you to send a fresh one.</p>
        <div class="mt-8 flex flex-wrap items-center gap-5">
          <Button href="/admin/login" variant="safari" class="h-11 rounded-lg px-5">Sign in instead</Button>
          <a href="/" class="text-sm font-medium text-ink/60 hover:text-ink">Visit the website</a>
        </div>
      {:else if invite}
        {@render badge('key')}
        <h1 class="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-ink">Here's your key to the {invite.site_name || 'Key2africa'} CMS</h1>
        <p class="mt-3 text-[15px] leading-7 text-ink/62">
          You're joining as <strong class="font-semibold text-ink">{invite.role_name}</strong>. Choose a password and you're in.
          The link works until {expires}.
        </p>

        <form class="mt-8 grid gap-5" onsubmit={accept}>
          <div class="grid gap-2">
            <Label for="invite-name">Your name</Label>
            <Input id="invite-name" autocomplete="name" bind:value={fullName} required minlength={2} maxlength={120} class="h-11 rounded-lg bg-white" />
          </div>
          <div class="grid gap-2">
            <Label for="invite-email">Email</Label>
            <Input id="invite-email" type="email" autocomplete="username" value={invite.email} readonly class="h-11 rounded-lg bg-ink/[0.03] text-ink/70" />
          </div>
          <div class="grid gap-2">
            <Label for="invite-phone">Phone <span class="font-normal text-ink/50">(optional)</span></Label>
            <Input id="invite-phone" type="tel" autocomplete="tel" bind:value={phone} maxlength={40} class="h-11 rounded-lg bg-white" />
          </div>
          <div class="grid gap-2">
            <Label for="invite-password">Password</Label>
            <div class="relative">
              <Input id="invite-password" type={show ? 'text' : 'password'} autocomplete="new-password" bind:value={password} required minlength={10} aria-describedby="password-hint" aria-invalid={tooShort} class="h-11 rounded-lg bg-white pr-12" />
              <Button type="button" variant="ghost" size="icon" class="absolute top-0.5 right-0.5 size-10 rounded-md" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onclick={() => (show = !show)}>
                {#if show}<EyeOff size={18} />{:else}<Eye size={18} />{/if}
              </Button>
            </div>
            <p id="password-hint" class="text-xs {tooShort ? 'text-clay' : 'text-ink/55'}">At least 10 characters. "Lions nap all afternoon" works better than "P@ss1".</p>
          </div>
          <div class="grid gap-2">
            <Label for="invite-confirm">Password again</Label>
            <Input id="invite-confirm" type={show ? 'text' : 'password'} autocomplete="new-password" bind:value={confirm} required aria-invalid={mismatch} class="h-11 rounded-lg bg-white" />
            {#if mismatch}<p class="text-xs text-clay">The two passwords are different.</p>{/if}
          </div>
          {#if error}<p class="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-3 text-sm text-destructive" role="alert">{error}</p>{/if}
          <Button type="submit" variant="safari" class="h-11 w-full rounded-lg" disabled={saving}>
            {#if saving}<LoaderCircle class="size-4 animate-spin" /> Opening the gate…{:else}Create my account{/if}
          </Button>
        </form>
      {/if}
    </div>
  </section>
</main>

<style>
  /* Paw prints appear one after another; the icon in the medallion moves once. */
  :global(.paw) { animation: paw-in 0.5s ease-out both; }
  :global(.key-wiggle) { animation: key-turn 1.6s 0.4s ease-in-out both; transform-origin: 50% 50%; }
  :global(.peek) { animation: peek 2.4s 0.3s ease-in-out both; }
  @keyframes paw-in { from { opacity: 0; scale: 0.6; } }
  @keyframes key-turn { 0%, 100% { rotate: 0deg; } 30% { rotate: -18deg; } 60% { rotate: 12deg; } }
  @keyframes peek { 0%, 100% { translate: 0 0; } 25% { translate: -4px 0; } 60% { translate: 4px 0; } }
  @media (prefers-reduced-motion: reduce) {
    :global(.paw), :global(.key-wiggle), :global(.peek) { animation: none; }
  }
</style>
