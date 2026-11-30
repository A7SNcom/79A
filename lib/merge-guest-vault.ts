import type { EncryptedAppData } from '@/app/lib/encrypted-vault-model';

// A conflict leaves both originals untouched for manual recovery.
export function mergeGuestVault(account: EncryptedAppData, guest: EncryptedAppData): EncryptedAppData | null {
  // Legacy retirement must finish separately before combining accounts.
  if (account.legacyDataRetirementPending || guest.legacyDataRetirementPending) return null;
  const ids = (items: Array<{ id: string }>) => {
    const found = new Set<string>();
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || !item.id || found.has(item.id)) return null;
      found.add(item.id);
    }
    return found;
  };
  const taskIds = ids(account.tasks), guestTaskIds = ids(guest.tasks);
  const activityIds = ids(account.activity), guestActivityIds = ids(guest.activity);
  if (!taskIds || !guestTaskIds || !activityIds || !guestActivityIds) return null;
  if ([...guestTaskIds].some(id => taskIds.has(id)) || [...guestActivityIds].some(id => activityIds.has(id))) return null;
  if (Object.keys(guest.details).some(id => Object.hasOwn(account.details, id))) return null;
  const checkKey = (row: EncryptedAppData['recurrenceChecks'][number]) => `${row.taskId}\0${row.kind}\0${row.date}`;
  const checks = new Set(account.recurrenceChecks.map(checkKey));
  if (guest.recurrenceChecks.some(row => checks.has(checkKey(row)))) return null;
  const result = structuredClone(account);
  result.tasks.push(...structuredClone(guest.tasks));
  result.activity.push(...structuredClone(guest.activity));
  result.recurrenceChecks.push(...structuredClone(guest.recurrenceChecks));
  for (const [id, detail] of Object.entries(guest.details)) Object.defineProperty(result.details, id, {value: structuredClone(detail), enumerable: true, configurable: true, writable: true});
  for (const [date, entry] of Object.entries(guest.journals)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !entry || typeof entry.content !== 'string' || !Number.isFinite(entry.updatedAt)) return null;
    const existing = result.journals[date];
    if (!existing) { result.journals[date] = structuredClone(entry); continue; }
    if (typeof existing.content !== 'string' || typeof entry.content !== 'string' || !Number.isFinite(existing.updatedAt) || !Number.isFinite(entry.updatedAt)) return null;
    if (entry.content && entry.content !== existing.content) existing.content = [existing.content, entry.content].filter(Boolean).join('\n\n');
    existing.updatedAt = Math.max(existing.updatedAt, entry.updatedAt);
  }
  result.legacyDataRetirementPending = false;
  return result;
}
