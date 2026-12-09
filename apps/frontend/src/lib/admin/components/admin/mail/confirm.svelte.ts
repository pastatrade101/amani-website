/*
 * A promise-shaped confirmation for the mail screens ("Delete for good?"),
 * like Zamunda's ask(). MailConfirm.svelte, placed once on each mail page,
 * shows the question; ask() resolves true on confirm and false otherwise.
 */
type Question = { message: string; title: string; confirmLabel: string; danger: boolean; resolve: (ok: boolean) => void };

export const pending = $state<{ q: Question | null }>({ q: null });

export function ask(message: string, o: { title?: string; confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  pending.q?.resolve(false);
  return new Promise((resolve) => {
    pending.q = { message, title: o.title ?? 'Are you sure?', confirmLabel: o.confirmLabel ?? 'Confirm', danger: o.danger ?? false, resolve };
  });
}

export function answer(ok: boolean) {
  const q = pending.q;
  pending.q = null;
  q?.resolve(ok);
}
