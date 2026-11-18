<script lang="ts">
	import { ArrowDown, ArrowUpRight, Clock, Compass, Mail, MapPin, MessageCircle, Phone, Star } from '@lucide/svelte';
	import PageHero from '$lib/components/page-hero.svelte';
	import { Button } from '$lib/components/ui/button';
	import SiteHeader from '$lib/components/home/site-header.svelte';
	import SiteFooter from '$lib/components/home/site-footer.svelte';
	import Enquiry from '$lib/components/home/enquiry.svelte';
	import { PHOTO } from '$lib/media-photos';
	import { planHref } from '$lib/planner/plan-href';
	import { siteInfo } from '$lib/site-info';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let chrome = $derived(data.chrome);
	let contact = $derived(data.contact);
	let interest = $state('');
	const chooseInterest = (name: string) => { interest = name; };
	let enquiry = $derived(chrome.sections.find((s) => s.section_key === 'enquiry' && s.is_active !== false));
	let onPage = $derived(['top', 'reach-us', ...(enquiry ? ['request-quote'] : [])]);

	// One row per way in. Rows the CMS has no value for are left out, never filled in.
	type Row = { id: string; icon: typeof MessageCircle; label: string; value: string; href?: string; action?: string; external?: boolean };
	let rows = $derived(
		([
			{ id: 'whatsapp', icon: MessageCircle, label: 'WhatsApp', value: contact.whatsappNumber, href: contact.whatsappUrl, action: 'Chat now', external: true },
			contact.email ? { id: 'email', icon: Mail, label: 'Email', value: contact.email, href: `mailto:${contact.email}`, action: 'Write to us' } : null,
			contact.phone ? { id: 'phone', icon: Phone, label: 'Phone', value: contact.phone, href: contact.phoneHref, action: 'Call' } : null,
			{ id: 'office', icon: MapPin, label: 'Office', value: contact.address, href: contact.mapsUrl || undefined, action: contact.mapsUrl ? 'Open map' : undefined, external: true },
			contact.hours ? { id: 'hours', icon: Clock, label: 'Hours', value: contact.hours } : null,
			{ id: 'planner', icon: Compass, label: 'Trip planner', value: 'Answer a few questions for a tailored quote', href: planHref({ from: 'contact' }), action: 'Start' },
			{ id: 'reviews', icon: Star, label: 'Reviews', value: 'What our guests say on Tripadvisor', href: contact.tripadvisorUrl, action: 'Read', external: true }
		] as (Row | null)[]).filter((row): row is Row => row !== null)
	);

	const title = `Contact us | ${siteInfo.company}`;
	const description = 'Talk to Key2africa Tours and Safaris ltd in Arusha, Tanzania. Message us on WhatsApp or send your dates and interests for a free safari quote.';
	let canonical = $derived(`${data.siteOrigin}/contact`);
	let structured = $derived(JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'ContactPage',
		name: title,
		url: canonical,
		mainEntity: {
			'@type': 'Organization',
			name: siteInfo.company,
			alternateName: siteInfo.brand,
			url: `${data.siteOrigin}/`,
			...(contact.email ? { email: contact.email } : {}),
			address: { '@type': 'PostalAddress', addressLocality: 'Arusha', addressCountry: 'TZ' },
			contactPoint: [
				{ '@type': 'ContactPoint', contactType: 'customer service', telephone: contact.whatsappNumber.replace(/\s/g, ''), url: contact.whatsappUrl },
				...(contact.phone ? [{ '@type': 'ContactPoint', contactType: 'reservations', telephone: contact.phoneHref.replace('tel:', '') }] : [])
			],
			sameAs: [contact.tripadvisorUrl, ...contact.social.map((s) => s.href)]
		}
	}).replace(/</g, '\\u003c'));
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={canonical} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content={canonical} />
	<meta property="og:image" content={new URL(PHOTO.ngorongoroGate, data.siteOrigin).href} />
	<meta name="twitter:card" content="summary_large_image" />
	{@html `<script type="application/ld+json">${structured}</script>`}
</svelte:head>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sun focus:p-4">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} {onPage} />
<main id="main">
	<PageHero
		titleId="contact-title"
		image={PHOTO.ngorongoroGate}
		imageAlt="A Key2africa safari vehicle at the Ngorongoro Conservation Area gate"
		imagePosition="center 45%"
		crumbs={[{ label: 'Home', href: '/' }, { label: 'Contact us' }]}
		title="Talk to our team in Arusha"
		intro="Tell us your dates and what you'd like to see, and we'll send a free quote. There's no obligation to book."
	>
		{#snippet actions()}
			<Button variant="safari" href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" data-cta="whatsapp" data-cta-location="contact_hero"><MessageCircle class="size-4" /> Chat on WhatsApp</Button>
			{#if enquiry}<Button href="#request-quote" variant="outline">Send an enquiry <ArrowDown class="size-4" /></Button>
			{:else}<Button href={planHref({ from: 'contact' })} variant="outline" data-cta="plan_my_trip" data-cta-location="contact_hero">Plan my safari</Button>{/if}
		{/snippet}
	</PageHero>

	<section id="reach-us" class="reach page-container" aria-labelledby="reach-title">
		<div class="reach-head" data-motion="reveal">
			<h2 id="reach-title" class="home-heading">Ways to reach us</h2>
			<p>{contact.responseTime || 'Message us on WhatsApp for a quick question. For a quote, the form below tells us what we need to start planning.'}</p>
			{#if contact.social.length}
				<p class="social">Follow us on {#each contact.social as link, i (link.href)}{i === 0 ? '' : i === contact.social.length - 1 ? ' and ' : ', '}<a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>{/each}.</p>
			{/if}
		</div>
		<ul class="ways">
			{#each rows as row (row.id)}
				{@const Icon = row.icon}
				<li data-motion="reveal">
					{#if row.href}
						<a class="way" href={row.href} target={row.external && row.href.startsWith('http') ? '_blank' : undefined} rel={row.external && row.href.startsWith('http') ? 'noopener noreferrer' : undefined} data-cta={row.id === 'whatsapp' ? 'whatsapp' : row.id === 'planner' ? 'plan_my_trip' : undefined} data-cta-location={row.id === 'whatsapp' || row.id === 'planner' ? 'contact' : undefined}>
							<span class="way-mark"><Icon aria-hidden="true" /></span>
							<span class="way-text"><small>{row.label}</small><strong>{row.value}</strong></span>
							{#if row.action}<span class="way-action">{row.action}<ArrowUpRight aria-hidden="true" /></span>{/if}
						</a>
					{:else}
						<div class="way">
							<span class="way-mark"><Icon aria-hidden="true" /></span>
							<span class="way-text"><small>{row.label}</small><strong>{row.value}</strong></span>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	</section>

	{#if enquiry}<Enquiry section={enquiry} {form} {interest} optionalActivities={data.optionalActivities} />{/if}
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} {onPage} />

<style>
	/* Ways to reach us: a short note beside one list, every row a single tap. */
	.reach { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: clamp(36px, 6vw, 96px); align-items: start; padding-block: clamp(56px, 7vw, 96px); }
	.reach-head p { margin: 18px 0 0; max-width: 34rem; font-size: var(--text-base); line-height: 1.75; color: var(--muted-foreground); text-wrap: pretty; }
	.social a { color: var(--navy); font-weight: 600; text-decoration: underline; text-decoration-color: color-mix(in oklch, var(--navy) 28%, transparent); text-underline-offset: 4px; }
	.ways { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--border); }
	.ways li { border-bottom: 1px solid var(--border); }
	.way { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 18px; min-height: 84px; padding: 16px 4px; color: var(--navy); text-decoration: none; border-radius: var(--radius-control); transition: background-color 160ms ease-out, scale 160ms cubic-bezier(0.23, 1, 0.32, 1); }
	a.way:active { scale: 0.99; }
	.way-mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: #f7f5ef; border: 1px solid #ebe6da; color: var(--navy); }
	.way-mark :global(svg) { width: 19px; height: 19px; stroke-width: 1.7; }
	.way-text { display: grid; gap: 3px; min-width: 0; }
	.way-text small { font-size: var(--text-sm); color: var(--muted-foreground); }
	.way-text strong { font-size: var(--text-lg); font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
	.way-action { display: inline-flex; align-items: center; gap: 6px; font-size: var(--text-sm); font-weight: 600; color: var(--navy); white-space: nowrap; }
	.way-action :global(svg) { width: 16px; height: 16px; transition: translate 200ms cubic-bezier(0.23, 1, 0.32, 1); }
	@media (hover: hover) and (pointer: fine) {
		a.way:hover { background: #faf8f3; }
		a.way:hover .way-action :global(svg) { translate: 2px -2px; }
	}

	@media (max-width: 1023px) {
		.reach { grid-template-columns: minmax(0, 1fr); }
	}
	@media (max-width: 639px) {
		.way { gap: 14px; min-height: 76px; padding-inline: 0; }
		.way-mark { width: 40px; height: 40px; }
		.way-text strong { font-size: var(--text-base); }
		/* The arrow alone says "go" on a phone; the whole row is the target. */
		.way-action { font-size: 0; gap: 0; }
	}
	@media (prefers-reduced-motion: reduce) { .way, .way-action :global(svg) { transition: none; } }
</style>
