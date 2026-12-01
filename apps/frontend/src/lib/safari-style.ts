/**
 * A safari style's own page (/safaris/great-migration-safaris) shows what an
 * editor wrote for the style in the CMS, next to the counts its published
 * safaris give (lib/safari-collections). Only the fields below reach the page.
 * The category's `landing_page_content` never does: it is machine-written
 * boilerplate with claims nobody checked, so it is not even sent to the browser.
 */
import { textContent } from './home-content';
import { daySpan, type CollectionSummary } from './safari-collections';
import type { Fact } from './collection-seo';

/** The category as the API sends it (categories/{slug}); only the fields read here. */
export type CategoryRecord = {
	id: string;
	name: string;
	slug: string;
	status?: string | null;
	short_description?: string | null;
	description?: string | null;
	who_its_for?: string | null;
	highlights?: unknown;
	planning_notes?: { costs?: string | null; route?: string | null } | null;
	best_months?: unknown;
	min_days?: number | null;
	max_days?: number | null;
	fitness_level?: string | null;
	meta_title?: string | null;
	meta_description?: string | null;
};

/** What a style page shows from the CMS. Rich text stays HTML (RichText sanitises it); empty fields are ''. */
export type StyleGuide = {
	id: string;
	name: string;
	slug: string;
	/** Plain text, the hero's line. */
	shortDescription: string;
	description: string;
	whoItsFor: string;
	highlights: string[];
	costs: string;
	route: string;
	/** 1–12, sorted, no repeats. */
	bestMonths: number[];
	minDays: number | null;
	maxDays: number | null;
	fitness: string;
	metaTitle: string;
	metaDescription: string;
};

/** Rich text with words in it, else ''. A "<p></p>" left behind by the editor is empty. */
const words = (html: unknown) => (typeof html === 'string' && textContent(html) ? html.trim() : '');
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const positiveDays = (value: unknown) => {
	const days = Number(value);
	return value !== null && value !== '' && Number.isInteger(days) && days > 0 ? days : null;
};

export function styleGuide(record: CategoryRecord): StyleGuide {
	const months = Array.isArray(record.best_months) ? record.best_months.map(Number).filter((month) => Number.isInteger(month) && month >= 1 && month <= 12) : [];
	const notes = record.planning_notes && typeof record.planning_notes === 'object' ? record.planning_notes : {};
	return {
		id: record.id,
		name: text(record.name),
		slug: record.slug,
		shortDescription: textContent(record.short_description),
		description: words(record.description),
		whoItsFor: words(record.who_its_for),
		highlights: Array.isArray(record.highlights) ? record.highlights.map(words).filter(Boolean) : [],
		costs: words(notes.costs),
		route: words(notes.route),
		bestMonths: [...new Set(months)].sort((a, b) => a - b),
		minDays: positiveDays(record.min_days),
		maxDays: positiveDays(record.max_days),
		fitness: text(record.fitness_level),
		metaTitle: text(record.meta_title),
		metaDescription: text(record.meta_description)
	};
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/**
 * Months as compact ranges: [1, 2, 3, 6, 7, 8, 9, 10] → "January to March, June to October".
 * A run through December carries on into January ("December to February");
 * every month is "All year"; none (or nothing valid) is "".
 */
export function monthRanges(months: readonly unknown[]): string {
	const chosen = new Set(months.map(Number).filter((month) => Number.isInteger(month) && month >= 1 && month <= 12));
	if (!chosen.size) return '';
	if (chosen.size === 12) return 'All year';
	const runs: [number, number][] = [];
	for (let month = 1; month <= 12; month++) {
		if (!chosen.has(month)) continue;
		const last = runs.at(-1);
		if (last && last[1] === month - 1) last[1] = month;
		else runs.push([month, month]);
	}
	if (runs.length > 1 && runs[0][0] === 1 && runs[runs.length - 1][1] === 12) {
		const january = runs.shift()!;
		runs[runs.length - 1][1] = january[1];
	}
	return runs.map(([from, to]) => (from === to ? MONTHS[from - 1] : `${MONTHS[from - 1]} to ${MONTHS[to - 1]}`)).join(', ');
}

/** The authored fitness level for reading: "easy" → "Easy". */
export function fitnessLabel(level: string | null | undefined): string {
	const clean = (level ?? '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
	return clean ? clean[0].toUpperCase() + clean.slice(1) : '';
}

/** The length the editor recommends: "5–10 days", "From 5 days", "Up to 10 days" or "". */
export function authoredDaySpan(min: number | null, max: number | null): string {
	if (min && max && max >= min) return daySpan({ min, max });
	if (min) return `From ${daySpan({ min, max: min })}`;
	if (max) return `Up to ${daySpan({ min: max, max })}`;
	return '';
}

/**
 * A style page's facts row: the safaris' own count, length and lowest price
 * first, then what the editor wrote (fitness, best months). A fact with no
 * value is left out. The length is the safaris' real span; the authored
 * min–max days stand in only while the style has no safari with a length.
 */
export function styleFacts(guide: StyleGuide, summary: CollectionSummary, price: (usd: number) => string): Fact[] {
	return [
		{ label: 'Safaris', value: summary.count ? String(summary.count) : '' },
		{ label: 'Length', value: daySpan(summary.days) || authoredDaySpan(guide.minDays, guide.maxDays) },
		{ label: 'From', value: summary.fromUsd !== null ? `${price(summary.fromUsd)} per person` : '' },
		{ label: 'Fitness', value: fitnessLabel(guide.fitness) },
		{ label: 'Best months', value: monthRanges(guide.bestMonths) }
	].filter((fact) => fact.value);
}
