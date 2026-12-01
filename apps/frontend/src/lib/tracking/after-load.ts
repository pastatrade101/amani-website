/**
 * Runs `load` once the page has finished loading and the browser is idle (at
 * most 3 s later), so third-party scripts (Google's tags, Clarity) never
 * compete with the page's own first paint and start-up. Their queues are set
 * up at once, so nothing sent meanwhile is lost: the scripts read it all when
 * they arrive.
 */
export function afterPageLoad(load: () => void): void {
	const idle = () => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(() => load(), { timeout: 3000 }) : window.setTimeout(load, 200));
	if (document.readyState === 'complete') idle();
	else window.addEventListener('load', idle, { once: true });
}
