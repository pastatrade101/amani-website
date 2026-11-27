import type { PlannerData } from './prefill';

/** The planner popup: open or not, and the query of the link that opened it (slugs and the link's place only). */
export const plannerDialog = $state({ open: false, search: '' });

const cache = new Map<string, Promise<PlannerData>>();

/** The popup's options for a link's query, fetched once per query and kept while the page lives. */
export function plannerOptions(search: string): Promise<PlannerData> {
	let request = cache.get(search);
	if (!request) {
		request = fetch(`/plan-my-trip/options${search}`, { headers: { accept: 'application/json' } }).then((response) => {
			if (!response.ok) throw new Error(`planner options ${response.status}`);
			return response.json() as Promise<PlannerData>;
		});
		// A failed request is forgotten, so the next opening tries again.
		request.catch(() => cache.delete(search));
		cache.set(search, request);
	}
	return request;
}

export function openPlanner(search = '') {
	plannerDialog.search = search;
	plannerDialog.open = true;
}
