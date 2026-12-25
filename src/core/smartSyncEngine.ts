import type {
  BackupPayload,
  BaseEntityRecord,
  CopyActivityEntry,
  GeneratedCopyRecord,
  SmartSyncMergeReport,
  SmartSyncPayload,
  SyncConflictItem,
  TableName,
} from '../types/system';
import { recordAutoSaveTimestamp } from './backupManager';
import {
  appendCopyActivity,
  LAST_SYNC_AT_KEY,
  loadCopiesLog,
  loadCopyActivityLog,
  saveCopiesLog,
  saveCopyActivityLog,
} from './copyCenterEngine';
import {
  createFullBackupPayload,
  exportAllTablesData,
  importFullBackupPayload,
  putTableRecord,
} from './database';
import { ALL_21_TABLES } from './navigation';

export const PRE_SYNC_BACKUP_KEY = 'rehab_pre_sync_backup_v1';

export function getLastSyncAt(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_AT_KEY);
  } catch {
    return null;
  }
}

export function setLastSyncAt(iso: string): void {
  try {
    localStorage.setItem(LAST_SYNC_AT_KEY, iso);
    recordAutoSaveTimestamp();
  } catch {
    // ignore storage errors
  }
}

export function getDaysSinceLastSync(): number | null {
  const iso = getLastSyncAt();
  if (!iso) return null;
  try {
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return null;
    return Math.floor((Date.now() - t) / (1000 * 60 * 60 * 24));
  } catch {
    return null;
  }
}

export function hasPreSyncBackup(): boolean {
  try {
    return Boolean(localStorage.getItem(PRE_SYNC_BACKUP_KEY));
  } catch {
    return false;
  }
}

/**
 * Builds a Smart Sync delta file containing only new/changed records since last sync
 * (or all records if this is the first sync), plus parent copies log and activity log.
 */
export async function buildMainSyncPayload(params?: {
  includeAll?: boolean;
  senderName?: string;
}): Promise<SmartSyncPayload> {
  const since = params?.includeAll ? null : getLastSyncAt();
  const allTables = await exportAllTablesData();
  const deltaTables: Partial<Record<TableName, BaseEntityRecord[]>> = {};

  for (const table of ALL_21_TABLES) {
    const rows = allTables[table.name] ?? [];
    const changed = since
      ? rows.filter((r) => {
          const ts = String(r.updatedAt || r.createdAt || '');
          return !ts || ts > since;
        })
      : rows;
    if (changed.length > 0) {
      deltaTables[table.name] = changed;
    }
  }

  const copiesLog = loadCopiesLog();
  const parentCopiesLog = copiesLog.filter((c) => c.copyType === 'parent');
  const activityLog = loadCopyActivityLog().slice(0, 150);

  return {
    kind: 'rehab_smart_sync_v1',
    exportedAt: new Date().toISOString(),
    since,
    senderCopyId: 'MAIN_CENTER',
    senderCopyNumber: 'MAIN-0001',
    senderCopyType: 'main_center',
    senderName: params?.senderName || 'نسخة جهاز المركز الأساسي',
    tables: deltaTables,
    parentCopiesLog,
    activityLog,
  };
}

export function validateSyncPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  payload?: SmartSyncPayload;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'ملف المزامنة غير صالح أو تالف.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind !== 'rehab_smart_sync_v1') {
    return { valid: false, error: 'هذا الملف ليس ملف مزامنة خاص بالنظام.' };
  }
  if (!obj.tables || typeof obj.tables !== 'object' || Array.isArray(obj.tables)) {
    return { valid: false, error: 'ملف المزامنة لا يحتوي على جداول بيانات صالحة.' };
  }
  return { valid: true, payload: raw as SmartSyncPayload };
}

/**
 * Safely merges a sync payload into the main center database:
 * - Saves a full pre-sync backup snapshot first (never loses existing data).
 * - Adds new records, updates existing records if newer, never deletes anything, zero duplicates.
 * - Links children by unique ID and childCode/code.
 * - Logs every conflict where both copies edited the same record and keeps the newest edit.
 * - Merges incoming parent copies log and activity log into Main Center's Copies Log.
 */
export async function mergeSmartSyncPayload(
  incoming: SmartSyncPayload
): Promise<SmartSyncMergeReport> {
  // 1. Save safety backup before merging
  try {
    const preBackup = await createFullBackupPayload();
    localStorage.setItem(PRE_SYNC_BACKUP_KEY, JSON.stringify(preBackup));
  } catch {
    // Non-blocking warning if localStorage quota is tight
  }

  const sourceCopyLabel = `${incoming.senderName || 'نسخة خارجية'} (${incoming.senderCopyNumber || '-'})`;
  const localTables = await exportAllTablesData();

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const conflicts: SyncConflictItem[] = [];

  for (const [rawTableName, incomingRows] of Object.entries(incoming.tables || {})) {
    if (!Array.isArray(incomingRows)) continue;
    const tableName = rawTableName as TableName;
    if (!ALL_21_TABLES.some((t) => t.name === tableName)) continue;

    const currentRows = localTables[tableName] ?? [];
    const byId = new Map<string, BaseEntityRecord>(currentRows.map((r) => [r.id, r]));
    const byChildCode = new Map<string, BaseEntityRecord>();
    if (tableName === 'children') {
      for (const c of currentRows) {
        const code = String(c.code ?? '').trim().toUpperCase();
        if (code) byChildCode.set(code, c);
      }
    }

    for (const row of incomingRows) {
      if (!row || typeof row !== 'object' || typeof row.id !== 'string') continue;

      let existing = byId.get(row.id);
      if (!existing && tableName === 'children') {
        const incCode = String(row.code ?? '').trim().toUpperCase();
        if (incCode) existing = byChildCode.get(incCode);
      }

      if (!existing) {
        const enriched: BaseEntityRecord = {
          ...row,
          createdAt: row.createdAt || new Date().toISOString(),
          updatedAt: row.updatedAt || new Date().toISOString(),
        };
        await putTableRecord(tableName, enriched);
        byId.set(enriched.id, enriched);
        addedCount++;
      } else {
        const localTime = String(existing.updatedAt || existing.createdAt || '');
        const incomingTime = String(row.updatedAt || row.createdAt || '');
        const label = String(
          row.fullName ?? row.name ?? row.title ?? row.childName ?? row.code ?? row.id
        );

        if (incomingTime === localTime) {
          skippedCount++;
          continue;
        }

        if (incomingTime > localTime) {
          const merged: BaseEntityRecord = {
            ...existing,
            ...row,
            id: existing.id, // preserve local ID to prevent duplicates
            updatedAt: incomingTime,
          };
          await putTableRecord(tableName, merged);
          byId.set(existing.id, merged);
          updatedCount++;
          if (localTime && incomingTime !== localTime) {
            conflicts.push({
              tableName,
              recordId: existing.id,
              recordLabel: label,
              keptSource: 'incoming',
              keptTime: incomingTime,
              replacedTime: localTime,
              sourceCopyLabel,
            });
          }
        } else {
          // Local edit is newer -> keep local & report conflict
          conflicts.push({
            tableName,
            recordId: existing.id,
            recordLabel: label,
            keptSource: 'local',
            keptTime: localTime,
            replacedTime: incomingTime,
            sourceCopyLabel,
          });
          skippedCount++;
        }
      }
    }
  }

  // Merge parent copies generated by manager/secretary into Main Center Copies Log
  let parentCopiesMerged = 0;
  if (Array.isArray(incoming.parentCopiesLog) && incoming.parentCopiesLog.length > 0) {
    const localCopies = loadCopiesLog();
    const copyIds = new Set(localCopies.map((c) => c.copyId));
    const additions: GeneratedCopyRecord[] = [];
    for (const pc of incoming.parentCopiesLog) {
      if (pc && pc.copyId && !copyIds.has(pc.copyId)) {
        additions.push(pc);
        copyIds.add(pc.copyId);
        parentCopiesMerged++;
      }
    }
    if (additions.length > 0) {
      saveCopiesLog([...additions, ...localCopies]);
    }
  }

  // Merge incoming activity log entries & update sender copy's follow-up timestamp
  let activityEntriesMerged = 0;
  if (Array.isArray(incoming.activityLog) && incoming.activityLog.length > 0) {
    const localAct = loadCopyActivityLog();
    const actIds = new Set(localAct.map((a) => a.id));
    const newActs: CopyActivityEntry[] = [];
    for (const entry of incoming.activityLog) {
      if (entry && entry.id && !actIds.has(entry.id)) {
        newActs.push(entry);
        actIds.add(entry.id);
        activityEntriesMerged++;
      }
    }
    if (newActs.length > 0) {
      saveCopyActivityLog([...newActs, ...localAct].sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')));
    }
  }

  const syncedAt = new Date().toISOString();
  setLastSyncAt(syncedAt);

  // Update matching copy record's lastFollowUpAt & attach activity summary
  if (incoming.senderCopyId && incoming.senderCopyId !== 'MAIN_CENTER') {
    const list = loadCopiesLog();
    const next = list.map((c) => {
      if (c.copyId !== incoming.senderCopyId) return c;
      const mergedAct = [...(incoming.activityLog || []), ...(c.activityLog || [])];
      const seen = new Set<string>();
      const deduped = mergedAct.filter((a) => {
        if (!a?.id || seen.has(a.id)) return false;
        seen.add(a.id);
        return true;
      });
      return {
        ...c,
        lastFollowUpAt: syncedAt,
        activityLog: deduped.slice(0, 120),
      };
    });
    saveCopiesLog(next);
  }

  appendCopyActivity({
    copyId: incoming.senderCopyId || 'SYNC',
    copyNumber: incoming.senderCopyNumber || '-',
    actorName: incoming.senderName || 'مزامنة',
    actorRole: incoming.senderCopyType || 'main_center',
    action: 'استقبال مزامنة ذكية',
    details: `جديد: ${addedCount} · تحديث: ${updatedCount} · تعارض: ${conflicts.length} · نسخ أولياء أمور: ${parentCopiesMerged}`,
  });

  return {
    syncedAt,
    sourceCopyLabel,
    addedCount,
    updatedCount,
    skippedCount,
    conflictCount: conflicts.length,
    conflicts,
    parentCopiesMerged,
    activityEntriesMerged,
  };
}

export async function restorePreSyncBackup(): Promise<{ restored: boolean; recordCount?: number; error?: string }> {
  try {
    const raw = localStorage.getItem(PRE_SYNC_BACKUP_KEY);
    if (!raw) {
      return { restored: false, error: 'لا توجد نسخة احتياطية محفوظة قبل آخر مزامنة.' };
    }
    const parsed = JSON.parse(raw) as BackupPayload;
    const { recordCount } = await importFullBackupPayload(parsed);
    return { restored: true, recordCount };
  } catch (err) {
    return {
      restored: false,
      error: err instanceof Error ? err.message : 'تعذر استعادة البيانات قبل المزامنة.',
    };
  }
}
