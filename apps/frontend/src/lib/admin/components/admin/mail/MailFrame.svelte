<script lang="ts">
  /**
   * One email's HTML in a sandboxed frame. The API has already sanitised it;
   * the frame is a second, independent wall: no scripts (no allow-scripts), a
   * Content-Security-Policy that blocks every connection except pictures the
   * reader asked to see, and links that open in a new tab. Without scripts in
   * the frame, same-origin only lets us measure its height, so it sits in the
   * page like text.
   */
  import { frameDocument } from '$lib/admin/mail';

  let { html, remoteImages, title }: { html: string; remoteImages: boolean; title: string } = $props();

  let frame = $state<HTMLIFrameElement>();
  let height = $state(80);
  const doc = $derived(frameDocument(html, remoteImages));

  function measure() {
    const body = frame?.contentDocument?.body;
    if (!body) return;
    height = Math.min(Math.max(body.scrollHeight, 40), 20000);
  }

  $effect(() => {
    const f = frame;
    if (!f) return;
    let observer: ResizeObserver | null = null;
    const onLoad = () => {
      measure();
      const body = f.contentDocument?.body;
      if (body && 'ResizeObserver' in window) {
        observer?.disconnect();
        observer = new ResizeObserver(measure);
        observer.observe(body);
      }
      // Pictures change the height as they arrive.
      for (const img of Array.from(f.contentDocument?.images ?? [])) img.addEventListener('load', measure, { once: true });
    };
    f.addEventListener('load', onLoad);
    return () => {
      f.removeEventListener('load', onLoad);
      observer?.disconnect();
    };
  });
</script>

<iframe
  bind:this={frame}
  {title}
  srcdoc={doc}
  sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
  referrerpolicy="no-referrer"
  class="block w-full border-0 bg-white"
  style="height: {height}px"
></iframe>
