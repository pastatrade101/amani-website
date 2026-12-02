<script lang="ts">
	import './layout.css';
	import { onDestroy, onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { initCurrency } from '$lib/currency';
	import { afterNavigate, beforeNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { setupSiteMotion } from '$lib/motion/site-motion';
	import { safeUrl } from '$lib/home-content';
	import ConsentBanner from '$lib/components/consent-banner.svelte';
	import CompareTray from '$lib/components/tours/compare-tray.svelte';
	import PlannerDialog from '$lib/components/planner/planner-dialog.svelte';
	import { PLANNER_PATH } from '$lib/planner/plan-href';
	import { openPlanner, plannerOptions } from '$lib/planner/planner-dialog.svelte';
	import { consent } from '$lib/admin/consent';
	import { trackPageView, trackSession } from '$lib/admin/analytics';
	import { rememberFirstTouch } from '$lib/tracking/attribution';
	import { isAdminPath } from '$lib/tracking/host';
	import { installLinkTracking } from '$lib/tracking/link-tracking';
	import { initTags } from '$lib/tracking/tags';
	import { clarityPage, initClarity } from '$lib/tracking/clarity';
	import favicon from '$lib/assets/favicon.svg';
	import { cdnUrl } from '$lib/admin/img';
	import { MEDIA_HOST } from '$lib/media-photos';
	import { languageAlternates, languageOf, preferredAddress, stripLanguage, translatedHref } from '$lib/languages';
	import { keepLinksInLanguage, savedLanguage } from '$lib/language-preference';
	import { keepTranslatedTitle } from '$lib/translated-title';
	import { jsonLdText, organizationSchema } from '$lib/seo';
	import { siteInfo } from '$lib/site-info';
	import { holdTranslation } from '$lib/keep-translation';

	let { children, data } = $props();
	// On a translated page, note GTranslate's words now, before the routes
	// hydrate and write their English values over them; put them back on mount.
	const restoreTranslation = browser ? holdTranslation(window.location.pathname) : () => {};
	onMount(() => restoreTranslation());
	if (browser) {
		// A visitor who picked a language in the menu opens English pages in that
		// language (picking English again clears it).
		const preferred = preferredAddress(window.location.pathname, savedLanguage());
		if (preferred) window.location.replace(`${preferred}${window.location.search}${window.location.hash}`);
		// On /fr/… and the other GTranslate addresses, keep the translated tab title:
		// set up here, before the routes hydrate and write the English one back.
		onDestroy(keepTranslatedTitle());
	}
	// Links on a translated page lead to the same pages in its language.
	onMount(() => keepLinksInLanguage());
	// Searches, filters and other code-driven moves on a translated page: load
	// the page in that language rather than the English one in place.
	beforeNavigate((navigation) => {
		if (!navigation.to || navigation.willUnload) return;
		// Into the CMS from a public page: a fresh load, so no visitor tag or
		// recording that started on the public page follows staff in.
		if (isAdminPath(navigation.to.url.pathname) && !isAdminPath(window.location.pathname)) {
			navigation.cancel();
			window.location.assign(navigation.to.url.href);
			return;
		}
		const next = translatedHref(languageOf(window.location.pathname), navigation.to.url.href, window.location.href);
		if (!next) return;
		navigation.cancel();
		window.location.assign(next);
	});
	// CMS favicon when one is set; the built-in mark otherwise.
	let icon = $derived(cdnUrl(safeUrl(data.branding?.favicon_url, '')));
	let isPublic = $derived(!isAdminPath(page.url.pathname));
	// The company, once on every public page; tours, articles and the website point to its @id.
	let organization = $derived(
		isPublic
			? jsonLdText(
					organizationSchema(page.url.origin, {
						logo: cdnUrl(safeUrl(data.branding?.logo_url, '')) || null,
						email: data.publisher?.email,
						phone: data.publisher?.phone,
						locality: data.publisher?.city,
						sameAs: data.publisher?.sameAs,
						areaServed: data.areaServed,
						description: siteInfo.about
					})
				)
			: ''
	);
	// Every hero and card photo comes from the media host: open that connection
	// while the page is still arriving instead of when the first <img> asks.
	let mediaOrigin = $derived.by(() => { try { return new URL(cdnUrl(MEDIA_HOST)).origin; } catch { return ''; } });
	// Every public page in each GTranslate language (/fr/…, /de/…), for search
	// engines. Not on error pages, the noindex compare page or a page whose load
	// marks it noindex (a thin safari collection). A page whose load names
	// another canonical address (/tours filtered to one style) lists that
	// address's languages, so hreflang and the canonical link agree.
	let seoData = $derived(page.data as { noindex?: boolean; canonicalPath?: string });
	let alternates = $derived(
		isPublic && page.status === 200 && stripLanguage(page.url.pathname) !== '/compare' && !seoData.noindex
			? languageAlternates(page.url.origin, seoData.canonicalPath || page.url.pathname)
			: []
	);

	onMount(() => {
		const motion = setupSiteMotion();
		// Google tags, campaign attribution and click tracking: public pages only,
		// and the live site only (each module checks the host itself).
		if (isAdminPath(window.location.pathname)) return motion;
		// Pages render in US dollars; the visitor's currency takes over once hydrated.
		void initCurrency();
		initTags();
		initClarity();
		trackSession();
		const stopLinks = installLinkTracking();
		const stopConsent = consent.subscribe((value) => value === 'granted' && rememberFirstTouch());
		// Every "Plan my safari" link opens the planner as a popup, on any page but
		// the planner's own. Capture phase, so it runs before the router follows
		// the link; a new tab, a modifier key or no JavaScript still opens the page.
		const plannerLink = (event: Event) => {
			const link = (event.target as Element | null)?.closest?.('a[href]');
			if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null;
			const url = new URL(link.href, window.location.href);
			return url.origin === window.location.origin && url.pathname === PLANNER_PATH && window.location.pathname !== PLANNER_PATH ? url : null;
		};
		const onPlanClick = (event: MouseEvent) => {
			if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const url = plannerLink(event);
			if (!url) return;
			event.preventDefault();
			openPlanner(url.search);
		};
		// Hovering or focusing the link starts loading its options, so the popup fills in sooner.
		// The router's own hover preload of the page is switched off for these links: the popup needs only its options.
		const onPlanIntent = (event: Event) => {
			const url = plannerLink(event);
			if (!url) return;
			const link = (event.target as Element).closest('a[href]') as HTMLAnchorElement;
			link.dataset.sveltekitPreloadData = 'off';
			link.dataset.sveltekitPreloadCode = 'off';
			plannerOptions(url.search).catch(() => {});
		};
		window.addEventListener('click', onPlanClick, true);
		document.addEventListener('pointerover', onPlanIntent, { passive: true, capture: true });
		document.addEventListener('touchstart', onPlanIntent, { passive: true, capture: true });
		document.addEventListener('focusin', onPlanIntent);
		return () => {
			stopLinks();
			stopConsent();
			window.removeEventListener('click', onPlanClick, true);
			document.removeEventListener('pointerover', onPlanIntent, true);
			document.removeEventListener('touchstart', onPlanIntent, true);
			document.removeEventListener('focusin', onPlanIntent);
			motion();
		};
	});
	// Moving between public pages: a short view transition, so the page settles
	// in under a still header and tab bar instead of swapping in one frame.
	// Filters and anchors on the same page, the admin, and reduced motion skip it.
	onNavigate((navigation) => {
		const from = navigation.from?.url, to = navigation.to?.url;
		if (!document.startViewTransition || !from || !to || from.pathname === to.pathname) return;
		if (isAdminPath(from.pathname) || isAdminPath(to.pathname) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});
	// Runs for the first page too: the tags are set not to send their own page view.
	afterNavigate(({ to }) => {
		if (to && !isAdminPath(to.url.pathname)) {
			trackPageView();
			clarityPage(to.url.pathname);
		}
	});
</script>

<svelte:head>
	{#if mediaOrigin}<link rel="preconnect" href={mediaOrigin} />{/if}
	{#each alternates as link (link.hreflang)}<link rel="alternate" hreflang={link.hreflang} href={link.href} />{/each}
	{#if icon}
		<link rel="icon" href={icon} />
		<link rel="apple-touch-icon" href={icon} />
	{:else}
		<link rel="icon" href={favicon} />
	{/if}
	{#if isPublic}
		<meta name="theme-color" content="#36312b" />
		<meta name="application-name" content="Key2africa Tours and Safaris ltd" />
		{@html `<script type="application/ld+json">${organization}</script>`}
	{/if}
</svelte:head>

{@render children()}
{#if isPublic}<CompareTray /><ConsentBanner /><PlannerDialog />{/if}
