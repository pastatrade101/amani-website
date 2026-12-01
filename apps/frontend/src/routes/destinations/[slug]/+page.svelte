<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { faqPageSchema } from '$lib/seo';
  import { destinationFaqEntries, destinationSchema, libraryFaqs } from '$lib/destination-seo';
	import { PHOTO } from '$lib/media-photos';
  import '$lib/components/destinations/destination.css';
  import { ArrowDown, ArrowUpRight, ArrowRight, ChevronRight, MapPin, Compass } from '@lucide/svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Accordion from '$lib/components/ui/accordion';
  import SiteHeader from '$lib/components/home/site-header.svelte';
  import SiteFooter from '$lib/components/home/site-footer.svelte';
  import Enquiry from '$lib/components/home/enquiry.svelte';
  import DestinationImage from '$lib/components/destinations/destination-image.svelte';
  import PageHero from '$lib/components/page-hero.svelte';
  import DestinationGuide from '$lib/components/destinations/destination-guide.svelte';
  import RichText from '$lib/components/tours/rich-text.svelte';
  import FaqList from '$lib/components/faq/faq-list.svelte';
  import TourCard from '$lib/components/tours/tour-card.svelte';
  import CardSlider from '$lib/components/card-slider.svelte';
  import StayCard from '$lib/components/stays/stay-card.svelte';
  import StayNameList from '$lib/components/stays/stay-name-list.svelte';
  import CollectionSection from '$lib/components/collections/collection-section.svelte';
  import CollectionLinks from '$lib/components/collections/collection-links.svelte';
  import DestinationJournal from '$lib/components/destinations/destination-journal.svelte';
  import { destinationGuide, destinationImage, destinationHref, destinationFallbackPhoto } from '$lib/destination-content';
  import { safeUrl, shortPlaceName, textContent } from '$lib/home-content';
  import { planHref } from '$lib/planner/plan-href';
  import { placeSafarisLink } from '$lib/safari-collections';
  import { provideAutolinks } from '$lib/autolink-context';
  import TourSectionNav from '$lib/components/tours/tour-section-nav.svelte';
  import type { PageProps } from './$types';
  let {data,form}:PageProps=$props();
  let d=$derived(data.destination), chrome=$derived(data.chrome);
  let short=$derived(shortPlaceName(d.name));
  // First mentions of other published places and styles in the guide's CMS text link to their pages.
  provideAutolinks(()=>({destinations:chrome.destinationsAreReference?[]:chrome.destinations,categories:chrome.categories,counts:chrome.counts,selfPath:destinationHref(d)}));
  // Destinations › country › place, the country step only when that country has a page.
  let country=$derived(data.country&&data.country.name!==d.name?data.country:null);
  let crumbs=$derived([{name:'Destinations',path:'/destinations'},...(country?[{name:country.name,path:country.href}]:[]),{name:d.name,path:destinationHref(d)}]);
  // Where to next: every safari here with the styles among them, other places, the journal.
  let exploreSafaris=$derived([...(data.explore.safaris?[data.explore.safaris]:[]),...data.explore.styles]);
  let hasExplore=$derived(Boolean(exploreSafaris.length||data.explore.places.length||data.explore.articles.length));
  let interest=$state('');
  const chooseInterest=(name:string)=>{interest=name;};
  let enquiry=$derived(chrome.sections.find(s=>s.section_key==='enquiry'&&s.is_active!==false));
  let blocks=$derived(destinationGuide(d.guide));
  // The library's questions a guide FAQ block doesn't already answer.
  let faqs=$derived(libraryFaqs(blocks,data.faqs));
  let safety=$derived([{title:'Safety overview',body:d.safety_overview},{title:'Health & vaccinations',body:d.health_vaccinations},{title:'Security advice',body:d.security_advice},{title:'Travel insurance',body:d.travel_insurance_note},{title:'Emergency contacts',body:d.emergency_contacts}].filter(s=>s.body?.trim()));
  let scores=$derived([{title:'Wildlife',value:d.score_wildlife},{title:'Comfort & luxury',value:d.score_luxury},{title:'Family travel',value:d.score_family},{title:'Photography',value:d.score_photography},{title:'Adventure',value:d.score_adventure}].filter(s=>s.value!==null&&s.value!==undefined&&Number.isFinite(Number(s.value))));
  let hero=$derived(destinationImage(d,true));
  let title=$derived(d.meta_title||`${d.name} safari guide`);
  let description=$derived(textContent(d.meta_description||d.short_description||d.description));
  let canonical=$derived(data.siteOrigin+destinationHref(d));
  // The place's safaris, counted as its own safaris page counts them (that page
  // once it has enough, else the filtered tours list); the API's own total only
  // while that count can't be read.
  let safariCount=$derived(data.safariCount??data.tourTotal);
  let nav=$derived([{id:'overview',label:'Overview'},...(blocks.length?[{id:'destination-guide',label:'Destination guide'}]:[]),...(data.activities.length?[{id:'experiences',label:'Experiences'}]:[]),...(data.tours.length?[{id:'destination-tours',label:'Safaris'}]:[]),...(data.stays.length||data.moreStays.length?[{id:'destination-stays',label:'Where to stay'}]:[]),...(safety.length?[{id:'travel-essentials',label:'Travel essentials'}]:[]),...(faqs.length?[{id:'destination-faqs',label:'FAQs'}]:[]),...(hasExplore?[{id:'where-to-next',label:'Where to next'}]:[])]);
  let onPage=$derived(['top',...nav.map(n=>n.id),...(enquiry?['request-quote']:[])]);
  let mapUrl=$derived(typeof d.latitude==='number'&&typeof d.longitude==='number'&&Number.isFinite(d.latitude)&&Number.isFinite(d.longitude)&&Math.abs(d.latitude)<=90&&Math.abs(d.longitude)<=180?`https://www.google.com/maps/search/?api=1&query=${d.latitude},${d.longitude}`:'');
  // The place and every question the page shows (guide blocks, then the library list), from the data rendered below.
  let schema=$derived(destinationSchema(d,data.siteOrigin,blocks));
  let faqSchema=$derived(faqPageSchema(canonical,destinationFaqEntries(blocks,faqs)));
  let shareImage=$derived(safeUrl(d.og_image_url,'')||hero);
</script>
<Seo {title} {description} canonical={canonical} image={shareImage} imageAlt={d.name} breadcrumbs={crumbs} jsonLd={[schema,faqSchema]}/>
<a href="#main" class="sr-only focus:not-sr-only">Skip to content</a>
<SiteHeader visible={chrome.visible} activities={chrome.activities} destinations={chrome.destinations} tours={chrome.navTours} stays={chrome.navStays} categories={chrome.categories} onInterest={chooseInterest} {onPage}/>
<main id="main">
  <PageHero titleId="destination-title" crumbs={[{label:'Home',href:'/'},...crumbs.slice(0,-1).map(c=>({label:c.name,href:c.path})),{label:d.name}]} eyebrow={[d.country,d.region].filter(Boolean).join(' · ')||'A place worth the journey'} title={d.name} intro={d.short_description?textContent(d.short_description):''}>
    {#snippet media()}<DestinationImage urls={[hero,d.main_image_url,d.image_url]} alt={d.name} fallback={destinationFallbackPhoto(d)||PHOTO.acaciaHaze} hero/>{/snippet}
    {#snippet actions()}<Button href="#overview" variant="safari">About {d.name}<ArrowDown size={16}/></Button>{#if enquiry}<Button href={planHref({destination:d.slug,from:'destination_page'})} data-cta="plan_my_trip" data-cta-location="destination_page" variant="outline">Plan a visit</Button>{/if}{/snippet}
  </PageHero>
  <TourSectionNav items={nav} canEnquire={!!enquiry} onEnquire={()=>chooseInterest(`A journey to ${d.name}`)}/>
  <div class="page-container destination-editorial destination-section">
    <div class="destination-story">
      <section id="overview"><h2 class="home-heading mb-6">About {d.name}</h2><RichText value={d.description||d.short_description}/></section>
      {#if blocks.length}<div id="destination-guide"><DestinationGuide {blocks}/></div>{/if}
    </div>
    <aside class="destination-aside"><div class="destination-planner"><Compass size={27}/><h2>{d.name}</h2><p class="location-line"><MapPin size={15}/>{[d.location,d.region,d.country].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' · ')}</p>{#if scores.length}<div class="destination-scores"><p>Our destination ratings</p>{#each scores as score}<div><span>{score.title}</span><span>{score.value}/10</span><meter min="0" max="10" value={Number(score.value)} aria-label={`${score.title}: ${score.value} out of 10`}></meter></div>{/each}</div>{/if}{#if mapUrl}<a class="map-link" href={mapUrl} target="_blank" rel="noopener noreferrer">See the location <ArrowUpRight size={15}/></a>{/if}{#if enquiry}<Button href={planHref({destination:d.slug,from:'destination_page'})} data-cta="plan_my_trip" data-cta-location="destination_page" variant="safari" class="mt-6 w-full whitespace-normal">Add to my trip <ArrowRight size={16}/></Button>{/if}<a class="all-places" href="/destinations">All destinations</a></div></aside>
  </div>
  {#if data.activities.length}<section id="experiences" class="destination-section mist"><div class="page-container"><div class="destination-section-head"><div><h2 class="home-heading">Things to do in {d.name}</h2></div></div><div class="destination-grid">{#each data.activities as activity}<article class="destination-activity">{#if safeUrl(activity.hero_image_url||activity.image_url,'')}<div class="activity-photo"><DestinationImage urls={[activity.hero_image_url,activity.image_url]} alt={activity.name}/></div>{/if}<div><h3>{activity.name}</h3><p>{textContent(activity.description)}</p>{#if enquiry}<Button href={planHref({destination:d.slug,activity:activity.slug,from:'destination_page'})} data-cta="plan_my_trip" data-cta-location="destination_page" variant="outline">Add to my trip <ArrowUpRight size={15}/></Button>{/if}</div></article>{/each}</div></div></section>{/if}
  {#if data.tours.length}<section id="destination-tours" class="destination-section page-container"><div class="destination-section-head"><div><h2 class="home-heading">Safaris that visit {d.name}</h2></div>{#if safariCount}<Button href={placeSafarisLink(d,data.safariCount??0)} variant="outline">{safariCount===1?`1 safari in ${short}`:`All ${safariCount} safaris in ${short}`} <ArrowUpRight size={16}/></Button>{/if}</div><CardSlider items={data.tours} label="Safaris to this destination" key={(tour) => tour.id} class="destination-grid">{#snippet card(tour)}<TourCard {tour}/>{/snippet}</CardSlider></section>{/if}
  {#if data.stays.length||data.moreStays.length}<section id="destination-stays" class="destination-section mist"><div class="page-container"><div class="destination-section-head"><div><h2 class="home-heading">Where to stay</h2></div>{#if data.stays.length}<Button href={`/stays?destination_id=${encodeURIComponent(d.id)}#stay-results`} variant="outline">All {data.stayTotal} stays <ArrowUpRight size={16}/></Button>{/if}</div>{#if data.stays.length}<div class="destination-grid">{#each data.stays as stay}<StayCard {stay} destination={d} compact/>{/each}</div>{/if}{#if data.moreStays.length}<div class="stay-names-block"><h3 id="all-stays-title">All stays in {d.name}</h3><StayNameList links={data.moreStays} labelledby="all-stays-title"/></div>{/if}</div></section>{/if}
  {#if safety.length}<div class="page-container destination-section detail-questions"><section id="travel-essentials"><h2 class="home-heading mb-6">Travel essentials</h2><Accordion.Root type="multiple">{#each safety as item,i}<Accordion.Item value={String(i)}><Accordion.Trigger class="text-left">{item.title}</Accordion.Trigger><Accordion.Content><RichText value={item.body}/></Accordion.Content></Accordion.Item>{/each}</Accordion.Root></section></div>{/if}
  {#if faqs.length}<section id="destination-faqs" class="page-container destination-section"><FaqList {faqs} intro={`Quick answers about visiting ${data.destination.name}.`} /></section>{/if}
  {#if hasExplore}<CollectionSection id="where-to-next" title="Where to next" mist><div class="explore-groups">{#if exploreSafaris.length}<div><h3>Safaris in {short}</h3><CollectionLinks links={exploreSafaris} label={`Safaris in ${d.name}`}/></div>{/if}{#if data.explore.places.length}<div><h3>More destinations</h3><CollectionLinks links={data.explore.places} label="More destinations"/></div>{/if}{#if data.explore.articles.length}<div><h3>From the travel journal</h3><DestinationJournal articles={data.explore.articles} label={`Travel journal articles about ${d.name}`}/></div>{/if}</div></CollectionSection>{/if}
  {#if data.relatedUnavailable}<p class="page-container pb-8 text-sm text-muted-foreground">Some trip options are temporarily unavailable. Our team can help you explore what fits your journey.</p>{/if}
  {#if enquiry}<section class="page-container py-12"><div class="destination-cta"><div><h2>Plan a trip to {d.name}</h2><p>We’ll help you choose the route, the pace and where to stay.</p></div><Button href={planHref({destination:d.slug,from:'destination_page'})} data-cta="plan_my_trip" data-cta-location="destination_page" variant="safari">Plan my trip <ArrowRight size={17}/></Button></div></section><Enquiry section={enquiry} {form} interest={interest||`A journey to ${d.name}`}/>{/if}
</main>
<SiteFooter visible={chrome.visible} destinations={chrome.destinations} onInterest={chooseInterest} {onPage}/>
<style>
.destination-editorial{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:70px;align-items:start}.destination-story{display:grid;gap:44px;min-width:0}.destination-aside{position:sticky;top:calc(var(--site-header-height) + 100px)}.destination-planner{padding:26px;background:white;border-radius:14px;box-shadow:0 0 0 1px rgb(43 39 34/.08),0 24px 50px -40px rgb(39 36 31/.5)}.destination-planner>:global(svg){color:#9d853b;margin-bottom:20px}.destination-planner h2{font-size:var(--text-xl);font-weight:600;line-height:1.3;margin:16px 0}.location-line{display:flex;align-items:start;gap:8px;font-size:var(--text-xs);line-height:1.8;color:#867d6a}.location-line :global(svg){flex-shrink:0;margin-top:3px}.destination-scores{margin-top:25px;padding-top:20px;border-top:1px solid #dbe1df}.destination-scores>p{font-size:var(--text-xs);color:#867d6a;margin-bottom:17px}.destination-scores>div{display:grid;grid-template-columns:1fr auto;gap:7px;font-size:var(--text-xs);margin-bottom:14px}.destination-scores meter{grid-column:1/-1;width:100%;height:7px}.map-link{display:flex;gap:8px;align-items:center;font-size:var(--text-sm);font-weight:700;margin-top:24px;color:var(--navy)}.all-places{display:block;text-align:center;font-size:var(--text-xs);margin-top:20px;color:#867d6a}.destination-activity{display:flex;flex-direction:column;border-radius:14px;overflow:hidden;background:white;box-shadow:0 0 0 1px rgb(43 39 34/.08),0 18px 40px -34px rgb(39 36 31/.45)}.destination-activity>div:last-child{display:flex;flex:1;flex-direction:column;align-items:flex-start}.destination-activity>div:last-child>:global(a){margin-top:auto}.activity-photo{height:210px}.destination-activity>div{padding:24px}.destination-activity h3{font-size:var(--text-xl);font-weight:600;line-height:1.4}.destination-activity p{font-size:var(--text-sm);line-height:1.8;color:#837a67;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;line-clamp:4;overflow:hidden;margin:14px 0 22px}.detail-questions{display:grid;gap:50px;grid-template-columns:repeat(auto-fit,minmax(min(100%,350px),1fr))}.explore-groups{display:grid;gap:40px}.explore-groups>div{min-width:0}.explore-groups h3{margin:0 0 12px;color:var(--navy);font-size:var(--text-lg);font-weight:600;line-height:1.3}.stay-names-block{margin-top:8px}.destination-grid+.stay-names-block{margin-top:48px}.stay-names-block h3{margin:0 0 12px;color:var(--navy);font-size:var(--text-lg);font-weight:600;line-height:1.3}@media(max-width:1023px){.destination-editorial{gap:35px;grid-template-columns:minmax(0,1fr) 260px}}@media(max-width:767px){.destination-editorial{grid-template-columns:minmax(0,1fr)}.destination-aside{position:static}.destination-planner{padding:24px}}
</style>
