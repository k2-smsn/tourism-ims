import { requirePermission, type Actor } from '@/modules/access';
import { findTampering, readEntries, type EntryView } from '@/modules/audit';
import { database } from '@/platform/database';
import type { Pages } from '@/platform/lists';

// Shows the audit trail to the people who may read it. Nothing here writes.

export type { EntryView };

export async function listAuditEntries(
  actor: Actor,
  filter: { search?: string; subject?: string; page?: number },
): Promise<Pages & { entries: EntryView[]; subjects: string[] }> {
  requirePermission(actor, 'audit.view');
  return readEntries(database(), filter);
}

// Computes the whole trail again. Returns null when nothing was changed around the system.
export async function checkAuditTrail(actor: Actor): Promise<string | null> {
  requirePermission(actor, 'audit.view');
  return findTampering();
}
