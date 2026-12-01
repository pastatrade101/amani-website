import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLink, searchSitePages, sitePages, STATIC_PAGES } from './site-pages';

const pages = sitePages({
	tours: [{ slug: 'a b', title: '7 Days Migration Safari' }, { slug: '' }, { slug: null }, { slug: ' kogatende ', title: 'Kogatende', updated_at: '2026-01-02' }],
	destinations: [{ slug: 'serengeti-national-park', name: 'Serengeti National Park', country: 'Tanzania' }, { slug: 'masai-mara', name: 'Masai Mara', country: 'Kenya' }],
	stays: [{ slug: 'hidden', name: 'Hidden camp', indexable: false }, { slug: 'kubu-kubu', name: 'Kubu Kubu Tented Lodge' }],
	categories: [{ slug: 'safari-planning', name: 'Safari planning' }, { slug: 'empty', name: 'Empty topic' }],
	posts: [{ slug: 'best-time', title: 'Best time to visit', blog_categories: { slug: 'safari-planning' } }, { slug: 'loose', title: 'Loose note', blog_categories: null }]
});

test('every public page once, slugs encoded, blank slugs, hidden stays and empty topics left out', () => {
	const paths = pages.map((page) => page.path);
	assert.deepEqual(paths.slice(0, STATIC_PAGES.length), STATIC_PAGES.map((page) => page.path));
	assert.ok(paths.includes('/tours/a%20b'));
	assert.ok(paths.includes('/tours/kogatende'));
	assert.ok(paths.includes('/destinations/tanzania') && paths.includes('/destinations/kenya'));
	assert.ok(paths.includes('/blog/safari-planning') && paths.includes('/blog/safari-planning/best-time') && paths.includes('/blog/loose'));
	assert.ok(!paths.includes('/stays/hidden') && !paths.includes('/blog/empty'));
	assert.equal(new Set(paths).size, paths.length);
	assert.equal(pages.find((page) => page.path === '/tours/kogatende')?.lastmod, '2026-01-02');
});

test('search finds pages by every word, best match first', () => {
	assert.deepEqual(searchSitePages(pages, 'serengeti').map((page) => page.path), ['/destinations/serengeti-national-park']);
	assert.equal(searchSitePages(pages, 'migration safari')[0].path, '/tours/a%20b');
	assert.equal(searchSitePages(pages, 'article best')[0].path, '/blog/safari-planning/best-time');
});

test('links typed in the editor are stored as the page they mean', () => {
	assert.equal(checkLink('https://www.key2africasafaris.com/tours/kogatende?x=1#day-2', pages).href, '/tours/kogatende?x=1#day-2');
	assert.equal(checkLink('/tours/kogatende/', pages).page?.title, 'Kogatende');
	assert.equal(checkLink('https://www.key2africasafaris.com/serengeti-national-park/', pages).href, '/destinations/serengeti-national-park');
	assert.match(checkLink('/no-such-page', pages).note, /No page/);
	assert.equal(checkLink('https://maps.example/x', pages).href, 'https://maps.example/x');
	assert.equal(checkLink('mailto:info@example.com', pages).href, 'mailto:info@example.com');
	assert.equal(checkLink('example.org/a', pages).href, 'https://example.org/a');
	assert.equal(checkLink('http://localhost:5177/stays/kubu-kubu', pages, 'http://localhost:5177').href, '/stays/kubu-kubu');
});

test('safari collections: a page per published style, length and place from three published safaris', () => {
	const MIGRATION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
	const FAMILY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
	const PRIVATE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
	const SERENGETI = '11111111-1111-4111-8111-111111111111';
	const MARA = '22222222-2222-4222-8222-222222222222';
	const stop = (id: string, name: string, slug: string) => ({ destination_id: id, sort_order: 0, is_primary: true, destinations: { id, name, slug } });
	const tour = (slug: string, fields: object) => ({ id: slug, slug, title: slug, currency: 'USD', ...fields });
	const lists = {
		tours: [
			tour('a', { duration_days: 1, category_id: MIGRATION, updated_at: '2026-03-01T08:00:00Z', main_image_url: 'https://cdn.example/a.jpg', tour_destinations: [stop(SERENGETI, 'Serengeti', 'serengeti national park')] }),
			tour('b', { duration_days: 1, category_id: MIGRATION, updated_at: '2026-05-09T08:00:00Z', tour_destinations: [stop(SERENGETI, 'Serengeti', 'serengeti national park')] }),
			tour('c', { duration_days: 1, category_id: MIGRATION, updated_at: '2026-04-01T08:00:00Z', main_image_url: 'not a url', tour_destinations: [stop(SERENGETI, 'Serengeti', 'serengeti national park'), stop(MARA, 'Masai Mara', 'masai-mara')] }),
			// The same safari read twice (a page boundary moving) counts once.
			tour('c', { duration_days: 1, category_id: MIGRATION, tour_destinations: [stop(MARA, 'Masai Mara', 'masai-mara')] }),
			tour('d', { duration_days: 7, category_id: FAMILY, tour_destinations: [stop(MARA, 'Masai Mara', 'masai-mara')] }),
			tour('e', { duration_days: 7, category_id: FAMILY }),
			tour('f', { duration_days: 7, category_id: PRIVATE }),
			tour('g', { duration_days: 2, category_id: PRIVATE }),
			tour('h', { duration_days: 2, category_id: PRIVATE })
		],
		destinations: [
			{ id: SERENGETI, slug: 'serengeti national park', name: 'Serengeti National Park', country: 'Tanzania' },
			{ id: MARA, slug: 'masai-mara', name: 'Masai Mara', country: 'Kenya' },
			{ slug: 'no-id', name: 'No id' }
		],
		stays: [],
		categories: [],
		posts: [],
		// Private safaris are not a published style.
		styles: [
			{ id: MIGRATION, slug: 'great-migration-safaris', name: 'Great Migration Safaris', updated_at: '2026-06-30T08:00:00Z' },
			{ id: FAMILY, slug: 'family-safaris', name: 'Family Safaris', updated_at: '2026-01-01T08:00:00Z' },
			{ id: PRIVATE + 'x', slug: 'kilimanjaro-climbing', name: 'Kilimanjaro Climbing' }
		]
	};
	const collections = sitePages(lists).filter((page) => page.kind === 'Safari collection');
	assert.deepEqual(collections.map((page) => [page.path, page.title]), [
		['/safaris/great-migration-safaris', 'Great Migration Safaris'],
		['/safaris/1-day', '1-day safaris'],
		['/safaris/7-days', '7-day safaris'],
		['/destinations/serengeti%20national%20park/safaris', 'Serengeti National Park safaris']
	]);
	// Two safaris (Family, Masai Mara, 2 days) or none (Kilimanjaro): no entry. Unpublished styles never get one.
	const paths = collections.map((page) => page.path);
	for (const path of ['/safaris/family-safaris', '/safaris/kilimanjaro-climbing', '/destinations/masai-mara/safaris', '/safaris/2-days']) assert.ok(!paths.includes(path), path);
	assert.ok(!paths.some((path) => path.includes('private')));
	// Dated by the newest of the style and its safaris; pictured by the first safari photo.
	const migration = collections[0];
	assert.equal(migration.lastmod, '2026-06-30');
	assert.equal(migration.image, 'https://cdn.example/a.jpg');
	assert.equal(collections[1].lastmod, '2026-05-09');
	assert.equal(collections[2].lastmod, null);
	assert.equal(collections[2].image, null);
	// A third safari makes a page.
	const more = sitePages({ ...lists, tours: [...lists.tours, tour('i', { duration_days: 2, category_id: FAMILY, tour_destinations: [stop(MARA, 'Masai Mara', 'masai-mara')] })] }).map((page) => page.path);
	for (const path of ['/safaris/family-safaris', '/safaris/2-days', '/destinations/masai-mara/safaris']) assert.ok(more.includes(path), path);
	assert.equal(new Set(more).size, more.length);
	// Without the styles list (an older caller) the lengths and places still list.
	assert.ok(!sitePages({ ...lists, styles: undefined }).some((page) => page.path.startsWith('/safaris/great')));
	// The link picker finds them by name.
	assert.equal(searchSitePages(sitePages(lists), '7-day')[0].path, '/safaris/7-days');
});
