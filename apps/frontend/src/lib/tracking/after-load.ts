/**
 * Runs `load` once, on the visitor's first sign of use (a scroll, tap, click,
 * key press or mouse move) or 8 s after the page has loaded, whichever comes
 * first. Third-party scripts (Google's tags, Clarity) then never compete with
 * the page's own first paint and start-up, which is what a phone's speed
 * score measures. Their queues are set up at once, so nothing sent meanwhile
 * is lost: the scripts read it all when they arrive. A visitor who leaves
 * within 8 s without touching the page is not counted.
 */
const EVENTS = ['scroll', 'pointerdown', 'keydown', 'touchstart', 'mousemove', 'wheel'] as const;
const FALLBACK_MS = 8000;

export function afterPageLoad(load: () => void): void {
	let done = false;
	let timer: number | undefined;
	const run = () => {
		if (done) return;
		done = true;
		if (timer !== undefined) window.clearTimeout(timer);
		for (const name of EVENTS) window.removeEventListener(name, run);
		load();
	};
	for (const name of EVENTS) window.addEventListener(name, run, { once: true, passive: true });
	const arm = () => {
		timer = window.setTimeout(run, FALLBACK_MS);
	};
	if (document.readyState === 'complete') arm();
	else window.addEventListener('load', arm, { once: true });
}
