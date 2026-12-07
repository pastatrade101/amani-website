/**
 * What a delivery status report does to a stored WhatsApp message.
 *
 * Shared by the two ways a report can arrive — straight from Meta, or through
 * Makutano Connect — so the same report cannot mean two different things
 * depending on which door it came in by.
 */

export const STATUS_TIMESTAMPS: Record<string, string> = {
  sent: 'sent_at',
  delivered: 'delivered_at',
  read: 'read_at',
  failed: 'failed_at'
};

/**
 * Status callbacks only ever move a message forward, never backwards.
 *
 * 'pending' sits below 'accepted' because it describes a row written before
 * Meta was known to have the request. 'skipped' has no rank and needs none: a
 * skipped row carries a local id, so no callback can ever find it.
 */
export const STATUS_RANK: Record<string, number> = {
  pending: 0,
  accepted: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5
};

export type DeliveryFailure = { code?: string | null; message?: string | null };

/**
 * The update for a message whose status is now `next`, or null to leave it.
 *
 * Meta can deliver 'sent' after 'read' on a retry, and reports can arrive out
 * of order generally, so the furthest state wins. A failure always applies: it
 * is the one fact that must never be hidden behind an earlier, happier status.
 */
export const deliveryPatch = (
  current: string | null | undefined,
  next: string,
  at: Date,
  failure: DeliveryFailure = {}
): Record<string, unknown> | null => {
  if (!(next in STATUS_RANK)) return null;
  if ((STATUS_RANK[next] ?? 0) < (STATUS_RANK[String(current)] ?? 0) && next !== 'failed') return null;

  const patch: Record<string, unknown> = { status: next, updated_at: new Date().toISOString() };
  const column = STATUS_TIMESTAMPS[next];
  if (column) patch[column] = (Number.isNaN(at.getTime()) ? new Date() : at).toISOString();
  if (next === 'failed') {
    patch.error_code = failure.code ?? null;
    patch.error_message = failure.message ?? null;
  }
  return patch;
};
