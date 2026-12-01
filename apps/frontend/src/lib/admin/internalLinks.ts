import { loadSitePages } from '$lib/admin/link-targets';
import type { SitePageKind } from '$lib/site-pages';

export type LinkOption = { label: string; value: string };
export type LinkGroup = { label: string; options: LinkOption[] };

/**
 * Real pages of this site, offered as a dropdown wherever an editor would
 * otherwise type a path by hand.
 *
 * Typing paths by hand is how a CMS accumulates links to pages that never
 * existed or were renamed later, and nothing tells the editor, because a
 * wrong-but-well-formed path passes every validation we have. The pages come
 * from site-pages.ts, the same list the sitemap is built from: the app's own
 * routes plus published records read back from the API, so a chosen link
 * resolves by construction.
 */

/** In-page anchors the landing-page template itself renders. */
const ANCHORS: LinkOption[] = [{ label: 'Enquiry form on this page', value: '#lead-form' }];

const GROUPS: Array<[SitePageKind, string]> = [
  ['Page', 'Pages'],
  ['Country', 'Countries'],
  ['Destination', 'Destinations'],
  ['Safari', 'Safaris'],
  ['Safari collection', 'Safari styles, lengths and places'],
  ['Stay', 'Stays'],
  ['Journal topic', 'Journal topics'],
  ['Article', 'Journal articles']
];

export const loadInternalLinks = async (): Promise<LinkGroup[]> => {
  const pages = await loadSitePages().catch(() => []);
  const groups: LinkGroup[] = GROUPS.map(([kind, label]) => ({
    label,
    options: pages
      .filter((page) => page.kind === kind)
      .map((page) => ({ label: page.title, value: page.path }))
      .sort((a, b) => (kind === 'Page' ? 0 : a.label.localeCompare(b.label)))
  }));
  groups.splice(1, 0, { label: 'On this page', options: ANCHORS });
  // A group with nothing published in it is noise in the dropdown.
  return groups.filter((group) => group.options.length > 0);
};

/** True when `href` is one of the offered links, so we know to show the picker rather than the free-text box. */
export const isKnownLink = (groups: LinkGroup[], href: string) =>
  Boolean(href) && groups.some((group) => group.options.some((option) => option.value === href));
