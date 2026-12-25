import type {
  ActivityBankRecord,
  AuditLogRecord,
  AutofillConfirmationRequest,
  BackupPayload,
  BaseEntityRecord,
  ChildIndependentProgramCopy,
  ChildIndependentTestCopy,
  ChildRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  DailyAutoBackupRecord,
  GoalOptionItem,
  ProgramGoalActivity,
  RehabProgramRecord,
  RehabTestRecord,
  RolePermissionConfig,
  RolePermissionsMap,
  ScreenId,
  SystemSettings,
  TableName,
  UserRoleId,
} from '../types/system';
import { getLocalDateKey, normalizeArabic, smartSearch, validateTripleName } from './arabicUtils';
import { recordAutoSaveTimestamp, validateBackupPayload } from './backupManager';
import {
  exportCopyCenterBackupData,
  importCopyCenterBackupData,
} from './copyCenterEngine';
import { ALL_21_TABLES } from './navigation';
import {
  getChildrenWithoutSessionFor14Days,
  getTomorrowSessionReminders,
} from './sessionEngine';
import { generateWeeklyAutoCaseReports } from './reportsEngine';

const DB_NAME = 'RehabCenterDB';
const DB_VERSION = 1;

const SETTINGS_STORAGE_KEY = 'rehab_settings_v1';
const CUSTOM_FIELDS_STORAGE_KEY = 'rehab_custom_fields_v1';
const CUSTOM_FIELD_VALUES_STORAGE_KEY = 'rehab_custom_field_values_v1';
const AUTOFILL_HISTORY_STORAGE_KEY = 'rehab_autofill_history_v1';
const DAILY_BACKUP_STORAGE_KEY = 'rehab_daily_auto_backup_v1';

export const DEFAULT_SETTINGS: SystemSettings = {
  centerName: 'مركز التأهيل المتكامل',
  logoDataUrl: '',
  address: '',
  phone: '',
  whatsapp: '',
  email: '',
  primaryColor: '#0f766e',
  secondaryColor: '#1e293b',
  systemLanguage: 'ar',
  reportIncludeHijri: false,
  currency: 'جنيه مصري',
  workStart: '09:00',
  workEnd: '17:00',
  workingDays: ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday'],
  offDays: ['friday'],
  defaultSessionDuration: 45,
  paymentMethods: [
    { id: 'cash', label: 'نقدي', enabled: true },
    { id: 'monthly', label: 'شهري', enabled: true },
    { id: 'prepaid_sessions', label: 'مقدم عدد جلسات', enabled: true },
    { id: 'vodafone_cash', label: 'فودافون كاش', enabled: true },
    { id: 'visa', label: 'فيزا', enabled: true },
    { id: 'instapay', label: 'انستاباي', enabled: true },
    { id: 'bank_transfer', label: 'تحويل بنكي', enabled: true },
    { id: 'installments', label: 'تقسيط', enabled: true },
    { id: 'free', label: 'مجاناً', enabled: true },
  ],
  fontSize: 'medium',
  notificationToggles: {
    welcome: true,
    appointmentReminder: true,
    weeklyReport: true,
    paymentNotice: true,
    sessionChange: true,
  },
  autoAlertToggles: {
    tomorrowSession: true,
    cancelledSession: true,
    overdueInstallment: true,
    readyReport: true,
    childBirthday: true,
    lowPackage: true,
    inactive14Days: true,
    subscriptionEnded: true,
    planExpiring7Days: true,
    certificateExpiring30Days: true,
  },
  weeklyAutoSendDay: 'thursday',
  welcomeMessage: '',
  appointmentReminderMessage: '',
  weeklyReportMessage: '',
  birthdayMessage: '',
  absenceMessage: '',
  rescheduleMessage: '',
  installmentReminderMessage: '',
  goalAchievedMessage: '',
  customWhatsappTemplates: [],
  recipientMode: 'parent_only',
  sendTiming: 'before_24h',
  sendClockTime: '10:00',
  activeUserRole: 'manager',
  activeActorName: 'المدير العام',
  rolePermissions: {
    manager: {
      canViewAllChildren: true,
      canEditChildren: true,
      canViewFinance: true,
      canEditFinance: true,
      canViewMedicalReports: true,
      canEditMedicalReports: true,
      canViewAttendance: true,
      canEditAttendance: true,
      canEditSettings: true,
    },
    specialist: {
      canViewAllChildren: true,
      canEditChildren: true,
      canViewFinance: false,
      canEditFinance: false,
      canViewMedicalReports: true,
      canEditMedicalReports: true,
      canViewAttendance: true,
      canEditAttendance: true,
      canEditSettings: false,
    },
    reception: {
      canViewAllChildren: true,
      canEditChildren: true,
      canViewFinance: true,
      canEditFinance: true,
      canViewMedicalReports: false,
      canEditMedicalReports: false,
      canViewAttendance: true,
      canEditAttendance: true,
      canEditSettings: false,
    },
    parent: {
      canViewAllChildren: false,
      canEditChildren: false,
      canViewFinance: false,
      canEditFinance: false,
      canViewMedicalReports: false,
      canEditMedicalReports: false,
      canViewAttendance: false,
      canEditAttendance: false,
      canEditSettings: false,
    },
  },
  autoBackupEnabled: true,
  autoBackupTime: '23:00',
  monthlyAutoReportEnabled: false,
  monthlyAutoReportDay: 1,
};

export const ROLE_LABELS: Record<UserRoleId, string> = {
  manager: 'مدير',
  specialist: 'أخصائي',
  reception: 'استقبال',
  parent: 'ولي أمر',
};

export function hasRolePermission(
  settings: SystemSettings,
  key: keyof RolePermissionConfig
): boolean {
  const role: UserRoleId = settings.activeUserRole ?? 'manager';
  if (role === 'manager') return true;
  const perms = settings.rolePermissions?.[role] ?? DEFAULT_SETTINGS.rolePermissions![role];
  return Boolean(perms?.[key]);
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    if (
      key === SETTINGS_STORAGE_KEY ||
      key === CUSTOM_FIELDS_STORAGE_KEY ||
      key === CUSTOM_FIELD_VALUES_STORAGE_KEY ||
      key === DAILY_BACKUP_STORAGE_KEY
    ) {
      recordAutoSaveTimestamp();
    }
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): SystemSettings {
  const stored = safeReadJson<Partial<SystemSettings>>(SETTINGS_STORAGE_KEY, {});
  const storedPm = Array.isArray(stored.paymentMethods) ? stored.paymentMethods : [];
  const storedByLabel = new Map(storedPm.map((pm) => [pm.label, pm]));
  const orderedStandard = DEFAULT_SETTINGS.paymentMethods.map((defPm) => {
    const existing = storedByLabel.get(defPm.label) ?? storedPm.find((s) => s.id === defPm.id);
    return existing ? { ...defPm, enabled: existing.enabled } : defPm;
  });
  const standardLabels = new Set(DEFAULT_SETTINGS.paymentMethods.map((d) => d.label));
  const customPm = storedPm.filter((pm) => !standardLabels.has(pm.label));

  const defPerms = DEFAULT_SETTINGS.rolePermissions!;
  const stPerms = (stored.rolePermissions ?? {}) as Partial<RolePermissionsMap>;

  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    notificationToggles: {
      ...DEFAULT_SETTINGS.notificationToggles,
      ...(stored.notificationToggles ?? {}),
    },
    autoAlertToggles: {
      ...DEFAULT_SETTINGS.autoAlertToggles!,
      ...(stored.autoAlertToggles ?? {}),
    },
    rolePermissions: {
      manager: { ...defPerms.manager, ...(stPerms.manager ?? {}) },
      specialist: { ...defPerms.specialist, ...(stPerms.specialist ?? {}) },
      reception: { ...defPerms.reception, ...(stPerms.reception ?? {}) },
      parent: { ...defPerms.parent, ...(stPerms.parent ?? {}) },
    },
    customWhatsappTemplates: Array.isArray(stored.customWhatsappTemplates)
      ? stored.customWhatsappTemplates
      : [],
    paymentMethods: [...orderedStandard, ...customPm],
    workingDays: Array.isArray(stored.workingDays)
      ? stored.workingDays
      : DEFAULT_SETTINGS.workingDays,
    offDays: Array.isArray(stored.offDays) ? stored.offDays : DEFAULT_SETTINGS.offDays,
  };
}

export function saveSettings(settings: SystemSettings): boolean {
  return safeWriteJson(SETTINGS_STORAGE_KEY, settings);
}

export function loadCustomFields(): CustomFieldDefinition[] {
  return safeReadJson<CustomFieldDefinition[]>(CUSTOM_FIELDS_STORAGE_KEY, []);
}

export function saveCustomFields(fields: CustomFieldDefinition[]): boolean {
  return safeWriteJson(CUSTOM_FIELDS_STORAGE_KEY, fields);
}

export function loadCustomFieldValues(): CustomFieldValueRecord[] {
  return safeReadJson<CustomFieldValueRecord[]>(CUSTOM_FIELD_VALUES_STORAGE_KEY, []);
}

export function saveCustomFieldValues(values: CustomFieldValueRecord[]): boolean {
  return safeWriteJson(CUSTOM_FIELD_VALUES_STORAGE_KEY, values);
}

export function loadAutofillHistory(): Record<string, string[]> {
  return safeReadJson<Record<string, string[]>>(AUTOFILL_HISTORY_STORAGE_KEY, {});
}

export function recordAutofillValue(fieldKey: string, value: string): void {
  const trimmed = value.trim();
  if (!trimmed) return;
  const history = loadAutofillHistory();
  const existing = history[fieldKey] ?? [];
  const deduped = [trimmed, ...existing.filter((item) => item !== trimmed)].slice(0, 15);
  history[fieldKey] = deduped;
  safeWriteJson(AUTOFILL_HISTORY_STORAGE_KEY, history);
}

/**
 * Global smart autofill:
 * Retrieves previously saved value for `fieldKey`.
 * If `currentValue` already has manual content, it NEVER overwrites it without confirmation.
 */
export function smartAutofill(
  fieldKey: string,
  fieldLabel: string,
  currentValue: string,
  onRequestConfirm: (req: AutofillConfirmationRequest) => void,
  onApply: (value: string) => void
): { status: 'applied' | 'needs_confirmation' | 'no_history' } {
  const history = loadAutofillHistory();
  const candidates = history[fieldKey] ?? [];
  if (candidates.length === 0) {
    return { status: 'no_history' };
  }

  const suggestedValue = candidates[0];
  if (currentValue.trim() === '') {
    onApply(suggestedValue);
    return { status: 'applied' };
  }

  if (currentValue.trim() === suggestedValue) {
    return { status: 'applied' };
  }

  onRequestConfirm({
    fieldKey,
    fieldLabel,
    currentValue,
    suggestedValue,
    onConfirm: onApply,
  });
  return { status: 'needs_confirmation' };
}

/**
 * Global function to append a custom field to any screen/tab without deleting old fields.
 */
export function addCustomFieldToTab(
  input: Omit<CustomFieldDefinition, 'id' | 'createdAt'>
): CustomFieldDefinition[] {
  const existing = loadCustomFields();
  const newField: CustomFieldDefinition = {
    ...input,
    id: `cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  const updated = [...existing, newField];
  saveCustomFields(updated);
  return updated;
}

// --- IndexedDB Layer for the 21 Empty Tables ---

let dbInstancePromise: Promise<IDBDatabase | null> | null = null;
const memoryFallbackTables: Record<TableName, BaseEntityRecord[]> = ALL_21_TABLES.reduce(
  (acc, t) => {
    acc[t.name] = [];
    return acc;
  },
  {} as Record<TableName, BaseEntityRecord[]>
);

export function openRehabDatabase(): Promise<IDBDatabase | null> {
  if (dbInstancePromise) return dbInstancePromise;

  dbInstancePromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        for (const table of ALL_21_TABLES) {
          if (!db.objectStoreNames.contains(table.name)) {
            db.createObjectStore(table.name, { keyPath: 'id' });
          }
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbInstancePromise;
}

export async function getTableRecords<T extends BaseEntityRecord = BaseEntityRecord>(
  tableName: TableName
): Promise<T[]> {
  const db = await openRehabDatabase();
  if (!db) {
    return (memoryFallbackTables[tableName] as T[]) ?? [];
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(tableName, 'readonly');
      const store = tx.objectStore(tableName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function getSingleRecordDirect<T extends BaseEntityRecord>(
  tableName: TableName,
  id: string
): Promise<T | null> {
  const db = await openRehabDatabase();
  if (!db) {
    return ((memoryFallbackTables[tableName] as T[]) ?? []).find((r) => r.id === id) ?? null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(tableName, 'readonly');
      const req = tx.objectStore(tableName).get(id);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeRecordDirect<T extends BaseEntityRecord>(
  tableName: TableName,
  record: T
): Promise<void> {
  const db = await openRehabDatabase();
  if (!db) {
    const list = memoryFallbackTables[tableName];
    const idx = list.findIndex((r) => r.id === record.id);
    if (idx >= 0) list[idx] = record;
    else list.push(record);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(tableName, 'readwrite');
    const store = tx.objectStore(tableName);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function summarizeRecordChanges(
  oldRec: BaseEntityRecord | null,
  newRec: BaseEntityRecord
): { actionLabel: string; oldSummary: string; newSummary: string } {
  const label = String(
    newRec.fullName ?? newRec.name ?? newRec.title ?? newRec.childName ?? newRec.id
  );
  if (!oldRec) {
    return {
      actionLabel: 'إضافة جديدة',
      oldSummary: 'لا يوجد سجل سابق',
      newSummary: label,
    };
  }
  if (!oldRec.archived && newRec.archived) {
    return {
      actionLabel: 'أرشفة سجل',
      oldSummary: `${label} (نشط)`,
      newSummary: `${label} (مؤرشف)`,
    };
  }
  if (oldRec.archived && !newRec.archived) {
    return {
      actionLabel: 'استعادة من الأرشيف',
      oldSummary: `${label} (مؤرشف)`,
      newSummary: `${label} (نشط)`,
    };
  }
  const ignoreKeys = new Set([
    'updatedAt',
    'createdAt',
    'independentPrograms',
    'independentTests',
    'attachments',
    'attendanceLogs',
    'paymentsLogs',
    'dailyScheduleItems',
    'visits',
    'goals',
    'stages',
    'questions',
    'questionsSnapshot',
    'genericAnswers',
    'blafDomains',
    'editedTexts',
    'certificates',
  ]);
  const oldParts: string[] = [];
  const newParts: string[] = [];
  const keys = new Set([...Object.keys(oldRec), ...Object.keys(newRec)]);
  for (const key of keys) {
    if (ignoreKeys.has(key)) continue;
    const ov = oldRec[key];
    const nv = newRec[key];
    if (JSON.stringify(ov) !== JSON.stringify(nv)) {
      const oText = typeof ov === 'object' ? '...' : String(ov ?? '-');
      const nText = typeof nv === 'object' ? '...' : String(nv ?? '-');
      oldParts.push(`${key}: ${oText.slice(0, 40)}`);
      newParts.push(`${key}: ${nText.slice(0, 40)}`);
      if (oldParts.length >= 4) break;
    }
  }
  return {
    actionLabel: 'تعديل بيانات',
    oldSummary: oldParts.length > 0 ? oldParts.join(' | ') : `${label} (قبل التعديل)`,
    newSummary: newParts.length > 0 ? newParts.join(' | ') : `${label} (بعد التعديل)`,
  };
}

export async function recordSettingsAudit(
  actionLabel: string,
  oldSummary: string,
  newSummary: string
): Promise<void> {
  try {
    const settings = loadSettings();
    const now = new Date().toISOString();
    const role = settings.activeUserRole ?? 'manager';
    const entry: AuditLogRecord = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now,
      updatedAt: now,
      recordType: 'audit_log',
      actorRole: role,
      actorName: settings.activeActorName?.trim() || ROLE_LABELS[role],
      actionLabel,
      tableName: 'settings',
      entityId: 'system_settings',
      entityLabel: 'إعدادات النظام',
      oldSummary,
      newSummary,
    };
    await writeRecordDirect('entities', entry);
  } catch {
    // Non-blocking audit log
  }
}

export async function putTableRecord<T extends BaseEntityRecord>(
  tableName: TableName,
  record: T
): Promise<void> {
  const recType = (record as { recordType?: string }).recordType;
  const skipAudit =
    recType === 'audit_log' || recType === 'alert_read_state' || tableName === 'reports';

  let oldSnapshot: BaseEntityRecord | null = null;
  if (!skipAudit) {
    oldSnapshot = await getSingleRecordDirect(tableName, record.id);
  }

  await writeRecordDirect(tableName, record);
  recordAutoSaveTimestamp();

  if (!skipAudit) {
    try {
      const settings = loadSettings();
      const role = settings.activeUserRole ?? 'manager';
      const tableMeta = ALL_21_TABLES.find((t) => t.name === tableName);
      const summary = summarizeRecordChanges(oldSnapshot, record);
      const now = new Date().toISOString();
      const entry: AuditLogRecord = {
        id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: now,
        updatedAt: now,
        recordType: 'audit_log',
        actorRole: role,
        actorName: settings.activeActorName?.trim() || ROLE_LABELS[role],
        actionLabel: `${summary.actionLabel} — ${tableMeta?.arabicLabel ?? tableName}`,
        tableName,
        entityId: record.id,
        entityLabel: String(
          record.fullName ?? record.name ?? record.title ?? record.childName ?? record.id
        ),
        oldSummary: summary.oldSummary,
        newSummary: summary.newSummary,
      };
      await writeRecordDirect('entities', entry);
    } catch {
      // Non-blocking audit log
    }
  }
}

export async function getAllTableCounts(): Promise<Record<TableName, number>> {
  const counts = {} as Record<TableName, number>;
  const db = await openRehabDatabase();

  if (!db) {
    for (const table of ALL_21_TABLES) {
      counts[table.name] = memoryFallbackTables[table.name].length;
    }
    return counts;
  }

  await Promise.all(
    ALL_21_TABLES.map(
      (table) =>
        new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(table.name, 'readonly');
            const store = tx.objectStore(table.name);
            const req = store.count();
            req.onsuccess = () => {
              counts[table.name] = req.result;
              resolve();
            };
            req.onerror = () => {
              counts[table.name] = 0;
              resolve();
            };
          } catch {
            counts[table.name] = 0;
            resolve();
          }
        })
    )
  );

  return counts;
}

export async function exportAllTablesData(): Promise<Record<TableName, BaseEntityRecord[]>> {
  const tables = {} as Record<TableName, BaseEntityRecord[]>;
  for (const table of ALL_21_TABLES) {
    tables[table.name] = await getTableRecords(table.name);
  }
  return tables;
}

export async function restoreAllTablesData(
  tables: Partial<Record<TableName, BaseEntityRecord[]>>
): Promise<void> {
  const db = await openRehabDatabase();
  for (const table of ALL_21_TABLES) {
    const incoming = Array.isArray(tables[table.name]) ? tables[table.name]! : [];
    if (!db) {
      memoryFallbackTables[table.name] = [...incoming];
      continue;
    }

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(table.name, 'readwrite');
      const store = tx.objectStore(table.name);
      store.clear();
      for (const item of incoming) {
        if (item && typeof item.id === 'string') {
          store.put(item);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

// --- Core Domain Rules Baked into Phase 0 Foundation ---

/**
 * Generates unique sequential child codes: C-001, C-002, ...
 */
export function generateNextChildCode(existingChildren: ChildRecord[]): string {
  let maxNumber = 0;
  for (const child of existingChildren) {
    const match = /^C-(\d+)$/i.exec(child.code ?? '');
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxNumber) maxNumber = num;
    }
  }
  return `C-${String(maxNumber + 1).padStart(3, '0')}`;
}

/**
 * Enforces:
 * - Full triple name (no abbreviations/dots)
 * - Similar names allowed, distinguished by code + birthDate + motherName
 * - Exact duplicate of same child blocked
 */
export function validateChildIdentity(
  fullName: string,
  birthDate: string,
  motherName: string,
  existingChildren: ChildRecord[]
): { valid: boolean; reason?: string } {
  const nameCheck = validateTripleName(fullName);
  if (!nameCheck.valid) return nameCheck;

  const normName = normalizeArabic(fullName);
  const normMother = normalizeArabic(motherName);

  const exactDuplicate = existingChildren.find(
    (c) =>
      normalizeArabic(c.fullName) === normName &&
      c.birthDate === birthDate &&
      normalizeArabic(c.motherName) === normMother
  );

  if (exactDuplicate) {
    return {
      valid: false,
      reason: `يوجد طفل مسجل بنفس الاسم وتاريخ الميلاد واسم الأم بالكود ${exactDuplicate.code}.`,
    };
  }

  return { valid: true };
}

/**
 * Rule 14: Never permanently delete a test, program, or activity from public library — archive only.
 */
export async function archiveLibraryItem(
  table: 'program_library' | 'test_library' | 'activity_bank',
  id: string
): Promise<boolean> {
  const items = await getTableRecords(table);
  const target = items.find((item) => item.id === id);
  if (!target) return false;
  await putTableRecord(table, {
    ...target,
    archived: true,
    updatedAt: new Date().toISOString(),
  });
  return true;
}

export async function restoreLibraryItem(
  table: 'program_library' | 'test_library' | 'activity_bank',
  id: string
): Promise<boolean> {
  const items = await getTableRecords(table);
  const target = items.find((item) => item.id === id);
  if (!target) return false;
  await putTableRecord(table, {
    ...target,
    archived: false,
    updatedAt: new Date().toISOString(),
  });
  return true;
}

/**
 * Rule 16: Cloning a program for a child creates a completely independent copy.
 */
export function cloneProgramForChild<T extends Record<string, unknown>>(
  libraryProgram: T,
  childCode: string
): T & BaseEntityRecord {
  const deepClone = JSON.parse(JSON.stringify(libraryProgram)) as T;
  const now = new Date().toISOString();
  return {
    ...deepClone,
    id: `plan_${childCode}_${Date.now()}`,
    sourceProgramId: (libraryProgram as { id?: string }).id ?? '',
    childCode,
    isIndependentCopy: true,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Rule 17: Importing a test never overwrites an existing test; warns on duplicate name.
 */
export function checkImportedTestDuplicate(
  incomingName: string,
  existingTests: BaseEntityRecord[]
): { isDuplicate: boolean; matchedName?: string } {
  const normIncoming = normalizeArabic(incomingName);
  const hit = existingTests.find(
    (t) => normalizeArabic(String(t.name ?? t.title ?? '')) === normIncoming
  );
  if (hit) {
    return {
      isDuplicate: true,
      matchedName: String(hit.name ?? hit.title ?? ''),
    };
  }
  return { isDuplicate: false };
}

// --- Backup & Daily Auto-Backup ---

export async function createFullBackupPayload(): Promise<BackupPayload> {
  const tables = await exportAllTablesData();
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    customFields: loadCustomFields(),
    customFieldValues: loadCustomFieldValues(),
    autofillHistory: loadAutofillHistory(),
    tables,
    copyCenter: exportCopyCenterBackupData(),
  };
}

export async function importFullBackupPayload(payload: BackupPayload): Promise<{ recordCount: number }> {
  const check = validateBackupPayload(payload);
  if (!check.valid || !check.payload) {
    throw new Error(check.error || 'ملف النسخة الاحتياطية غير صالح أو غير مكتمل.');
  }
  const validPayload = check.payload;

  // Restore IndexedDB tables first before committing localStorage settings
  await restoreAllTablesData(validPayload.tables);

  saveSettings({ ...DEFAULT_SETTINGS, ...validPayload.settings });
  if (Array.isArray(validPayload.customFields)) {
    saveCustomFields(validPayload.customFields);
  }
  if (Array.isArray(validPayload.customFieldValues)) {
    saveCustomFieldValues(validPayload.customFieldValues);
  }
  if (validPayload.autofillHistory && typeof validPayload.autofillHistory === 'object') {
    safeWriteJson(AUTOFILL_HISTORY_STORAGE_KEY, validPayload.autofillHistory);
  }
  if (validPayload.copyCenter) {
    importCopyCenterBackupData(validPayload.copyCenter);
  }
  recordAutoSaveTimestamp();
  try {
    await ensureDailyAutoBackup(true);
  } catch {
    // Non-blocking snapshot refresh after successful import
  }
  return { recordCount: check.recordCount ?? 0 };
}

export function getDailyAutoBackup(): DailyAutoBackupRecord | null {
  return safeReadJson<DailyAutoBackupRecord | null>(DAILY_BACKUP_STORAGE_KEY, null);
}

export async function ensureDailyAutoBackup(force = false): Promise<DailyAutoBackupRecord> {
  const todayKey = getLocalDateKey(new Date());
  const existing = getDailyAutoBackup();
  if (!force && existing && existing.dateKey === todayKey) {
    return existing;
  }
  const payload = await createFullBackupPayload();
  const record: DailyAutoBackupRecord = {
    dateKey: todayKey,
    savedAt: new Date().toISOString(),
    payload,
  };
  safeWriteJson(DAILY_BACKUP_STORAGE_KEY, record);
  return record;
}

export async function checkScheduledDailyBackup(settings: SystemSettings): Promise<DailyAutoBackupRecord | null> {
  if (settings.autoBackupEnabled === false) return getDailyAutoBackup();
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const targetTime = settings.autoBackupTime || '23:00';
  const todayKey = getLocalDateKey(now);
  const existing = getDailyAutoBackup();
  if (!existing || (existing.dateKey !== todayKey && hhmm >= targetTime)) {
    return ensureDailyAutoBackup(true);
  }
  return existing;
}

// --- Phase 1: Library <-> Child & Activity <-> Goal Independent Copy Engine ---

/**
 * Collects all goals from both the `goals` table and active `program_library` stages.
 */
export async function getAllGoalsIndex(): Promise<GoalOptionItem[]> {
  const [standaloneGoals, programs] = await Promise.all([
    getTableRecords<BaseEntityRecord>('goals'),
    getTableRecords<RehabProgramRecord>('program_library'),
  ]);

  const result: GoalOptionItem[] = [];
  const seenIds = new Set<string>();

  for (const prog of programs) {
    if (prog.archived) continue;
    for (const stage of prog.stages ?? []) {
      for (const goal of stage.goals ?? []) {
        if (!goal.id || seenIds.has(goal.id)) continue;
        seenIds.add(goal.id);
        result.push({
          id: goal.id,
          title: goal.title,
          programId: prog.id,
          programName: prog.name,
        });
      }
    }
  }

  for (const g of standaloneGoals) {
    if (g.archived || seenIds.has(g.id)) continue;
    seenIds.add(g.id);
    result.push({
      id: g.id,
      title: String(g.title ?? g.name ?? ''),
      programId: typeof g.programId === 'string' ? g.programId : undefined,
      programName: typeof g.programName === 'string' ? g.programName : undefined,
    });
  }

  return result;
}

/**
 * Rule 16: Copies a rehabilitation program into a child's file as a completely independent copy.
 * Edits in the child's copy never mutate the public library program.
 */
export async function copyProgramToChild(
  programId: string,
  childId: string
): Promise<{ success: boolean; message: string; copy?: ChildIndependentProgramCopy }> {
  const [programs, children] = await Promise.all([
    getTableRecords<RehabProgramRecord>('program_library'),
    getTableRecords<ChildRecord>('children'),
  ]);

  const sourceProgram = programs.find((p) => p.id === programId);
  if (!sourceProgram) {
    return { success: false, message: 'البرنامج غير موجود في المكتبة.' };
  }

  const targetChild = children.find((c) => c.id === childId || c.code === childId);
  if (!targetChild) {
    return { success: false, message: 'لم يتم العثور على ملف الطفل المحدد.' };
  }

  const now = new Date().toISOString();
  const deepStages = JSON.parse(JSON.stringify(sourceProgram.stages ?? []));
  const deepCustomFields = JSON.parse(JSON.stringify(sourceProgram.customFields ?? []));

  const independentCopy: ChildIndependentProgramCopy = {
    copyId: `cprog_${targetChild.code}_${Date.now()}`,
    sourceProgramId: sourceProgram.id,
    childId: targetChild.id,
    childCode: targetChild.code,
    name: sourceProgram.name,
    description: sourceProgram.description,
    category: sourceProgram.category,
    stages: deepStages,
    customFields: deepCustomFields,
    copiedAt: now,
    isIndependentCopy: true,
  };

  const existingCopies = Array.isArray(targetChild.independentPrograms)
    ? (targetChild.independentPrograms as ChildIndependentProgramCopy[])
    : [];

  await putTableRecord('children', {
    ...targetChild,
    independentPrograms: [...existingCopies, independentCopy],
    updatedAt: now,
  });

  await putTableRecord('plans', {
    id: independentCopy.copyId,
    childId: targetChild.id,
    childCode: targetChild.code,
    childName: targetChild.fullName,
    sourceProgramId: sourceProgram.id,
    title: sourceProgram.name,
    description: sourceProgram.description,
    category: sourceProgram.category,
    stages: deepStages,
    customFields: deepCustomFields,
    isIndependentCopy: true,
    createdAt: now,
    updatedAt: now,
  });

  return {
    success: true,
    message: `تم نسخ البرنامج "${sourceProgram.name}" كنسخة مستقلة في ملف الطفل ${targetChild.fullName} (${targetChild.code}).`,
    copy: independentCopy,
  };
}

/**
 * Copies a test/scale into a child's file as an independent copy.
 */
export async function copyTestToChild(
  testId: string,
  childId: string
): Promise<{ success: boolean; message: string; copy?: ChildIndependentTestCopy }> {
  const [tests, children] = await Promise.all([
    getTableRecords<RehabTestRecord>('test_library'),
    getTableRecords<ChildRecord>('children'),
  ]);

  const sourceTest = tests.find((t) => t.id === testId);
  if (!sourceTest) {
    return { success: false, message: 'الاختبار غير موجود في المكتبة.' };
  }

  const targetChild = children.find((c) => c.id === childId || c.code === childId);
  if (!targetChild) {
    return { success: false, message: 'لم يتم العثور على ملف الطفل المحدد.' };
  }

  const now = new Date().toISOString();
  const deepQuestions = JSON.parse(JSON.stringify(sourceTest.questions ?? []));

  const independentCopy: ChildIndependentTestCopy = {
    copyId: `ctest_${targetChild.code}_${Date.now()}`,
    sourceTestId: sourceTest.id,
    childId: targetChild.id,
    childCode: targetChild.code,
    name: sourceTest.name,
    description: sourceTest.description,
    category: sourceTest.category,
    questionCount: sourceTest.questionCount,
    scoringMethod: sourceTest.scoringMethod,
    questions: deepQuestions,
    copiedAt: now,
    isIndependentCopy: true,
  };

  const existingCopies = Array.isArray(targetChild.independentTests)
    ? (targetChild.independentTests as ChildIndependentTestCopy[])
    : [];

  await putTableRecord('children', {
    ...targetChild,
    independentTests: [...existingCopies, independentCopy],
    updatedAt: now,
  });

  await putTableRecord('assessments', {
    id: independentCopy.copyId,
    childId: targetChild.id,
    childCode: targetChild.code,
    childName: targetChild.fullName,
    sourceTestId: sourceTest.id,
    name: sourceTest.name,
    description: sourceTest.description,
    category: sourceTest.category,
    questionCount: sourceTest.questionCount,
    scoringMethod: sourceTest.scoringMethod,
    questions: deepQuestions,
    isIndependentCopy: true,
    createdAt: now,
    updatedAt: now,
  });

  return {
    success: true,
    message: `تم نسخ الاختبار "${sourceTest.name}" كنسخة مستقلة في ملف الطفل ${targetChild.fullName} (${targetChild.code}).`,
    copy: independentCopy,
  };
}

/**
 * Copies an activity from the Activity Bank into a target Goal as an independent activity instance.
 */
export async function copyActivityToGoal(
  activityId: string,
  goalId: string
): Promise<{ success: boolean; message: string }> {
  const [activities, programs, standaloneGoals] = await Promise.all([
    getTableRecords<ActivityBankRecord>('activity_bank'),
    getTableRecords<RehabProgramRecord>('program_library'),
    getTableRecords<BaseEntityRecord>('goals'),
  ]);

  const sourceActivity = activities.find((a) => a.id === activityId);
  if (!sourceActivity) {
    return { success: false, message: 'النشاط غير موجود في بنك الأنشطة.' };
  }

  const now = new Date().toISOString();
  const clonedActivity: ProgramGoalActivity = {
    id: `gact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: sourceActivity.name,
    tools: sourceActivity.tools,
    duration: sourceActivity.duration,
    executionMethod: sourceActivity.executionMethod,
    notes: sourceActivity.notes,
    sourceActivityId: sourceActivity.id,
  };

  for (const prog of programs) {
    let foundInProg = false;
    const updatedStages = (prog.stages ?? []).map((stage) => ({
      ...stage,
      goals: (stage.goals ?? []).map((goal) => {
        if (goal.id !== goalId) return goal;
        foundInProg = true;
        return {
          ...goal,
          activities: [...(goal.activities ?? []), clonedActivity],
        };
      }),
    }));

    if (foundInProg) {
      await putTableRecord('program_library', {
        ...prog,
        stages: updatedStages,
        updatedAt: now,
      });
      return {
        success: true,
        message: `تم نسخ النشاط "${sourceActivity.name}" إلى الهدف بنجاح.`,
      };
    }
  }

  const targetStandaloneGoal = standaloneGoals.find((g) => g.id === goalId);
  if (targetStandaloneGoal) {
    const existingActs = Array.isArray(targetStandaloneGoal.activities)
      ? (targetStandaloneGoal.activities as ProgramGoalActivity[])
      : [];
    await putTableRecord('goals', {
      ...targetStandaloneGoal,
      activities: [...existingActs, clonedActivity],
      updatedAt: now,
    });
    return {
      success: true,
      message: `تم نسخ النشاط "${sourceActivity.name}" إلى الهدف بنجاح.`,
    };
  }

  return { success: false, message: 'لم يتم العثور على الهدف المحدد.' };
}

// --- Phase 2: Archive/Restore & Child File Isolation Helpers ---

export async function archiveRecord(table: TableName, id: string): Promise<boolean> {
  const items = await getTableRecords(table);
  const target = items.find((item) => item.id === id);
  if (!target) return false;
  await putTableRecord(table, {
    ...target,
    archived: true,
    updatedAt: new Date().toISOString(),
  });
  return true;
}

export async function restoreRecord(table: TableName, id: string): Promise<boolean> {
  const items = await getTableRecords(table);
  const target = items.find((item) => item.id === id);
  if (!target) return false;
  await putTableRecord(table, {
    ...target,
    archived: false,
    updatedAt: new Date().toISOString(),
  });
  return true;
}

async function deleteScopedCopyRecord(
  table: 'plans' | 'assessments',
  id: string
): Promise<void> {
  const db = await openRehabDatabase();
  if (!db) {
    memoryFallbackTables[table] = memoryFallbackTables[table].filter((r) => r.id !== id);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Rule 15: Removing a test from a child's file NEVER removes it from test_library.
 */
export async function removeTestFromChildFile(
  childId: string,
  copyId: string
): Promise<boolean> {
  const children = await getTableRecords<ChildRecord>('children');
  const child = children.find((c) => c.id === childId);
  if (!child) return false;

  const existingTests = Array.isArray(child.independentTests)
    ? (child.independentTests as ChildIndependentTestCopy[])
    : [];

  await putTableRecord('children', {
    ...child,
    independentTests: existingTests.filter((t) => t.copyId !== copyId),
    updatedAt: new Date().toISOString(),
  });
  await deleteScopedCopyRecord('assessments', copyId);
  return true;
}

/**
 * Rule 15: Removing a program from a child's file NEVER removes it from program_library.
 */
export async function removeProgramFromChildFile(
  childId: string,
  copyId: string
): Promise<boolean> {
  const children = await getTableRecords<ChildRecord>('children');
  const child = children.find((c) => c.id === childId);
  if (!child) return false;

  const existingProgs = Array.isArray(child.independentPrograms)
    ? (child.independentPrograms as ChildIndependentProgramCopy[])
    : [];

  await putTableRecord('children', {
    ...child,
    independentPrograms: existingProgs.filter((p) => p.copyId !== copyId),
    updatedAt: new Date().toISOString(),
  });
  await deleteScopedCopyRecord('plans', copyId);
  return true;
}

export function findMatchingOrSimilarChildren<T extends ChildRecord>(
  fullName: string,
  existingChildren: T[],
  excludeId?: string
): { exactMatches: T[]; similarMatches: T[] } {
  const normInput = normalizeArabic(fullName);
  const inputTokens = normInput.split(' ').filter(Boolean);

  const exactMatches: T[] = [];
  const similarMatches: T[] = [];

  for (const child of existingChildren) {
    if (excludeId && child.id === excludeId) continue;
    const normExisting = normalizeArabic(child.fullName);
    if (!normExisting) continue;

    if (normExisting === normInput) {
      exactMatches.push(child);
      continue;
    }

    const existingTokens = normExisting.split(' ').filter(Boolean);
    const shared = inputTokens.filter((t) => existingTokens.includes(t));
    if (shared.length >= 2) {
      similarMatches.push(child);
    }
  }

  return { exactMatches, similarMatches };
}

// Expose global Phase 0 + Phase 1 + Phase 2 engine helpers on window
declare global {
  interface Window {
    RehabEngine?: {
      addCustomFieldToTab: typeof addCustomFieldToTab;
      smartAutofill: typeof smartAutofill;
      smartSearch: typeof smartSearch;
      generateNextChildCode: typeof generateNextChildCode;
      validateChildIdentity: typeof validateChildIdentity;
      archiveLibraryItem: typeof archiveLibraryItem;
      restoreLibraryItem: typeof restoreLibraryItem;
      archiveRecord: typeof archiveRecord;
      restoreRecord: typeof restoreRecord;
      cloneProgramForChild: typeof cloneProgramForChild;
      copyProgramToChild: typeof copyProgramToChild;
      copyTestToChild: typeof copyTestToChild;
      copyActivityToGoal: typeof copyActivityToGoal;
      removeTestFromChildFile: typeof removeTestFromChildFile;
      removeProgramFromChildFile: typeof removeProgramFromChildFile;
      getAllGoalsIndex: typeof getAllGoalsIndex;
      checkImportedTestDuplicate: typeof checkImportedTestDuplicate;
      getChildrenWithoutSessionFor14Days: typeof getChildrenWithoutSessionFor14Days;
      getTomorrowSessionReminders: typeof getTomorrowSessionReminders;
      generateWeeklyAutoCaseReports: typeof generateWeeklyAutoCaseReports;
      allTables: typeof ALL_21_TABLES;
      screens: ScreenId[];
    };
  }
}

export function registerGlobalEngine(): void {
  if (typeof window === 'undefined') return;
  window.RehabEngine = {
    addCustomFieldToTab,
    smartAutofill,
    smartSearch,
    generateNextChildCode,
    validateChildIdentity,
    archiveLibraryItem,
    restoreLibraryItem,
    archiveRecord,
    restoreRecord,
    cloneProgramForChild,
    copyProgramToChild,
    copyTestToChild,
    copyActivityToGoal,
    removeTestFromChildFile,
    removeProgramFromChildFile,
    getAllGoalsIndex,
    checkImportedTestDuplicate,
    getChildrenWithoutSessionFor14Days,
    getTomorrowSessionReminders,
    generateWeeklyAutoCaseReports,
    allTables: ALL_21_TABLES,
    screens: [
      'dashboard',
      'children',
      'assessments',
      'plans',
      'sessions',
      'finance',
      'library',
      'referrals',
      'training',
      'inpatient',
      'staff',
      'reports',
      'notifications_center',
      'attendance',
      'settings',
    ],
  };
}
