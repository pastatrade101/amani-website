<script lang="ts">
	/**
	 * A phone number as two fields: the country code (with its flag) and the
	 * number. Shared by the planner, the hero form and the enquiry block; the
	 * server joins them (compose.ts checkContact) and checks the code is one of these.
	 */
	import * as Select from '$lib/components/ui/select/index.js';
	import { DIAL_CODES } from '$lib/planner/options';
	import { flagSrc } from '$lib/forms/regions';

	let {
		id,
		dialCode = $bindable(''),
		phone = $bindable(''),
		invalid = false,
		describedby,
		placeholder = 'Phone number',
		dialName = 'dial_code',
		phoneName = 'phone'
	}: { id: string; dialCode?: string; phone?: string; invalid?: boolean; describedby?: string; placeholder?: string; dialName?: string; phoneName?: string } = $props();

	let current = $derived(DIAL_CODES.find((item) => item.code === dialCode));
</script>

<div class="phone-field">
	<Select.Root type="single" name={dialName} bind:value={dialCode}>
		<Select.Trigger class="dial" aria-label={current ? `Country code ${current.country} ${current.code}` : 'Country code'} aria-invalid={invalid && !dialCode ? 'true' : undefined}>
			{#if current}
				<span class="dial-value"><img src={flagSrc(current.flag)} alt="" width="20" height="15" />{current.code}</span>
			{:else}
				<span class="dial-empty">Code</span>
			{/if}
		</Select.Trigger>
		<Select.Content class="z-[70] max-h-72">
			{#each DIAL_CODES as item (item.code)}
				<Select.Item value={item.code} label={`${item.country} ${item.code}`}>
					<span class="dial-option"><img src={flagSrc(item.flag)} alt="" width="20" height="15" loading="lazy" /><span class="dial-country">{item.country}</span><span class="dial-code">{item.code}</span></span>
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	<input {id} name={phoneName} type="tel" inputmode="tel" autocomplete="tel-national" maxlength={30} bind:value={phone} {placeholder} aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedby} />
</div>

<style>
	.phone-field { display: grid; grid-template-columns: 6.75rem minmax(0, 1fr); gap: 8px; }
	.phone-field :global(.dial) { width: 100%; height: 46px; min-height: 46px; padding-inline: 10px; border-radius: var(--radius-control); background: white; font-size: var(--text-sm); }
	.dial-value, .dial-option { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
	.dial-option { width: 100%; }
	.dial-value img, .dial-option img { flex: none; width: 20px; height: 15px; object-fit: cover; border-radius: 2px; box-shadow: 0 0 0 1px rgb(0 0 0 / .08); }
	.dial-value { font-weight: 600; color: var(--navy); font-variant-numeric: tabular-nums; }
	.dial-empty { color: var(--muted-foreground); }
	.dial-country { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.dial-code { color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
	input { width: 100%; height: 46px; padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.4 var(--font-sans); transition: border-color 160ms ease, box-shadow 160ms ease; }
	input::placeholder { color: var(--muted-foreground); font-weight: 400; }
	input:focus { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	input[aria-invalid='true'] { border-color: var(--destructive); }
	@media (max-width: 639px) { input, .phone-field :global(.dial) { font-size: var(--text-base); } }
</style>
