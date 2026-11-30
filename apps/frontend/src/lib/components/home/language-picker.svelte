<script lang="ts">
	import { Check, ChevronDown, Languages } from '@lucide/svelte';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { page } from '$app/state';
	import { LANGUAGES, languageOf, languagePath, stripLanguage } from '$lib/languages';

	/**
	 * The language switch: the page's language in the header on desktop, a plain
	 * select in the phone menu. English is the site itself; every other language
	 * is the same page translated by GTranslate under /{code}/ and served through
	 * the server, so switching is a full page load (the app has no /fr/ routes).
	 * Marked notranslate so GTranslate leaves the language names alone.
	 */
	let { variant = 'header' }: { variant?: 'header' | 'sheet' } = $props();

	let open = $state(false);
	let code = $derived(languageOf(page.url.pathname));
	let current = $derived(LANGUAGES.find((language) => language.code === code) ?? LANGUAGES[0]);

	function go(next: string) {
		open = false;
		if (next === code) return;
		const { pathname, search, hash } = window.location;
		window.location.assign(`${languagePath(next, stripLanguage(pathname))}${search}${hash}`);
	}
</script>

{#if variant === 'sheet'}
	<label class="sheet-picker notranslate" translate="no">
		<span class="sheet-label">Language</span>
		<span class="sheet-field">
			<Languages aria-hidden="true" class="sheet-icon" />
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
		<Popover.Trigger class="language-trigger notranslate" translate="no" aria-label={`Language: ${current.english}. Change language`}>
			<Languages class="trigger-icon" aria-hidden="true" /><span class="trigger-code">{code.toUpperCase()}</span><ChevronDown class="trigger-chevron" aria-hidden="true" />
		</Popover.Trigger>
		<Popover.Content align="end" sideOffset={10} class="language-panel notranslate" translate="no">
			<p class="language-title">Language</p>
			<ul class="language-list">
				{#each LANGUAGES as language (language.code)}
					{@const on = language.code === code}
					<li>
						<button type="button" class="language-option" class:on aria-pressed={on} onclick={() => go(language.code)}>
							<span class="language-name" lang={language.code}>{language.name}</span>
							<span class="language-english">{language.name === language.english ? '' : language.english}</span>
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
	:global(.language-trigger) { display: inline-flex; align-items: center; gap: 7px; height: 40px; padding: 0 8px 0 10px; border: 0; border-radius: var(--radius-control); background: transparent; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; transition: background-color 0.16s ease; }
	:global(.language-trigger:hover), :global(.language-trigger[data-state='open']) { background: var(--secondary); }
	:global(.language-trigger:focus-visible) { outline: 2px solid var(--sun); outline-offset: 2px; }
	:global(.language-trigger .trigger-icon) { width: 17px; height: 17px; color: var(--navy); }
	:global(.language-trigger .trigger-code) { letter-spacing: 0.02em; }
	:global(.language-trigger .trigger-chevron) { width: 14px; height: 14px; margin-left: -2px; color: var(--muted-foreground); transition: rotate 0.2s ease; }
	:global(.language-trigger[data-state='open'] .trigger-chevron) { rotate: 180deg; }

	:global(.language-panel) { width: 300px; max-height: min(560px, calc(100dvh - 120px)); padding: 6px; overflow-y: auto; overscroll-behavior: contain; border: 1px solid var(--border); border-radius: var(--radius-surface); background: var(--background); box-shadow: 0 24px 40px -24px rgb(39 36 31 / 0.35); }
	.language-title { margin: 8px 10px 6px; font-size: var(--text-xs); font-weight: 600; line-height: 1.2; color: var(--muted-foreground); }
	.language-list { display: grid; margin: 0; padding: 0; list-style: none; }
	.language-option { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr) 16px; align-items: center; column-gap: 10px; width: 100%; height: 36px; padding: 0 10px; border: 0; border-radius: 6px; background: transparent; color: var(--navy); font: 500 var(--text-sm)/1.2 var(--font-sans); text-align: left; cursor: pointer; transition: background-color 0.12s ease; }
	.language-option:hover { background: var(--secondary); }
	.language-option:focus-visible { outline: 2px solid var(--sun); outline-offset: -2px; }
	.language-name { font-weight: 600; white-space: nowrap; }
	.language-english { overflow: hidden; color: var(--muted-foreground); white-space: nowrap; text-overflow: ellipsis; }
	.language-option.on { background: color-mix(in oklab, var(--secondary) 70%, transparent); }
	.language-option :global(svg) { grid-column: 3; width: 16px; height: 16px; color: var(--navy); }
	.language-note { margin: 6px 0 0; padding: 10px 10px 6px; border-top: 1px solid var(--border); font-size: var(--text-xs); line-height: 1.5; color: var(--muted-foreground); }

	.sheet-picker { display: grid; gap: 6px; margin-bottom: 14px; }
	.sheet-label { font-size: var(--text-xs); font-weight: 600; color: var(--muted-foreground); }
	.sheet-field { position: relative; display: block; }
	.sheet-field select { width: 100%; min-height: 44px; padding: 0 40px 0 44px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--background); color: var(--navy); font: 500 var(--text-base)/1.2 var(--font-sans); appearance: none; }
	.sheet-field select:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; }
	.sheet-field :global(.sheet-icon) { position: absolute; top: 50%; left: 14px; translate: 0 -50%; width: 18px; height: 18px; color: var(--navy); pointer-events: none; }
	.sheet-field :global(.sheet-chevron) { position: absolute; top: 50%; right: 14px; translate: 0 -50%; width: 16px; height: 16px; color: var(--muted-foreground); pointer-events: none; }
</style>
