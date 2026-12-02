<script lang="ts">
	/**
	 * The home page hero: the photograph, the headline, and the short planner
	 * card (where and when; see PlanCard). On phones the photo stays clear and
	 * the card overlaps its foot.
	 */
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import PlanCard from '$lib/components/forms/plan-card.svelte';
	import { Button } from '$lib/components/ui/button';
	import { cdnUrl } from '$lib/admin/img';
	import { PHOTO, photoSources } from '$lib/media-photos';
	import { safeUrl, textContent } from '$lib/home-content';
	import type { PlannerCountry } from '$lib/planner/prefill';
	import type { HomepageSection } from '$lib/types/api';

	let { section, canEnquire = true, countries = [] }: { section: HomepageSection; canEnquire?: boolean; countries?: PlannerCountry[] } = $props();

	let index = $state(0);
	let extra = $derived(section.extra_data ?? {});
	let slides = $derived.by(() => {
		const saved = Array.isArray(extra.hero_slides) ? extra.hero_slides.filter((slide) => slide && typeof slide === 'object' && slide.image_url) : [];
		// Five photos at most, as the CMS allows.
		return saved.length ? saved.slice(0, 5) : [{ image_url: section.image_url || PHOTO.balloonPlains }];
	});
	let current = $derived(slides[index % slides.length] as Record<string, unknown>);
	let title = $derived(textContent(String(current.title || section.title || 'Discover Tanzania. Your Way.')));
	let highlight = $derived(String(current.title_highlight || extra.title_highlight || ''));
	let subtitle = $derived(textContent(String(current.subtitle || section.content || '')));
	let fit = $derived(String(current.image_fit || extra.hero_image_fit));
	let photo = $derived(safeUrl(String(current.image_url), PHOTO.balloonPlains));
	let sources = $derived(photoSources(photo, '100vw', cdnUrl));
</script>

<section class={['home-hero', !canEnquire && 'without-form']} aria-label="Plan your safari">
	<!-- display: contents, so the photo is still the grid item the phone layout places. -->
	<picture class="hero-picture">
		{#if sources}
			<source type="image/avif" srcset={sources.avif} sizes={sources.sizes} />
			<source type="image/webp" srcset={sources.webp} sizes={sources.sizes} />
		{/if}
		<img class="hero-photo" src={sources ? cdnUrl(photo) : photo} alt={String(current.alt || 'Safari landscape')} fetchpriority="high" width="1920" height="1088" style={`object-fit:${['contain', 'scale-down'].includes(fit) ? fit : 'cover'}`} />
	</picture>
	<div class="hero-shade" aria-hidden="true"></div>
	<div class="home-container hero-grid">
		<div class="hero-copy">
			<h1 data-motion="hero">{title}{#if highlight}<span class="text-sun"> {highlight}</span>{/if}</h1>
			{#if subtitle}<p class="hero-description" data-motion="hero" data-motion-delay="0.08">{subtitle}</p>{/if}
			{#if slides.length > 1}
				<div class="slide-nav">
					<Button variant="outline" size="icon" class="bg-white/10 text-white" aria-label="Previous hero photo" onclick={() => (index = (index - 1 + slides.length) % slides.length)}><ChevronLeft class="size-4" /></Button>
					<span>{(index % slides.length) + 1} / {slides.length}</span>
					<Button variant="outline" size="icon" class="bg-white/10 text-white" aria-label="Next hero photo" onclick={() => (index = (index + 1) % slides.length)}><ChevronRight class="size-4" /></Button>
				</div>
			{/if}
		</div>

		{#if canEnquire}<PlanCard class="hero-card" {countries} from="home_hero" anchors data-motion="hero" data-motion-delay="0.14" />{/if}
	</div>
</section>

<style>
	.home-hero { position: relative; isolation: isolate; background: var(--navy); color: white; overflow: hidden; }
	.hero-picture { display: contents; }
	.hero-photo, .hero-shade { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-position: 60% center; }
	/* Deep behind the words on the left, thinning towards the card. */
	.hero-shade { z-index: -1; background: linear-gradient(90deg, rgb(20 18 15 / .78) 0%, rgb(20 18 15 / .6) 30%, rgb(20 18 15 / .38) 55%, rgb(20 18 15 / .26) 100%), linear-gradient(0deg, rgb(20 18 15 / .4) 0%, rgb(20 18 15 / 0) 35%); }
	.hero-grid { display: grid; grid-template-columns: minmax(0, 1fr) 400px; align-items: center; gap: 64px; min-height: clamp(560px, 78svh, 720px); padding-block: 48px; }
	.without-form .hero-grid { grid-template-columns: 1fr; }
	.hero-copy { max-width: 640px; }
	h1 { font-size: var(--text-display); line-height: 1.02; text-wrap: balance; }
	.hero-description { max-width: 50ch; margin-top: 20px; font-size: var(--text-lead); line-height: 1.65; color: rgb(255 255 255 / .9); }
	.slide-nav { display: flex; align-items: center; gap: 12px; margin-top: 28px; font-size: var(--text-xs); color: rgb(255 255 255 / .8); }

	@media (max-width: 1100px) { .hero-grid { grid-template-columns: minmax(0, 1fr) 380px; gap: 40px; } }

	/*
	 * Tablets and phones: the photo stays clear with only the title on it, and
	 * the card overlaps its foot onto the page. The container steps aside
	 * (display: contents) so photo, title and card share one grid.
	 */
	@media (max-width: 900px) {
		.home-hero { --gutter: 8vw; --overlap: 88px; display: grid; grid-template-columns: var(--gutter) minmax(0, 1fr) var(--gutter); grid-template-rows: auto var(--overlap) auto; background: var(--background); color: var(--navy); }
		.hero-grid { display: contents; }
		.hero-photo, .hero-shade { position: relative; inset: auto; z-index: 0; grid-column: 1 / -1; grid-row: 1 / 3; }
		.hero-shade { z-index: 1; background: linear-gradient(180deg, rgb(20 18 15 / .55) 0%, rgb(20 18 15 / .3) 45%, rgb(20 18 15 / .12) 100%); }
		.hero-copy { position: relative; z-index: 2; grid-column: 2; grid-row: 1; justify-self: center; display: grid; align-content: start; justify-items: center; min-height: 230px; max-width: 600px; padding: 32px 0 24px; color: white; text-align: center; }
		.home-hero :global(.hero-card) { z-index: 3; grid-column: 2; grid-row: 2 / 4; justify-self: center; width: 100%; max-width: 520px; margin-bottom: 32px; border: 1px solid var(--border); box-shadow: 0 24px 50px -28px rgb(20 18 15 / .45); }
		.without-form { grid-template-rows: auto; }
		.without-form .hero-photo, .without-form .hero-shade { grid-row: 1; }
		.without-form .hero-copy { padding-bottom: 40px; }
	}
	@media (max-width: 767px) { .home-hero { --gutter: 5vw; } }
	@media (max-width: 639px) {
		.home-hero { --overlap: 96px; }
		.hero-copy { min-height: 236px; padding-top: 30px; }
		h1 { font-size: var(--text-3xl); line-height: 1.08; }
		/* On a phone the paragraph gives way to the form. */
		.hero-description { display: none; }
		.home-hero :global(.hero-card) { margin-bottom: 24px; }
	}
</style>
