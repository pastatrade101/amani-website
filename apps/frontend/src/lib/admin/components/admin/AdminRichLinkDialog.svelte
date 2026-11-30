<script lang="ts">
	import * as CmsDialog from '$lib/components/ui/dialog';
	import { Button as CmsButton } from '$lib/components/ui/button';
	import { untrack } from 'svelte';
	import { Check, CircleAlert, Link2Off, Search, X } from '@lucide/svelte';
	import { loadSitePages } from '$lib/admin/link-targets';
	import { checkLink, searchSitePages, type SitePage } from '$lib/site-pages';

	/**
	 * Adds or changes a link in the rich-text editor. Pages on the website are
	 * picked from a search of what is published, so an internal link always
	 * points at a page that exists; an address can still be typed or pasted,
	 * and one from this site or the old WordPress site is stored as the page
	 * it leads to now.
	 */
	let {
		open = $bindable(false),
		current = '',
		onpick,
		onremove
	}: {
		open?: boolean;
		current?: string;
		onpick: (link: { href: string; title: string }) => void;
		onremove: () => void;
	} = $props();

	let pages = $state<SitePage[]>([]);
	let loading = $state(false);
	let failed = $state('');
	let query = $state('');
	let address = $state('');

	const origin = typeof window === 'undefined' ? '' : window.location.origin;
	let results = $derived(searchSitePages(pages, query, 40));
	let check = $derived(checkLink(address, pages, origin));
	let currentPage = $derived(current ? checkLink(current, pages, origin).page : null);

	async function start() {
		query = '';
		address = current;
		failed = '';
		loading = pages.length === 0;
		try {
			pages = await loadSitePages();
		} catch {
			failed = 'The list of pages could not be loaded. You can still type an address below.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (open) untrack(start);
	});

	const pick = (href: string, title: string) => {
		if (!href) return;
		onpick({ href, title });
		open = false;
	};

	const onSearchKey = (event: KeyboardEvent) => {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		if (results[0]) pick(results[0].path, results[0].title);
	};

	const onAddressKey = (event: KeyboardEvent) => {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		pick(check.href, check.page?.title ?? '');
	};
</script>

<CmsDialog.Root bind:open>
	<CmsDialog.Content showCloseButton={false} class="cms-editor-dialog gap-0 overflow-hidden p-0" style="width:min(calc(100vw - 2rem),40rem);max-width:none">
		<CmsDialog.Title class="sr-only">{current ? 'Change link' : 'Add a link'}</CmsDialog.Title>
		<CmsDialog.Description class="sr-only">Search the website's pages, or type an address.</CmsDialog.Description>

		<div class="grid max-h-[88dvh] grid-rows-[auto_minmax(0,1fr)_auto] bg-surface">
			<div class="flex items-start justify-between gap-4 border-b border-ink/10 px-5 pb-4 pt-5">
				<div class="min-w-0">
					<h2 class="text-lg font-bold text-ink">{current ? 'Change link' : 'Add a link'}</h2>
					{#if currentPage}
						<p class="mt-0.5 text-[13px] text-ink/60">Now links to <strong class="font-semibold text-ink">{currentPage.title}</strong></p>
					{:else if current}
						<p class="mt-0.5 break-all text-[13px] text-ink/60">Now links to {current}</p>
					{/if}
				</div>
				<CmsButton variant="ghost" type="button" class="grid h-9 w-9 shrink-0 place-items-center rounded-md text-ink/70 hover:bg-ink/[0.06]" aria-label="Close" onclick={() => (open = false)}>
					<X size={18} />
				</CmsButton>
			</div>

			<div class="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 px-5 pt-4">
				<label class="relative block">
					<span class="sr-only">Search the website's pages</span>
					<Search size={16} class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
					<!-- svelte-ignore a11y_autofocus -->
					<input
						class="h-11 w-full rounded-md border border-ink/15 bg-surface pl-9 pr-3 text-sm text-ink outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/20"
						type="search"
						placeholder="Search safaris, destinations, stays, articles…"
						autocomplete="off"
						autofocus
						bind:value={query}
						onkeydown={onSearchKey}
					/>
				</label>

				<div class="min-h-[12rem] overflow-y-auto overscroll-contain pb-3">
					{#if loading}
						<p class="px-1 py-6 text-center text-[13px] text-ink/55">Loading the website's pages…</p>
					{:else if failed}
						<p class="px-1 py-6 text-center text-[13px] text-ink/60">{failed}</p>
					{:else if !results.length}
						<p class="px-1 py-6 text-center text-[13px] text-ink/55">No page matches “{query}”.</p>
					{:else}
						<ul class="grid gap-0.5" aria-label="Pages on the website">
							{#each results as page (page.path)}
								<li>
									<button
										type="button"
										aria-current={page.path === currentPage?.path ? 'true' : undefined}
										class={['flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition hover:bg-ink/[0.05] focus-visible:bg-ink/[0.05] focus-visible:outline-none', page.path === currentPage?.path && 'bg-forest/[0.08]']}
										onclick={() => pick(page.path, page.title)}
									>
										<span class="min-w-0 flex-1">
											<span class="block truncate text-sm font-semibold text-ink">{page.title}</span>
											<span class="block truncate text-[12px] text-ink/50">{page.path}</span>
										</span>
										<span class="shrink-0 text-[12px] text-ink/50">{page.kind}</span>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>

			<div class="grid gap-3 border-t border-ink/10 bg-black/[0.015] px-5 pb-5 pt-4">
				<label class="grid gap-1.5">
					<span class="text-[13px] font-semibold text-ink/65">Or type an address</span>
					<span class="flex gap-2">
						<input
							class="h-10 min-w-0 flex-1 rounded-md border border-ink/15 bg-surface px-3 text-sm text-ink outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/20"
							type="text"
							placeholder="/tours/…, https://…, mailto:… or tel:…"
							autocomplete="off"
							spellcheck="false"
							bind:value={address}
							onkeydown={onAddressKey}
						/>
						<CmsButton type="button" class="h-10 shrink-0 px-4" disabled={!check.href} onclick={() => pick(check.href, check.page?.title ?? '')}>Use address</CmsButton>
					</span>
				</label>
				{#if check.page}
					<p class="flex items-start gap-1.5 text-[12px] text-forest"><Check size={14} class="mt-px shrink-0" />Links to {check.page.title} ({check.href}).{check.note ? ` ${check.note}` : ''}</p>
				{:else if check.note}
					<p class="flex items-start gap-1.5 text-[12px] text-amber-700"><CircleAlert size={14} class="mt-px shrink-0" />{check.note}</p>
				{/if}

				{#if current}
					<div>
						<CmsButton variant="ghost" type="button" class="h-9 gap-1.5 px-2 text-destructive hover:bg-destructive/10" onclick={() => { onremove(); open = false; }}>
							<Link2Off size={15} />Remove link
						</CmsButton>
					</div>
				{/if}
			</div>
		</div>
	</CmsDialog.Content>
</CmsDialog.Root>
