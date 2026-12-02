<script lang="ts">
	import { cdnUrl } from '$lib/admin/img';
	import { PHOTO } from '$lib/media-photos';
	import { onDestroy, type Component } from 'svelte';
	import './mega-menu.css';
	import { ladder } from '$lib/image-ladder';
	import { isIndexable, lengthHref, placeSafarisHref } from '$lib/safari-collections';
	import { Menu, ArrowRight, ArrowUpRight, Search, Compass, Map, MapPin, Binoculars, BedDouble, BookOpen, Newspaper, Route, MessageCircle, Phone, Mail, Clock, Star } from '@lucide/svelte';
	import { destinationHref, destinationImage } from '$lib/destination-content';
	import { styleLink } from '$lib/collection-links';
	import { bySafaris, chromeLinksData, MENU_STYLES, styleLinksByCount } from '$lib/footer-links';
	import { siteInfo } from '$lib/site-info';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import * as NavigationMenu from '$lib/components/ui/navigation-menu/index.js';
	import * as Accordion from '$lib/components/ui/accordion/index.js';
	import CurrencyPicker from './currency-picker.svelte';
	import LanguagePicker from './language-picker.svelte';
	import { STYLE_ICONS } from '$lib/components/stays/stay-icons';
	import { GUIDE_PAGE_KEYS, GUIDE_PATH, safeUrl, circuitFor, destinationPhoto, tourDuration, tourFromPrice, tourPhotos } from '$lib/home-content';
	import { countryGroups, homeFirst, isHomeCountry } from '$lib/countries';
	import { SAFARI_STYLE_THEME } from '$lib/safari-pricing';
	import { ownStayPhoto, STAY_STYLES, stayLocation, stayTypeLabel } from '$lib/stay-content';
	import { PLANNER_PATH, planHref } from '$lib/planner/plan-href';
	import type { Activity, Category, Destination, Stay, Tour } from '$lib/types/api';
	import { page } from '$app/state';
	import { TOUR_SEARCH_ID } from '$lib/tour-search';

	let open = $state(false);
	let headerElement = $state<HTMLElement>();
	let shellElement = $state<HTMLElement>();

	/*
	 * The desktop row has to fit its rail. A long language name, or menu labels
	 * translated by GTranslate (French runs about 60px longer, German 140px), can
	 * push it past the edge, so the header steps down until it fits: the row
	 * widens towards the screen edges, then the language name goes (the flag
	 * stays), then the compact bar and its menu take over.
	 */
	const FITS = ['full', 'wide', 'flag', 'compact'] as const;
	function rowWidth(shell: HTMLElement): number {
		const widths = [...shell.children].map((child) => child.getBoundingClientRect().width).filter((width) => width > 0);
		const gap = Number.parseFloat(getComputedStyle(shell).columnGap) || 0;
		return widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1);
	}
	function fitRow(header: HTMLElement, shell: HTMLElement) {
		for (const fit of FITS) {
			header.dataset.fit = fit;
			if (rowWidth(shell) <= shell.clientWidth + 0.5) return;
		}
	}
	$effect(() => {
		const header = headerElement;
		const shell = shellElement;
		if (!header || !shell) return;
		let frame = 0;
		let stopped = false;
		const refit = () => {
			frame = 0;
			fitRow(header, shell);
		};
		const later = () => {
			if (!frame && !stopped) frame = requestAnimationFrame(refit);
		};
		refit();
		const resize = new ResizeObserver(later);
		resize.observe(shell);
		// Currency rates, translations and the web font all arrive after the first paint.
		const changes = new MutationObserver(later);
		changes.observe(shell, { childList: true, subtree: true, characterData: true });
		void document.fonts?.ready.then(later);
		return () => {
			stopped = true;
			cancelAnimationFrame(frame);
			resize.disconnect();
			changes.disconnect();
		};
	});
	// CMS branding from the root layout; empty keeps the built-in mark.
	let logo = $derived(safeUrl(page.data.branding?.logo_url, ''));
	let emblem = $derived(safeUrl(page.data.branding?.favicon_url, ''));
	let menu = $state('');
	let { visible, activities, destinations, onInterest, tours = [], categories = [], stays = [], onPage }: { visible: string[]; activities: Activity[]; destinations: Destination[]; onInterest: (name: string) => void; tours?: Tour[]; categories?: Category[]; stays?: Stay[]; onPage?: string[] } = $props();
	// Without onPage this is the home page; elsewhere a section missing from the page links home.
	const anchor = (id: string) => (!onPage || onPage.includes(id) ? `#${id}` : `/#${id}`);
	const navItems = [{ id: 'tours', label: 'Tours', icon: Binoculars }, { id: 'stays', label: 'Stays', icon: BedDouble }, { id: 'experiences', label: 'Experiences', icon: Compass }, { id: 'destinations', label: 'Destinations', icon: Map }];
	const experienceGroups = [
		{ title: 'Wildlife & safari', description: 'Big cats, open plains and extraordinary encounters.', image: PHOTO.vehiclesAcacia },
		{ title: 'A little adventure', description: 'Balloon flights and journeys beyond the everyday.', image: PHOTO.balloonsDawn },
		{ title: 'Beach & island escapes', description: 'Slow days beside the turquoise Indian Ocean.', image: PHOTO.zanzibarSunset },
		{ title: 'Culture & connection', description: 'Local stories, traditions and warm welcomes.', image: PHOTO.hadzabe }
	];
	const destinationGroups = [
		{ title: 'Northern circuit', circuit: 'northern', image: PHOTO.wildebeest, description: 'The classic Tanzania safari' },
		{ title: 'Southern circuit', circuit: 'southern', image: PHOTO.lionPride, description: 'Wild, remote and unhurried' },
		{ title: 'Western circuit', circuit: 'western', image: PHOTO.hillsPlains, description: 'Forests, lakes and wild horizons' },
		{ title: 'Zanzibar & coast', circuit: 'coast', image: PHOTO.zanzibarSunset, description: 'Your Indian Ocean escape' }
	];
	// /tours and /stays always exist, so their menus show even before anything is published.
	let navigation = $derived(navItems.filter((item) => item.id === 'tours' || item.id === 'stays' || item.id === 'destinations' || visible.includes(item.id)));
	// The safari guide page shows while any of its sections is switched on.
	let hasGuide = $derived(GUIDE_PAGE_KEYS.some((key) => visible.includes(key)));
	let enquiryHref = $derived(anchor(visible.includes('enquiry') ? 'request-quote' : visible.includes('experiences') ? 'experiences' : 'destinations'));
	// "Plan my safari" opens the trip planner from every page but the planner itself.
	let onPlanner = $derived(page.url.pathname === PLANNER_PATH);
	// Featured tours first, otherwise the API's newest-first order.
	let menuTours = $derived([...tours].sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured))).slice(0, 5));
	let menuPhotos = $derived(tourPhotos(menuTours));
	// Only circuits with a published place get a column.
	let circuits = $derived(destinationGroups.map((group) => ({ group, places: destinations.filter((destination) => circuitFor(destination) === group.circuit).slice(0, 5) })).filter((item) => item.places.length));
	// Places in other countries: one column of country pages, beside Tanzania's circuits.
	let countries = $derived(countryGroups(destinations));
	let abroad = $derived(countries.filter((country) => !isHomeCountry(country.name)));
	let mobilePlaces = $derived(homeFirst(destinations).slice(0, abroad.length ? 6 : 8));
	const placeCount = (count: number) => `${count} ${count === 1 ? 'place' : 'places'}`;
	let toursHeading = $derived(menuTours.some((tour) => tour.is_featured) ? 'Featured safaris' : 'Latest safaris');
	// The phone menu's Tours section opens with the safari styles whose page lists
	// enough safaris (the footer's rule), the most first; the counts come from the
	// page's data and drop the styles quietly while the catalogue can't be read.
	let menuStyles = $derived(styleLinksByCount(categories, chromeLinksData(page.data).counts, MENU_STYLES));
	const safariCount = (count = 0) => `${count} ${count === 1 ? 'safari' : 'safaris'}`;
	function tourMeta(tour: Tour) {
		const price = tourFromPrice(tour);
		return [tourDuration(tour.duration_days), price ? `From ${price}` : 'On request'].filter(Boolean).join(' · ');
	}
	// Featured stays come first; only a stay's own photo is used, never a stand-in.
	let menuStays = $derived([...stays].sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured))).slice(0, 6));
	// Only call them featured when they are; before that the page passes its first stays.
	let staysHeading = $derived(menuStays.some((stay) => stay.is_featured) ? 'Featured stays' : 'Places to stay');
	const stayMeta = (stay: Stay) => [stayTypeLabel(stay.lodge_type), stay.destinations?.name?.trim() || stayLocation(stay)].filter(Boolean).join(' · ');
	const styleVars = (id: keyof typeof SAFARI_STYLE_THEME) => `--style-ink:${SAFARI_STYLE_THEME[id].priceColor};--style-light:${SAFARI_STYLE_THEME[id].light}`;
	// The menu for the page you are on, so the nav can mark it (a safari page sits under Tours).
	function isCurrent(id: string) {
		const path = page.url.pathname;
		if (id === 'tours') return path === '/tours' || path.startsWith('/tours/') || path.startsWith('/safaris/') || path === '/compare';
		if (id === 'stays' || id === 'destinations') return path === `/${id}` || path.startsWith(`/${id}/`);
		if (id === 'guide') return path === GUIDE_PATH;
		if (id === 'journal') return path === '/blog' || path.startsWith('/blog/');
		if (id === 'about' || id === 'contact') return path === `/${id}`;
		return false;
	}
	/*
	 * The desktop mega menus (styles: ./mega-menu.css). Every row that has a
	 * photo puts it in the large preview on the right while it is pointed at or
	 * focused; until then the preview shows the menu's own lead (the featured
	 * safari, a featured stay, a place to start).
	 */
	type MenuCard = { key: string; href: string; image: string; title: string; meta?: string; cta: string; interest?: string };
	let shown = $state<MenuCard | null>(null);
	const point = (card: MenuCard) => { if (card.image) shown = card; };
	let counts = $derived(chromeLinksData(page.data).counts);
	let chromeExtra = $derived((page.data.chrome ?? {}) as { stylePhotos?: Record<string, string>; totalTours?: number | null });
	let totalTours = $derived(chromeExtra.totalTours ?? 0);
	// Styles with published safaris, the most first, each with a photo from its own safaris.
	let styleTiles = $derived.by((): MenuCard[] => {
		const photos = chromeExtra.stylePhotos ?? {};
		const counted = counts?.styles;
		return categories
			.map((category, order) => ({ category, order, count: counted?.[category.id] ?? 0 }))
			.filter(({ count }) => !counted || count > 0)
			.sort((a, b) => b.count - a.count || a.order - b.order)
			.slice(0, 8)
			.map(({ category, count }) => ({ key: `s:${category.id}`, href: styleLink(category), image: photos[category.id] ?? '', title: category.name, meta: counted ? safariCount(count) : '', cta: counted ? `See ${safariCount(count)}` : 'See the safaris' }));
	});
	// Lengths with a page of their own, shortest first: drawn as bars.
	let lengthBars = $derived((counts?.lengths ?? []).filter((item) => item.days > 0 && isIndexable(item.count)).sort((a, b) => a.days - b.days).map((item) => ({ ...item, href: lengthHref(item.days) })));
	let mostAtOneLength = $derived(Math.max(1, ...lengthBars.map((bar) => bar.count)));
	// Places whose safaris page exists, the most safaris first.
	let placeRows = $derived.by((): MenuCard[] => {
		const counted = counts?.places;
		if (!counted) return [];
		return destinations
			.map((destination, order) => ({ destination, order, count: counted[destination.id] ?? 0 }))
			.filter(({ destination, count }) => destination.slug && isIndexable(count))
			.sort((a, b) => b.count - a.count || a.order - b.order)
			.slice(0, 6)
			.map(({ destination, count }) => ({ key: `p:${destination.id}`, href: placeSafarisHref(destination.slug), image: destinationImage(destination), title: destination.name, meta: safariCount(count), cta: `See ${safariCount(count)}` }));
	});
	let stayRows = $derived(menuStays.map((stay): MenuCard => ({ key: `st:${stay.id}`, href: `/stays/${encodeURIComponent(stay.slug)}`, image: ownStayPhoto(stay), title: stay.name, meta: stayMeta(stay), cta: 'See this stay' })));
	let experienceRows = $derived(experienceGroups.map((group): MenuCard => ({ key: `e:${group.title}`, href: enquiryHref, image: group.image, title: group.title, meta: group.description, cta: 'Plan it into your safari', interest: group.title })));
	let activityRows = $derived(activities.slice(0, 6).map((activity): MenuCard => ({ key: `a:${activity.id ?? activity.name}`, href: enquiryHref, image: safeUrl(activity.image_url_thumbnail || activity.image_url || activity.hero_image_url, ''), title: activity.name, cta: 'Add it to your safari', interest: activity.name })));
	let circuitRows = $derived(circuits.map(({ group }): MenuCard => ({ key: `c:${group.circuit}`, href: `/destinations?circuit=${group.circuit}#destination-results`, image: group.image, title: group.title, meta: `${group.description} · ${placeCount(destinations.filter((destination) => circuitFor(destination) === group.circuit).length)}`, cta: 'Explore the circuit' })));
	let popularPlaces = $derived(bySafaris(homeFirst(destinations), counts).slice(0, 6).map((destination): MenuCard => {
		const count = counts?.places[destination.id] ?? 0;
		return { key: `v:${destination.id}`, href: destinationHref(destination), image: destinationImage(destination), title: destination.name, meta: count ? safariCount(count) : destination.country?.trim() || '', cta: 'Read the guide' };
	}));
	let previewDefault = $derived.by((): MenuCard | null => {
		if (menu === 'tours') {
			const tour = menuTours[0];
			if (!tour) return { key: 'd:tours', href: '/tours', image: PHOTO.balloonPlains, title: 'Ready-made journeys, shaped around you', cta: 'Browse all tours' };
			const price = tourFromPrice(tour);
			return { key: 'd:tours', href: `/tours/${encodeURIComponent(tour.slug)}`, image: menuPhotos[0], title: tour.title, meta: [tourDuration(tour.duration_days), price ? `From ${price}` : ''].filter(Boolean).join(' · '), cta: 'View the itinerary' };
		}
		if (menu === 'stays') {
			const stay = stayRows.find((row) => row.image);
			return stay ? { ...stay, key: 'd:stays' } : { key: 'd:stays', href: '/stays', image: PHOTO.guidePicnic, title: 'Wake up somewhere wild', cta: 'Browse all stays' };
		}
		if (menu === 'experiences') return { key: 'd:experiences', href: enquiryHref, image: PHOTO.acaciaHaze, title: 'Extraordinary days, planned around you', cta: 'Create your safari', interest: 'A Tanzania safari' };
		if (menu === 'destinations') return { key: 'd:destinations', href: '/destinations', image: PHOTO.wildebeest, title: abroad.length ? 'Find your corner of East Africa' : 'Find your corner of Tanzania', cta: 'Explore all destinations' };
		return null;
	});
	// Moving from one open menu straight to another only swaps the card's contents.
	let lastMenu = '';
	let switching = $state(false);
	$effect(() => {
		const current = menu;
		switching = Boolean(lastMenu && current && current !== lastMenu);
		if (current !== lastMenu) shown = null;
		lastMenu = current;
	});
	// The notch under the open item, in the header's own coordinates.
	let notchX = $state<number | null>(null);
	$effect(() => {
		const current = menu;
		const header = headerElement;
		if (!current || !header) return;
		const place = () => {
			const control = header.querySelector(`[data-menu="${current}"]`);
			if (!control) return;
			const box = control.getBoundingClientRect();
			notchX = (box.left + box.right) / 2 - header.getBoundingClientRect().left;
		};
		place();
		window.addEventListener('resize', place);
		return () => window.removeEventListener('resize', place);
	});
	// The bar above the header (wide screens): who we are and how to reach us, from Settings.
	type ContactBar = { city: string; phone: string; phoneHref: string; email: string; whatsappUrl: string; whatsappNumber: string; hours: string };
	let contactBar = $derived((page.data.contactBar ?? null) as ContactBar | null);
	let review = $derived(page.data.reviewSummary as { rating: string; count: string; links: { label: string; href: string }[] } | null | undefined);
	// The rating in the bar: the one set in Settings → Social, linked to its review site;
	// until then the approved guest reviews' own average and count, linked to them on About.
	let topRating = $derived.by(() => {
		const stats = (page.data.chrome?.reviewStats ?? null) as { average: number | null; total: number } | null;
		if (review?.rating && review.count) {
			const site = review.links[0];
			return { rating: review.rating, text: site ? `${review.count} reviews on ${site.label}` : `${review.count} reviews`, href: site?.href ?? '/about#reviews-section', external: Boolean(site) };
		}
		if (stats?.average && stats.total) return { rating: stats.average.toFixed(1), text: `${stats.total} guest ${stats.total === 1 ? 'review' : 'reviews'}`, href: '/about#reviews-section', external: false };
		return null;
	});
	let servedIn = $derived.by(() => {
		const names = ((page.data.areaServed ?? []) as string[]).filter(Boolean);
		return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
	});
	// Labels are real links; the adjacent chevron retains the accessible disclosure.
	function mainLink(id: string) {
		if (id === 'tours' || id === 'stays' || id === 'destinations') return `/${id}`;
		if (id === 'experiences') return '/#experiences';
		return enquiryHref;
	}
	let closeTimer: ReturnType<typeof setTimeout> | undefined;
	function keepMenuOpen() { clearTimeout(closeTimer); }
	function hoverMenu(event: PointerEvent, id: string) {
		if (event.pointerType !== 'mouse') return;
		keepMenuOpen();
		menu = id;
	}
	function leaveNavigation(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		keepMenuOpen();
		// Allow the pointer to cross the small gap between the labels and panel.
		closeTimer = setTimeout(() => { menu = ''; }, 220);
	}
	onDestroy(keepMenuOpen);
	function closeMenu() { keepMenuOpen(); open = false; menu = ''; }
	function choose(name: string) { onInterest(name); closeMenu(); }
	// Search lives on the tours page: the button goes there and puts the cursor in the box
	// (or, already on that page, scrolls to the box and focuses it).
	const searchHref = `/tours#${TOUR_SEARCH_ID}`;
	function openSearch(event: MouseEvent) {
		const input = document.getElementById(TOUR_SEARCH_ID);
		if (!(input instanceof HTMLInputElement) || event.metaKey || event.ctrlKey || event.shiftKey) return;
		event.preventDefault();
		closeMenu();
		input.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
		input.focus({ preventScroll: true });
	}
</script>

{#snippet previewCard()}
	{@const card = shown ?? previewDefault}
	{#if card}
		<div class="mm-aside">
			<NavigationMenu.Link href={card.href} onclick={() => (card.interest ? choose(card.interest) : closeMenu())} class="mm-preview">
				{#key card.key}
					<img {...ladder(card.image, '340px')} alt="" width="680" height="900" decoding="async" />
					<span class="mm-caption"><strong>{card.title}</strong>{#if card.meta}<small>{card.meta}</small>{/if}<span class="mm-cta">{card.cta} <ArrowRight /></span></span>
				{/key}
			</NavigationMenu.Link>
		</div>
	{/if}
{/snippet}

{#snippet strip(href: string, label: string, Icon: Component)}
	<div class="mm-strip">
		<NavigationMenu.Link {href} onclick={closeMenu} class="mm-strip-link"><span class="mm-strip-icon"><Icon strokeWidth={1.7} /></span>{label}<ArrowRight class="mm-arrow" /></NavigationMenu.Link>
		{#if !onPlanner}<NavigationMenu.Link href={planHref({ from: 'header' })} onclick={closeMenu} data-cta="plan_my_trip" data-cta-location="mega_menu" class="mm-strip-link mm-strip-cta"><span class="mm-strip-icon"><Route strokeWidth={1.7} /></span><span class="mm-muted">Not sure yet?</span> Plan my safari<ArrowRight class="mm-arrow" /></NavigationMenu.Link>{/if}
	</div>
{/snippet}

<div class="utility-bar">
	<div class="utility-shell">
		<ul class="utility-info">
			{#if contactBar?.city}<li><MapPin aria-hidden="true" />Locally owned in {contactBar.city}{#if servedIn}<span class="utility-quiet">&nbsp;· safaris in {servedIn}</span>{/if}</li>{/if}
			{#if contactBar?.whatsappNumber}<li><a href={contactBar.whatsappUrl} target="_blank" rel="noopener noreferrer" data-cta="whatsapp" data-cta-location="top_bar"><MessageCircle aria-hidden="true" />{contactBar.whatsappNumber}</a></li>{/if}
			{#if contactBar?.phone}<li><a href={contactBar.phoneHref}><Phone aria-hidden="true" />{contactBar.phone}</a></li>{/if}
			{#if contactBar?.email}<li><a href={`mailto:${contactBar.email}`}><Mail aria-hidden="true" />{contactBar.email}</a></li>{/if}
			{#if contactBar?.hours}<li><Clock aria-hidden="true" />{contactBar.hours}</li>{/if}
		</ul>
		<div class="utility-actions">
			{#if topRating}
				{#if topRating.external}<a class="utility-rating" href={topRating.href} target="_blank" rel="noopener noreferrer"><Star aria-hidden="true" /><strong>{topRating.rating}</strong>{topRating.text}<span class="sr-only"> (opens in a new tab)</span></a>
				{:else}<a class="utility-rating" href={topRating.href}><Star aria-hidden="true" /><strong>{topRating.rating}</strong>{topRating.text}</a>{/if}
			{/if}
			<LanguagePicker /><CurrencyPicker />
		</div>
	</div>
</div>

<header class="site-header" bind:this={headerElement} data-menu-switch={switching || undefined}>
	<div class="header-shell" bind:this={shellElement}>
		<a href="/" class="flex shrink-0 items-center gap-3 text-primary" aria-label={`${siteInfo.brand} home`}>
			{#if logo}
				<img src={cdnUrl(logo)} alt={siteInfo.brand} class="site-logo" width="305" height="176" />
			{:else}
				<span class="grid size-10 place-items-center rounded-full border-2 border-sun"><Compass class="size-5" strokeWidth={1.5} /></span>
				<span class="leading-none"><span class="block text-lg font-bold">Key2africa</span><span class="mt-1 block text-xs font-semibold uppercase tracking-wider text-primary/65">Safaris</span></span>
			{/if}
		</a>
		<NavigationMenu.Root value={menu} onValueChange={(value) => menu = value} viewport={false} onpointerenter={keepMenuOpen} onpointerleave={leaveNavigation} class="desktop-navigation" aria-label="Main navigation">
			<NavigationMenu.List class="gap-0">
				{#each navigation as item}
					<NavigationMenu.Item value={item.id} openOnHover={false} class="mega-menu-item" onpointerenter={(event) => hoverMenu(event, item.id)}>
                        <div class="main-menu-control" class:menu-open={menu === item.id} data-menu={item.id}>
                            <NavigationMenu.Link href={mainLink(item.id)} onclick={closeMenu} active={isCurrent(item.id)} class="main-menu-link">{item.label}</NavigationMenu.Link>
                            <NavigationMenu.Trigger class="main-menu-trigger" aria-label={`${item.label} menu`} />
                        </div>
						<NavigationMenu.Content class="mega-panel">
							<div class="mm-card">
								{#if item.id === 'tours'}
									<div class="mm-body">
										<section class="mm-col" aria-labelledby="mm-styles">
											<h2 class="mm-title" id="mm-styles">How would you like to travel?</h2>
											{#if styleTiles.length}
												<ul class="mm-list mm-list-2">
													{#each styleTiles as tile (tile.key)}
														<li><NavigationMenu.Link href={tile.href} onclick={closeMenu} class={['mm-row mm-row-tile', { 'is-shown': shown?.key === tile.key }]} onpointerenter={() => point(tile)} onfocus={() => point(tile)}>
															<span class="mm-thumb">{#if tile.image}<img {...ladder(tile.image, '56px')} alt="" width="56" height="56" decoding="async" />{:else}<Binoculars strokeWidth={1.6} />{/if}</span>
															<span class="mm-text"><strong>{tile.title}</strong>{#if tile.meta}<small>{tile.meta}</small>{/if}</span>
														</NavigationMenu.Link></li>
													{/each}
												</ul>
											{:else}
												<p class="mm-empty">New itineraries are on their way. Browse our tours, or tell us the trip you have in mind.</p>
											{/if}
											{#if lengthBars.length}
												<div class="mm-sub">
													<h3 class="mm-subtitle" id="mm-lengths">How many days?</h3>
													<ol class="mm-bars" aria-labelledby="mm-lengths" style:--most={mostAtOneLength}>
														{#each lengthBars as bar, i (bar.days)}
															<li style:--n={bar.count} style:--i={i}><NavigationMenu.Link href={bar.href} onclick={closeMenu} class="mm-bar" aria-label={`${bar.days}-day safaris, ${safariCount(bar.count)}`} title={`${bar.days} days · ${safariCount(bar.count)}`}><span class="mm-bar-fill" aria-hidden="true"><span class="mm-bar-count">{bar.count}</span></span><span class="mm-bar-day" aria-hidden="true">{bar.days}</span></NavigationMenu.Link></li>
														{/each}
													</ol>
													<p class="mm-bars-key" aria-hidden="true"><span>Days</span><span>Taller bar, more safaris</span></p>
												</div>
											{/if}
										</section>
										{#if placeRows.length}
											<section class="mm-col" aria-labelledby="mm-places">
												<h2 class="mm-title" id="mm-places">Safaris by place</h2>
												<ul class="mm-list">
													{#each placeRows as row (row.key)}
														<li><NavigationMenu.Link href={row.href} onclick={closeMenu} class={['mm-row mm-row-place', { 'is-shown': shown?.key === row.key }]} onpointerenter={() => point(row)} onfocus={() => point(row)}>
															<span class="mm-thumb">{#if row.image}<img {...ladder(row.image, '44px')} alt="" width="44" height="44" decoding="async" />{:else}<MapPin strokeWidth={1.6} />{/if}</span>
															<span class="mm-text"><strong>{row.title}</strong><small>{row.meta}</small></span>
															<ArrowRight class="mm-go" />
														</NavigationMenu.Link></li>
													{/each}
												</ul>
												<NavigationMenu.Link href="/destinations" onclick={closeMenu} class="mm-more">All destinations <ArrowRight /></NavigationMenu.Link>
											</section>
										{/if}
										{@render previewCard()}
									</div>
									{@render strip('/tours', totalTours ? `All ${totalTours} safaris` : 'All safaris', Binoculars)}
								{:else if item.id === 'stays'}
									<div class="mm-body">
										<section class="mm-col" aria-labelledby="mm-stays">
											<h2 class="mm-title" id="mm-stays">{staysHeading}</h2>
											{#if stayRows.length}
												<ul class="mm-list mm-list-2">
													{#each stayRows as row (row.key)}
														<li><NavigationMenu.Link href={row.href} onclick={closeMenu} class={['mm-row mm-row-tile', { 'is-shown': shown?.key === row.key }]} onpointerenter={() => point(row)} onfocus={() => point(row)}>
															<span class="mm-thumb">{#if row.image}<img {...ladder(row.image, '56px')} alt="" width="56" height="56" decoding="async" />{:else}<BedDouble strokeWidth={1.5} />{/if}</span>
															<span class="mm-text"><strong>{row.title}</strong>{#if row.meta}<small>{row.meta}</small>{/if}</span>
														</NavigationMenu.Link></li>
													{/each}
												</ul>
											{:else}
												<p class="mm-empty">Our lodges and camps are on their way. Tell us where you would like to stay.</p>
											{/if}
										</section>
										<section class="mm-col" aria-labelledby="mm-comfort">
											<h2 class="mm-title" id="mm-comfort">How comfortable?</h2>
											<ul class="mm-list">
												{#each STAY_STYLES as style (style.id)}
													{@const StyleIcon = STYLE_ICONS[style.id]}
													<li><NavigationMenu.Link href={`/stays?style=${style.id}`} onclick={closeMenu} class="mm-row mm-row-comfort" style={styleVars(style.id)}>
														<span class="mm-thumb mm-mark"><StyleIcon strokeWidth={1.7} /></span>
														<span class="mm-text"><strong>{style.label} stays</strong><small>{style.hint}</small></span>
														<ArrowRight class="mm-go" />
													</NavigationMenu.Link></li>
												{/each}
											</ul>
										</section>
										{@render previewCard()}
									</div>
									{@render strip('/stays', 'All stays', BedDouble)}
								{:else if item.id === 'experiences'}
									<div class="mm-body">
										<section class="mm-col" aria-labelledby="mm-moves">
											<h2 class="mm-title" id="mm-moves">What moves you?</h2>
											<ul class="mm-list mm-list-2">
												{#each experienceRows as row (row.key)}
													<li><NavigationMenu.Link href={enquiryHref} onclick={() => choose(row.title)} class={['mm-row mm-row-tile', { 'is-shown': shown?.key === row.key }]} onpointerenter={() => point(row)} onfocus={() => point(row)}>
														<span class="mm-thumb"><img {...ladder(row.image, '56px')} alt="" width="56" height="56" decoding="async" /></span>
														<span class="mm-text"><strong>{row.title}</strong><small>{row.meta}</small></span>
													</NavigationMenu.Link></li>
												{/each}
											</ul>
										</section>
										{#if activityRows.length}
											<section class="mm-col" aria-labelledby="mm-activities">
												<h2 class="mm-title" id="mm-activities">Add to your days</h2>
												<ul class="mm-list">
													{#each activityRows as row (row.key)}
														<li><NavigationMenu.Link href={enquiryHref} onclick={() => choose(row.title)} class={['mm-row mm-row-place', { 'is-shown': shown?.key === row.key }]} onpointerenter={() => point(row)} onfocus={() => point(row)}>
															<span class="mm-thumb">{#if row.image}<img {...ladder(row.image, '44px')} alt="" width="44" height="44" decoding="async" />{:else}<Compass strokeWidth={1.6} />{/if}</span>
															<span class="mm-text"><strong>{row.title}</strong></span>
															<ArrowRight class="mm-go" />
														</NavigationMenu.Link></li>
													{/each}
												</ul>
											</section>
										{/if}
										{@render previewCard()}
									</div>
									{@render strip(anchor('experiences'), 'All experiences', Compass)}
								{:else if item.id === 'destinations'}
									<div class="mm-body">
										<section class="mm-col" aria-labelledby="mm-circuits">
											<h2 class="mm-title" id="mm-circuits">Where in Tanzania?</h2>
											<ul class="mm-list mm-list-2">
												{#each circuitRows as row (row.key)}
													<li><NavigationMenu.Link href={row.href} onclick={closeMenu} class={['mm-row mm-row-tile', { 'is-shown': shown?.key === row.key }]} onpointerenter={() => point(row)} onfocus={() => point(row)}>
														<span class="mm-thumb"><img {...ladder(row.image, '56px')} alt="" width="56" height="56" decoding="async" /></span>
														<span class="mm-text"><strong>{row.title}</strong><small>{row.meta}</small></span>
													</NavigationMenu.Link></li>
												{/each}
											</ul>
											{#if abroad.length}
												<div class="mm-sub">
													<h3 class="mm-subtitle">Across East Africa</h3>
													<ul class="mm-chips">
														{#each countries as country (country.slug)}<li><NavigationMenu.Link href={country.href} onclick={closeMenu} class="mm-chip">{country.name}<small>{country.count}</small></NavigationMenu.Link></li>{/each}
													</ul>
												</div>
											{/if}
										</section>
										{#if popularPlaces.length}
											<section class="mm-col" aria-labelledby="mm-popular">
												<h2 class="mm-title" id="mm-popular">Where most safaris go</h2>
												<ul class="mm-list">
													{#each popularPlaces as row (row.key)}
														<li><NavigationMenu.Link href={row.href} onclick={closeMenu} class={['mm-row mm-row-place', { 'is-shown': shown?.key === row.key }]} onpointerenter={() => point(row)} onfocus={() => point(row)}>
															<span class="mm-thumb">{#if row.image}<img {...ladder(row.image, '44px')} alt="" width="44" height="44" decoding="async" />{:else}<MapPin strokeWidth={1.6} />{/if}</span>
															<span class="mm-text"><strong>{row.title}</strong>{#if row.meta}<small>{row.meta}</small>{/if}</span>
															<ArrowRight class="mm-go" />
														</NavigationMenu.Link></li>
													{/each}
												</ul>
											</section>
										{/if}
										{@render previewCard()}
									</div>
									{@render strip('/destinations', `All ${destinations.length} destinations`, Map)}
								{/if}
							</div>
						</NavigationMenu.Content>
					</NavigationMenu.Item>
				{/each}
				<!-- The safari guide and the journal are linked from the footer (and the phone menu). -->
				<NavigationMenu.Item value="about" class="mega-menu-item"><div class="main-menu-control"><NavigationMenu.Link href="/about" onclick={closeMenu} active={isCurrent('about')} class="main-menu-link plain-menu-link">About us</NavigationMenu.Link></div></NavigationMenu.Item>
				<NavigationMenu.Item value="contact" class="mega-menu-item"><div class="main-menu-control"><NavigationMenu.Link href="/contact" onclick={closeMenu} active={isCurrent('contact')} class="main-menu-link plain-menu-link">Contact us</NavigationMenu.Link></div></NavigationMenu.Item>
			</NavigationMenu.List>
		</NavigationMenu.Root>
		<span class="mm-notch" class:on={Boolean(menu) && notchX !== null} style:left={notchX !== null ? `${notchX}px` : undefined} aria-hidden="true"></span>
		<div class="header-actions"><Button href={searchHref} onclick={openSearch} variant="ghost" size="icon" aria-label="Search safaris"><Search class="size-5" /></Button>{#if !onPlanner}<Button variant="safari" href={planHref({ from: 'header' })} data-cta="plan_my_trip" data-cta-location="header" class="ml-1 h-11 px-4 text-sm">Plan my safari <ArrowRight class="size-4" /></Button>{/if}</div>
		<div class="mobile-actions">
		<a href={searchHref} onclick={openSearch} class="mobile-search" aria-label="Search safaris"><Search class="size-[22px]" strokeWidth={1.9} /></a>
		<Sheet.Root bind:open>
			<Sheet.Trigger class="mobile-navigation" aria-label="Open navigation"><Menu class="size-6" strokeWidth={1.9} /></Sheet.Trigger>
            <Sheet.Content side="right" class="mobile-menu-panel">
                <Sheet.Header class="mobile-menu-header">
                    <div class="mobile-brand"><span>{#if emblem}<img src={emblem} alt="" class="size-7 object-contain" />{:else}<Compass class="size-5" strokeWidth={1.5} />{/if}</span><div><Sheet.Title class="text-base font-semibold">{siteInfo.brand}</Sheet.Title><Sheet.Description class="mt-1 text-xs">Your Tanzania. Your way.</Sheet.Description></div></div>
                </Sheet.Header>
                <div class="mobile-menu-scroll">
                    <Accordion.Root type="single" class="mobile-menu-accordion">
                        {#each navigation as item}
                            <Accordion.Item value={item.id} class="mobile-menu-section">
                                <Accordion.Trigger class="mobile-section-trigger"><span class="mobile-section-label"><item.icon class="size-[18px]" strokeWidth={1.6} />{item.label}</span></Accordion.Trigger>
                                <Accordion.Content class="mobile-section-content">
                                    <div class="mobile-menu-links">
                                        {#if item.id === 'tours'}
                                            {#each menuStyles as style (style.href)}<a class="mobile-menu-link" href={style.href} onclick={closeMenu}><span class="mobile-stay-mark"><Binoculars class="size-[18px]" strokeWidth={1.5} /></span><span>{style.label}<small class="mobile-tour-meta">{safariCount(style.count)}</small></span><ArrowUpRight class="size-3.5" /></a>{/each}
                                            {#each menuTours as tour, i (tour.id)}<a data-motion="reveal" class="mobile-menu-link" href={`/tours/${encodeURIComponent(tour.slug)}`} onclick={closeMenu}><img src={menuPhotos[i]} alt="" /><span>{tour.title}<small class="mobile-tour-meta">{tourMeta(tour)}</small></span><ArrowUpRight class="size-3.5" /></a>{/each}
                                            <a class="mobile-menu-link mobile-view-all" href="/tours" onclick={closeMenu}>View all tours <ArrowRight class="size-4" /></a>
                                        {:else if item.id === 'stays'}
                                            {#each STAY_STYLES as style (style.id)}{@const StyleIcon = STYLE_ICONS[style.id]}<a class="mobile-menu-link" href={`/stays?style=${style.id}`} onclick={closeMenu} style={styleVars(style.id)}><span class="mobile-stay-mark mobile-style-mark"><StyleIcon class="size-[18px]" strokeWidth={1.6} /></span><span>{style.label} stays<small class="mobile-tour-meta">{style.hint}</small></span><ArrowUpRight class="size-3.5" /></a>{/each}
                                            {#each menuStays as stay (stay.id)}{@const photo = ownStayPhoto(stay)}<a data-motion="reveal" class="mobile-menu-link" href={`/stays/${encodeURIComponent(stay.slug)}`} onclick={closeMenu}>{#if photo}<img src={photo} alt="" />{:else}<span class="mobile-stay-mark"><BedDouble class="size-[18px]" strokeWidth={1.5} /></span>{/if}<span>{stay.name}{#if stayMeta(stay)}<small class="mobile-tour-meta">{stayMeta(stay)}</small>{/if}</span><ArrowUpRight class="size-3.5" /></a>{/each}
                                            <a class="mobile-menu-link mobile-view-all" href="/stays" onclick={closeMenu}>View all stays <ArrowRight class="size-4" /></a>
                                        {:else if item.id === 'experiences'}
                                            {#each activities as activity}<a data-motion="reveal" class="mobile-menu-link" href={enquiryHref} onclick={() => choose(activity.name)}><img src={safeUrl(activity.image_url_thumbnail || activity.image_url || activity.hero_image_url, PHOTO.vehiclesAcacia)} alt="" /><span>{activity.name}</span><ArrowUpRight class="size-3.5" /></a>{/each}
                                            <a class="mobile-menu-link mobile-view-all" href={anchor('experiences')} onclick={closeMenu}>View all experiences <ArrowRight class="size-4" /></a>
                                        {:else if item.id === 'destinations'}
                                            {#if abroad.length}{#each countries as country (country.slug)}<a class="mobile-menu-link" href={country.href} onclick={closeMenu}><span class="mobile-stay-mark"><MapPin class="size-[18px]" strokeWidth={1.5} /></span><span>{country.name}<small class="mobile-tour-meta">{placeCount(country.count)}</small></span><ArrowUpRight class="size-3.5" /></a>{/each}{/if}
                                            {#each mobilePlaces as destination, i}<a data-motion="reveal" class="mobile-menu-link" href={destinationHref(destination)} onclick={closeMenu}><img src={destinationPhoto(destination, i)} alt="" /><span>{destination.name}</span><ArrowUpRight class="size-3.5" /></a>{/each}
                                            <a class="mobile-menu-link mobile-view-all" href="/destinations" onclick={closeMenu}>Explore all destinations <ArrowRight class="size-4" /></a>
                                        {/if}
                                    </div>
                                </Accordion.Content>
                            </Accordion.Item>
                        {/each}
                    </Accordion.Root>
                    {#if hasGuide}<a class="mobile-guide-link" href={GUIDE_PATH} onclick={closeMenu}><span class="mobile-section-label"><BookOpen class="size-[18px]" strokeWidth={1.6} />Safari guide</span><ArrowRight class="size-4" /></a>{/if}
                    {#if visible.includes('journal')}<a class="mobile-guide-link" href="/blog" onclick={closeMenu}><span class="mobile-section-label"><Newspaper class="size-[18px]" strokeWidth={1.6} />Travel journal</span><ArrowRight class="size-4" /></a>{/if}
                    <div class="mobile-company-links"><a href="/about" onclick={closeMenu}>About us</a><a href="/contact" onclick={closeMenu}>Contact us</a></div>
                </div>
                <div class="mobile-menu-currency"><LanguagePicker variant="sheet" /><CurrencyPicker variant="sheet" /></div>
                {#if !onPlanner}<div class="mobile-menu-footer"><p>A journey, designed around you.</p><Button variant="safari" href={planHref({ from: 'header' })} data-cta="plan_my_trip" data-cta-location="header" onclick={closeMenu} class="h-12 w-full">Plan my safari <ArrowRight class="size-4" /></Button></div>{/if}
            </Sheet.Content>
		</Sheet.Root>
		</div>
	</div>
</header>

<style>
	/* Frosted glass: the page shows softly through the header as it scrolls beneath. */
	.site-header { view-transition-name: site-header; position: sticky; top: 0; z-index: 50; border-bottom: 1px solid rgb(39 36 31 / .08); background: color-mix(in oklab, var(--background) 72%, transparent); -webkit-backdrop-filter: blur(18px) saturate(1.6); backdrop-filter: blur(18px) saturate(1.6); box-shadow: inset 0 -1px 0 rgb(255 255 255 / .4), 0 8px 24px -20px rgb(39 36 31 / .3); transition: transform .25s ease, background-color .2s ease; }
	@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .site-header { background: var(--background); } }
	/* Photo heroes run up behind the glass, so it reads as glass from the first view. */
	:global(.site-header + main > :first-child:is(.home-hero, .page-hero)) { margin-top: calc(-1 * var(--site-header-height) - 1px); padding-top: calc(var(--site-header-height) + 1px); }
	/* A page's own sticky bar can take the header's place while it is stuck
	   (tour pages); keyboard focus inside the header still brings it back. */
	:global(html[data-header-hidden]) .site-header:not(:focus-within) { transform: translateY(-100%); box-shadow: none; }
	@media (prefers-reduced-motion: reduce) { .site-header { transition: none; } }
	.header-shell { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: min(84%, var(--page-max)); height: var(--site-header-height); margin-inline: auto; }
	@media (max-width: 767px) { .header-shell { width: 100%; padding-inline: 24px; } }
	:global(.desktop-navigation) { position: static; display: flex; flex: none; }
	:global(.mega-menu-item) { position: static; }
	.main-menu-control { display: flex; align-items: center; }
	/* A yellow bar on the header's bottom edge under the label: solid on the page
	   you are on (and while its menu is open), fainter on hover. The link is 44px
	   tall and centred in the header row, so the offset reaches the edge. */
	:global(.main-menu-link) { position: relative; }
	:global(.main-menu-link)::after { content: ''; position: absolute; z-index: 2; left: 12px; right: 3px; bottom: calc((44px - var(--site-header-height)) / 2); height: 3px; border-radius: 2px 2px 0 0; background: var(--sun); opacity: .45; transform: scaleX(0); transform-origin: left center; transition: transform .28s cubic-bezier(.2, .7, .2, 1), opacity .2s ease; }
	:global(.main-menu-link.plain-menu-link)::after { right: 12px; }
	.main-menu-control:hover :global(.main-menu-link)::after { transform: scaleX(1); }
	.main-menu-control.menu-open :global(.main-menu-link)::after, :global(.main-menu-link[data-active])::after { opacity: 1; transform: scaleX(1); }
	:global(.main-menu-link[data-active]) { font-weight: 600; }
	:global(.main-menu-link) { height: 44px; padding: 0 3px 0 12px; border-radius: var(--radius-control) 0 0 var(--radius-control); color: var(--navy); font-size: var(--text-base); font-weight: 500; text-decoration: none; background: transparent; }
	:global(.main-menu-link:hover), :global(.main-menu-link:focus), :global(.main-menu-link[data-active]) { background: transparent; }
	:global(.main-menu-link:focus-visible), :global(.main-menu-trigger:focus-visible) { outline: 2px solid var(--sun); outline-offset: 2px; }
	:global(.main-menu-link.plain-menu-link) { padding-right: 12px; border-radius: var(--radius-control); }
	:global(.main-menu-trigger) { height: 44px; width: 30px; padding: 0; border: 0; border-radius: 0 var(--radius-control) var(--radius-control) 0; background: transparent; color: var(--navy); }
	:global(.main-menu-trigger > svg) { margin-left: 0; top: 0; }
	:global(.main-menu-trigger:hover), :global(.main-menu-trigger[data-state="open"]), :global(.main-menu-trigger[data-open]), :global(.main-menu-trigger[data-popup-open]) { background: transparent; }
	/* The bar above the header: scrolls away with the page, so the sticky header
	   (and everything measured from --site-header-height) is unchanged. */
	.utility-bar { position: relative; z-index: 51; background: var(--navy); color: rgb(255 255 255 / .82); font-size: var(--text-xs); }
	.utility-shell { display: flex; align-items: center; justify-content: space-between; gap: 24px; width: min(84%, var(--page-max)); height: 40px; margin-inline: auto; }
	.utility-info { display: flex; align-items: center; gap: 22px; min-width: 0; margin: 0; padding: 0; list-style: none; white-space: nowrap; }
	.utility-info li { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
	.utility-info li:first-child { overflow: hidden; text-overflow: ellipsis; }
	.utility-info :global(svg), .utility-rating :global(svg) { flex: none; width: 14px; height: 14px; color: var(--sun); }
	.utility-info a { display: inline-flex; align-items: center; gap: 7px; color: #fff; font-weight: 600; text-decoration: none; font-variant-numeric: tabular-nums; transition: color .15s ease; }
	.utility-info a:hover { color: var(--sun); }
	.utility-quiet { color: rgb(255 255 255 / .6); }
	.utility-actions { display: flex; flex: none; align-items: center; gap: 4px; }
	.utility-rating { display: inline-flex; align-items: center; gap: 6px; margin-right: 10px; color: rgb(255 255 255 / .82); text-decoration: none; transition: color .15s ease; }
	.utility-rating strong { color: #fff; font-weight: 700; font-variant-numeric: tabular-nums; }
	.utility-rating :global(svg) { fill: var(--sun); }
	a.utility-rating:hover { color: #fff; }
	.utility-bar a:focus-visible { outline: 2px solid var(--sun); outline-offset: 2px; border-radius: 2px; }
	.utility-bar :global(.language-trigger), .utility-bar :global(.currency-trigger) { height: 30px; color: #fff; font-size: var(--text-xs); }
	.utility-bar :global(.language-trigger:hover), .utility-bar :global(.language-trigger[data-state='open']), .utility-bar :global(.currency-trigger:hover), .utility-bar :global(.currency-trigger[data-state='open']) { background: rgb(255 255 255 / .1); }
	.utility-bar :global(.trigger-chevron) { color: rgb(255 255 255 / .6) !important; }
	@media (min-width: 1280px) and (max-width: 1439px) { .utility-shell { width: min(100% - 48px, var(--page-max)); } }
	@media (max-width: 1279px) { .utility-bar { display: none; } }
	.header-actions { display: flex; flex: none; align-items: center; gap: 2px; }
	.mobile-menu-currency { flex-shrink: 0; padding: 0 22px; }
	.mobile-menu-currency:has(:global(.sheet-picker)) { padding-top: 16px; border-top: 1px solid var(--border); }
    /* Above the phone tab bar (z-index 60), so the menu's own Plan button is not hidden under it. */
    :global(.mobile-menu-panel), :global(body:has(.mobile-menu-panel) [data-slot='sheet-overlay']) { z-index: 70; }
    :global(.mobile-menu-panel) { display: flex; width: min(92vw,400px); flex-direction: column; gap: 0; padding: 0; overflow: hidden; background: white; }
    :global(.mobile-menu-header) { flex-shrink: 0; padding: 25px 22px; border-bottom: 1px solid var(--border); text-align: left; }
    .mobile-brand { display: flex; align-items: center; gap: 12px; }
    .site-logo { display: block; width: auto; height: 64px; }
    @media (max-width: 1279px) { .site-logo { height: 54px; } }
    .mobile-brand > span { display: grid; place-items: center; width: 42px; height: 42px; border: 1.5px solid var(--sun); border-radius: 50%; }
    .mobile-menu-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 24px 16px; }
    :global(.mobile-menu-accordion) { display: grid; gap: 8px; }
    :global(.mobile-menu-section) { overflow: hidden; border: 0; border-radius: var(--radius-surface); background: var(--secondary); }
    :global(.mobile-section-trigger) { min-height: 54px; padding: 16px; border: 0; font-size: var(--text-base); font-weight: 500; text-decoration: none; }
    :global(.mobile-section-trigger:hover) { text-decoration: none; }
    .mobile-section-label { display: flex; align-items: center; gap: 11px; }
    .mobile-guide-link { display: flex; align-items: center; justify-content: space-between; min-height: 54px; margin-top: 8px; padding: 16px; border-radius: var(--radius-control); background: var(--secondary); color: var(--navy); font-size: var(--text-base); font-weight: 500; text-decoration: none; }
    .mobile-guide-link:hover, .mobile-guide-link:focus-visible { background: color-mix(in oklch, var(--secondary) 80%, var(--navy) 8%); }
    .mobile-company-links { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .mobile-company-links a { display: flex; align-items: center; justify-content: center; min-height: 48px; border: 1px solid var(--border); border-radius: var(--radius-control); color: var(--navy); font-size: var(--text-sm); font-weight: 600; text-decoration: none; }
    .mobile-company-links a:hover, .mobile-company-links a:focus-visible { background: var(--secondary); }
    :global(.mobile-section-content) { padding: 0 7px 8px; }
    .mobile-menu-links { display: grid; gap: 3px; }
    .mobile-menu-link { display: flex; min-height: 46px; align-items: center; gap: 10px; padding: 8px; border-radius: var(--radius-control); color: var(--navy); text-decoration: none; font-size: var(--text-sm); line-height: 1.5; transition: background 160ms ease-out; }
    .mobile-menu-link:hover, .mobile-menu-link:focus-visible { background: white; text-decoration: none; }
    .mobile-menu-link img { width: 40px; height: 40px; flex-shrink: 0; object-fit: cover; border-radius: 7px; }
    .mobile-menu-link :global(svg) { flex-shrink: 0; margin-left: auto; color: var(--muted-foreground); }
    .mobile-view-all { margin-top: 5px; padding: 12px 10px 8px; min-height: 42px; font-size: var(--text-sm); font-weight: 600; }
    .mobile-tour-meta { display: block; margin-top: 4px; font-size: var(--text-xs); color: var(--muted-foreground); }
    .mobile-menu-link .mobile-stay-mark { display: grid; place-items: center; width: 40px; height: 40px; flex-shrink: 0; margin-left: 0; border-radius: 7px; background: var(--navy); color: var(--sun); }
    .mobile-menu-link .mobile-style-mark { border-radius: 50%; background: var(--style-light); color: var(--style-ink); }
    .mobile-stay-mark :global(svg) { margin-left: 0; color: inherit; }
    .mobile-menu-footer { flex-shrink: 0; padding: 18px 22px max(22px,env(safe-area-inset-bottom)); border-top: 1px solid var(--border); }
    .mobile-menu-footer > p { margin-bottom: 12px; color: var(--muted-foreground); font-size: var(--text-xs); text-align: center; }

	.mobile-actions { display: none; align-items: center; gap: 4px; margin-right: -10px; }
	.mobile-search, :global(.mobile-navigation) { display: grid; place-items: center; width: 44px; height: 44px; border-radius: var(--radius-control); color: var(--navy); transition: background-color 0.16s ease; }
	.mobile-search:hover, .mobile-search:active, :global(.mobile-navigation:hover), :global(.mobile-navigation:active) { background: var(--secondary); }
	.mobile-search:focus-visible, :global(.mobile-navigation:focus-visible) { outline: 2px solid var(--navy); outline-offset: 0; }
	/* The full row (six menu items, language, currency, search, Plan my safari)
	   needs about 1250px in English: below 1280 the compact bar and its menu take
	   over, and up to 1440 the row uses the page width rather than 84% of it. */
	@media (max-width: 1279px) { :global(.desktop-navigation), .header-actions { display: none; } .mobile-actions { display: flex; } }
	/* The row's own fit check (fitRow) steps down from here on wider screens.
	   Global: data-fit is set from the script, so Svelte cannot see it in the markup. */
	:global(.site-header:is([data-fit='wide'], [data-fit='flag']) .header-shell) { width: min(100% - 48px, 1360px); }
	:global(.site-header[data-fit='flag'] .language-trigger .trigger-name) { display: none; }
	:global(.site-header[data-fit='compact'] .desktop-navigation), :global(.site-header[data-fit='compact'] .header-actions) { display: none; }
	:global(.site-header[data-fit='compact'] .mobile-actions) { display: flex; }
	@media (min-width: 1280px) and (max-width: 1439px) { .header-shell { width: min(100% - 48px, var(--page-max)); } }
	/* Phones: a compact app bar, logo left, search and menu right. */
	@media (max-width: 767px) { .header-shell { padding-inline: 5vw; } .site-logo { height: 44px; } }
</style>
