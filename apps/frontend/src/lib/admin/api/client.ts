import type { ActivityCosts, ParkFeeRate, ParkFeesDetail, ParkSummary } from '$lib/park-fees';
import type { LodgeRateSummary, LodgeRatesBody, LodgeRatesDetail } from '$lib/lodge-rates';
import type { RateSettings, RatesOverview, ServiceRateBody } from '$lib/rates';
import type { Catalog } from '$lib/quote-builder';
import { browser } from '$app/environment';
import { API_URL } from '$lib/admin/config/env';
import type { EntityTranslations, Language, TranslationRecord } from '$lib/admin/types';
import type { LegalDefaults } from '$lib/admin/legal';
import type {
  AccountBody,
  ComposeBody,
  ConnectionTest,
  EntityType,
  LinkedThread,
  LinkView,
  MailAccountSettings,
  SignatureCard,
  MailAction,
  MailAssignee,
  MailContact,
  MailMembers,
  MailOverview,
  MailSetup,
  MailTemplate,
  MailUpload,
  OutboxItem,
  ThreadDetail,
  ThreadNote,
  ThreadStatus,
  ThreadSummary
} from '$lib/admin/mail';
import type { Country } from '$lib/types/api';
import type { Activity, AdvisorDonePayload, AdvisorMeta, AdvisorPageContext, AdvisorRecommendation, AiChatResponse, ApiResponse, BlogPost, Comparison, CurrencyApiState, Destination, FAQ, Lodge, MigrationEntry, PageSeo, Paginated, Review, ReviewSummary, SafariPackage, SafetyTopic, Specialist, Testimonial, Tour, TourListOption, TourCategory, TourContentBody, TravelStyle, TripPoint } from '$lib/admin/types';

type QueryValue = string | number | boolean | undefined | null;
type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | Record<string, unknown>;
};

export type SessionUser = { sub: string; email: string; name: string; role: string; role_name?: string; permissions?: string[] };
export type RoleRecord = {
  key: string;
  role: string;
  name: string;
  description: string | null;
  is_system: boolean;
  sort_order: number;
  permissions: string[];
  user_count: number;
};
export type PermissionModule = { key: string; label: string; group: string; read: string[]; write: string[] };
export type Invite = {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  role_name: string;
  note: string | null;
  state: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  invited_by_name: string | null;
};
export type InviteView = { email: string; full_name: string | null; role_name: string; expires_at: string; site_name: string };

export type ApiFieldError = { path?: Array<string | number>; message?: string; code?: string };
export class ApiRequestError extends Error {
  status: number;
  errors: ApiFieldError[];
  constructor(message: string, status: number, errors: unknown[] = []) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.errors = errors.filter((item): item is ApiFieldError => Boolean(item && typeof item === 'object'));
  }
}

const authToken = () => {
  if (!browser) return null;
  return localStorage.getItem('admin_token');
};

const queryString = (params: Record<string, QueryValue> = {}) => {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }

  const value = search.toString();
  return value ? `?${value}` : '';
};

// Client-only, short-lived cache for ANONYMOUS GETs so repeat / back-forward
// navigation renders instantly from memory instead of re-fetching the DB. It
// never caches authenticated (admin) requests, and any write clears it, so a
// visitor never sees stale content beyond the TTL and admin stays always-fresh.
type CacheEntry = { at: number; result: unknown };
const getCache = new Map<string, CacheEntry>();
const GET_TTL = 5 * 60 * 1000; // 5 minutes

export const apiRequest = async <T>(path: string, options: RequestOptions = {}) => {
  const token = authToken();
  const method = (options.method ?? 'GET').toUpperCase();
  const cacheable = browser && !token && method === 'GET' && path !== '/currencies';

  if (cacheable) {
    const hit = getCache.get(path);
    if (hit && Date.now() - hit.at < GET_TTL) return hit.result as ApiResponse<T>;
  }

  const headers = new Headers(options.headers);
  const isFormData = options.body instanceof FormData;

  if (!isFormData) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const requestBody: BodyInit | undefined = isFormData
    ? (options.body as BodyInit)
    : options.body
      ? JSON.stringify(options.body)
      : undefined;

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    body: requestBody,
    credentials: 'include' // carry the AI advisor session cookie (§6)
  });

  const result = (await response.json().catch(() => ({
    success: false,
    message: 'Unexpected API response.',
    data: null
  }))) as ApiResponse<T>;

  if (!response.ok || !result.success) {
    throw new ApiRequestError(result.message || 'API request failed.', response.status, result.errors ?? []);
  }

  if (cacheable) getCache.set(path, { at: Date.now(), result });
  // A write may have changed listings — drop the anonymous cache so the next read is fresh.
  if (browser && method !== 'GET') getCache.clear();

  return result;
};

// ── Key2africa Travel Advisor — SSE streaming (§3.5) ───────────────────────
export type AdvisorStreamBody = {
  conversationId?: string;
  message: string;
  lead?: Record<string, unknown>;
  page_context?: AdvisorPageContext;
  shortlist?: string[];
  turnstile_token?: string;
  idempotency_key?: string;
};

export type AdvisorStreamHandlers = {
  onMeta?: (meta: AdvisorMeta) => void;
  onRecommendations?: (recs: AdvisorRecommendation[]) => void;
  onDelta?: (text: string) => void;
  onDone?: (payload: AdvisorDonePayload) => void;
  onError?: (message: string) => void;
};

/**
 * Stream a chat reply over SSE. Falls back to a friendly error via onError if
 * the endpoint is unavailable (budget/rate/AI failure) — never throws to the UI.
 */
export const streamAdvisorChat = async (body: AdvisorStreamBody, handlers: AdvisorStreamHandlers): Promise<void> => {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      credentials: 'include',
      body: JSON.stringify(body)
    });
  } catch {
    handlers.onError?.('I could not reach the planning engine. Please try again, or continue on WhatsApp.');
    return;
  }

  if (!response.ok || !response.body) {
    let message = 'The assistant is unavailable right now.';
    try {
      const data = (await response.json()) as { message?: string };
      if (data?.message) message = data.message;
    } catch {
      // keep default
    }
    handlers.onError?.(message);
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (rawEvent: string) => {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of rawEvent.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    let payload: unknown;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }
    if (event === 'meta') handlers.onMeta?.(payload as AdvisorMeta);
    else if (event === 'recommendations') handlers.onRecommendations?.(payload as AdvisorRecommendation[]);
    else if (event === 'delta') handlers.onDelta?.((payload as { text: string }).text ?? '');
    else if (event === 'done') handlers.onDone?.(payload as AdvisorDonePayload);
  };

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    for (const block of blocks) if (block.trim()) dispatch(block);
  }
  if (buffer.trim()) dispatch(buffer);
};

export const api = {
  health: () => apiRequest('/health'),
  currencies: {
    get: () => apiRequest<CurrencyApiState>('/currencies')
  },
  auth: {
    login: (body: { email: string; password: string }) =>
      apiRequest<{ token: string; user: { name: string; email: string; role: string }; expiresIn: string }>('/auth/login', {
        method: 'POST',
        body
      }),
    logout: () => apiRequest('/auth/logout', { method: 'POST' }),
    me: () => apiRequest<SessionUser>('/auth/me'),
    invite: (token: string) => apiRequest<InviteView>(`/auth/invites/${encodeURIComponent(token)}`),
    acceptInvite: (token: string, body: { full_name: string; password: string; phone?: string | null }) =>
      apiRequest<{ token: string; user: { name: string; email: string; role: string }; expiresIn: string }>(`/auth/invites/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        body
      })
  },
  users: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/users${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/users/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/users', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/users/${id}`, { method: 'PUT', body }),
    updateStatus: (id: string, body: Record<string, unknown>) => apiRequest(`/users/${id}/status`, { method: 'PUT', body }),
    updatePassword: (id: string, body: Record<string, unknown>) => apiRequest(`/users/${id}/password`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/users/${id}`, { method: 'DELETE' }),
    invites: () => apiRequest<Invite[]>('/users/invites'),
    invite: (body: { email: string; full_name?: string | null; role: string; note?: string | null; send_email: boolean; origin: string }) =>
      apiRequest<{ invite: Invite; link: string; emailed: boolean }>('/users/invites', { method: 'POST', body }),
    renewInvite: (id: string, body: { send_email: boolean; origin: string }) =>
      apiRequest<{ invite: Invite; link: string; emailed: boolean }>(`/users/invites/${id}/renew`, { method: 'POST', body }),
    revokeInvite: (id: string) => apiRequest(`/users/invites/${id}`, { method: 'DELETE' })
  },
  roles: {
    list: () => apiRequest<RoleRecord[]>('/roles'),
    permissions: () => apiRequest<string[]>('/roles/permissions'),
    modules: () => apiRequest<PermissionModule[]>('/roles/modules'),
    create: (body: { name: string; description?: string | null; permissions: string[] }) =>
      apiRequest<RoleRecord>('/roles', { method: 'POST', body }),
    update: (role: string, body: { name?: string; description?: string | null; permissions?: string[] }) =>
      apiRequest<RoleRecord>(`/roles/${role}`, { method: 'PUT', body }),
    remove: (role: string) => apiRequest(`/roles/${role}`, { method: 'DELETE' }),
    updatePermissions: (role: string, permissions: string[]) =>
      apiRequest(`/roles/${role}/permissions`, { method: 'PUT', body: { permissions } })
  },
  tours: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Tour>>(`/tours${queryString(params)}`),
    get: (slug: string, params?: Record<string, QueryValue>) => apiRequest<Tour>(`/tours/${slug}${queryString(params)}`),
    create: (body: Record<string, unknown>) => apiRequest<Tour>('/tours', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Tour>(`/tours/${id}`, { method: 'PUT', body }),
    /**
     * Days, inclusions, exclusions, gallery and activities in one request; each
     * key sent replaces that collection. Returns the full staff record, so the
     * editor picks up the ids of anything new.
     */
    saveContent: (id: string, body: TourContentBody) =>
      apiRequest<Tour>(`/tours/${id}/content`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/tours/${id}`, { method: 'DELETE' }),
    bulkRemove: (ids: string[]) =>
      apiRequest<{ deleted: number; ids: string[] }>('/tours/bulk-delete', { method: 'POST', body: { ids } }),
    importCsv: (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiRequest<{
        summary: { total: number; created: number; updated: number; failed: number };
        results: Array<{
          line: number;
          status: 'ok' | 'error';
          action?: 'created' | 'updated';
          title?: string;
          slug?: string;
          days?: number;
          inclusions?: number;
          exclusions?: number;
          price_options?: number;
          warnings?: string[];
          error?: string;
        }>;
      }>('/itinerary-import', { method: 'POST', body: formData });
    }
  },
  departures: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>[]>(`/departures${queryString(params)}`)
  },
  itineraries: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/itineraries${queryString(params)}`),
    byTour: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/tours/${tourId}/itineraries`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/itineraries/${id}`),
    create: (body: Record<string, unknown>) => apiRequest<Record<string, unknown>>('/itineraries', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/itineraries/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/itineraries/${id}`, { method: 'DELETE' })
  },
  availableDates: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/available-dates${queryString(params)}`),
    byTour: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/tours/${tourId}/available-dates`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/available-dates/${id}`),
    create: (body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>('/available-dates', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/available-dates/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/available-dates/${id}`, { method: 'DELETE' })
  },
  pricingOptions: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/pricing-options${queryString(params)}`),
    byTour: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/tours/${tourId}/pricing-options`),
    seasons: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/pricing-options/seasons/${tourId}`),
    saveSeasons: (tourId: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>[]>(`/pricing-options/seasons/${tourId}`, { method: 'PUT', body }),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/pricing-options/${id}`),
    create: (body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>('/pricing-options', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/pricing-options/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/pricing-options/${id}`, { method: 'DELETE' })
  },
  tourListOptions: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<TourListOption>>(`/tour-list-options${queryString(params)}`),
    create: (body: Record<string,unknown>) => apiRequest<TourListOption>('/tour-list-options',{method:'POST',body}),
    update: (id:string,body:Record<string,unknown>) => apiRequest<TourListOption>(`/tour-list-options/${id}`,{method:'PUT',body}),
    remove: (id:string) => apiRequest(`/tour-list-options/${id}`,{method:'DELETE'}),
    bulk: (kind:'inclusion'|'exclusion',titles:string[]) => apiRequest<TourListOption[]>('/tour-list-options/bulk',{method:'POST',body:{kind,titles}})
  },
  tourInclusions: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/tour-inclusions${queryString(params)}`),
    byTour: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/tours/${tourId}/inclusions`),
    create: (body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>('/tour-inclusions', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/tour-inclusions/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/tour-inclusions/${id}`, { method: 'DELETE' })
  },
  tourExclusions: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/tour-exclusions${queryString(params)}`),
    byTour: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/tours/${tourId}/exclusions`),
    create: (body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>('/tour-exclusions', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/tour-exclusions/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/tour-exclusions/${id}`, { method: 'DELETE' })
  },
  tourImages: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/tour-images${queryString(params)}`),
    byTour: (tourId: string) => apiRequest<Record<string, unknown>[]>(`/tours/${tourId}/images`),
    create: (body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>('/tour-images', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/tour-images/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/tour-images/${id}`, { method: 'DELETE' })
  },
  destinations: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Destination>>(`/destinations${queryString(params)}`),
    get: (slug: string, params?: Record<string, QueryValue>) => apiRequest<Destination>(`/destinations/${slug}${queryString(params)}`),
    create: (body: Record<string, unknown>) => apiRequest<Destination>('/destinations', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Destination>(`/destinations/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/destinations/${id}`, { method: 'DELETE' })
  },
  lodges: {
    accommodationMeta: () => apiRequest<{ experiences: Record<string, unknown>[]; suppliers: Record<string, unknown>[] }>('/lodges/meta/accommodation'),
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Lodge>>(`/lodges${queryString(params)}`),
    get: (slug: string) => apiRequest<Lodge>(`/lodges/${slug}`),
    gallery: (id: string) => apiRequest<{ images: Record<string, unknown>[] }>(`/lodges/${id}/gallery`),
    bulkRemove: (ids: string[]) =>
      apiRequest<{ deleted: number; ids: string[] }>('/lodges/bulk-delete', { method: 'POST', body: { ids } }),
    bulkStatus: (ids: string[], status: string) =>
      apiRequest<{ updated: number; ids: string[] }>('/lodges/bulk-status', { method: 'POST', body: { ids, status } }),
    create: (body: Record<string, unknown>) => apiRequest<Lodge>('/lodges', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Lodge>(`/lodges/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/lodges/${id}`, { method: 'DELETE' }),
    // Gallery and amenities are saved as whole sets, so one call each covers
    // upload, reorder, cover, edit and delete without a half-saved state.
    media: (id: string) =>
      apiRequest<{ images: Record<string, unknown>[]; amenity_ids: string[]; amenities: Record<string, unknown>[] }>(
        `/lodges/${id}/media`
      ),
    details: (id: string) => apiRequest<Record<string, unknown>>(`/lodges/${id}/details`),
    saveDetails: (id: string, details: Record<string, unknown>) =>
      apiRequest<{ id: string }>(`/lodges/${id}/details`, { method: 'PUT', body: details }),
    saveImages: (id: string, images: Record<string, unknown>[]) =>
      apiRequest<{ count: number }>(`/lodges/${id}/images`, { method: 'PUT', body: { images } }),
    saveAmenities: (id: string, amenityIds: string[]) =>
      apiRequest<{ count: number }>(`/lodges/${id}/amenities`, { method: 'PUT', body: { amenity_ids: amenityIds } })
  },
  activities: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Activity>>(`/activities${queryString(params)}`),
    get: (slug: string) => apiRequest<Activity>(`/activities/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<Activity>('/activities', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Activity>(`/activities/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/activities/${id}`, { method: 'DELETE' })
  },
  tripPoints: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<TripPoint>>(`/trip-points${queryString(params)}`),
    get: (slug: string) => apiRequest<TripPoint>(`/trip-points/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<TripPoint>('/trip-points', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<TripPoint>(`/trip-points/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/trip-points/${id}`, { method: 'DELETE' })
  },
  countries: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Country>>(`/countries${queryString(params)}`),
    get: (slug: string) => apiRequest<Country>(`/countries/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<Country>('/countries', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Country>(`/countries/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/countries/${id}`, { method: 'DELETE' })
  },
  safetyTopics: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<SafetyTopic>>(`/safety-topics${queryString(params)}`),
    get: (slug: string) => apiRequest<SafetyTopic>(`/safety-topics/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<SafetyTopic>('/safety-topics', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<SafetyTopic>(`/safety-topics/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/safety-topics/${id}`, { method: 'DELETE' })
  },
  travelStyles: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<TravelStyle>>(`/travel-styles${queryString(params)}`),
    get: (slug: string) => apiRequest<TravelStyle>(`/travel-styles/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<TravelStyle>('/travel-styles', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<TravelStyle>(`/travel-styles/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/travel-styles/${id}`, { method: 'DELETE' })
  },
  safariPackages: {
    list: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<SafariPackage>>(`/safari-packages${queryString(params)}`),
    /**
     * The FULL record, with the linked tour and its days. The edit form must
     * load through this and never from `list` — the list projection omits
     * `sections`, and a form seeded from it would save the page back empty.
     */
    get: (slug: string) => apiRequest<SafariPackage>(`/safari-packages/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<SafariPackage>('/safari-packages', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) =>
      apiRequest<SafariPackage>(`/safari-packages/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/safari-packages/${id}`, { method: 'DELETE' })
  },
  comparisons: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Comparison>>(`/comparisons${queryString(params)}`),
    get: (slug: string) => apiRequest<Comparison>(`/comparisons/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<Comparison>('/comparisons', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Comparison>(`/comparisons/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/comparisons/${id}`, { method: 'DELETE' })
  },
  quotations: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>[]>(`/quotations${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/quotations/${id}`),
    create: (body: Record<string, unknown>) => apiRequest<Record<string, unknown>>('/quotations', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<Record<string, unknown>>(`/quotations/${id}`, { method: 'PUT', body }),
    send: (id: string, body: Record<string, unknown> = {}) => apiRequest<Record<string, unknown>>(`/quotations/${id}/send`, { method: 'POST', body }),
    /** Produce the next version. Archives the current one first. */
    revise: (id: string, body: Record<string, unknown> = {}) =>
      apiRequest<Record<string, unknown>>(`/quotations/${id}/revise`, { method: 'POST', body }),
    // A reason is required by the API, not optional here: forcing a status puts
    // words in the traveller's mouth, and the record has to say who did it.
    setStatus: (id: string, status: string, reason: string) =>
      apiRequest<Record<string, unknown>>(`/quotations/${id}/status`, { method: 'PATCH', body: { status, reason } }),
    thread: (id: string) =>
      apiRequest<{ revision: number; comments: Record<string, unknown>[]; revisions: Record<string, unknown>[] }>(
        `/quotations/${id}/thread`
      ),
    comment: (id: string, body: string) =>
      apiRequest<Record<string, unknown>>(`/quotations/${id}/comments`, { method: 'POST', body: { body } }),
    resolveComment: (id: string, commentId: string) =>
      apiRequest<Record<string, unknown>>(`/quotations/${id}/comments/${commentId}/resolve`, { method: 'PATCH' }),
    remove: (id: string) => apiRequest(`/quotations/${id}`, { method: 'DELETE' })
  },
  whatsapp: {
    status: () => apiRequest<Record<string, unknown>>('/whatsapp/status'),
    /** Approved templates only — the registry decides, so a new one needs no deploy. */
    templates: () => apiRequest<Record<string, unknown>[]>('/whatsapp/templates'),
    conversations: (params?: Record<string, QueryValue>) =>
      apiRequest<Record<string, unknown>[]>(`/whatsapp/conversations${queryString(params)}`),
    conversation: (id: string) => apiRequest<Record<string, unknown>>(`/whatsapp/conversations/${id}`),
    send: (body: Record<string, unknown>) => apiRequest<Record<string, unknown>>('/whatsapp/send', { method: 'POST', body }),
    markRead: (id: string) => apiRequest(`/whatsapp/conversations/${id}/read`, { method: 'POST', body: {} }),
    updateState: (id: string, body: Record<string, unknown>) =>
      apiRequest<Record<string, unknown>>(`/whatsapp/conversations/${id}`, { method: 'PATCH', body }),
    addNote: (id: string, body: string) =>
      apiRequest<Record<string, unknown>>(`/whatsapp/conversations/${id}/notes`, { method: 'POST', body: { body } }),
    agents: () => apiRequest<Array<{ id: string; full_name: string; email: string }>>('/whatsapp/agents'),

    /**
     * Which WhatsApp account this site sends from. The access token is never in
     * any of these responses — the server holds it sealed and only ever sends
     * back what a human needs to recognise the connection.
     */
    connection: () => apiRequest<Record<string, any>>('/whatsapp/connection'),
    connect: (body: { code: string; waba_id: string; phone_number_id: string }) =>
      apiRequest<Record<string, any>>('/whatsapp/connect', { method: 'POST', body }),
    connectManual: (body: { waba_id: string; phone_number_id: string; access_token: string }) =>
      apiRequest<Record<string, any>>('/whatsapp/connect/manual', { method: 'POST', body }),
    disconnect: () => apiRequest<Record<string, any>>('/whatsapp/disconnect', { method: 'POST', body: {} }),
    testConnection: () => apiRequest<Record<string, any>>('/whatsapp/connection/test', { method: 'POST', body: {} })
  },
  translations: {
    languages: (params?: Record<string, QueryValue>) => apiRequest<Language[]>(`/translations/languages${queryString(params)}`),
    updateLanguage: (code: string, body: Record<string, unknown>) =>
      apiRequest<Language>(`/translations/languages/${code}`, { method: 'PATCH', body }),
    forEntity: (entityType: string, entityId: string) =>
      apiRequest<EntityTranslations>(`/translations/${entityType}/${entityId}`),
    save: (entityType: string, entityId: string, code: string, body: Record<string, unknown>) =>
      apiRequest<TranslationRecord>(`/translations/${entityType}/${entityId}/${code}`, { method: 'PUT', body }),
    copyFromDefault: (entityType: string, entityId: string, code: string) =>
      apiRequest<TranslationRecord>(`/translations/${entityType}/${entityId}/${code}/copy-from-default`, { method: 'POST', body: {} }),
    aiTranslate: (entityType: string, entityId: string, code: string, body: Record<string, unknown> = {}) =>
      apiRequest<TranslationRecord | null>(`/translations/${entityType}/${entityId}/${code}/ai`, { method: 'POST', body })
  },
  categories: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<TourCategory>>(`/categories${queryString(params)}`),
    get: (slug: string) => apiRequest<TourCategory>(`/categories/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest('/categories', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/categories/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/categories/${id}`, { method: 'DELETE' })
  },
  bookings: {
    create: (body: Record<string, unknown>) => apiRequest<Record<string, unknown>>('/bookings', { method: 'POST', body }),
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/bookings${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/bookings/${id}`),
    getByCode: (code: string) => apiRequest<Record<string, unknown>>(`/bookings/code/${code}`),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/bookings/${id}`, { method: 'PUT', body }),
    updateStatus: (id: string, body: Record<string, unknown>) =>
      apiRequest(`/bookings/${id}/status`, { method: 'PUT', body }),
    assign: (id: string, body: Record<string, unknown>) => apiRequest(`/bookings/${id}/assign`, { method: 'PUT', body }),
    updateNotes: (id: string, body: Record<string, unknown>) => apiRequest(`/bookings/${id}/notes`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/bookings/${id}`, { method: 'DELETE' }),

    /** What is owed, what has been asked for, and asking for more. */
    payment: {
      position: (bookingId: string) =>
        apiRequest<{
          currency: string;
          total: number | null;
          paid: number;
          outstanding: number | null;
          suggested_deposit: number | null;
          terms: string | null;
          requests: Record<string, unknown>[];
        }>(`/bookings/${bookingId}/payment-position`),
      request: (bookingId: string, body: Record<string, unknown>) =>
        apiRequest<Record<string, unknown>>(`/bookings/${bookingId}/payment-requests`, { method: 'POST', body }),
      cancelRequest: (bookingId: string, requestId: string) =>
        apiRequest<Record<string, unknown>>(`/bookings/${bookingId}/payment-requests/${requestId}/cancel`, {
          method: 'PATCH'
        })
    },

    /** Changes agreed after the quotation was accepted and frozen. */
    amendments: {
      list: (bookingId: string) =>
        apiRequest<{
          amendments: Record<string, unknown>[];
          currency: string;
          original_amount: number | null;
          applied_delta: number;
          revised_amount: number | null;
          open_count: number;
        }>(`/bookings/${bookingId}/amendments`),
      create: (bookingId: string, body: Record<string, unknown>) =>
        apiRequest<Record<string, unknown>>(`/bookings/${bookingId}/amendments`, { method: 'POST', body }),
      update: (bookingId: string, amendmentId: string, body: Record<string, unknown>) =>
        apiRequest<Record<string, unknown>>(`/bookings/${bookingId}/amendments/${amendmentId}`, { method: 'PATCH', body }),
      remove: (bookingId: string, amendmentId: string) =>
        apiRequest(`/bookings/${bookingId}/amendments/${amendmentId}`, { method: 'DELETE' })
    }
  },
  trip: {
    // Public magic-link portal (cookie session; apiRequest already sends credentials).
    session: (token: string) => apiRequest<Record<string, unknown>>('/trip/session', { method: 'POST', body: { token } }),
    me: () => apiRequest<Record<string, unknown>>('/trip/me'),
    message: (message: string) => apiRequest('/trip/message', { method: 'POST', body: { message } }),
    logout: () => apiRequest('/trip/logout', { method: 'POST' }),
    requestAccess: (email: string) => apiRequest('/trip/request-access', { method: 'POST', body: { email } }),
    // Admin: generate a secure link to share. send_email=true also emails it to the traveller.
    adminCreateLink: (booking_id: string, send_email = false) =>
      apiRequest<{ url: string; expiresAt: string; emailed?: boolean }>('/trip/admin/links', { method: 'POST', body: { booking_id, send_email } })
  },
  analytics: {
    overview: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/overview${queryString(params)}`),
    leads: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/leads${queryString(params)}`),
    funnel: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/funnel${queryString(params)}`),
    timeseries: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/timeseries${queryString(params)}`),
    traffic: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/traffic${queryString(params)}`),
    clarity: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/clarity${queryString(params)}`),
    intelligence: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/website-intelligence${queryString(params)}`),
    uxInsights: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/ux-insights${queryString(params)}`),
    sessions: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>>(`/analytics/sessions${queryString(params)}`),
    integrations: () => apiRequest<Record<string, unknown>>('/analytics/integrations')
  },
  imports: {
    entities: () =>
      apiRequest<{
        entities: Array<{ key: string; label: string; description: string; keys: string[]; headers: string[]; example: string[] }>;
      }>('/import/entities'),
    run: (entity: string, file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiRequest<{
        summary: { total: number; created: number; updated: number; failed: number };
        results: Array<{ line: number; status: 'ok' | 'error'; action?: 'created' | 'updated'; title?: string; slug?: string; warnings?: string[]; error?: string }>;
      }>(`/import/${entity}`, { method: 'POST', body: formData });
    },
    resetInfo: () => apiRequest<{ tables: string[] }>('/import/reset'),
    reset: (confirm: string) =>
      apiRequest<{ total: number; results: Array<{ table: string; deleted: number; error?: string }> }>('/import/reset', {
        method: 'POST',
        body: { confirm }
      })
  },
  payments: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/payments${queryString(params)}`),
    create: (body: Record<string, unknown>) => apiRequest('/payments', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/payments/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/payments/${id}`, { method: 'DELETE' })
  },
  blog: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<BlogPost>>(`/blog${queryString(params)}`),
    get: (slug: string) => apiRequest<BlogPost>(`/blog/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest<BlogPost>('/blog', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest<BlogPost>(`/blog/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/blog/${id}`, { method: 'DELETE' })
  },
  blogCategories: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/blog-categories${queryString(params)}`),
    get: (slug: string) => apiRequest<Record<string, unknown>>(`/blog-categories/${slug}`),
    create: (body: Record<string, unknown>) => apiRequest('/blog-categories', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/blog-categories/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/blog-categories/${id}`, { method: 'DELETE' })
  },
  gallery: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/gallery${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/gallery/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/gallery', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/gallery/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/gallery/${id}`, { method: 'DELETE' })
  },
  media: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/media${queryString(params)}`),
    create: (body: Record<string, unknown>) => apiRequest('/media', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/media/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/media/${id}`, { method: 'DELETE' })
  },
  // Homepage "When should you go?" — the month strip and season cards.
  seasons: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/seasons${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/seasons/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/seasons', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/seasons/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/seasons/${id}`, { method: 'DELETE' })
  },
  testimonials: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Testimonial>>(`/testimonials${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/testimonials/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/testimonials', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/testimonials/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/testimonials/${id}`, { method: 'DELETE' })
  },
  specialists: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Specialist>>(`/specialists${queryString(params)}`),
    get: (id: string) => apiRequest<Specialist>(`/specialists/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/specialists', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/specialists/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/specialists/${id}`, { method: 'DELETE' })
  },
  faqs: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<FAQ>>(`/faqs${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/faqs/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/faqs', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/faqs/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/faqs/${id}`, { method: 'DELETE' })
  },
  reviews: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Review>>(`/reviews${queryString(params)}`),
    summary: (params?: Record<string, QueryValue>) => apiRequest<ReviewSummary>(`/reviews/summary${queryString(params)}`),
    get: (id: string) => apiRequest<Review>(`/reviews/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/reviews', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/reviews/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/reviews/${id}`, { method: 'DELETE' })
  },
  migrationCalendar: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<MigrationEntry>>(`/migration-calendar${queryString(params)}`),
    get: (id: string) => apiRequest<MigrationEntry>(`/migration-calendar/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/migration-calendar', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/migration-calendar/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/migration-calendar/${id}`, { method: 'DELETE' })
  },
  redirects: {
    // Public resolver used by hooks.server.ts to turn a 404 into a 301/302.
    resolve: (path: string) => apiRequest<{ match: boolean; to_path?: string; status_code?: number }>(`/redirects/resolve${queryString({ path })}`),
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/redirects${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/redirects/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/redirects', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/redirects/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/redirects/${id}`, { method: 'DELETE' })
  },
  errors: {
    // Public ingest — a broken URL / 404 reported from the browser (aggregated server-side).
    report: (body: { url: string; error_type?: string; referrer?: string | null; error_message?: string | null }) =>
      apiRequest('/errors', { method: 'POST', body }),
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/errors${queryString(params)}`),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/errors/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/errors/${id}`, { method: 'DELETE' })
  },
  pageSeo: {
    // Public resolver used by the site to fetch a path's SEO override (or match:false).
    resolve: (path: string) => apiRequest<{ match: boolean; seo?: Record<string, unknown> }>(`/page-seo/resolve${queryString({ path })}`),
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<PageSeo>>(`/page-seo${queryString(params)}`),
    get: (id: string) => apiRequest<PageSeo>(`/page-seo/${id}`),
    create: (body: Record<string, unknown>) => apiRequest('/page-seo', { method: 'POST', body }),
    update: (id: string, body: Record<string, unknown>) => apiRequest(`/page-seo/${id}`, { method: 'PUT', body }),
    remove: (id: string) => apiRequest(`/page-seo/${id}`, { method: 'DELETE' })
  },
  homepage: {
    get: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>[]>(`/homepage${queryString(params)}`),
    update: (sections: Record<string, unknown>[]) => apiRequest('/homepage', { method: 'PUT', body: { sections } }),
    createSection: (body: Record<string, unknown>) => apiRequest('/homepage/sections', { method: 'POST', body }),
    updateSection: (id: string, body: Record<string, unknown>) => apiRequest(`/homepage/sections/${id}`, { method: 'PUT', body }),
    removeSection: (id: string) => apiRequest(`/homepage/sections/${id}`, { method: 'DELETE' })
  },
  contact: {
    create: (body: Record<string, unknown>) => apiRequest('/contact', { method: 'POST', body }),
    messages: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/contact/messages${queryString(params)}`),
    message: (id: string) => apiRequest<Record<string, unknown>>(`/contact/messages/${id}`),
    updateMessageStatus: (id: string, body: Record<string, unknown>) => apiRequest(`/contact/messages/${id}/status`, { method: 'PUT', body }),
    assignMessage: (id: string, body: Record<string, unknown>) => apiRequest(`/contact/messages/${id}/assign`, { method: 'PUT', body }),
    updateNotes: (id: string, body: Record<string, unknown>) => apiRequest(`/contact/messages/${id}/notes`, { method: 'PUT', body }),
    removeMessage: (id: string) => apiRequest(`/contact/messages/${id}`, { method: 'DELETE' })
  },
  upload: {
    image: (file: File, folder = 'uploads', metadata: { alt_text?: string; caption?: string } = {}) => {
      const formData = new FormData();
      formData.set('image', file);
      formData.set('folder', folder);
      if (metadata.alt_text !== undefined) formData.set('alt_text', metadata.alt_text);
      if (metadata.caption !== undefined) formData.set('caption', metadata.caption);
      return apiRequest<{ url: string; path: string }>('/upload/image', { method: 'POST', body: formData });
    },
    lottie: (file: File, folder = 'lottie') => {
      const formData = new FormData();
      formData.set('lottie', file);
      formData.set('folder', folder);
      return apiRequest<{ url: string; path: string }>('/upload/lottie', { method: 'POST', body: formData });
    }
  },
  dashboard: {
    stats: () => apiRequest<Record<string, unknown>>('/dashboard/stats')
  },
  settings: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Record<string, unknown>[]>(`/settings${queryString(params)}`),
    get: (key: string) => apiRequest<Record<string, unknown>>(`/settings/${key}`),
    byGroup: (group: string) => apiRequest<Record<string, unknown>[]>(`/settings/group/${group}`),
    create: (body: Record<string, unknown>) => apiRequest('/settings', { method: 'POST', body }),
    update: (key: string, body: Record<string, unknown>) => apiRequest(`/settings/${key}`, { method: 'PUT', body }),
    remove: (key: string) => apiRequest(`/settings/${key}`, { method: 'DELETE' }),
    public: () => apiRequest<Record<string, unknown>>('/public/settings'),
    /** Built-in wording and fixed id of each legal page (Settings → legal sections). */
    legalDefaults: () => apiRequest<LegalDefaults>('/settings/legal-defaults')
  },
  exchangeRates: {
    status: () => apiRequest<CurrencyApiState & Record<string, unknown>>('/internal/exchange-rates'),
    refresh: () => apiRequest<CurrencyApiState & Record<string, unknown>>('/internal/exchange-rates/refresh', { method: 'POST' })
  },
  lodgeRates: {
    list: () => apiRequest<LodgeRateSummary[]>('/lodge-rates'),
    get: (lodgeId: string) => apiRequest<LodgeRatesDetail>(`/lodge-rates/${lodgeId}`),
    save: (lodgeId: string, body: LodgeRatesBody) => apiRequest<LodgeRatesDetail>(`/lodge-rates/${lodgeId}`, { method: 'PUT', body })
  },
  rates: {
    catalog: () => apiRequest<Catalog>('/rates/catalog'),
    /** Without a year, the API picks the one the rates are for. */
    overview: (season: string, year: number | null) =>
      apiRequest<RatesOverview>(`/rates/overview?season=${encodeURIComponent(season)}${year ? `&year=${year}` : ''}`),
    activityCosts: () => apiRequest<ActivityCosts[]>('/rates/activity-costs'),
    saveActivityCosts: (id: string, rates: Array<{ amount: number; currency: string; basis: string; valid_from: string; valid_to: string }>) =>
      apiRequest<ActivityCosts>(`/rates/activity-costs/${id}`, { method: 'PUT', body: { rates } }),
    createService: (body: ServiceRateBody) => apiRequest<unknown>('/rates/services', { method: 'POST', body }),
    updateService: (id: string, body: ServiceRateBody) => apiRequest<unknown>(`/rates/services/${id}`, { method: 'PUT', body }),
    deleteService: (id: string) => apiRequest<unknown>(`/rates/services/${id}`, { method: 'DELETE' }),
    saveSettings: (body: Omit<RateSettings, 'updated_at'>) => apiRequest<RateSettings>('/rates/settings', { method: 'PUT', body })
  },
  parkFees: {
    list: () => apiRequest<ParkSummary[]>('/park-fees'),
    get: (destinationId: string) => apiRequest<ParkFeesDetail>(`/park-fees/${destinationId}`),
    save: (destinationId: string, body: { authority: string | null; source_reference: string | null; rates: ParkFeeRate[] }) =>
      apiRequest<ParkFeesDetail>(`/park-fees/${destinationId}`, { method: 'PUT', body }),
    saveExperiences: (
      destinationId: string,
      rates: Array<{ activity_id: string; amount: number; currency: string; basis: string; valid_from: string; valid_to: string }>
    ) => apiRequest<ParkFeesDetail>(`/park-fees/${destinationId}/experiences`, { method: 'PUT', body: { rates } })
  },
  branding: {
    get: () => apiRequest<Record<string, unknown>>('/branding'),
    update: (body: Record<string, unknown>) => apiRequest<Record<string, unknown>>('/branding', { method: 'PUT', body })
  },
  auditLogs: {
    list: (params?: Record<string, QueryValue>) => apiRequest<Paginated<Record<string, unknown>>>(`/audit-logs${queryString(params)}`),
    get: (id: string) => apiRequest<Record<string, unknown>>(`/audit-logs/${id}`),
    facets: () => apiRequest<{ entityTypes: string[]; actors: Array<{ id: string; name: string }> }>('/audit-logs/facets')
  },
  aiTravelAdvisor: {
    chat: (body: {
      conversationId?: string;
      message: string;
      lead?: Record<string, unknown>;
      page_context?: AdvisorPageContext;
      shortlist?: string[];
      turnstile_token?: string;
      idempotency_key?: string;
    }) => apiRequest<AiChatResponse>('/ai/chat', { method: 'POST', body }),
    createBookingRequest: (conversationId: string, body: { confirmed_by_user: true; idempotency_key: string }) =>
      apiRequest<{ booking_request_id?: string; status?: string; error?: string; missing?: string[] }>(
        `/ai/conversations/${conversationId}/create-booking-request`,
        { method: 'POST', body }
      ),
    conversations: (params?: Record<string, QueryValue>) =>
      apiRequest<Paginated<Record<string, unknown>>>(`/ai/conversations${queryString(params)}`),
    conversation: (id: string) => apiRequest<Record<string, unknown>>(`/ai/conversations/${id}`),
    handoff: (id: string, body: Record<string, unknown> = {}) =>
      apiRequest(`/ai/conversations/${id}/handoff`, { method: 'POST', body }),
    tourMatches: (conversationId: string) =>
      apiRequest<Array<Record<string, unknown>>>(`/ai/tour-matches/${conversationId}`),
    updateStatus: (id: string, body: { status?: string; lead_status?: string }) =>
      apiRequest<Record<string, unknown>>(`/ai/conversations/${id}/status`, { method: 'PUT', body }),
    adminCreateBooking: (id: string, body: { idempotency_key?: string } = {}) =>
      apiRequest<{ booking_request_id?: string; status?: string; error?: string; missing?: string[] }>(
        `/ai/conversations/${id}/create-booking`,
        { method: 'POST', body }
      ),
    usage: () => apiRequest<Record<string, unknown>>('/ai/usage'),
    evals: () => apiRequest<Array<Record<string, unknown>>>('/ai/evals'),
    runEvals: () => apiRequest<{ total: number; passed: number; failed: number }>('/ai/evals/run', { method: 'POST' }),
    purgeRetention: () => apiRequest<{ purged: number; cutoff: string; retentionDays: number }>('/ai/retention/purge', { method: 'POST' }),
    refreshEmbeddings: () => apiRequest<{ started: boolean; alreadyRunning: boolean }>('/ai/embeddings/refresh', { method: 'POST' }),
    assist: (body: { task: string; text?: string; language?: string; context?: Record<string, unknown> }) =>
      apiRequest<{ task: string; text?: string; items?: string[]; seo_title?: string; meta_description?: string; itinerary?: Array<Record<string, unknown>> }>(
        '/ai/assist',
        { method: 'POST', body }
      )
  },
  hubspot: {
    syncLead: (body: Record<string, unknown>) => apiRequest('/hubspot/sync-lead', { method: 'POST', body }),
    syncBooking: (body: Record<string, unknown>) => apiRequest('/hubspot/sync-booking', { method: 'POST', body })
  },

  /**
   * The business mailboxes (CMS → Mail). One router at /api/mail serves the
   * CMS and the Makutano Sites app in the app's snake_case shape; the
   * manager-only routes (accounts setup, test, create, update, remove,
   * default, pause, members, template editing) sit on the same router behind
   * mail.manage. Every mail call goes through here, so matching a change in
   * the backend is a one-place job.
   */
  mail: {
    overview: () => mailRequest<MailOverview>('/mail/overview'),

    // ── mailboxes (managers) ──
    setup: () => mailRequest<MailSetup>('/mail/accounts/setup'),
    /** Every mailbox with its server settings (managers; never a password). */
    accounts: () => mailRequest<{ accounts: MailAccountSettings[] }>('/mail/accounts'),
    account: (id: string) => mailRequest<{ account: MailAccountSettings }>(`/mail/accounts/${id}`),
    testAccount: (body: Omit<AccountBody, 'display_name' | 'sync_window' | 'signature_text'> & { account_id?: string }) =>
      mailRequest<ConnectionTest>('/mail/accounts/test', { method: 'POST', body }),
    createAccount: (body: AccountBody) => mailRequest<{ account: MailAccountSettings }>('/mail/accounts', { method: 'POST', body }),
    updateAccount: (id: string, body: Partial<AccountBody>) =>
      mailRequest<{ account: MailAccountSettings }>(`/mail/accounts/${id}`, { method: 'PATCH', body }),
    removeAccount: (id: string) => mailRequest<null>(`/mail/accounts/${id}`, { method: 'DELETE' }),
    /** The designed signature as it will be sent: HTML for the preview and its plain-text twin. */
    signaturePreview: (card: SignatureCard) =>
      mailRequest<{ html: string; text: string }>('/mail/accounts/signature-preview', { method: 'POST', body: { card } }),
    makeDefault: (id: string) => mailRequest<{ ok: boolean }>(`/mail/accounts/${id}/default`, { method: 'POST', body: {} }),
    setPaused: (id: string, paused: boolean) =>
      mailRequest<{ account?: MailAccountSettings }>(`/mail/accounts/${id}/state`, { method: 'POST', body: { paused } }),
    members: (id: string) => mailRequest<MailMembers>(`/mail/accounts/${id}/members`),
    setMembers: (id: string, members: { user_id: string; can_send: boolean }[]) =>
      mailRequest<MailMembers>(`/mail/accounts/${id}/members`, { method: 'PUT', body: { members } }),
    /** "Check now": any reader of the mailbox may ask; it runs in the background (202). */
    syncAccount: (id: string) => mailRequest<{ status: string }>(`/mail/accounts/${id}/sync`, { method: 'POST', body: {} }),

    // ── reading ──
    threads: (query: Record<string, QueryValue>, signal?: AbortSignal) =>
      mailRequest<{ threads: ThreadSummary[]; next_cursor: string | null }>(`/mail/threads${queryString(query)}`, { signal }),
    /** `images`: message ids whose web pictures the reader asked to see ("all" for every one). */
    thread: (id: string, images: string[] = []) =>
      mailRequest<ThreadDetail>(`/mail/threads/${id}${queryString({ images: images.join(',') })}`),
    act: (body: { action: MailAction; thread_ids?: string[]; message_ids?: string[]; target_folder_id?: string; from_folder_id?: string }) =>
      mailRequest<{ changed: number | boolean; thread_ids: string[] }>('/mail/actions', { method: 'POST', body }),
    /** The file itself (not the envelope), fetched with the session so it can be saved. */
    attachment: (id: string) => mailDownload(`/mail/attachments/${id}`),
    contacts: (q: string, signal?: AbortSignal) => mailRequest<{ contacts: MailContact[] }>(`/mail/contacts${queryString({ q })}`, { signal }),

    // ── writing and sending ──
    /** The raw file as the body (15 MB), then its id goes into send or drafts. */
    upload: (file: File) =>
      mailRequest<MailUpload>(`/mail/uploads${queryString({ filename: file.name, type: file.type || 'application/octet-stream' })}`, {
        method: 'POST',
        raw: file
      }),
    /** Queues the message (202); "sent" is only ever the outbox saying so. */
    send: (body: ComposeBody) => mailRequest<{ id: string; status: string }>('/mail/send', { method: 'POST', body }),
    saveDraft: (body: ComposeBody) => mailRequest<{ id: string }>('/mail/drafts', { method: 'POST', body }),
    discardDraft: (id: string) => mailRequest<null>(`/mail/drafts/${id}`, { method: 'DELETE' }),
    outbox: () => mailRequest<{ items: OutboxItem[] }>('/mail/outbox'),
    retry: (id: string, confirmMaybeSent: boolean) =>
      mailRequest<{ ok: boolean }>(`/mail/outbox/${id}/retry`, { method: 'POST', body: { confirm_maybe_sent: confirmMaybeSent } }),
    cancel: (id: string) => mailRequest<{ ok: boolean }>(`/mail/outbox/${id}/cancel`, { method: 'POST', body: {} }),

    // ── the team's side ──
    updateThread: (id: string, body: { status?: ThreadStatus; assigned_user_id?: string | null }) =>
      mailRequest<{ ok: boolean }>(`/mail/threads/${id}`, { method: 'PATCH', body }),
    assignees: () => mailRequest<{ people: MailAssignee[] }>('/mail/assignees'),
    addNote: (id: string, body: string) => mailRequest<{ notes: ThreadNote[] }>(`/mail/threads/${id}/notes`, { method: 'POST', body: { body } }),
    link: (id: string, entityType: EntityType, entity: string) =>
      mailRequest<{ links: LinkView[] }>(`/mail/threads/${id}/links`, { method: 'POST', body: { entity_type: entityType, entity } }),
    unlink: (id: string, linkId: string) => mailRequest<{ links: LinkView[] }>(`/mail/threads/${id}/links/${linkId}`, { method: 'DELETE' }),
    /** A booking enquiry from the conversation, with only what the person confirmed. 409 open_lead_exists names the open one. */
    makeEnquiry: (id: string, body: { full_name: string; email: string; message: string; allow_second: boolean }) =>
      mailRequest<{ reference: string; lead_id: string }>(`/mail/threads/${id}/lead`, { method: 'POST', body }),
    /** For the booking page: can_read false (and no threads) without mail.view. */
    linked: (leadId: string) => mailRequest<{ threads: LinkedThread[]; can_read: boolean }>(`/mail/linked${queryString({ lead_id: leadId })}`),

    // ── templates ──
    templates: () => mailRequest<{ templates: MailTemplate[]; placeholders: string[] }>('/mail/templates'),
    renderTemplate: (id: string, body: { account_id: string; thread_id: string | null }) =>
      mailRequest<{ subject: string; body_text: string }>(`/mail/templates/${id}/render`, { method: 'POST', body }),
    createTemplate: (body: { name: string; subject: string; body_text: string }) =>
      mailRequest<{ id: string }>('/mail/templates', { method: 'POST', body }),
    updateTemplate: (id: string, body: { name: string; subject: string; body_text: string }) =>
      mailRequest<{ id: string }>(`/mail/templates/${id}`, { method: 'PUT', body }),
    deleteTemplate: (id: string) => mailRequest<null>(`/mail/templates/${id}`, { method: 'DELETE' })
  }
};

// ── mail transport ─────────────────────────────────────────────────────────
// Like apiRequest, with what mail needs on top: a raw file body for uploads,
// abortable reads (search as you type), answers without a body (202/204), and
// the file itself for attachments. Errors are the same ApiRequestError.

type MailInit = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; raw?: Blob; signal?: AbortSignal };

const mailHeaders = () => {
  const headers = new Headers();
  const token = authToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
};

const mailFailure = (status: number) =>
  status === 413 ? 'That file is too large.' : status === 429 ? 'Too many tries in a short time. Wait a minute and try again.' : 'That did not work. Try again.';

async function mailRequest<T>(path: string, init: MailInit = {}): Promise<ApiResponse<T>> {
  const headers = mailHeaders();
  let body: BodyInit | undefined;
  if (init.raw) {
    headers.set('Content-Type', 'application/octet-stream');
    body = init.raw;
  } else if (init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.body);
  }
  const response = await fetch(`${API_URL}${path}`, { method: init.method ?? 'GET', headers, body, signal: init.signal });
  const text = await response.text();
  let result: ApiResponse<T> | null = null;
  try {
    result = text ? (JSON.parse(text) as ApiResponse<T>) : null;
  } catch {
    result = null;
  }
  if (!response.ok || result?.success === false) {
    throw new ApiRequestError(result?.message || mailFailure(response.status), response.status, result?.errors ?? []);
  }
  return result ?? { success: true, message: 'OK', data: null as T };
}

async function mailDownload(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const response = await fetch(`${API_URL}${path}`, { headers: mailHeaders() });
  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as ApiResponse<unknown> | null;
    throw new ApiRequestError(result?.message || mailFailure(response.status), response.status, result?.errors ?? []);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition)?.[1];
  let filename: string | null = plain ?? null;
  if (star) {
    try {
      filename = decodeURIComponent(star);
    } catch {
      // Keep the plain name.
    }
  }
  return { blob: await response.blob(), filename };
}
