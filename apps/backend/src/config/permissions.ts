import type { AdminRole, SystemRole } from '../types';

export const permissions = [
  'dashboard.view',
  'tours.view',
  'tours.create',
  'tours.update',
  'tours.delete',
  'tours.publish',
  'destinations.view',
  'destinations.create',
  'destinations.update',
  'destinations.delete',
  'destinations.publish',
  'countries.view',
  'countries.create',
  'countries.update',
  'countries.delete',
  'countries.publish',
  'lodges.view',
  'lodges.create',
  'lodges.update',
  'lodges.delete',
  'lodges.publish',
  'activities.view',
  'activities.create',
  'activities.update',
  'activities.delete',
  'activities.publish',
  'trip_points.view',
  'trip_points.create',
  'trip_points.update',
  'trip_points.delete',
  'trip_points.publish',
  'safety_topics.view',
  'safety_topics.create',
  'safety_topics.update',
  'safety_topics.delete',
  'safety_topics.publish',
  'travel_styles.view',
  'travel_styles.create',
  'travel_styles.update',
  'travel_styles.delete',
  'travel_styles.publish',
  'safari_packages.view',
  'safari_packages.create',
  'safari_packages.update',
  'safari_packages.delete',
  'safari_packages.publish',
  'comparisons.view',
  'comparisons.create',
  'comparisons.update',
  'comparisons.delete',
  'comparisons.publish',
  'categories.view',
  'categories.create',
  'categories.update',
  'categories.delete',
  'bookings.view',
  'bookings.update',
  'bookings.delete',
  'bookings.assign',
  'payments.view',
  'payments.create',
  'payments.update',
  'payments.refund',
  'blog.view',
  'blog.create',
  'blog.update',
  'blog.delete',
  'blog.publish',
  'gallery.view',
  'gallery.upload',
  'gallery.delete',
  'media.view',
  'media.upload',
  'media.delete',
  'testimonials.view',
  'testimonials.create',
  'testimonials.update',
  'testimonials.delete',
  'testimonials.publish',
  'specialists.view',
  'specialists.create',
  'specialists.update',
  'specialists.delete',
  'specialists.publish',
  'faqs.view',
  'faqs.create',
  'faqs.update',
  'faqs.delete',
  'homepage.view',
  'homepage.update',
  'messages.view',
  'messages.update',
  'messages.archive',
  'settings.view',
  'settings.update',
  'exchange_rates.view',
  'exchange_rates.refresh',
  'admin_users.view',
  'admin_users.create',
  'admin_users.update',
  'admin_users.delete',
  'roles.view',
  'roles.update',
  'audit_logs.view',
  'ai_conversations.view',
  'ai_conversations.handoff',
  'tour_matches.view',
  'hubspot.sync',
  'reviews.view',
  'reviews.create',
  'reviews.update',
  'reviews.delete',
  'reviews.publish',
  'migration_calendar.view',
  'migration_calendar.create',
  'migration_calendar.update',
  'migration_calendar.delete',
  'redirects.view',
  'redirects.create',
  'redirects.update',
  'redirects.delete',
  'error_logs.view',
  'page_seo.view',
  'page_seo.create',
  'page_seo.update',
  'page_seo.delete',
  'rates.view',
  'rates.update',
  'quotations.view',
  'quotations.create',
  'quotations.update',
  'quotations.delete',
  'mail.view',
  'mail.send',
  'mail.manage'
] as const;

export type PermissionKey = (typeof permissions)[number];

const contentPermissions: PermissionKey[] = [
  'dashboard.view',
  'tours.view',
  'tours.create',
  'tours.update',
  'tours.publish',
  'destinations.view',
  'destinations.create',
  'destinations.update',
  'destinations.publish',
  'countries.view',
  'countries.create',
  'countries.update',
  'countries.publish',
  'lodges.view',
  'lodges.create',
  'lodges.update',
  'lodges.publish',
  'activities.view',
  'activities.create',
  'activities.update',
  'activities.publish',
  'trip_points.view',
  'trip_points.create',
  'trip_points.update',
  'trip_points.publish',
  'safety_topics.view',
  'safety_topics.create',
  'safety_topics.update',
  'safety_topics.publish',
  'travel_styles.view',
  'travel_styles.create',
  'travel_styles.update',
  'travel_styles.publish',
  'safari_packages.view',
  'safari_packages.create',
  'safari_packages.update',
  'safari_packages.publish',
  'comparisons.view',
  'comparisons.create',
  'comparisons.update',
  'comparisons.publish',
  'categories.view',
  'categories.create',
  'categories.update',
  'blog.view',
  'blog.create',
  'blog.update',
  'blog.publish',
  'gallery.view',
  'gallery.upload',
  'gallery.delete',
  'media.view',
  'media.upload',
  'media.delete',
  'testimonials.view',
  'testimonials.create',
  'testimonials.update',
  'testimonials.publish',
  'specialists.view',
  'specialists.create',
  'specialists.update',
  'specialists.publish',
  'faqs.view',
  'faqs.create',
  'faqs.update',
  'homepage.view',
  'homepage.update',
  'ai_conversations.view',
  'tour_matches.view',
  'reviews.view',
  'reviews.create',
  'reviews.update',
  'reviews.publish',
  'migration_calendar.view',
  'migration_calendar.create',
  'migration_calendar.update',
  'page_seo.view',
  'page_seo.create',
  'page_seo.update'
];

const keysOf = (...modules: string[]) => permissions.filter((key) => modules.includes(key.split('.')[0]));
const viewOf = (...modules: string[]) => keysOf(...modules).filter((key) => key.endsWith('.view'));

export type SystemRoleInfo = { name: string; description: string; permissions: PermissionKey[] };

/**
 * Built-in roles. The database (admin_roles + role_permissions) is the truth
 * once the 2026-12-09 migration has run; these are the seeds and the fallback
 * for a database that has not been migrated yet.
 */
export const systemRoles: Record<SystemRole, SystemRoleInfo> = {
  super_admin: {
    name: 'Super admin',
    description: 'Everything, including users, roles and audit logs. Cannot be limited.',
    permissions: [...permissions]
  },
  admin: {
    name: 'Admin',
    description: 'Runs the whole CMS and its team, except the audit log.',
    permissions: permissions.filter((permission) => !permission.startsWith('audit_logs'))
  },
  content_manager: {
    name: 'Content manager',
    description: 'Tours, destinations, lodges and every website page.',
    permissions: contentPermissions
  },
  booking_manager: {
    name: 'Reservations',
    description: 'Bookings, quotations, trip links and guest messages; reads rates and tours to quote.',
    permissions: [
      'dashboard.view',
      ...keysOf('bookings', 'quotations', 'messages'),
      'payments.view',
      'rates.view',
      'exchange_rates.view',
      ...viewOf('tours', 'destinations', 'lodges', 'activities'),
      'ai_conversations.view',
      'ai_conversations.handoff',
      'mail.view',
      'mail.send'
    ]
  },
  finance_manager: {
    name: 'Finance',
    description: 'Payments, refunds and exchange rates; reads bookings and quotations.',
    permissions: [
      'dashboard.view',
      'bookings.view',
      'quotations.view',
      ...keysOf('payments', 'exchange_rates'),
      'rates.view'
    ]
  },
  rates_manager: {
    name: 'Rates & contracts',
    description: 'Hotel and camp rates, park fees and experience costs; reads tours, lodges and destinations.',
    permissions: [
      'dashboard.view',
      'rates.view',
      'rates.update',
      'exchange_rates.view',
      ...viewOf('tours', 'destinations', 'lodges', 'activities', 'quotations')
    ]
  },
  marketing: {
    name: 'Marketing & SEO',
    description: 'Blog, reviews, testimonials, homepage, page SEO and redirects; reads analytics.',
    permissions: [
      'dashboard.view',
      ...keysOf('blog', 'reviews', 'testimonials', 'homepage', 'page_seo', 'redirects', 'gallery', 'media', 'faqs', 'migration_calendar'),
      ...viewOf('tours', 'destinations', 'lodges', 'activities', 'error_logs')
    ]
  },
  guest_support: {
    name: 'Guest support',
    description: 'AI and WhatsApp conversations and contact messages; reads bookings and tours.',
    permissions: [
      'dashboard.view',
      ...keysOf('ai_conversations', 'messages'),
      'tour_matches.view',
      ...viewOf('bookings', 'quotations', 'tours', 'destinations', 'lodges'),
      'mail.view',
      'mail.send'
    ]
  },
  editor: {
    name: 'Editor',
    description: 'Writes and updates tours, destinations and blog posts; cannot publish or delete.',
    permissions: [
      'dashboard.view',
      'tours.view',
      'tours.create',
      'tours.update',
      'destinations.view',
      'destinations.create',
      'destinations.update',
      'countries.view',
      'countries.create',
      'countries.update',
      'blog.view',
      'blog.create',
      'blog.update',
      'gallery.view',
      'media.view',
      'testimonials.view',
      'specialists.view',
      'faqs.view',
      'homepage.view',
      'ai_conversations.view',
      'tour_matches.view'
    ]
  },
  viewer: {
    name: 'Viewer',
    description: 'Reads most of the CMS and changes nothing.',
    permissions: [
      'dashboard.view',
      'tours.view',
      'destinations.view',
      'countries.view',
      'categories.view',
      'bookings.view',
      'quotations.view',
      'payments.view',
      'blog.view',
      'gallery.view',
      'media.view',
      'testimonials.view',
      'specialists.view',
      'faqs.view',
      'homepage.view',
      'messages.view',
      'settings.view',
      'exchange_rates.view',
      'ai_conversations.view',
      'tour_matches.view'
    ]
  }
};

export const systemRoleKeys = Object.keys(systemRoles) as SystemRole[];
export const isSystemRole = (role: string): role is SystemRole => Object.hasOwn(systemRoles, role);

/**
 * Runtime, DB-backed role→permission map. Starts from the built-in roles,
 * then loadRolePermissions() replaces it with admin_roles/role_permissions at
 * server start; role edits update it, so enforcement changes immediately.
 * Custom roles live here too.
 */
export const rolePermissions: Record<AdminRole, PermissionKey[]> = Object.fromEntries(
  systemRoleKeys.map((role) => [role, [...systemRoles[role].permissions]])
);

export const applyRolePermissions = (role: AdminRole, nextPermissions: PermissionKey[]) => {
  rolePermissions[role] = [...new Set(nextPermissions)];
};

export const forgetRole = (role: AdminRole) => {
  delete rolePermissions[role];
};

export const isKnownRole = (role: unknown): boolean => typeof role === 'string' && Object.hasOwn(rolePermissions, role);

export const hasPermission = (role: AdminRole | undefined, permission: PermissionKey): boolean =>
  role === 'super_admin' || Boolean(role && rolePermissions[role]?.includes(permission));

/** Read and write halves of each module, for the roles screen. */
const MODULE_LABELS: Record<string, [label: string, group: string]> = {
  dashboard: ['Overview & analytics', 'Workspace'],
  tours: ['Tours, itineraries & pricing', 'Safaris & destinations'],
  categories: ['Categories', 'Safaris & destinations'],
  countries: ['Countries', 'Safaris & destinations'],
  destinations: ['Destinations', 'Safaris & destinations'],
  lodges: ['Lodges & camps', 'Safaris & destinations'],
  specialists: ['Tour specialists', 'Safaris & destinations'],
  activities: ['Activities', 'Safaris & destinations'],
  trip_points: ['Start & end points', 'Safaris & destinations'],
  rates: ['Hotel rates & park fees', 'Rates & quotes'],
  exchange_rates: ['Exchange rates', 'Rates & quotes'],
  quotations: ['Quotations', 'Rates & quotes'],
  bookings: ['Bookings & trip links', 'Bookings & guests'],
  payments: ['Payments', 'Bookings & guests'],
  messages: ['Contact messages', 'Bookings & guests'],
  ai_conversations: ['AI & WhatsApp conversations', 'Bookings & guests'],
  tour_matches: ['AI tour matches', 'Bookings & guests'],
  hubspot: ['HubSpot sync', 'Bookings & guests'],
  mail: ['Mail', 'Bookings & guests'],
  blog: ['Blog', 'Website & content'],
  gallery: ['Gallery', 'Website & content'],
  media: ['Media library', 'Website & content'],
  testimonials: ['Testimonials', 'Website & content'],
  reviews: ['Reviews', 'Website & content'],
  migration_calendar: ['Migration calendar', 'Website & content'],
  faqs: ['FAQs', 'Website & content'],
  safety_topics: ['Safety guide', 'Website & content'],
  travel_styles: ['Travel styles', 'Website & content'],
  safari_packages: ['Safari packages', 'Website & content'],
  comparisons: ['Comparisons', 'Website & content'],
  homepage: ['Homepage & seasons', 'Website & content'],
  page_seo: ['Page SEO', 'Website & content'],
  redirects: ['Redirects', 'Website & content'],
  admin_users: ['Users & invites', 'Administration'],
  roles: ['Roles & permissions', 'Administration'],
  settings: ['Settings, branding & WhatsApp', 'Administration'],
  error_logs: ['Error logs', 'Administration'],
  audit_logs: ['Audit logs', 'Administration']
};

export type PermissionModule = { key: string; label: string; group: string; read: PermissionKey[]; write: PermissionKey[] };

export const permissionModules: PermissionModule[] = (() => {
  const byModule = new Map<string, PermissionKey[]>();
  for (const key of permissions) {
    const module = key.split('.')[0];
    byModule.set(module, [...(byModule.get(module) ?? []), key]);
  }
  return [...byModule.entries()].map(([key, keys]) => ({
    key,
    label: MODULE_LABELS[key]?.[0] ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
    group: MODULE_LABELS[key]?.[1] ?? 'Other',
    read: keys.filter((k) => k.endsWith('.view')),
    write: keys.filter((k) => !k.endsWith('.view'))
  }));
})();
