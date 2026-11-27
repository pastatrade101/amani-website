import type { PartyId, PlanContext } from './options';
import type { PlannerSeason } from './planner';

/** What a link to the planner may prefill. Values that match nothing published are dropped. */
export type PlanPrefill = {
	context: PlanContext | null;
	/** The country of the place the visitor came from, ticked for them. */
	country: string;
	type: string;
	party: PartyId | '';
	year: number | null;
	month: number | null;
	date: string;
	from: string;
};

export type PlannerCountry = { slug: string; name: string; flag: string };

/** Everything the three-step planner shows: the published countries and trip types, the seasons, and the link's prefill. */
export type PlannerData = {
	countries: PlannerCountry[];
	types: { slug: string; name: string }[];
	seasons: PlannerSeason[];
	prefill: PlanPrefill;
};
