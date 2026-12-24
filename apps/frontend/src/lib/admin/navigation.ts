import type { Component } from 'svelte';
import {    AtSign,
    Bot,
    CalendarDays,
    CalendarRange,
    ChevronDown,
    ChevronLeft,
    CircleDollarSign,
    Ticket,
    BedDouble,
    Calculator,
    CircleHelp,
    CloudSun,
    ClipboardList,
    Compass,
    GitCompare,
    LayoutTemplate,
    Heart,
    CreditCard,
    FileText,
    FolderTree,
    Globe,
    Home,
    Hotel,
    Image,
    Images,
    Inbox,
    LayoutDashboard,
    ChartColumnBig,
    Plug,
    ListCheck,
    Mail,
    Map,
    MapPin,
    MessageCircle,
    MessageCircleHeart,
    Newspaper,
    Palette,
    Plane,
    Route,
    ScrollText,
    Search,
    Settings,
    ShieldCheck,
    Signpost,
    Star,
    Tags,
    TriangleAlert,
    Upload,
    Users,
    Waypoints,
    X} from '@lucide/svelte';
export type NavLink = { exact?: boolean; href: string; icon: Component; inactivePlaceholder?: boolean; label: string; permission?: string };
export type NavGroup = { label: string; links: NavLink[] };
export const groups: NavGroup[] = [
    { label: 'Workspace', links: [{ href: '/admin', permission: 'dashboard.view', label: 'Overview', icon: LayoutDashboard, exact: true }, { href: '/admin/analytics', permission: 'dashboard.view', label: 'Analytics', icon: ChartColumnBig }, { href: '/admin/attribution', permission: 'dashboard.view', label: 'Attribution', icon: Waypoints }] },
    {
      label: 'Safaris & destinations',
      links: [
        { href: '/admin/tours', permission: 'tours.view', label: 'Tours', icon: Map, exact: true },
        { href: '/admin/categories', permission: 'categories.view', label: 'Categories', icon: Tags },
        { href: '/admin/countries', permission: 'countries.view', label: 'Countries', icon: Globe },
        { href: '/admin/destinations', permission: 'destinations.view', label: 'Destinations', icon: MapPin },
        { href: '/admin/lodges', permission: 'lodges.view', label: 'Lodges & Camps', icon: Hotel },
        { href: '/admin/specialists', permission: 'specialists.view', label: 'Tour Specialists', icon: Users },
        { href: '/admin/activities', permission: 'activities.view', label: 'Activities', icon: Compass },
        { href: '/admin/trip-points', permission: 'trip_points.view', label: 'Start & End Points', icon: Plane },
        { href: '/admin/itineraries', permission: 'tours.view', label: 'Itineraries', icon: Route },
        { href: '/admin/available-dates', permission: 'tours.view', label: 'Available Dates', icon: CalendarDays },
        { href: '/admin/pricing-options', permission: 'tours.view', label: 'Pricing Options', icon: CircleDollarSign },
        { href: '/admin/tour-options', permission: 'tours.view', label: 'Inclusions & Exclusions', icon: ListCheck },
        { href: '/admin/tour-details', permission: 'tours.view', label: 'Tour Details', icon: ListCheck },
        { href: '/admin/import', permission: 'tours.create', label: 'Import Content (CSV)', icon: Upload }
      ]
    },
    {
      label: 'Quotes & rates',
      links: [
        { href: '/admin/quote-builder', permission: 'quotations.create', label: 'Quote Builder', icon: Calculator },
        { href: '/admin/quotations', permission: 'quotations.view', label: 'Quotations', icon: FileText },
        { href: '/admin/rates', permission: 'rates.view', label: 'Rates', icon: Calculator },
        { href: '/admin/lodge-rates', permission: 'rates.view', label: 'Hotel Rates', icon: BedDouble },
        { href: '/admin/park-fees', permission: 'rates.view', label: 'Park Fees', icon: Ticket },
        { href: '/admin/activity-costs', permission: 'rates.view', label: 'Activity Costs', icon: Compass },
        { href: '/admin/exchange-rates', permission: 'exchange_rates.view', label: 'Exchange Rates', icon: CircleDollarSign },
      ]
    },
    {
      label: 'Bookings & guests',
      links: [
        { href: '/admin/bookings', permission: 'bookings.view', label: 'Bookings', icon: ClipboardList },
        { href: '/admin/payments', permission: 'payments.view', label: 'Payments', icon: CreditCard },
        { href: '/admin/messages', permission: 'messages.view', label: 'Messages', icon: Mail },
        { href: '/admin/mail', permission: 'mail.view', label: 'Mail', icon: Inbox, exact: true },
        { href: '/admin/mail/accounts', permission: 'mail.manage', label: 'Mailboxes', icon: AtSign }
      ]
    },
    {
      label: 'Website & content',
      links: [
        { href: '/admin/blog', permission: 'blog.view', label: 'Blog', icon: Newspaper, exact: true },
        { href: '/admin/blog/categories', permission: 'blog.view', label: 'Blog Categories', icon: FolderTree },
        { href: '/admin/gallery', permission: 'gallery.view', label: 'Gallery', icon: Images },
        { href: '/admin/media', permission: 'media.view', label: 'Media Library', icon: Image },
        { href: '/admin/testimonials', permission: 'testimonials.view', label: 'Testimonials', icon: MessageCircleHeart },
        { href: '/admin/reviews', permission: 'reviews.view', label: 'Reviews', icon: Star },
        { href: '/admin/migration-calendar', permission: 'migration_calendar.view', label: 'Migration Calendar', icon: CalendarRange },
        { href: '/admin/seasons', permission: 'homepage.view', label: 'Seasons', icon: CloudSun },
        { href: '/admin/faqs', permission: 'faqs.view', label: 'FAQs', icon: CircleHelp },
        { href: '/admin/safety', permission: 'safety_topics.view', label: 'Safety Guide', icon: ShieldCheck },
        { href: '/admin/travel-styles', permission: 'travel_styles.view', label: 'Travel Styles', icon: Heart },
        { href: '/admin/safari-packages', permission: 'safari_packages.view', label: 'Safari Packages', icon: LayoutTemplate },
        { href: '/admin/comparisons', permission: 'comparisons.view', label: 'Comparisons', icon: GitCompare },
        { href: '/admin/homepage', permission: 'homepage.view', label: 'Homepage', icon: Home }
      ]
    },
    {
      label: 'Conversations',
      links: [
        { href: '/admin/ai-conversations', permission: 'ai_conversations.view', label: 'AI Conversations', icon: Bot, exact: true },
        { href: '/admin/whatsapp', permission: 'ai_conversations.view', label: 'WhatsApp Inbox', icon: MessageCircle, exact: true },
        { href: '/admin/ai-usage', permission: 'ai_conversations.view', label: 'AI Usage & Cost', icon: CircleDollarSign }
      ]
    },
    {
      label: 'Administration',
      links: [
        { href: '/admin/users', permission: 'admin_users.view', label: 'Users', icon: Users },
        { href: '/admin/roles', permission: 'roles.view', label: 'Roles & Permissions', icon: ShieldCheck },
        { href: '/admin/branding', permission: 'settings.view', label: 'Branding', icon: Palette },
        { href: '/admin/settings', permission: 'settings.view', label: 'Settings', icon: Settings },
        { href: '/admin/settings/integrations', permission: 'settings.view', label: 'Integrations', icon: Plug },
        { href: '/admin/redirects', permission: 'redirects.view', label: 'Redirects', icon: Signpost },
        { href: '/admin/page-seo', permission: 'page_seo.view', label: 'Page SEO', icon: Globe },
        { href: '/admin/error-logs', permission: 'error_logs.view', label: 'Error Logs', icon: TriangleAlert },
        { href: '/admin/audit-logs', permission: 'audit_logs.view', label: 'Audit Logs', icon: ScrollText }
      ]
    }
  ];
export const navigationLinks = groups.flatMap(group => group.links);
export function activeNavigation(path: string) { return navigationLinks.filter(link => path === link.href || (link.href !== '/admin' && path.startsWith(link.href + '/'))).sort((a,b) => b.href.length - a.href.length)[0]; }
