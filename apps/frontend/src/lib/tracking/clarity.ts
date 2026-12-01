import { env } from '$env/dynamic/public';
import { consent, getConsent, type Consent } from '$lib/admin/consent';
import { loadClarity } from '$lib/admin/clarity';
import { languageOf } from '$lib/languages';
import { pageSlug, pageType } from '$lib/page-type';
import { debugOn, isProdHost } from './host';
import { tagConfig } from './tags';

/**
 * Microsoft Clarity on the public site: recordings, heatmaps, rage and dead
 * clicks. Same rules as the Google tags (./tags):
 *   basic     loads after Accept;
 *   advanced  loads at once, without cookies until Accept;
 *   regional  loads at once; Clarity itself keeps EEA, UK and Swiss visitors
 *             cookieless until Accept (its Consent Mode), others are measured;
 * a stored Decline never loads it. Live site only, never /admin.
 *
 * PUBLIC_CLARITY_PROJECT_ID is read at runtime from the web container.
 * Clarity masks what visitors type (names, emails, phone numbers, notes), and
 * nothing personal is ever sent to it: page types, slugs and event names only.
 */

type ClarityCall = (...args: unknown[]) => void;

export const clarityProjectId = (): string => {
	const id = (env.PUBLIC_CLARITY_PROJECT_ID ?? '').trim().toLowerCase();
	return /^[a-z0-9]{6,16}$/.test(id) ? id : '';
};

let started = false;
let loaded = false;
let currentPath = '';

const clarity: ClarityCall = (...args) => {
	if (!loaded) return;
	try {
		(window as unknown as { clarity?: ClarityCall }).clarity?.(...args);
		if (debugOn()) console.info('[clarity]', ...args);
	} catch {
		// analytics must never break the site
	}
};

const signal = (value: 'granted' | 'denied') => clarity('consentv2', { ad_Storage: value, analytics_Storage: value });

/** Session filters for the page being shown; a slug only names a public page. */
function tagPage(pathname: string) {
	const type = pageType(pathname);
	clarity('set', 'language', languageOf(pathname));
	clarity('set', 'page_type', type);
	const slug = pageSlug(pathname);
	if (slug) clarity('set', type, slug);
}

function start(id: string) {
	if (loaded) return;
	loadClarity(id);
	loaded = true;
	if (currentPath) tagPage(currentPath);
}

/**
 * Called once from the root layout on public pages, after initTags. Loads
 * Clarity when consent allows and follows every later choice.
 */
export function initClarity() {
	if (started || typeof window === 'undefined' || !isProdHost()) return;
	const id = clarityProjectId();
	if (!id) return;
	started = true;
	currentPath = window.location.pathname;
	const { mode } = tagConfig();
	const stored = getConsent();
	if (mode !== 'basic' && stored !== 'denied') {
		start(id);
		// Advanced mode measures no one with cookies before Accept; regional
		// leaves the undecided to Clarity's own regional default.
		if (stored === 'granted') signal('granted');
		else if (mode === 'advanced') signal('denied');
	}
	consent.subscribe((value: Consent) => {
		if (value === 'granted') {
			start(id);
			signal('granted');
		} else if (value === 'denied') {
			// Clarity drops its cookies and ends the session; the next page never loads it.
			signal('denied');
		}
	});
}

/** On every navigation between public pages. */
export function clarityPage(pathname: string) {
	currentPath = pathname;
	tagPage(pathname);
}

// Sessions worth keeping a recording of: a lead, a contact click, a failed send.
const UPGRADE = new Set(['generate_lead', 'whatsapp_click', 'phone_click', 'email_click', 'form_submit_error']);

/** A site event as a Clarity smart-event filter. The name only, never its values. */
export function clarityEvent(name: string, googleName = name) {
	if (!loaded || getConsent() === 'denied' || name === 'page_view') return;
	clarity('event', name);
	if (UPGRADE.has(googleName) || UPGRADE.has(name)) clarity('upgrade', googleName);
}
