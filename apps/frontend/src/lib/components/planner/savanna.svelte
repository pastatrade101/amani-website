<script lang="ts">
	/** The savanna line that closes the planner card: umbrella thorns and two giraffes, in a quiet sand tone. Decorative only. */
	// A thin line: base on y 62 of a 1000 × 64 box, so it stays a strip at any width.
	const tree = (x: number, s: number) => `translate(${x} 62) scale(${s})`;
	const giraffe = (x: number, s: number) => `translate(${x} ${62 - 120 * s}) scale(${s})`;
</script>

<svg class="savanna" viewBox="0 0 1000 64" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
	<defs>
		<!-- Umbrella thorn, base at 0,0: a forked trunk under a wide, flat, two-tier crown. -->
		<g id="sv-acacia">
			<path d="M-2.6 0 L-1.8 -28 L-20 -52 L-17.6 -53.6 L-0.6 -34 L0.6 -56 L3 -56 L2.4 -35 L15.6 -55 L18 -53.4 L2.8 -28 L3 0 Z" />
			<path d="M-47 -53 C-42 -60 -27 -63 -10 -62 C6 -66 30 -64 45 -57 C50 -55 48 -51.5 42 -51.5 C22 -50 -18 -49.5 -42 -50 C-49 -50 -51 -51 -47 -53 Z" />
			<path d="M-30 -60.5 C-22 -67.5 -6 -70 10 -68.5 C20 -67.6 27 -65 30 -61.5 C14 -60 -12 -59.5 -30 -60.5 Z" />
		</g>
		<!-- Giraffe facing right: rump at x 0, head at x 62, hooves on y 120. -->
		<g id="sv-giraffe">
			<path d="M3 66 C12 61 26 57 35 52 L49 15 L49.6 9 L51 9 L51.4 13 L53.4 12.4 L54 8 L55.4 8 L55.4 13.2 L60.4 16 L64 20.6 L62.4 22.6 L57 21.6 L53 20.6 L42 54 C43 59 42.6 64 40.6 68 L40.4 72 L41.6 120 L38.4 120 L37.2 76 L35.8 76 L35.6 120 L32.4 120 L32 74 L15 74 L13.6 120 L10.4 120 L10.2 77 L8.6 77 L7.8 120 L4.6 120 L3.8 74 C2 71 1.6 69 3 66 Z" />
			<path d="M3.4 68 L-1.6 82 L-0.2 82.6 L4.6 70 Z" />
		</g>
	</defs>
	<path d="M0 64 L0 62 C120 60.5 240 61.8 380 61 C520 60.2 660 62 800 61 C880 60.5 940 61.4 1000 60.8 L1000 64 Z" />
	<use href="#sv-acacia" transform={tree(64, 0.8)} />
	<use href="#sv-acacia" transform={tree(170, 0.42)} />
	<use href="#sv-acacia" transform={tree(640, 0.52)} />
	<use href="#sv-giraffe" transform={giraffe(780, 0.48)} />
	<use href="#sv-giraffe" transform={giraffe(812, 0.38)} />
	<use href="#sv-acacia" transform={tree(938, 0.7)} />
</svg>

<style>
	.savanna { display: block; width: 100%; height: auto; max-height: 44px; aspect-ratio: 1000 / 64; margin-top: 4px; fill: color-mix(in oklch, var(--gold-ink) 24%, transparent); }
</style>
