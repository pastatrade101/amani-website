import type { PartyId, PlanContext } from './options';
import type { PlannerSeason } from './planner';

/** What a link to the planner may prefill. Values that match nothing published are dropped. */
export type PlanPrefill = {
	context: PlanContext | null;
	/** Countries ticked for them: the place they came from, or what they chose in the home hero. */
	countries: string[];
	/** The hero's "Not sure yet" for where. */
	countriesUnsure: boolean;
	type: string;
	party: PartyId | '';
	year: number | null;
	month: number | null;
	date: string;
	/** The hero's "Not sure yet" for when. */
	monthUnsure: boolean;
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
