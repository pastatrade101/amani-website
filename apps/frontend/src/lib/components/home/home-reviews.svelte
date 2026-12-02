<script lang="ts">
	import GuestReviews from './guest-reviews.svelte';
	import ReviewSummary from '$lib/components/review-summary.svelte';
	import type { ReviewSummary as Summary } from '$lib/review-summary';
	import type { HomepageSection } from '$lib/types/api';
	import type { GuestReview } from '$lib/homepage-guides';

	// Guest proof: the rating and review count across the review sites (Settings →
	// Social, else the approved reviews' own), links to those sites, then the
	// reviews themselves two at a time, with the arrows beside the heading.
	let { section, reviews, reviewTotal, reviewAverage = null, summary = null }: { section: HomepageSection; reviews: GuestReview[]; reviewTotal: number; reviewAverage?: number | null; summary?: Summary | null } = $props();

	let title = $derived.by(() => {
		const text = section.title || 'Reviews from real people';
		const mark = String(section.extra_data?.title_highlight ?? 'real people').trim();
		const at = mark ? text.lastIndexOf(mark) : -1;
		return at < 0 ? { before: text, mark: '', after: '' } : { before: text.slice(0, at), mark, after: text.slice(at + mark.length) };
	});
</script>

{#if reviews.length}
	<section id="reviews-section" class="home-band home-cream" aria-labelledby="reviews-title">
		<div class="home-container" data-motion="reveal">
			{#snippet aside()}
				<div class="reviews-aside">
					<h2 id="reviews-title" class="home-heading">{title.before}{#if title.mark}<span class="mark">{title.mark}</span>{/if}{title.after}</h2>
					<div class="summary"><ReviewSummary {summary} average={reviewAverage} total={reviewTotal} /></div>
				</div>
			{/snippet}
			<GuestReviews {reviews} total={reviewTotal} variant="home" {aside} />
		</div>
	</section>
{/if}

<style>
	.mark { color: #9a6a2f; }
	.reviews-aside .home-heading { max-width: 11ch; }
	.summary { margin-top: 28px; max-width: 360px; }
	@media (max-width: 900px) {
		.reviews-aside .home-heading { max-width: none; }
		.summary { margin-top: 20px; max-width: none; }
	}
</style>
