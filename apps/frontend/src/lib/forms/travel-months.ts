import { MONTH_NAMES } from '../planner/options.js';

export type MonthOption = { value: string; label: string };

const pad = (n: number) => String(n).padStart(2, '0');

/** This month and the ones after it, as { value: "2027-07", label: "July 2027" }. */
export function upcomingMonths(count = 24, from = new Date()): MonthOption[] {
	return Array.from({ length: count }, (_, i) => {
		const d = new Date(from.getFullYear(), from.getMonth() + i, 1);
		return { value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` };
	});
}

/** A "YYYY-MM" from this month to `count` months ahead; anything else is refused. */
export const isUpcomingMonth = (value: string, count = 24, from = new Date()) => upcomingMonths(count, from).some((item) => item.value === value);

/** "2027-07" as "July 2027"; '' for anything that is not a month. */
export function monthLabel(value: string): string {
	const match = /^(\d{4})-(\d{2})$/.exec(value);
	const month = match ? Number(match[2]) - 1 : -1;
	return match && month >= 0 && month <= 11 ? `${MONTH_NAMES[month]} ${match[1]}` : '';
}
