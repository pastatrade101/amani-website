<script lang="ts">
	import { cdnText, cdnUrl } from '$lib/admin/img';
	import { page } from '$app/state';
	import { absoluteUrl, breadcrumbSchema, CARD_DESCRIPTION_MAX, clampDescription, fitTitle, jsonLdText, shareImageUrl, shareTitle, type Crumb } from '$lib/seo';
	import { siteInfo } from '$lib/site-info';

	/**
	 * The head of every public page: one title within 60 characters, a
	 * description within 160, a canonical address, Open Graph and Twitter cards,
	 * breadcrumbs and the page's own structured data. Social cards keep the full
	 * title and up to 200 characters of description.
	 */
	type Props = {
		title: string;
		description: string;
		/** Path or absolute URL; defaults to the current path without its query. */
		canonical?: string;
		image?: string | null;
		imageAlt?: string;
		type?: 'website' | 'article';
		/** Steps after Home, e.g. [{ name: 'Tours', path: '/tours' }, { name: tour.title, path: `/tours/${slug}` }]. */
		breadcrumbs?: Crumb[];
		/** Extra JSON-LD objects or ready JSON strings, one <script> each. */
		jsonLd?: Array<unknown>;
		noindex?: boolean;
	};

	let { title, description, canonical, image = null, imageAlt = '', type = 'website', breadcrumbs = [], jsonLd = [], noindex = false }: Props = $props();

	const origin = $derived(page.url.origin);
	const href = $derived(absoluteUrl(origin, canonical || page.url.pathname));
	const searchTitle = $derived(fitTitle(title));
	const cardTitle = $derived(shareTitle(title));
	const metaDescription = $derived(clampDescription(description || siteInfo.description));
	const cardDescription = $derived(clampDescription(description || siteInfo.description, CARD_DESCRIPTION_MAX));
	const imageUrl = $derived(shareImageUrl(origin, cdnUrl(image)));
	const blocks = $derived(
		[...(breadcrumbs.length ? [breadcrumbSchema(origin, breadcrumbs)] : []), ...jsonLd]
			.filter(Boolean)
			.map((block) => cdnText(typeof block === 'string' ? block.replace(/</g, '\\u003c') : jsonLdText(block)))
	);
</script>

<svelte:head>
	<title>{searchTitle}</title>
	<meta name="description" content={metaDescription} />
	{#if noindex}<meta name="robots" content="noindex, follow" />{/if}
	<link rel="canonical" href={href} />
	<meta property="og:site_name" content={siteInfo.company} />
	<meta property="og:locale" content="en_GB" />
	<meta property="og:type" content={type} />
	<meta property="og:title" content={cardTitle} />
	<meta property="og:description" content={cardDescription} />
	<meta property="og:url" content={href} />
	{#if imageUrl}
		<meta property="og:image" content={imageUrl} />
		<meta property="og:image:alt" content={imageAlt || withoutAlt(cardTitle)} />
	{/if}
	<meta name="twitter:card" content={imageUrl ? 'summary_large_image' : 'summary'} />
	<meta name="twitter:title" content={cardTitle} />
	<meta name="twitter:description" content={cardDescription} />
	{#if imageUrl}
		<meta name="twitter:image" content={imageUrl} />
		<meta name="twitter:image:alt" content={imageAlt || withoutAlt(cardTitle)} />
	{/if}
	{#each blocks as block, i (i)}
		{@html `<script type="application/ld+json">${block}</script>`}
	{/each}
</svelte:head>

<script lang="ts" module>
	/** A share image's alt text when the page gives none: the page name. */
	function withoutAlt(cardTitle: string) {
		return cardTitle.replace(/\s\|\s.*$/, '');
	}
</script>
