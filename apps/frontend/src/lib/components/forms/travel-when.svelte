<script lang="ts">
	/**
	 * When to travel: an exact start date, a month, or "Not sure yet", in one
	 * field that opens a small picker. Shared by the home hero, the planner and
	 * the enquiry block. Gives either a date ("2027-07-14") or a month
	 * ("2027-07" or 'not_sure'), never both.
	 */
	import { CalendarDays, ChevronDown } from '@lucide/svelte';
	import { today, parseDate, DateFormatter, type DateValue } from '@internationalized/date';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import { MONTH_NAMES, NOT_SURE, NOT_SURE_LABEL } from '$lib/planner/options';
	import { monthLabel, upcomingMonths } from '$lib/forms/travel-months';

	let {
		id,
		date = $bindable(''),
		month = $bindable(''),
		invalid = false,
		describedby,
		labelledby,
		placeholder = 'Select date or month',
		icon = true,
		months: count = 18,
		dateName,
		monthName,
		onchange
	}: {
		id: string;
		date?: string;
		month?: string;
		invalid?: boolean;
		describedby?: string;
		labelledby?: string;
		placeholder?: string;
		icon?: boolean;
		months?: number;
		/** Field names for the hidden inputs, when the field posts with a form. */
		dateName?: string;
		monthName?: string;
		onchange?: () => void;
	} = $props();

	const ZONE = 'Africa/Dar_es_Salaam';
	const dateFormat = new DateFormatter('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: ZONE });
	// The months as a small calendar of their own, a row of years each (grouped by hand: Object.groupBy is missing on older iPhones).
	const years = $derived(upcomingMonths(count).reduce<{ year: string; items: { value: string; short: string; label: string }[] }[]>((groups, item) => {
		const year = item.value.slice(0, 4);
		const entry = { value: item.value, short: MONTH_NAMES[Number(item.value.slice(5)) - 1].slice(0, 3), label: item.label };
		if (groups.at(-1)?.year === year) groups.at(-1)!.items.push(entry);
		else groups.push({ year, items: [entry] });
		return groups;
	}, []));

	let open = $state(false);
	let tab = $state<'date' | 'month'>('date');
	let value = $derived.by((): DateValue | undefined => {
		try {
			return date ? parseDate(date) : undefined;
		} catch {
			return undefined;
		}
	});
	let label = $derived(value ? dateFormat.format(value.toDate(ZONE)) : month === NOT_SURE ? NOT_SURE_LABEL : monthLabel(month));
	const valueId = $derived(`${id}-value`);

	// It opens on the kind of answer already given.
	$effect(() => {
		if (open) tab = month && month !== NOT_SURE ? 'month' : 'date';
	});

	function choose(nextDate: string, nextMonth: string) {
		date = nextDate;
		month = nextMonth;
		open = false;
		onchange?.();
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger {id} class={['when-trigger', invalid && 'invalid']} aria-labelledby={labelledby ? `${labelledby} ${valueId}` : undefined} aria-describedby={describedby}>
		{#if icon}<CalendarDays class="when-icon" aria-hidden="true" />{/if}
		<span id={valueId} class={['when-value', !label && 'empty']}>{label || placeholder}</span>
		<ChevronDown class="when-chev" aria-hidden="true" />
	</Popover.Trigger>
	<Popover.Content class="z-[70] w-auto gap-0 rounded-[var(--radius-surface)] p-0" align="start">
		<div class="when-pop">
			<div class="tabs" role="tablist" aria-label="Travel date">
				<button type="button" role="tab" aria-selected={tab === 'date'} class:on={tab === 'date'} onclick={() => (tab = 'date')}>Exact date</button>
				<button type="button" role="tab" aria-selected={tab === 'month'} class:on={tab === 'month'} onclick={() => (tab = 'month')}>Month</button>
			</div>
			{#if tab === 'date'}
				<Calendar type="single" {value} onValueChange={(next) => next && choose(next.toString(), '')} minValue={today(ZONE)} captionLayout="dropdown" />
			{:else}
				<div class="months">
					{#each years as group (group.year)}
						<p class="year">{group.year}</p>
						<div class="month-grid">
							{#each group.items as item (item.value)}<button type="button" class:on={month === item.value} aria-label={item.label} aria-pressed={month === item.value} onclick={() => choose('', item.value)}>{item.short}</button>{/each}
						</div>
					{/each}
				</div>
			{/if}
			<div class="foot">
				<button type="button" class:on={month === NOT_SURE} onclick={() => choose('', NOT_SURE)}>{NOT_SURE_LABEL}</button>
				{#if date || month}<button type="button" class="clear" onclick={() => choose('', '')}>Clear</button>{/if}
			</div>
		</div>
	</Popover.Content>
</Popover.Root>
{#if dateName && date}<input type="hidden" name={dateName} value={date} />{/if}
{#if monthName && month}<input type="hidden" name={monthName} value={month} />{/if}

<style>
	/* The field looks like the forms' other controls; --when-height sets its height. */
	:global(.when-trigger) { display: flex; align-items: center; gap: 8px; width: 100%; height: var(--when-height, 46px); min-height: var(--when-height, 46px); padding: 0 12px; border: 1px solid var(--input); border-radius: var(--radius-control); background: white; color: var(--navy); font: 500 var(--text-sm)/1.3 var(--font-sans); text-align: left; cursor: pointer; transition: border-color 160ms ease, box-shadow 160ms ease; }
	:global(.when-trigger:focus-visible) { outline: none; border-color: var(--sun); box-shadow: 0 0 0 3px color-mix(in oklch, var(--sun) 35%, transparent); }
	:global(.when-trigger[data-state='open']) { border-color: var(--sun); }
	:global(.when-trigger.invalid) { border-color: var(--destructive); }
	@media (hover: hover) and (pointer: fine) { :global(.when-trigger:hover:not([data-state='open']):not(.invalid)) { border-color: color-mix(in oklch, var(--navy) 35%, transparent); } }
	:global(.when-trigger .when-icon), :global(.when-trigger .when-chev) { flex: none; width: 16px; height: 16px; color: var(--muted-foreground); transition: rotate 180ms ease; }
	:global(.when-trigger[data-state='open'] .when-chev) { rotate: 180deg; }
	.when-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.when-value.empty { color: var(--muted-foreground); font-weight: 400; }
	@media (max-width: 639px) { :global(.when-trigger) { font-size: 16px; } }

	/* The picker: two tabs, the calendar or the months, then "Not sure yet". */
	.when-pop { display: grid; width: min(300px, calc(100vw - 32px)); padding: 8px; color: var(--navy); }
	.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: var(--radius-control); background: var(--secondary); }
	.tabs button { min-height: 34px; border: 0; border-radius: 6px; background: none; color: var(--muted-foreground); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.tabs button.on { background: white; color: var(--navy); box-shadow: 0 1px 3px rgb(20 18 15 / .12); }
	.when-pop :global([data-slot='calendar']) { margin-inline: auto; }
	.months { display: grid; gap: 6px; padding: 10px 4px 4px; }
	.year { margin-top: 4px; font-size: var(--text-xs); font-weight: 600; color: var(--muted-foreground); }
	.month-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
	.month-grid button { min-height: 36px; border: 1px solid var(--border); border-radius: 6px; background: white; color: var(--navy); font: 500 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.month-grid button.on { border-color: var(--navy); background: var(--navy); color: white; font-weight: 600; }
	.foot { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--border); }
	.foot button { min-height: 36px; padding: 0 10px; border: 0; border-radius: 6px; background: none; color: var(--navy); font: 600 var(--text-sm)/1 var(--font-sans); cursor: pointer; }
	.foot button.on { background: color-mix(in oklch, var(--sun) 18%, white); }
	.foot .clear { color: var(--muted-foreground); font-weight: 500; }
	.tabs button:focus-visible, .month-grid button:focus-visible, .foot button:focus-visible { outline: 2px solid var(--sun); outline-offset: 1px; }
	@media (hover: hover) and (pointer: fine) { .month-grid button:not(.on):hover { border-color: var(--sun); } .foot button:hover { background: var(--secondary); } }
	@media (prefers-reduced-motion: reduce) { :global(.when-trigger .when-chev) { transition: none; } }
</style>
