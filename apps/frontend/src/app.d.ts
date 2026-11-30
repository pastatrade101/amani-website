// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** The tours list's filters as a query string, kept so Back restores them. */
			tourSearch?: string;
			/** The same for the stays explorer and the destination explorers. */
			staySearch?: string;
			destinationSearch?: string;
		}
		// interface Platform {}
	}
}

export {};
