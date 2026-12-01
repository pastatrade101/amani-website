<script lang="ts">
	import { onMount } from 'svelte';
	import { Check, ChevronDown } from '@lucide/svelte';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { page } from '$app/state';
	import { DEFAULT_LANGUAGE, LANGUAGES, languageOf, languagePath, stripLanguage, type SiteLanguage } from '$lib/languages';
	import { closeOnPageScroll } from './close-on-scroll';
	import { saveLanguage } from '$lib/language-preference';

	/**
	 * The language switch: flag and name in the header on desktop, a plain
	 * select in the phone menu. English is the site itself; every other language
	 * is the same page translated by GTranslate under /{code}/ and served through
	 * the server, so switching is a full page load (the app has no /fr/ routes).
	 * Marked notranslate so GTranslate leaves the language names alone.
	 */
	let { variant = 'header' }: { variant?: 'header' | 'sheet' } = $props();

	let open = $state(false);
	let panel = $state<HTMLElement | null>(null);
	// A translated page is the English page as the server rendered it (GTranslate
	// fetches /tours for /fr/tours), and while hydrating Svelte keeps an image's
	// src as the server wrote it: the flag stayed British under "Français". So the
	// first render matches the server and the page's own language follows on mount.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
	let code = $derived(mounted ? languageOf(page.url.pathname) : DEFAULT_LANGUAGE);
	let current = $derived(LANGUAGES.find((language) => language.code === code) ?? LANGUAGES[0]);
	// Two columns, read down then across, so the list stays alphabetical.
	const rows = Math.ceil(LANGUAGES.length / 2);

	$effect(() => {
		if (!open) return;
		return closeOnPageScroll(() => panel, () => (open = false));
	});

	function go(next: string) {
		open = false;
		// Remembered, so the next English page opens in this language (root layout).
		saveLanguage(next);
		if (next === code) return;
		const { pathname, search, hash } = window.location;
		window.location.assign(`${languagePath(next, stripLanguage(pathname))}${search}${hash}`);
	}
</script>

{#snippet flag(language: SiteLanguage)}
	<span class="flag" aria-hidden="true"><img src={`/flags/${language.flag}.svg`} alt="" width="20" height="15" decoding="async" /></span>
{/snippet}

{#if variant === 'sheet'}
	<label class="sheet-picker notranslate" translate="no">
		<span class="sheet-label">Language</span>
		<span class="sheet-field">
			{@render flag(current)}
			<select value={code} onchange={(event) => go(event.currentTarget.value)}>
				{#each LANGUAGES as language (language.code)}
					<option value={language.code} lang={language.code}>{language.name}{language.name === language.english ? '' : ` · ${language.english}`}</option>
				{/each}
			</select>
			<ChevronDown aria-hidden="true" class="sheet-chevron" />
		</span>
	</label>
{:else}
	<Popover.Root bind:open>
		<!-- Flag and name; the header hides the name when its row runs out of room (site-header data-fit). -->
		<Popover.Trigger class="language-trigger notranslate" translate="no" title={current.name} aria-label={`Language: ${current.name}`}>
			{@render flag(current)}<span class="trigger-name" lang={current.code}>{current.name}</span><ChevronDown class="trigger-chevron" aria-hidden="true" />
		</Popover.Trigger>
		<Popover.Content bind:ref={panel} align="end" sideOffset={10} class="language-panel notranslate" translate="no">
			<p class="language-title">Language</p>
			<ul class="language-list" style:--rows={rows}>
				{#each LANGUAGES as language (language.code)}
					{@const on = language.code === code}
					<li>
						<button type="button" class="language-option" class:on aria-pressed={on} onclick={() => go(language.code)}>
							{@render flag(language)}
							<span class="language-text">
								<span class="language-name" lang={language.code}>{language.name}</span>
								{#if language.name !== language.english}<span class="language-english">{language.english}</span>{/if}
							</span>
							{#if on}<Check aria-hidden="true" />{/if}
						</button>
					</li>
				{/each}
			</ul>
			<p class="language-note">The site is written in English. Other languages are translated automatically.</p>
		</Popover.Content>
	</Popover.Root>
{/if}

<style>
	/* Flag: the currency picker's 4:3 frame with a hairline, so pale flags keep an edge on white. */
	.flag { position: relative; display: block; flex: none; width: 20px; height: 15px; overflow: hidden; border-radius: 2px; background: var(--secondary); }
	.flag img { display: block; width: 100%; height: 100%; object-fit: cover; }
	.flag::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgb(39 36 31 / 0.14); pointer-events: none; }

	:global(.language-trigger) { display: inline-flex; flex: none; align-items: center; gap: 6px; height: 40px; padding: 0 6px 0 8px; border: 0; border-radius: var(--radius-control); background: transparent; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; transition: background-color 0.16s ease; }
	:global(.language-trigger:hover), :global(.language-trigger[data-state='open']) { background: var(--secondary); }
	:global(.language-trigger:focus-visible) { outline: 2px solid var(--sun); outline-offset: 2px; }
	.trigger-name { flex: none; white-space: nowrap; }
	:global(.language-trigger .trigger-chevron) { width: 14px; height: 14px; margin-left: -2px; color: var(--muted-foreground); transition: rotate 0.2s ease; }
	:global(.language-trigger[data-state='open'] .trigger-chevron) { rotate: 180deg; }

	:global(.language-panel) { width: min(472px, calc(100vw - 24px)); max-height: calc(100dvh - 96px); padding: 6px; overflow-y: auto; overscroll-behavior: contain; border: 1px solid var(--border); border-radius: var(--radius-surface); background: var(--background); box-shadow: 0 24px 40px -24px rgb(39 36 31 / 0.35); }
	.language-title { margin: 8px 10px 6px; font-size: var(--text-xs); font-weight: 600; line-height: 1.2; color: var(--muted-foreground); }
	.language-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(var(--rows), auto); grid-auto-flow: column; gap: 2px 4px; margin: 0; padding: 0; list-style: none; }
	.language-option { display: grid; grid-template-columns: 20px minmax(0, 1fr) 16px; align-items: center; column-gap: 12px; width: 100%; min-height: 46px; padding: 6px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--navy); font: 500 var(--text-sm)/1.2 var(--font-sans); text-align: left; cursor: pointer; transition: background-color 0.12s ease; }
	.language-option:hover { background: var(--secondary); }
	.language-option:focus-visible { outline: 2px solid var(--sun); outline-offset: -2px; }
	.language-text { display: grid; gap: 3px; min-width: 0; }
	.language-name { overflow: hidden; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; }
	.language-english { overflow: hidden; font-size: var(--text-xs); line-height: 1.2; color: var(--muted-foreground); white-space: nowrap; text-overflow: ellipsis; }
	.language-option.on { background: color-mix(in oklab, var(--secondary) 70%, transparent); }
	.language-option :global(svg) { grid-column: 3; width: 16px; height: 16px; color: var(--navy); }
	.language-note { margin: 6px 0 0; padding: 10px 10px 6px; border-top: 1px solid var(--border); font-size: var(--text-xs); line-height: 1.5; color: var(--muted-foreground); }
	@media (max-width: 520px) {
		.language-list { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-auto-flow: row; }
	}

	.sheet-picker { display: grid; gap: 6px; margin-bottom: 14px; }
	.sheet-label { font-size: var(--text-xs); font-weight: 600; color: var(--muted-foreground); }
	.sheet-field { position: relative; display: block; }
	.sheet-field .flag { position: absolute; top: 50%; left: 14px; translate: 0 -50%; pointer-events: none; }
	.sheet-field select { width: 100%; min-height: 44px; padding: 0 40px 0 46px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--background); color: var(--navy); font: 500 var(--text-base)/1.2 var(--font-sans); appearance: none; }
	.sheet-field select:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; }
	.sheet-field :global(.sheet-chevron) { position: absolute; top: 50%; right: 14px; translate: 0 -50%; width: 16px; height: 16px; color: var(--muted-foreground); pointer-events: none; }
</style>
