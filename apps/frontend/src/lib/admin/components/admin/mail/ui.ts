/*
 * Class lists the mail screens share, in the CMS's own vocabulary (users and
 * roles pages): warm ink on white, the brand gold for the one main action,
 * small radii, no pills.
 */
export const field =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:bg-sand/30';
export const fieldSm =
  'h-8 w-auto min-w-0 rounded-md border border-input bg-surface px-2 text-xs text-ink outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60';
export const area =
  'w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-2 text-sm text-ink shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
export const labelText = 'text-xs font-medium text-ink/60';
export const card = 'rounded-xl border border-ink/10 bg-surface shadow-sm';

const btn =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50';
export const btnPrimary = `${btn} h-9 bg-[#38332c] px-4 text-xs text-white hover:bg-[#38332c]/90`;
export const btnGold = `${btn} h-10 bg-[#f6d21b] px-5 text-sm text-[#2b2722] shadow-[0_2px_8px_rgb(246_210_27/0.35)] hover:bg-[#efc90f]`;
export const btnSecondary = `${btn} h-9 border border-ink/15 bg-surface px-3.5 text-xs text-ink/80 hover:bg-sand/60 hover:text-ink`;
export const btnGhost = `${btn} h-9 px-3 text-xs text-ink/70 hover:bg-sand/60 hover:text-ink`;
export const btnSmPrimary = `${btn} h-8 bg-[#38332c] px-3 text-xs text-white hover:bg-[#38332c]/90`;
export const btnSm = `${btn} h-8 border border-ink/15 bg-surface px-2.5 text-xs text-ink/80 hover:bg-sand/60 hover:text-ink`;
export const btnSmGhost = `${btn} h-8 px-2.5 text-xs text-ink/70 hover:bg-sand/60 hover:text-ink`;
export const btnDanger = `${btn} h-9 px-3 text-xs text-destructive hover:bg-destructive/10`;
export const btnSmDanger = `${btn} h-8 px-2.5 text-xs text-destructive hover:bg-destructive/10`;
export const iconBtn =
  'grid size-8 shrink-0 place-items-center rounded-md text-ink/55 transition-colors hover:bg-sand/70 hover:text-ink disabled:pointer-events-none disabled:opacity-40';

/** Small square-cornered tags for states (the CMS avoids pills). */
export const TAG = {
  good: 'bg-emerald-50 text-emerald-700',
  warn: 'bg-amber-50 text-amber-800',
  bad: 'bg-red-50 text-red-700',
  neutral: 'bg-ink/[0.06] text-ink/65',
  gold: 'bg-[#f6d21b]/35 text-[#2b2722]'
} as const;
export type Tone = keyof typeof TAG;
export const tag = (tone: Tone) => `inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-4 ${TAG[tone]}`;

/** The native dialog the mail screens use: centred, white, the CMS's ring and radius. */
export const dialogClass = 'mail-dialog';
