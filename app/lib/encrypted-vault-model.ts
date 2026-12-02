import type { AttachmentEnvelope } from './e2ee';
import type { ViewPositions } from './view-order';

export type VaultTask = {
  id: string; parentId: string | null; title: string; done: number; createdAt: number; deletedAt: number | null;
  startDate: string | null; dueDate: string | null; color: string | null; isDaily: number; isWeekly: number;
  repeatSince: number | null; dailyAnchor: number | null; weeklyAnchor: number | null; isNote: number;
  dailyCompleted?: number | null; sortOrder: number | null; canShare?: number; scheduleEpoch?: string | null;
  archivedBy?: string | null; repeatInterval?: 'monthly' | number | null;
};

export type VaultActivity = {
  id: string; taskId: string; actorName: string; action: string; taskTitle: string;
  beforeValue: string | null; afterValue: string | null; createdAt: number;
};

export type VaultAttachment = {
  id: string; kind: 'file' | 'link'; name: string; url: string | null; mime: string | null;
  size: number | null; width: number | null; height: number | null; createdAt: number;
  encrypted?: AttachmentEnvelope;
};

export type EncryptedAppData = {
  version: 1;
  /** True until the migrated legacy plaintext rows have been verified and retired. */
  legacyDataRetirementPending?: boolean;
  tasks: VaultTask[];
  details: Record<string, { description: string; attachments: VaultAttachment[] }>;
  activity: VaultActivity[];
  recurrenceChecks: Array<{ taskId: string; kind: string; date: string; done: number; updatedAt: number }>;
  journals: Record<string, { content: string; updatedAt: number }>;
  profile: { name: string | null };
  viewPositions: ViewPositions;
};

export function emptyEncryptedAppData(): EncryptedAppData {
  return {
    version: 1,
    tasks: [],
    details: {},
    activity: [],
    recurrenceChecks: [],
    journals: {},
    profile: { name: null },
    viewPositions: { today: null, week: null },
  };
}

export function assertEncryptedAppData(value: unknown): asserts value is EncryptedAppData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_vault_data');
  const data = value as Partial<EncryptedAppData>;
  if (data.version !== 1 || !Array.isArray(data.tasks) || !Array.isArray(data.activity)
      || !Array.isArray(data.recurrenceChecks) || !data.details || typeof data.details !== 'object'
      || Array.isArray(data.details) || !data.journals || typeof data.journals !== 'object'
      || Array.isArray(data.journals) || !data.profile || typeof data.profile !== 'object'
      || !data.viewPositions || typeof data.viewPositions !== 'object') throw new Error('invalid_vault_data');
}
