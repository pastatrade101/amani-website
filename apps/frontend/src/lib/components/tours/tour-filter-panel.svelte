<script lang="ts">
	import { Check, ChevronDown } from '@lucide/svelte';
	import RangeFilter from './range-filter.svelte';
	import { destinationFlag } from '$lib/forms/regions';
	import { dayLabel, toggleOption, usd, withRange, type AgeChoice, type FacetGroup, type FacetId, type FacetOption, type RangeFacets, type RangeId, type ToggleFacet, type TourQuery } from '$lib/tour-filter';

	// The filters, top to bottom: countries to tick, where the safari starts,
	// two sliders for length and price, private or shared, comfort, experience,
	// flights and children. Every number is the safaris that option would leave.
	// Drawn twice (rail and phone sheet); `idPrefix` keeps the ids apart.
	let { groups, ranges, flights, ages, query, onchange, idPrefix }: { groups: FacetGroup[]; ranges: RangeFacets; flights: ToggleFacet | null; ages: AgeChoice[]; query: TourQuery; onchange: (next: TourQuery) => void; idPrefix: string } = $props();

	/** The value a select shows when a link chose more than one option. */
	const SEVERAL = '__several';

	const plural = (count: number) => `${count} ${count === 1 ? 'safari' : 'safaris'}`;
	const off = (option: FacetOption) => !option.count && !option.checked;
	const group = (id: FacetId) => groups.find((item) => item.id === id);
	let countries = $derived(group('countries'));
	let safariType = $derived(group('safariType'));
	let start = $derived(group('start'));
	let comfort = $derived(group('comfort'));
	let styles = $derived(group('styles'));
	const pick = (id: FacetId, value: string) => onchange({ ...query, [id]: value === '' ? [] : [value] } as TourQuery);
	const clearRange = (id: RangeId) => onchange(id === 'days' ? { ...query, daysMin: null, daysMax: null } : { ...query, priceMin: null, priceMax: null });
</script>

{#snippet head(id: string, title: string, chosen: boolean, clear: () => void)}
	<div class="facet-head">
		<h3 id={id}>{title}</h3>
		{#if chosen}<button type="button" class="reset" onclick={clear} aria-label={`Clear ${title}`}>Clear</button>{/if}
	</div>
{/snippet}

{#snippet checks(item: FacetGroup, flags: boolean)}
	{@const chosen = item.options.some((option) => option.checked)}
	<div class="facet" role="group" aria-labelledby={`${idPrefix}-${item.id}-title`}>
		{@render head(`${idPrefix}-${item.id}-title`, item.title, chosen, () => onchange({ ...query, [item.id]: [] } as TourQuery))}
		<div class="rows">
			{#each item.options as option (option.value)}
				{@const flag = flags ? destinationFlag(option.label) : ''}
				<button type="button" class="row" aria-pressed={option.checked} disabled={off(option)} aria-label={`${option.label}, ${plural(option.count)}`} onclick={() => onchange(toggleOption(query, item.id, option.value))}>
					<span class="box" aria-hidden="true"><Check class="size-3.5" strokeWidth={3} /></span>
					{#if flag}<img class="flag" src={flag} alt="" width="24" height="18" loading="lazy" decoding="async" />{/if}
					<span class="row-label" aria-hidden="true">{option.label}</span>
					<span class="n" aria-hidden="true">{option.count}</span>
				</button>
			{/each}
		</div>
	</div>
{/snippet}

{#snippet picker(item: FacetGroup, any: string)}
	{@const chosen = item.options.filter((option) => option.checked)}
	<div class="facet">
		<label class="facet-title" for={`${idPrefix}-${item.id}`}>{item.title}</label>
		<div class="select">
			<select id={`${idPrefix}-${item.id}`} value={chosen.length > 1 ? SEVERAL : (chosen[0]?.value ?? '')} onchange={(event) => pick(item.id, event.currentTarget.value)}>
				<option value="">{any}</option>
				{#if chosen.length > 1}<option value={SEVERAL} disabled>{chosen.length} chosen</option>{/if}
				{#each item.options as option (option.value)}<option value={option.value} disabled={off(option)}>{option.label} ({option.count})</option>{/each}
			</select>
			<ChevronDown class="size-4" aria-hidden="true" />
		</div>
	</div>
{/snippet}

<div class="facets">
	{#if countries}{@render checks(countries, true)}{/if}

	{#if start}{@render picker(start, 'Any start point')}{/if}

	{#if ranges.days}
		{@const facet = ranges.days}
		<div class="facet" role="group" aria-labelledby={`${idPrefix}-days-title`}>
			{@render head(`${idPrefix}-days-title`, 'Tour length', query.daysMin !== null || query.daysMax !== null, () => clearRange('days'))}
			<RangeFilter {facet} label="tour length" format={dayLabel} onchange={(span) => onchange(withRange(query, 'days', facet, span))} />
		</div>
	{/if}

	{#if ranges.price}
		{@const facet = ranges.price}
		{@const narrowed = query.priceMin !== null || query.priceMax !== null}
		<div class="facet" role="group" aria-labelledby={`${idPrefix}-price-title`} aria-describedby={`${idPrefix}-price-hint`}>
			{@render head(`${idPrefix}-price-title`, 'Budget per person (USD)', narrowed, () => clearRange('price'))}
			<p class="hint" id={`${idPrefix}-price-hint`}>Excludes international flights</p>
			<RangeFilter {facet} label="budget per person" format={usd} onchange={(span) => onchange(withRange(query, 'price', facet, span))} />
			{#if facet.missing && !facet.bins.some((bin) => bin.count)}<p class="hint note">These safaris are priced on request</p>
			{:else if narrowed && facet.missing}<p class="hint note">Hides {plural(facet.missing)} priced on request</p>{/if}
		</div>
	{/if}

	{#if safariType}{@render checks(safariType, false)}{/if}
	{#if comfort}{@render picker(comfort, 'Any comfort level')}{/if}
	{#if styles}{@render picker(styles, 'Any experience')}{/if}

	{#if flights}
		<div class="facet">
			<div class="rows">
				<button type="button" class="row" aria-pressed={flights.checked} disabled={!flights.count && !flights.checked} aria-label={`Flights included, ${plural(flights.count)}`} aria-describedby={`${idPrefix}-flights-hint`} onclick={() => onchange({ ...query, flights: !query.flights })}>
					<span class="box" aria-hidden="true"><Check class="size-3.5" strokeWidth={3} /></span>
					<span class="row-label" aria-hidden="true">Flights included</span>
					<span class="n" aria-hidden="true">{flights.count}</span>
				</button>
			</div>
			<p class="hint flights-hint" id={`${idPrefix}-flights-hint`}>A domestic flight is in the price</p>
		</div>
	{/if}

	{#if ages.length}
		<div class="facet">
			<label class="facet-title" for={`${idPrefix}-age`}>Travelling with children</label>
			<p class="hint" id={`${idPrefix}-age-hint`}>Age of the youngest traveller</p>
			<div class="select">
				<select id={`${idPrefix}-age`} aria-describedby={`${idPrefix}-age-hint`} value={query.age === null ? '' : String(query.age)} onchange={(event) => onchange({ ...query, age: event.currentTarget.value === '' ? null : Number(event.currentTarget.value) })}>
					{#each ages as choice (choice.value)}<option value={choice.value}>{choice.value === '' ? choice.label : `${choice.label} (${choice.count})`}</option>{/each}
				</select>
				<ChevronDown class="size-4" aria-hidden="true" />
			</div>
		</div>
	{/if}
</div>

<style>
	.facets { --line: oklch(0.91 0.01 80); --tint: oklch(0.968 0.012 84); display: grid; }
	.facet { min-width: 0; padding-block: 16px; }
	.facet + .facet { border-top: 1px solid var(--line); }
	.facet:first-child { padding-top: 4px; }
	.facet-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
	h3, .facet-title { display: block; margin: 0; color: var(--navy); font-size: var(--text-sm); font-weight: 650; line-height: 1.4; }
	.reset { color: var(--muted-foreground); font-size: var(--text-xs); font-weight: 600; }
	.reset:hover { color: var(--navy); }
	.hint { margin: 2px 0 0; color: var(--muted-foreground); font-size: var(--text-xs); line-height: 1.45; }
	.note { margin-top: 10px; }
	button:focus-visible, select:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; }
	button:disabled { cursor: default; }

	/* Countries: a check box, the flag and the name. */
	.rows { display: grid; gap: 2px; margin: 8px -8px 0; }
	.facet > .rows:first-child { margin-top: -4px; }
	/* Lines up with the label, past the box. */
	.flights-hint { margin-top: 0; padding-left: 30px; }
	.row { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 4px 8px; border-radius: var(--radius-control); color: var(--navy); font-size: var(--text-sm); text-align: left; transition: background-color 160ms ease-out; }
	.row:hover:not(:disabled) { background: var(--tint); }
	.row[aria-pressed='true'] .row-label { font-weight: 650; }
	.row:disabled { opacity: 0.42; }
	.row-label { min-width: 0; font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; }
	.n { min-width: 2ch; color: var(--muted-foreground); font-size: var(--text-xs); font-variant-numeric: tabular-nums; text-align: right; }
	.row[aria-pressed='true'] .n { color: var(--navy); font-weight: 600; }
	.box { display: grid; place-items: center; width: 20px; height: 20px; border: 1.5px solid oklch(0.78 0.015 80); border-radius: 5px; background: #fff; color: transparent; transition: background-color 160ms ease-out, border-color 160ms ease-out; }
	.row[aria-pressed='true'] .box { border-color: var(--navy); background: var(--navy); color: #fff; }
	.flag { width: 24px; height: 18px; object-fit: cover; border-radius: 2px; box-shadow: 0 0 0 1px rgb(0 0 0 / 0.08); }

	/* Start point, comfort, experience and children: a plain select each. */
	.select { position: relative; margin-top: 8px; }
	.select select { width: 100%; height: 44px; padding: 0 38px 0 12px; border: 1px solid oklch(0.86 0.014 80); border-radius: var(--radius-control); background: #fff; color: var(--navy); font-size: var(--text-sm); font-weight: 500; text-overflow: ellipsis; appearance: none; cursor: pointer; }
	.select :global(svg) { position: absolute; top: 50%; right: 12px; translate: 0 -50%; color: var(--muted-foreground); pointer-events: none; }
	@media (max-width: 639px) { .select select { font-size: 16px; } }
	@media (prefers-reduced-motion: reduce) { .row, .box { transition: none; } }
</style>
