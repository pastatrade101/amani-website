import type { Sql } from './db';

/**
 * Audit records for mail, written into the CMS's own `audit_logs` table in the
 * same transaction as the change. Ids and decisions only: never a password,
 * a message body or an attachment.
 */
export type ActorType = 'user' | 'system';

export interface AuditActor {
  type: ActorType;
  id?: string | null;
}

export interface AuditEntry {
  actor: AuditActor;
  action: string;
  entityType?: string;
  entityId?: string | null;
  data?: Record<string, unknown>;
  requestId?: string | null;
  ip?: string | null;
}

export const SYSTEM: AuditActor = { type: 'system' };

export async function audit(db: Sql, e: AuditEntry): Promise<void> {
  const data = { ...(e.data ?? {}), ...(e.actor.type === 'system' ? { actor: 'system' } : {}) };
  await db`
    insert into audit_logs (admin_user_id, action, entity_type, entity_id, new_data, ip_address)
    values (${e.actor.type === 'user' ? (e.actor.id ?? null) : null}, ${e.action}, ${e.entityType ?? 'mail'},
            ${e.entityId ?? null}, ${db.json(data as never)}, ${e.ip ?? null})`;
}
