<script lang="ts">
	import { ladder } from '$lib/image-ladder';
 import { ArrowRight, Compass, HeartHandshake, Route, ShieldCheck, Map, Sparkles } from '@lucide/svelte';
 import { Button } from '$lib/components/ui/button';
 import { safeUrl, textContent } from '$lib/home-content';
 import type { HomepageSection } from '$lib/types/api';
 let { section, canEnquire }: { section: HomepageSection; canEnquire: boolean } = $props();
 let failedIcons = $state<string[]>([]);
 const icons = [Route, Compass, HeartHandshake, ShieldCheck, Sparkles, Map];
 const brandText = (text?: string | null) => (text || '');
 const defaults = [
  { title: 'Local knowledge. Personal connections.', text: 'Explore Tanzania with a team that knows its parks, people and hidden corners.' },
  { title: 'A journey shaped around you', text: 'Your interests, your travel dates, your pace. Every detail thoughtfully brought together.' },
  { title: 'Real people, every step of the way', text: 'From your first idea to your final transfer, our local team helps you travel with confidence.' }
 ];
 // Icon paths under /images/icons-home/ were never part of this site (they 404);
 // those reasons use the built-in line icon instead.
 const realIcon = (url?: string | null) => (url && !url.startsWith('/images/icons-home/') ? url : '');
 let reasons = $derived(((Array.isArray(section.extra_data?.features) ? section.extra_data.features : defaults) as Array<{ title: string; text: string; icon_url?: string | null }>).map((r) => ({ ...r, icon_url: realIcon(r.icon_url) })));
</script>
<section id="why-key2africa" class="why-section">
 <div class="page-container why-grid">
  <div class="why-copy"><h2 class="section-heading">{brandText(section.title)}</h2><p class="section-description mt-5">{brandText(textContent(section.content))}</p>
   <div class="why-actions">{#if canEnquire}<Button variant="safari" href={safeUrl(section.button_url === '#lead-form' ? '#request-quote' : section.button_url)} class="h-12 px-7">{section.button_text || 'Plan my safari'} <ArrowRight class="size-4" /></Button>{/if}<a class="home-see-all" href="/about">More about Key2africa <ArrowRight /></a></div>
   {#if section.image_url}<img class="intro-image" src={safeUrl(section.image_url, '')} {...ladder(safeUrl(section.image_url, ''), '(min-width: 1024px) 50vw, 100vw')} alt="Discover Tanzania with our local team" loading="lazy" />{/if}
  </div>
  <div class="reason-list">{#each reasons.filter(reason => reason.title?.trim()) as reason, i}{@const Icon = icons[i % icons.length]}<article class="reason" style={`--card-index:${i}`}><div><span class="reason-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</span><h3>{reason.title}</h3><p>{textContent(reason.text)}</p></div><span class="reason-art">{#if reason.icon_url && !failedIcons.includes(reason.icon_url)}<img src={safeUrl(reason.icon_url, '')} alt="" loading="lazy" onerror={() => failedIcons = [...failedIcons, reason.icon_url]} />{:else}<Icon size={60} strokeWidth={1} />{/if}</span></article>{/each}</div>
 </div>
</section>
<style>
 .why-section{padding:90px 0}.why-grid{display:grid;grid-template-columns:.85fr 1.15fr;gap:80px;align-items:start}.why-copy{position:sticky;top:125px}.why-copy :global(a){max-width:100%;white-space:normal}.why-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;margin-top:28px}.intro-image{width:100%;height:210px;object-fit:cover;border-radius:var(--radius-surface);margin-top:30px}.reason-list{display:grid;grid-auto-rows:1fr;gap:48px;padding-bottom:48px;isolation:isolate}.reason{position:sticky;top:calc(125px + var(--card-index) * 12px);z-index:var(--card-index);min-height:280px;box-shadow:0 -1px 0 #36312b0a,0 12px 32px -24px #36312b55;display:grid;grid-template-columns:1fr 116px;gap:20px;align-items:center;padding:30px 32px;background:#faf3da;border-radius:var(--radius-surface);overflow:hidden}.reason:nth-child(3n+2){background:#f4f3f0}.reason:nth-child(3n){background:#f3f0e8}.reason-number{display:block;font-size:var(--text-6xl);line-height:.95;font-weight:700;letter-spacing:-5px;color:#36312b22;margin-bottom:14px}.reason h3{font-size:var(--text-xl);line-height:1.35;font-weight:600;letter-spacing:-.5px}.reason p{font-size:var(--text-sm);line-height:1.85;color:#756d5c;margin-top:12px}.reason-art{display:grid;place-items:center;width:116px;height:130px}.reason-art img{width:100%;height:100%;object-fit:contain;transition:transform .45s cubic-bezier(.4,0,.2,1)}.reason:hover .reason-art img{transform:rotate(-3deg) scale(1.04)}
 @media(max-width:1023px){.why-grid{gap:35px;grid-template-columns:1fr 1.2fr}.reason{padding:24px;grid-template-columns:1fr 80px}.reason-art{width:80px;height:100px}}
 @media(max-width:767px){.why-section{padding:56px 0}.why-actions{flex-direction:column;align-items:stretch}.why-actions .home-see-all{justify-content:center}.why-grid{grid-template-columns:1fr;gap:28px}.why-copy{position:static}.reason-list{gap:32px;padding-bottom:32px}.reason{top:calc(92px + var(--card-index) * 8px);min-height:260px}.reason h3{font-size:var(--text-lg)}.reason-number{font-size:var(--text-5xl)}.intro-image{display:none}}
 @media(max-height:600px){.reason,.why-copy{position:static}}
 @media(prefers-reduced-motion:reduce){.reason-art img{transition:none}.reason:hover .reason-art img{transform:none}}
</style>
