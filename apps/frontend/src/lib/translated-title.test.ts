import assert from 'node:assert/strict';
import test from 'node:test';
import { keepTranslatedTitle, type TitleHost } from './translated-title';

/** A page whose head changes call back like a MutationObserver would. */
function fakePage(path: string, title: string) {
	const state = { path, title, watching: 0 };
	let listener: (() => void) | null = null;
	const host: TitleHost = {
		path: () => state.path,
		title: () => state.title,
		setTitle: (next) => {
			state.title = next;
			listener?.();
		},
		watch: (onChange) => {
			listener = onChange;
			state.watching++;
			return () => {
				listener = null;
				state.watching--;
			};
		}
	};
	// What a route's <svelte:head> title does while hydrating.
	const routeSetsTitle = (next: string) => host.setTitle(next);
	return { state, host, routeSetsTitle };
}

test('a translated page keeps the title GTranslate gave it', () => {
	const page = fakePage('/fr/tours', 'Circuits et itinéraires de safari | Key2africa');
	keepTranslatedTitle(page.host);
	page.routeSetsTitle('Safari tours & itineraries | Key2africa');
	assert.equal(page.state.title, 'Circuits et itinéraires de safari | Key2africa');
});

test('an English page is left alone', () => {
	const page = fakePage('/tours', 'Safari tours & itineraries | Key2africa');
	keepTranslatedTitle(page.host);
	assert.equal(page.state.watching, 0);
	page.routeSetsTitle('Something else');
	assert.equal(page.state.title, 'Something else');
});

test('leaving the translated address lets the next page set its own title', () => {
	const page = fakePage('/de/tours', 'Safari-Touren | Key2africa');
	keepTranslatedTitle(page.host);
	page.state.path = '/stays';
	page.routeSetsTitle('Stays | Key2africa');
	assert.equal(page.state.title, 'Stays | Key2africa');
});

test('stopping disconnects the watcher', () => {
	const page = fakePage('/es/blog', 'Diario de viaje | Key2africa');
	const stop = keepTranslatedTitle(page.host);
	assert.equal(page.state.watching, 1);
	stop();
	assert.equal(page.state.watching, 0);
	page.routeSetsTitle('Travel journal | Key2africa');
	assert.equal(page.state.title, 'Travel journal | Key2africa');
});
