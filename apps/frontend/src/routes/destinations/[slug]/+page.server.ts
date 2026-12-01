import { error } from '@sveltejs/kit';
import { apiGet, ApiError } from '$lib/server/api';
import { loadSiteChrome } from '$lib/server/site-chrome';
import { enquire } from '$lib/server/enquiry';
import { loadCatalogue } from '$lib/server/catalogue';
import { loadJournalCards } from '$lib/server/journal';
import { loadStayIndex } from '$lib/server/stay-index';
import { staysAtPlace } from '$lib/stay-links';
import { articlesMentioning } from '$lib/journal';
import { placeList } from '$lib/safari-collections';
import { indexableStyleLinks, morePlaceLinks, placeCountry, placeNames, placeSafarisTile } from '$lib/place-links';
import type { DestinationDetail } from '$lib/destination-content';
import type { Activity, Paginated, Stay, Tour } from '$lib/types/api';
import type { Actions, PageServerLoad } from './$types';
export const load:PageServerLoad=async({fetch,params,url,setHeaders})=>{
  setHeaders({'cache-control':'no-store'});
  const [destination,chrome]=await Promise.all([
    apiGet<DestinationDetail>(`destinations/${encodeURIComponent(params.slug)}`,fetch).catch((e:unknown)=>e instanceof ApiError?e:new ApiError(503)),
    loadSiteChrome(fetch)
  ]);
  if(destination instanceof ApiError) error(destination.status===404?404:503,destination.status===404?'This destination is no longer available.':'We couldn’t load this destination. Please try again shortly.');
  if(destination.status && destination.status!=='published') error(404,'This destination is no longer available.');
  const id=encodeURIComponent(destination.id);
  const [tours,stays,activities,faqs,catalogueRead,journalRead,stayIndexRead]=await Promise.allSettled([
    apiGet<Paginated<Tour>>(`tours?status=published&destination_id=${id}&limit=6`,fetch),
    apiGet<Paginated<Stay>>(`lodges?status=published&destination_id=${id}&limit=6`,fetch),
    apiGet<Paginated<Activity>>(`activities?status=published&destination_id=${id}&limit=24`,fetch),
    apiGet<Paginated<{id:string;question:string;answer:string}>>(`faqs?placement=destination&target_id=${id}&limit=100`,fetch),
    // The five-minute catalogue the header already read: which collection pages exist.
    loadCatalogue(fetch),
    loadJournalCards(fetch),
    // Every published stay (five-minute cache): the guide links each stay here by name.
    loadStayIndex(fetch)
  ]);
  // How many safaris the place's own safaris page lists (null while the API is
  // down): the "All N safaris" button leads there, so its number is the page's.
  const catalogue=catalogueRead.status==='fulfilled'?catalogueRead.value:null;
  const safariCount=catalogue?(catalogue.counts.places[destination.id]??0):null;
  const journal=journalRead.status==='fulfilled'?journalRead.value:null;
  // Only published places have guides; the menus' built-in fallback list is not linked.
  const published=chrome.destinationsAreReference?[]:chrome.destinations;
  const stayCards=stays.status==='fulfilled'?stays.value.items:[];
  // Every other published stay whose place this is, A to Z, as linked names under the cards.
  const moreStays=staysAtPlace(stayIndexRead.status==='fulfilled'?stayIndexRead.value:null,destination.id,stayCards.map(s=>s.id));
  return {destination,chrome,siteOrigin:url.origin,
    tours:tours.status==='fulfilled'?tours.value.items:[],tourTotal:tours.status==='fulfilled'?tours.value.pagination.total:0,
    safariCount,
    stays:stayCards,moreStays,stayTotal:stays.status==='fulfilled'?stays.value.pagination.total:0,
    activities:activities.status==='fulfilled'?activities.value.items:[],faqs:faqs.status==='fulfilled'?faqs.value.items:[],
    relatedUnavailable:[tours,stays,activities,faqs].some(r=>r.status==='rejected'),
    // The breadcrumb's country step, when that country has a page.
    country:placeCountry(destination.country),
    // "Where to next": every safari here, the styles worth a page among them
    // (counted here), other published places (same region, then country, the
    // most visited first) and journal articles that name the place. Links that
    // depend on the catalogue drop out while it can't be read.
    explore:{
      safaris:placeSafarisTile(destination,safariCount),
      styles:catalogue?indexableStyleLinks(placeList(catalogue.facts,destination.id),chrome.categories,catalogue.counts.styles):[],
      places:morePlaceLinks(destination,published,catalogue?.counts.places??null),
      // A short form that is another place's own name (Arusha on the Arusha
      // National Park guide) is that place, not this one.
      articles:journal?articlesMentioning(journal,placeNames(destination.name),3,published.filter(p=>p.id!==destination.id).map(p=>p.name)):[]
    }};
};
export const actions:Actions={enquire};
