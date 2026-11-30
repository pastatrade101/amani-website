/**
 * Closes a header dropdown once the page itself scrolls. The header slides
 * away or bounces with the page, and a panel pinned to it shook while it
 * followed. Scrolling inside the panel itself leaves it open.
 */
export function closeOnPageScroll(panel: () => HTMLElement | null, close: () => void): () => void {
	const start = window.scrollY;
	const inPanel = (event: Event) => {
		const element = panel();
		return Boolean(element && event.target instanceof Node && element.contains(event.target));
	};
	const onGesture = (event: Event) => {
		if (!inPanel(event)) close();
	};
	// Keyboard, scrollbar and momentum scrolling: a few pixels of slack.
	const onScroll = () => {
		if (Math.abs(window.scrollY - start) > 8) close();
	};
	window.addEventListener('wheel', onGesture, { passive: true });
	window.addEventListener('touchmove', onGesture, { passive: true });
	window.addEventListener('scroll', onScroll, { passive: true });
	return () => {
		window.removeEventListener('wheel', onGesture);
		window.removeEventListener('touchmove', onGesture);
		window.removeEventListener('scroll', onScroll);
	};
}
