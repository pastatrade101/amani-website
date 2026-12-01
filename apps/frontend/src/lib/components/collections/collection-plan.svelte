<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { ArrowRight } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import Enquiry from '$lib/components/home/enquiry.svelte';
	import type { HomepageSection } from '$lib/types/api';
	import '$lib/components/destinations/destination.css';

	// The closing band every collection page ends with: the destination
	// pages' plan band, then the enquiry block (the page posts its `enquire` action).
	let {
		enquiry,
		form,
		interest,
		title,
		href,
		location
	}: { enquiry: HomepageSection; form: ComponentProps<typeof Enquiry>['form']; interest: string; title: string; href: string; location: string } = $props();
</script>

<section class="page-container py-12">
	<div class="destination-cta">
		<div>
			<h2>{title}</h2>
			<p>Tell us your dates and who’s travelling. We’ll help you choose the route, the pace and where to stay.</p>
		</div>
		<Button {href} data-cta="plan_my_trip" data-cta-location={location} variant="safari">Plan my trip <ArrowRight size={17} /></Button>
	</div>
</section>
<Enquiry section={enquiry} {form} {interest} />
