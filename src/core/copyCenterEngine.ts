import type {
  BackupPayload,
  BaseEntityRecord,
  CopyActivityEntry,
  CopyCenterBackupData,
  CopyPermissionKey,
  CopyPermissionsMap,
  CopyStatusLabel,
  CopyTypeId,
  CopyUpdateFilePayload,
  GeneratedCopyRecord,
  OptionalUserLoginConfig,
  SystemSettings,
  TableName,
} from '../types/system';
import { getLocalDateKey } from './arabicUtils';
import { recordAutoSaveTimestamp } from './backupManager';
import {
  buildWhatsAppLinks,
  isMobileDevice as sharedIsMobileDevice,
  normalizeWhatsAppPhone,
} from './whatsappLauncher';

export const WA_TEMPLATES_STORAGE_KEY = 'rehab_copy_wa_templates_v1';

export const DEVICE_FP_KEY = 'rehab_device_fp_v1';
export const COPIES_LOG_KEY = 'rehab_copies_log_v1';
export const COPY_ACTIVITY_LOG_KEY = 'rehab_copy_activity_log_v1';
export const DEV_PIN_HASH_KEY = 'rehab_dev_pin_hash_v1';
export const USER_LOGIN_CONFIG_KEY = 'rehab_user_login_v1';
export const LAST_SYNC_AT_KEY = 'rehab_last_sync_at_v1';

export const COPY_TYPE_LABELS: Record<CopyTypeId, string> = {
  main_center: 'نسخة جهاز المركز الأساسي',
  manager: 'نسخة مدير المركز',
  secretary: 'نسخة سكرتارية',
  specialist: 'نسخة أخصائي',
  parent: 'نسخة ولي الأمر',
  trial: 'نسخة تجريبية',
};

export const GENERATABLE_COPY_TYPES: CopyTypeId[] = [
  'manager',
  'secretary',
  'specialist',
  'parent',
  'trial',
];

export const COPY_PERMISSION_LABELS: { key: CopyPermissionKey; label: string }[] = [
  { key: 'viewChildren', label: 'عرض ملفات الأطفال' },
  { key: 'editChildren', label: 'إضافة وتعديل بيانات الأطفال' },
  { key: 'deleteMainData', label: 'حذف / أرشفة البيانات الرئيسية' },
  { key: 'viewAppointments', label: 'عرض المواعيد والجدول' },
  { key: 'editAppointments', label: 'إضافة وتعديل المواعيد' },
  { key: 'viewAttendance', label: 'عرض الحضور والغياب' },
  { key: 'editAttendance', label: 'تسجيل الحضور والغياب' },
  { key: 'viewSessions', label: 'عرض الجلسات' },
  { key: 'editSessionNotes', label: 'تدوين ملاحظات الجلسات والتقدم' },
  { key: 'viewPlans', label: 'عرض الخطط والأهداف' },
  { key: 'editPlans', label: 'إضافة وتعديل الخطط والأهداف' },
  { key: 'viewFinance', label: 'عرض المالية والمدفوعات' },
  { key: 'editFinance', label: 'إضافة وتعديل المدفوعات' },
  { key: 'viewReports', label: 'عرض وتصدير التقارير' },
  { key: 'viewStaff', label: 'عرض ومتابعة فريق العمل' },
  { key: 'editSettings', label: 'تعديل إعدادات النظام' },
  { key: 'sendParentCopy', label: 'إرسال نسخة ولي أمر فقط' },
  { key: 'exportSync', label: 'إرسال واستقبال ملفات المزامنة' },
];

export function getDefaultPermissionsForCopyType(type: CopyTypeId): CopyPermissionsMap {
  const allFalse: CopyPermissionsMap = {
    viewChildren: false,
    editChildren: false,
    deleteMainData: false,
    viewAppointments: false,
    editAppointments: false,
    viewAttendance: false,
    editAttendance: false,
    viewSessions: false,
    editSessionNotes: false,
    viewPlans: false,
    editPlans: false,
    viewFinance: false,
    editFinance: false,
    viewReports: false,
    viewStaff: false,
    editSettings: false,
    sendParentCopy: false,
    exportSync: false,
  };

  if (type === 'main_center') {
    return Object.keys(allFalse).reduce((acc, k) => {
      acc[k as CopyPermissionKey] = true;
      return acc;
    }, {} as CopyPermissionsMap);
  }
  if (type === 'manager') {
    return {
      ...allFalse,
      viewChildren: true,
      editChildren: true,
      deleteMainData: true,
      viewAppointments: true,
      editAppointments: true,
      viewAttendance: true,
      editAttendance: true,
      viewSessions: true,
      editSessionNotes: true,
      viewPlans: true,
      editPlans: true,
      viewFinance: true,
      editFinance: true,
      viewReports: true,
      viewStaff: true,
      editSettings: true,
      sendParentCopy: true,
      exportSync: true,
    };
  }
  if (type === 'secretary') {
    return {
      ...allFalse,
      viewChildren: true,
      editChildren: true,
      deleteMainData: false,
      viewAppointments: true,
      editAppointments: true,
      viewAttendance: true,
      editAttendance: true,
      viewSessions: true,
      viewFinance: true,
      editFinance: true,
      sendParentCopy: true,
      exportSync: true,
    };
  }
  if (type === 'specialist') {
    return {
      ...allFalse,
      viewChildren: true,
      viewAppointments: true,
      viewSessions: true,
      editSessionNotes: true,
      viewPlans: true,
      editPlans: true,
      exportSync: true,
    };
  }
  if (type === 'parent') {
    return {
      ...allFalse,
      viewChildren: true,
      viewAppointments: true,
      viewSessions: true,
      viewPlans: true,
      exportSync: true,
    };
  }
  // trial
  return {
    ...allFalse,
    viewChildren: true,
    editChildren: true,
    viewAppointments: true,
    editAppointments: true,
    viewAttendance: true,
    editAttendance: true,
    viewSessions: true,
    editSessionNotes: true,
    viewPlans: true,
    editPlans: true,
    viewReports: true,
    exportSync: true,
  };
}

/**
 * Deterministic lightweight hash that works in both HTTPS and offline file:// contexts.
 */
export function hashSecretSync(input: string): string {
  const salted = `rehab_center_salt_v1::${input.trim()}`;
  let h1 = 0xdeadbeef ^ salted.length;
  let h2 = 0x41c6ce57 ^ salted.length;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `rh_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_FP_KEY);
    if (existing) return existing;
    const raw = `DEV-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    localStorage.setItem(DEVICE_FP_KEY, raw);
    return raw;
  } catch {
    return 'DEV-SESSION';
  }
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    recordAutoSaveTimestamp();
    return true;
  } catch {
    return false;
  }
}

// --- Developer PIN (protects Generation Center ONLY) ---
export function hasDeveloperPin(): boolean {
  try {
    return Boolean(localStorage.getItem(DEV_PIN_HASH_KEY));
  } catch {
    return false;
  }
}

export function setDeveloperPin(pin: string): { ok: boolean; error?: string } {
  const cleaned = pin.trim();
  if (cleaned.length < 4) {
    return { ok: false, error: 'رمز المطور يجب أن يكون 4 أرقام أو أحرف على الأقل.' };
  }
  try {
    localStorage.setItem(DEV_PIN_HASH_KEY, hashSecretSync(cleaned));
    recordAutoSaveTimestamp();
    return { ok: true };
  } catch {
    return { ok: false, error: 'تعذر حفظ رمز المطور على الجهاز.' };
  }
}

export function verifyDeveloperPin(pin: string): boolean {
  try {
    const stored = localStorage.getItem(DEV_PIN_HASH_KEY);
    if (!stored) return false;
    return stored === hashSecretSync(pin);
  } catch {
    return false;
  }
}

// --- Optional Username & Password (user-controlled, off by default) ---
export function loadUserLoginConfig(): OptionalUserLoginConfig | null {
  return safeRead<OptionalUserLoginConfig | null>(USER_LOGIN_CONFIG_KEY, null);
}

export function saveUserLoginConfig(params: {
  enabled: boolean;
  username: string;
  plainPassword?: string;
}): OptionalUserLoginConfig {
  const existing = loadUserLoginConfig();
  const next: OptionalUserLoginConfig = {
    enabled: params.enabled,
    username: params.username.trim(),
    passwordHash:
      params.plainPassword && params.plainPassword.trim()
        ? hashSecretSync(params.plainPassword.trim())
        : existing?.passwordHash ?? '',
    updatedAt: new Date().toISOString(),
  };
  safeWrite(USER_LOGIN_CONFIG_KEY, next);
  return next;
}

export function verifyOptionalUserLogin(username: string, password: string): boolean {
  const cfg = loadUserLoginConfig();
  if (!cfg || !cfg.enabled) return true;
  if (!cfg.username || !cfg.passwordHash) return true;
  return (
    cfg.username.toLowerCase() === username.trim().toLowerCase() &&
    cfg.passwordHash === hashSecretSync(password)
  );
}

// --- Copies Log & Activity Log ---
export function loadCopiesLog(): GeneratedCopyRecord[] {
  const list = safeRead<GeneratedCopyRecord[]>(COPIES_LOG_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveCopiesLog(list: GeneratedCopyRecord[]): boolean {
  return safeWrite(COPIES_LOG_KEY, list);
}

export function loadCopyActivityLog(): CopyActivityEntry[] {
  const list = safeRead<CopyActivityEntry[]>(COPY_ACTIVITY_LOG_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveCopyActivityLog(list: CopyActivityEntry[]): boolean {
  return safeWrite(COPY_ACTIVITY_LOG_KEY, list.slice(0, 500));
}

export function appendCopyActivity(params: {
  copyId: string;
  copyNumber: string;
  actorName: string;
  actorRole: CopyTypeId;
  action: string;
  details: string;
}): CopyActivityEntry {
  const entry: CopyActivityEntry = {
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    copyId: params.copyId,
    copyNumber: params.copyNumber,
    actorName: params.actorName || 'مستخدم النظام',
    actorRole: params.actorRole,
    action: params.action,
    details: params.details,
    timestamp: new Date().toISOString(),
  };
  const current = loadCopyActivityLog();
  saveCopyActivityLog([entry, ...current]);
  return entry;
}

export function generateNextCopyNumber(existing: GeneratedCopyRecord[]): string {
  let max = 0;
  for (const rec of existing) {
    const m = /CP-(\d+)/i.exec(rec.copyNumber || '');
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return `CP-${String(max + 1).padStart(4, '0')}`;
}

export function generateActivationToken(): string {
  return `ACT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
}

export function generateOneTimeUnbindCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function getDaysUntilExpiry(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  try {
    const today = new Date(`${getLocalDateKey(new Date())}T00:00:00`);
    const exp = new Date(`${expiresAt}T00:00:00`);
    if (Number.isNaN(exp.getTime())) return null;
    return Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  } catch {
    return null;
  }
}

export function getEffectiveCopyStatus(copy: GeneratedCopyRecord): CopyStatusLabel {
  if (copy.status === 'موقوفة') return 'موقوفة';
  if (copy.problems && copy.problems.some((p) => !p.resolved)) return 'بها مشكلة';
  const daysLeft = getDaysUntilExpiry(copy.expiresAt);
  if (daysLeft !== null && daysLeft < 0) return 'منتهية';
  if (copy.copyType === 'trial') return 'تجريبية';
  return 'مفعلة';
}

// --- Phone Normalization, Share URL & Device Detection Helpers ---

/**
 * Normalizes Egyptian phone numbers starting with 01 into international format 201xxxxxxxxx.
 * Rejects empty or invalid numbers with a clear Arabic error message.
 */
export function normalizeEgyptPhone(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  return normalizeWhatsAppPhone(raw);
}

export function isMobileDevice(): boolean {
  return sharedIsMobileDevice();
}

export function buildCopyShareUrl(
  copy: {
    copyId: string;
    activationToken: string;
    copyType: CopyTypeId;
    expiresAt: string | null;
    childCode?: string;
    recipientName?: string;
  },
  baseOrigin?: string
): string {
  let base = baseOrigin || '';
  if (!base && typeof window !== 'undefined') {
    const cleanPath = window.location.pathname && window.location.pathname !== '/'
      ? window.location.pathname
      : '/';
    base = `${window.location.origin}${cleanPath}`;
  }
  if (!base) {
    base = 'https://bedaia.vercel.app/';
  }
  const normalizedBase = base.endsWith('/') ? base : base.includes('?') ? base : `${base}/`;
  const params = new URLSearchParams();
  params.set('copy', copy.copyId);
  params.set('token', copy.activationToken);
  params.set('role', copy.copyType);
  if (copy.copyType === 'parent' && copy.childCode) {
    params.set('child', copy.childCode.trim());
  }
  params.set('exp', copy.expiresAt || 'none');
  if (copy.recipientName) {
    params.set('name', copy.recipientName.trim());
  }
  return `${normalizedBase}?${params.toString()}`;
}

export interface ParsedCopyLinkParams {
  copyId: string;
  token: string;
  role: CopyTypeId;
  childCode: string;
  expiresAt: string | null;
  recipientName: string;
}

export function parseCopyLinkParams(search?: string): ParsedCopyLinkParams | null {
  const rawSearch = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!rawSearch) return null;
  try {
    const params = new URLSearchParams(rawSearch);
    const copyId = (params.get('copy') || '').trim();
    const token = (params.get('token') || '').trim();
    const roleRaw = (params.get('role') || '').trim() as CopyTypeId;
    if (!copyId || !token || !roleRaw || !(roleRaw in COPY_TYPE_LABELS)) {
      return null;
    }
    const expRaw = (params.get('exp') || '').trim();
    return {
      copyId,
      token,
      role: roleRaw,
      childCode: (params.get('child') || '').trim(),
      expiresAt: !expRaw || expRaw === 'none' ? null : expRaw,
      recipientName: (params.get('name') || '').trim(),
    };
  } catch {
    return null;
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function createCopyRecord(params: {
  copyType: CopyTypeId;
  recipientName: string;
  recipientPhone: string;
  createdByRole: CopyTypeId;
  createdByName: string;
  expiresAt: string | null;
  customPermissions: CopyPermissionsMap;
  assignedChildCodes: string[];
  childCode?: string;
  childName?: string;
  notes: string;
  baseOrigin?: string;
}): GeneratedCopyRecord {
  const existing = loadCopiesLog();
  const now = new Date().toISOString();
  const copyNumber = generateNextCopyNumber(existing);
  const copyId = `copy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const activationToken = generateActivationToken();
  const shareUrl = buildCopyShareUrl(
    {
      copyId,
      activationToken,
      copyType: params.copyType,
      expiresAt: params.expiresAt,
      childCode: params.childCode,
      recipientName: params.recipientName.trim(),
    },
    params.baseOrigin
  );
  const rec: GeneratedCopyRecord = {
    copyId,
    copyNumber,
    copyType: params.copyType,
    recipientName: params.recipientName.trim(),
    recipientPhone: params.recipientPhone.trim(),
    createdByRole: params.createdByRole,
    createdByName: params.createdByName.trim() || COPY_TYPE_LABELS[params.createdByRole],
    createdAt: now,
    expiresAt: params.expiresAt,
    status: params.copyType === 'trial' ? 'تجريبية' : 'مفعلة',
    activationToken,
    shareUrl,
    whatsappSent: false,
    unbindCode: generateOneTimeUnbindCode(),
    unbindCodeUsed: false,
    assignedChildCodes: params.assignedChildCodes,
    childCode: params.childCode,
    childName: params.childName,
    customPermissions: { ...params.customPermissions },
    lastFollowUpAt: now,
    notes: params.notes.trim(),
    problems: [],
    activityLog: [
      {
        id: `act_${Date.now()}`,
        copyId,
        copyNumber,
        actorName: params.createdByName.trim() || COPY_TYPE_LABELS[params.createdByRole],
        actorRole: params.createdByRole,
        action: 'توليد النسخة',
        details: `تم توليد ${COPY_TYPE_LABELS[params.copyType]} باسم ${params.recipientName.trim()} — اللينك: ${shareUrl}`,
        timestamp: now,
      },
    ],
  };

  const savedOk = saveCopiesLog([rec, ...existing]);
  if (!savedOk) {
    throw new Error('تعذر حفظ النسخة في سجل النسخ على الجهاز (مساحة التخزين ممتلئة أو محظورة).');
  }

  // Verify persistence in localStorage before reporting success
  const verifyList = loadCopiesLog();
  if (!verifyList.some((x) => x.copyId === rec.copyId)) {
    throw new Error('تعذر التحقق من حفظ النسخة في سجل النسخ بعد الإنشاء.');
  }

  appendCopyActivity({
    copyId,
    copyNumber,
    actorName: rec.createdByName,
    actorRole: params.createdByRole,
    action: 'توليد نسخة مفعلة',
    details: `${COPY_TYPE_LABELS[params.copyType]} — ${rec.recipientName}`,
  });
  return rec;
}

export function updateCopyRecord(
  copyId: string,
  updater: (prev: GeneratedCopyRecord) => GeneratedCopyRecord
): GeneratedCopyRecord | null {
  const list = loadCopiesLog();
  let updated: GeneratedCopyRecord | null = null;
  const next = list.map((item) => {
    if (item.copyId !== copyId) return item;
    updated = updater(item);
    return updated;
  });
  if (updated) saveCopiesLog(next);
  return updated;
}

export function markCopyWhatsappSent(
  copyId: string,
  target: 'mobile' | 'desktop'
): GeneratedCopyRecord | null {
  const now = new Date().toISOString();
  const updated = updateCopyRecord(copyId, (prev) => ({
    ...prev,
    whatsappSent: true,
    lastWhatsappSentAt: now,
    lastWhatsappTarget: target,
    lastFollowUpAt: now,
    activityLog: [
      {
        id: `act_wa_${Date.now()}`,
        copyId: prev.copyId,
        copyNumber: prev.copyNumber,
        actorName: prev.createdByName || 'المركز الأساسي',
        actorRole: prev.createdByRole || 'main_center',
        action: 'إرسال واتساب',
        details: `تم فتح واتساب (${target === 'mobile' ? 'موبايل' : 'كمبيوتر'}) لإرسال النسخة`,
        timestamp: now,
      },
      ...(prev.activityLog || []),
    ],
  }));
  if (updated) {
    appendCopyActivity({
      copyId: updated.copyId,
      copyNumber: updated.copyNumber,
      actorName: updated.createdByName || 'المركز الأساسي',
      actorRole: updated.createdByRole || 'main_center',
      action: 'إرسال واتساب',
      details: `${target === 'mobile' ? 'موبايل' : 'كمبيوتر'} — ${updated.recipientPhone}`,
    });
  }
  return updated;
}

export function markCopyReceived(copyId: string): GeneratedCopyRecord | null {
  const now = new Date().toISOString();
  const updated = updateCopyRecord(copyId, (prev) => {
    if (prev.receivedAt) return prev;
    return {
      ...prev,
      receivedAt: now,
      lastFollowUpAt: now,
      activityLog: [
        {
          id: `act_recv_${Date.now()}`,
          copyId: prev.copyId,
          copyNumber: prev.copyNumber,
          actorName: prev.recipientName,
          actorRole: prev.copyType,
          action: 'تم الاستلام',
          details: 'تم فتح رابط النسخة لأول مرة',
          timestamp: now,
        },
        ...(prev.activityLog || []),
      ],
    };
  });
  return updated;
}

export function markCopyActivated(copyId: string): GeneratedCopyRecord | null {
  const now = new Date().toISOString();
  const updated = updateCopyRecord(copyId, (prev) => {
    if (prev.activatedAt) return prev;
    return {
      ...prev,
      receivedAt: prev.receivedAt || now,
      activatedAt: now,
      lastFollowUpAt: now,
      activityLog: [
        {
          id: `act_act_${Date.now()}`,
          copyId: prev.copyId,
          copyNumber: prev.copyNumber,
          actorName: prev.recipientName,
          actorRole: prev.copyType,
          action: 'تم التفعيل',
          details: 'تم تفعيل النسخة وفتحها بنجاح على الجهاز',
          timestamp: now,
        },
        ...(prev.activityLog || []),
      ],
    };
  });
  return updated;
}

export function deleteCopyFromLog(copyId: string): boolean {
  const list = loadCopiesLog();
  const next = list.filter((item) => item.copyId !== copyId);
  if (next.length === list.length) return false;
  saveCopiesLog(next);
  return true;
}

// --- Editable WhatsApp Message Templates per Copy Type ---
export type CopyWaTemplatesMap = Record<Exclude<CopyTypeId, 'main_center'>, string>;

export const HOME_SCREEN_HINT_LINE =
  'لإضافة البرنامج للشاشة الرئيسية كتطبيق: افتح الرابط ثم من قائمة المتصفح اختر "إضافة إلى الشاشة الرئيسية".';

export const DEFAULT_COPY_WA_TEMPLATES: CopyWaTemplatesMap = {
  manager: [
    'السلام عليكم {الاسم}',
    'تم تجهيز {نوع_النسخة} الخاصة بحضرتك.',
    'الرابط: {اللينك}',
    'الصلاحية: {الانتهاء}',
    'طريقة الفتح: تفتح مباشرة بدون باسورد على جهاز واحد.',
    HOME_SCREEN_HINT_LINE,
  ].join('\n'),
  secretary: [
    'السلام عليكم {الاسم}',
    'تم تجهيز {نوع_النسخة} الخاصة بحضرتك.',
    'الرابط: {اللينك}',
    'الصلاحية: {الانتهاء}',
    'طريقة الفتح: تفتح مباشرة بدون باسورد على جهاز واحد.',
    HOME_SCREEN_HINT_LINE,
  ].join('\n'),
  specialist: [
    'السلام عليكم {الاسم}',
    'تم تجهيز {نوع_النسخة} الخاصة بحضرتك لمتابعة الحالات المسندة إليك.',
    'الرابط: {اللينك}',
    'الصلاحية: {الانتهاء}',
    'طريقة الفتح: تفتح مباشرة بدون باسورد على جهاز واحد.',
    HOME_SCREEN_HINT_LINE,
  ].join('\n'),
  parent: [
    'السلام عليكم {الاسم}',
    'تم تجهيز {نوع_النسخة} لمتابعة حالة الطفل.',
    'الرابط: {اللينك}',
    'كود الطفل لفتح النسخة: {كود_الطفل}',
    'الصلاحية: {الانتهاء}',
    'طريقة الفتح: افتح اللينك واكتب كود الطفل المذكور بالأعلى.',
    HOME_SCREEN_HINT_LINE,
  ].join('\n'),
  trial: [
    'السلام عليكم {الاسم}',
    'تم تجهيز {نوع_النسخة} لتجربة النظام.',
    'الرابط: {اللينك}',
    'تنتهي في: {الانتهاء}',
    'طريقة الفتح: تفتح مباشرة بدون باسورد على جهاز واحد.',
    HOME_SCREEN_HINT_LINE,
  ].join('\n'),
};

export function loadCopyWaTemplates(): CopyWaTemplatesMap {
  const saved = safeRead<Partial<CopyWaTemplatesMap>>(WA_TEMPLATES_STORAGE_KEY, {});
  return {
    manager: saved.manager?.trim() ? saved.manager : DEFAULT_COPY_WA_TEMPLATES.manager,
    secretary: saved.secretary?.trim() ? saved.secretary : DEFAULT_COPY_WA_TEMPLATES.secretary,
    specialist: saved.specialist?.trim() ? saved.specialist : DEFAULT_COPY_WA_TEMPLATES.specialist,
    parent: saved.parent?.trim() ? saved.parent : DEFAULT_COPY_WA_TEMPLATES.parent,
    trial: saved.trial?.trim() ? saved.trial : DEFAULT_COPY_WA_TEMPLATES.trial,
  };
}

export function saveCopyWaTemplates(next: CopyWaTemplatesMap): boolean {
  return safeWrite(WA_TEMPLATES_STORAGE_KEY, next);
}

// --- WhatsApp Helper ---
export function buildCopyWhatsappMessage(
  copy: GeneratedCopyRecord,
  centerName: string,
  centerPhone?: string
): string {
  const link = copy.shareUrl || buildCopyShareUrl(copy);
  const contactLine = (centerPhone || '').trim();
  const expiryText = copy.expiresAt ? copy.expiresAt : 'بدون انتهاء';
  const templates = loadCopyWaTemplates();
  const templateKey = (
    copy.copyType === 'main_center' ? 'manager' : copy.copyType
  ) as Exclude<CopyTypeId, 'main_center'>;
  const rawTemplate = templates[templateKey] || DEFAULT_COPY_WA_TEMPLATES[templateKey];

  let body = rawTemplate
    .replaceAll('{الاسم}', copy.recipientName || '')
    .replaceAll('{نوع_النسخة}', COPY_TYPE_LABELS[copy.copyType])
    .replaceAll('{اللينك}', link)
    .replaceAll('{الانتهاء}', expiryText)
    .replaceAll('{كود_الطفل}', copy.childCode || '');

  if (centerName && !body.includes(centerName)) {
    body += `\n${centerName}`;
  }
  if (!body.includes('الشاشة الرئيسية')) {
    body += `\n${HOME_SCREEN_HINT_LINE}`;
  }
  if (contactLine && !body.includes(contactLine)) {
    body += `\nللتواصل مع المركز: ${contactLine}`;
  }
  return body.trim();
}

export function buildCopyWhatsappUrls(
  copy: GeneratedCopyRecord,
  centerName: string,
  centerPhone?: string,
  phoneOverride?: string
): {
  valid: boolean;
  error?: string;
  normalizedPhone: string;
  message: string;
  mobileUrl: string;
  desktopUrl: string;
  androidIntentUrl: string;
  waMeFallbackUrl: string;
} {
  const message = buildCopyWhatsappMessage(copy, centerName, centerPhone);
  const links = buildWhatsAppLinks(phoneOverride ?? copy.recipientPhone ?? '', message);
  if (!links.valid) {
    return {
      valid: false,
      error: links.error,
      normalizedPhone: '',
      message,
      mobileUrl: '',
      desktopUrl: '',
      androidIntentUrl: '',
      waMeFallbackUrl: '',
    };
  }
  return {
    valid: true,
    normalizedPhone: links.normalizedPhone,
    message,
    mobileUrl: links.deepLink, // ALWAYS whatsapp:// deep link for mobile!
    desktopUrl: links.webUrl,
    androidIntentUrl: links.androidIntentUrl,
    waMeFallbackUrl: links.waMeFallbackUrl,
  };
}

export function buildCopyWhatsappUrl(
  copy: GeneratedCopyRecord,
  centerName: string,
  centerPhone?: string
): string {
  const res = buildCopyWhatsappUrls(copy, centerName, centerPhone);
  if (res.valid) return res.mobileUrl;
  return `whatsapp://send?text=${encodeURIComponent(res.message)}`;
}

// --- Update File (Offline Remote Control) ---
export function buildCopyUpdateFile(params: {
  copy: GeneratedCopyRecord;
  action: CopyUpdateFilePayload['action'];
  newExpiresAt?: string | null;
  customPermissions?: CopyPermissionsMap;
  unbindCode?: string;
  message: string;
}): CopyUpdateFilePayload {
  return {
    kind: 'rehab_copy_update_v1',
    issuedAt: new Date().toISOString(),
    copyId: params.copy.copyId,
    copyNumber: params.copy.copyNumber,
    action: params.action,
    newExpiresAt: params.newExpiresAt,
    customPermissions: params.customPermissions,
    unbindCode: params.unbindCode,
    message: params.message,
  };
}

export function validateCopyUpdateFile(raw: unknown): {
  valid: boolean;
  error?: string;
  payload?: CopyUpdateFilePayload;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'ملف التحديث غير صالح أو تالف.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind !== 'rehab_copy_update_v1' || typeof obj.copyId !== 'string' || typeof obj.action !== 'string') {
    return { valid: false, error: 'صيغة ملف التحديث غير متوافقة مع النظام.' };
  }
  return { valid: true, payload: raw as CopyUpdateFilePayload };
}

// --- Full Backup Integration ---
export function exportCopyCenterBackupData(): CopyCenterBackupData {
  let devPinHash: string | null = null;
  let lastSyncAt: string | null = null;
  try {
    devPinHash = localStorage.getItem(DEV_PIN_HASH_KEY);
    lastSyncAt = localStorage.getItem(LAST_SYNC_AT_KEY);
  } catch {
    // ignore
  }
  return {
    copiesLog: loadCopiesLog(),
    activityLog: loadCopyActivityLog(),
    devPinHash,
    userLoginConfig: loadUserLoginConfig(),
    lastSyncAt,
  };
}

export function importCopyCenterBackupData(data?: CopyCenterBackupData): void {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data.copiesLog)) {
    saveCopiesLog(data.copiesLog);
  }
  if (Array.isArray(data.activityLog)) {
    saveCopyActivityLog(data.activityLog);
  }
  if (data.devPinHash && typeof data.devPinHash === 'string') {
    try {
      localStorage.setItem(DEV_PIN_HASH_KEY, data.devPinHash);
    } catch {
      // ignore
    }
  }
  if (data.userLoginConfig && typeof data.userLoginConfig === 'object') {
    safeWrite(USER_LOGIN_CONFIG_KEY, data.userLoginConfig);
  }
  if (data.lastSyncAt && typeof data.lastSyncAt === 'string') {
    try {
      localStorage.setItem(LAST_SYNC_AT_KEY, data.lastSyncAt);
    } catch {
      // ignore
    }
  }
}

export function sanitizeFileNamePart(name: string): string {
  return (name || 'مستخدم')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 40);
}

export function buildCopyDownloadFileName(copy: GeneratedCopyRecord): string {
  const shortType: Record<CopyTypeId, string> = {
    main_center: 'مركز-أساسي',
    manager: 'مدير',
    secretary: 'سكرتارية',
    specialist: 'أخصائي',
    parent: 'ولي-أمر',
    trial: 'تجريبية',
  };
  const label = copy.copyType === 'parent' && copy.childName ? copy.childName : copy.recipientName;
  return `نسخة-${shortType[copy.copyType]}-${sanitizeFileNamePart(label)}.html`;
}

/**
 * Filters a full backup snapshot so every generated copy receives ONLY the data
 * its role & assignment allow (zero data leakage to parents or other specialists).
 */
export function filterBackupForCopy(
  backup: BackupPayload,
  copy: GeneratedCopyRecord
): BackupPayload {
  const allowedTables: Partial<Record<TableName, BaseEntityRecord[]>> = {};
  const src = backup.tables || ({} as Record<TableName, BaseEntityRecord[]>);

  const filterByChildCode = (rows: BaseEntityRecord[], codes: Set<string>) =>
    rows.filter((r) => {
      const c = String(r.childCode ?? r.code ?? '').trim().toUpperCase();
      return c && codes.has(c);
    });

  if (copy.copyType === 'parent') {
    const codeSet = new Set([(copy.childCode || '').trim().toUpperCase()].filter(Boolean));
    allowedTables.children = filterByChildCode(src.children ?? [], codeSet);
    allowedTables.appointments = filterByChildCode(src.appointments ?? [], codeSet);
    allowedTables.sessions = filterByChildCode(src.sessions ?? [], codeSet);
    allowedTables.plans = filterByChildCode(src.plans ?? [], codeSet);
    allowedTables.notifications = (src.notifications ?? []).filter((n) => {
      const c = String(n.childCode ?? n.recipientCode ?? '').trim().toUpperCase();
      return !c || codeSet.has(c);
    });
  } else if (copy.copyType === 'specialist') {
    const codeSet = new Set(copy.assignedChildCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
    const filterOrAll = (rows: BaseEntityRecord[]) =>
      codeSet.size > 0 ? filterByChildCode(rows, codeSet) : [];
    allowedTables.children = filterOrAll(src.children ?? []);
    allowedTables.appointments = filterOrAll(src.appointments ?? []);
    allowedTables.sessions = filterOrAll(src.sessions ?? []);
    allowedTables.plans = filterOrAll(src.plans ?? []);
    allowedTables.assessments = filterOrAll(src.assessments ?? []);
    allowedTables.goals = src.goals ?? [];
    allowedTables.activity_bank = src.activity_bank ?? [];
    allowedTables.notifications = src.notifications ?? [];
  } else {
    // manager, secretary, trial
    for (const [k, v] of Object.entries(src)) {
      if (!copy.customPermissions.viewFinance && k === 'payments') continue;
      if (!copy.customPermissions.viewStaff && (k === 'specialists' || k === 'employees')) continue;
      allowedTables[k as TableName] = Array.isArray(v) ? v : [];
    }
  }

  return {
    ...backup,
    settings: {
      ...backup.settings,
      logoDataUrl: backup.settings.logoDataUrl || '',
    },
    tables: allowedTables as Record<TableName, BaseEntityRecord[]>,
    copyCenter: undefined,
  };
}

/**
 * Generates ONE complete, standalone, mobile-friendly, RTL activated HTML file
 * with embedded manifest, role-locked hidden UI, single-device binding,
 * parent child-code gate, expiry/stop checks, 3-day expiry warning,
 * watermark, optional login, update-file import, smart sync, parent-copy button
 * (only for manager & secretary), activity log, auto-save, and exact copyright footer.
 */
export function buildActivatedCopyHtml(
  copy: GeneratedCopyRecord,
  filteredBackup: BackupPayload,
  settings: SystemSettings
): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const safeJson = (obj: unknown) =>
    JSON.stringify(obj).replace(/<\/script>/gi, '<\\/script>');

  const manifest = {
    copyId: copy.copyId,
    copyNumber: copy.copyNumber,
    copyType: copy.copyType,
    copyTypeLabel: COPY_TYPE_LABELS[copy.copyType],
    recipientName: copy.recipientName,
    recipientPhone: copy.recipientPhone,
    createdByRole: copy.createdByRole,
    createdByName: copy.createdByName,
    createdAt: copy.createdAt,
    expiresAt: copy.expiresAt,
    status: copy.status,
    activationToken: copy.activationToken,
    unbindCodeHash: copy.unbindCode ? hashSecretSync(copy.unbindCode.toUpperCase()) : '',
    assignedChildCodes: copy.assignedChildCodes,
    childCode: copy.childCode || '',
    childName: copy.childName || '',
    customPermissions: copy.customPermissions,
    centerName: settings.centerName || 'مركز التأهيل المتكامل',
    centerPhone: settings.whatsapp || settings.phone || '',
    primaryColor: settings.primaryColor || '#0f766e',
  };

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(COPY_TYPE_LABELS[copy.copyType])} — ${esc(copy.recipientName)} (${esc(copy.copyNumber)})</title>
  <style>
    :root { --primary: ${esc(manifest.primaryColor)}; --bg: #f1f5f9; --surface: #ffffff; --text: #0f172a; --muted: #64748b; --border: #e2e8f0; }
    * { box-sizing: border-box; font-family: "Cairo", system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif; }
    body { margin: 0; background: var(--bg); color: var(--text); padding-bottom: 36px; }
    header { position: sticky; top: 0; z-index: 30; background: var(--surface); border-bottom: 1px solid var(--border); padding: 8px 14px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    main { max-width: 980px; margin: 14px auto; padding: 0 12px 24px; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 12px; box-shadow: 0 1px 2px rgba(15,23,42,.04); }
    .btn { border: 1px solid var(--border); border-radius: 7px; padding: 7px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; background: #fff; color: var(--text); display: inline-flex; align-items: center; gap: 5px; }
    .btn-pri { background: var(--primary); border-color: var(--primary); color: #fff; }
    .btn-suc { background: #059669; border-color: #059669; color: #fff; }
    .btn-warn { background: #d97706; border-color: #d97706; color: #fff; }
    .btn-dan { background: #dc2626; border-color: #dc2626; color: #fff; }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    input, select, textarea { width: 100%; border: 1px solid var(--border); border-radius: 7px; padding: 8px 10px; font-size: 13px; background: #fff; color: var(--text); }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .tab { padding: 6px 12px; border-radius: 7px; border: 1px solid var(--border); background: #fff; font-size: 12px; font-weight: 700; cursor: pointer; }
    .tab.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
    .alert { padding: 10px 12px; border-radius: 8px; font-size: 12.5px; margin-bottom: 10px; border: 1px solid; }
    .alert-warn { background: #fffbeb; border-color: #fcd34d; color: #92400e; }
    .alert-err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
    .alert-ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
    .wm { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-24deg); font-size: 20px; font-weight: 800; color: rgba(15,23,42,.05); pointer-events: none; z-index: 5; white-space: nowrap; user-select: none; }
    .wm-badge { font-size: 11px; color: var(--muted); }
    .gate { min-height: 80vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .gate-box { max-width: 440px; width: 100%; background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 20px; text-align: center; box-shadow: 0 10px 25px rgba(15,23,42,.08); }
    .copy-footer { position: fixed; bottom: 0; left: 0; right: 0; height: 22px; background: var(--surface); border-top: 1px solid var(--border); display: flex; align-items: center; justify-content: center; font-size: 10.5px; opacity: .65; pointer-events: none; z-index: 40; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { border: 1px solid var(--border); padding: 7px; text-align: right; vertical-align: top; }
    th { background: #f8fafc; }
    .hidden { display: none !important; }
    @media print { .no-print { display: none !important; } .wm { color: rgba(15,23,42,.08) !important; } }
  </style>
</head>
<body>
  <div class="wm" id="wmText">${esc(copy.recipientName)} · ${esc(copy.copyNumber)}</div>
  <div id="gateRoot"></div>
  <div id="appRoot" class="hidden">
    <header class="no-print">
      <div>
        <strong style="font-size:14px">${esc(manifest.centerName)}</strong>
        <span class="wm-badge"> · ${esc(manifest.copyTypeLabel)} · ${esc(manifest.recipientName)} (${esc(manifest.copyNumber)})</span>
      </div>
      <div class="row">
        <span id="autoSaveBadge" class="wm-badge">تم الحفظ على الجهاز</span>
        <button type="button" class="btn" onclick="window.print()">طباعة</button>
      </div>
    </header>
    <main>
      <div id="alertsBox"></div>
      <div id="statusToast" class="alert alert-ok hidden"></div>
      <div class="tabs no-print" id="tabsBar"></div>
      <div id="tabContent"></div>
    </main>
  </div>
  <div class="copy-footer">حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757</div>

  <script>
    const MANIFEST = ${safeJson(manifest)};
    const INITIAL_BACKUP = ${safeJson(filteredBackup)};
    const STORAGE_DATA = 'rehab_copy_data_' + MANIFEST.copyId;
    const STORAGE_STATE = 'rehab_copy_state_' + MANIFEST.copyId;
    const STORAGE_DEVICE = 'rehab_device_fp_v1';
    const STORAGE_PRESYNC = 'rehab_copy_presync_' + MANIFEST.copyId;
    const STORAGE_LOGIN = 'rehab_copy_login_' + MANIFEST.copyId;
    const STORAGE_PARENTS_LOG = 'rehab_copy_parents_log_' + MANIFEST.copyId;
    const STORAGE_ACT = 'rehab_copy_act_' + MANIFEST.copyId;

    function hashSimple(input) {
      const salted = 'rehab_center_salt_v1::' + String(input || '').trim();
      let h1 = 0xdeadbeef ^ salted.length, h2 = 0x41c6ce57 ^ salted.length;
      for (let i = 0; i < salted.length; i++) {
        const ch = salted.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return 'rh_' + (h2 >>> 0).toString(16).padStart(8,'0') + (h1 >>> 0).toString(16).padStart(8,'0');
    }

    function getDeviceId() {
      try {
        let d = localStorage.getItem(STORAGE_DEVICE);
        if (!d) {
          d = 'DEV-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2,8).toUpperCase();
          localStorage.setItem(STORAGE_DEVICE, d);
        }
        return d;
      } catch { return 'DEV-LOCAL'; }
    }

    function readJson(k, fb) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch { return fb; } }
    function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); updateAutoSave(); return true; } catch { return false; } }
    function escHtml(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    function updateAutoSave() {
      const el = document.getElementById('autoSaveBadge');
      if (el) el.textContent = 'تم الحفظ على الجهاز · ' + new Date().toLocaleTimeString('ar-EG');
    }
    function notify(msg, isErr) {
      const el = document.getElementById('statusToast');
      if (!el) return;
      el.textContent = msg;
      el.className = 'alert ' + (isErr ? 'alert-err' : 'alert-ok');
    }
    function logActivity(action, details) {
      const list = readJson(STORAGE_ACT, []);
      list.unshift({
        id: 'act_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
        copyId: MANIFEST.copyId,
        copyNumber: MANIFEST.copyNumber,
        actorName: MANIFEST.recipientName,
        actorRole: MANIFEST.copyType,
        action: action,
        details: details,
        timestamp: new Date().toISOString()
      });
      writeJson(STORAGE_ACT, list.slice(0, 300));
    }

    let copyState = readJson(STORAGE_STATE, {
      boundDeviceId: null,
      parentUnlocked: MANIFEST.copyType !== 'parent',
      status: MANIFEST.status,
      expiresAt: MANIFEST.expiresAt,
      permissions: MANIFEST.customPermissions,
      lastSyncAt: null,
      usedUnbindHashes: []
    });
    let appData = readJson(STORAGE_DATA, INITIAL_BACKUP);
    let currentTab = 'overview';

    function safeDownload(blob, fileName) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
      setTimeout(() => { URL.revokeObjectURL(url); }, 5000);
    }

    function daysLeft() {
      if (!copyState.expiresAt) return null;
      const t = new Date(new Date().toISOString().slice(0,10) + 'T00:00:00');
      const e = new Date(copyState.expiresAt + 'T00:00:00');
      return Math.ceil((e.getTime() - t.getTime()) / 86400000);
    }

    function renderGate(html) {
      document.getElementById('appRoot').classList.add('hidden');
      document.getElementById('gateRoot').innerHTML = '<div class="gate"><div class="gate-box">' + html + '</div></div>';
    }

    function tryUnbind() {
      const code = (document.getElementById('unbindInput')?.value || '').trim().toUpperCase();
      if (!code) {
        const errEl = document.getElementById('gateErr');
        if (errEl) errEl.textContent = 'أدخل كود فك ربط الجهاز.';
        return;
      }
      const h = hashSimple(code);
      const allowedHashes = [MANIFEST.unbindCodeHash, ...(copyState.remoteUnbindHash ? [copyState.remoteUnbindHash] : [])].filter(Boolean);
      if (allowedHashes.includes(h) && !(copyState.usedUnbindHashes || []).includes(h)) {
        copyState.usedUnbindHashes = [...(copyState.usedUnbindHashes || []), h];
        copyState.boundDeviceId = getDeviceId();
        writeJson(STORAGE_STATE, copyState);
        logActivity('فك ربط الجهاز', 'تم استخدام كود فك الربط ونقل النسخة لهذا الجهاز');
        boot();
      } else {
        document.getElementById('gateErr').textContent = 'كود فك الربط غير صحيح أو مستخدم من قبل.';
      }
    }

    function tryParentCode() {
      const val = (document.getElementById('parentCodeInput')?.value || '').trim().toUpperCase();
      if (val && val === String(MANIFEST.childCode || '').trim().toUpperCase()) {
        copyState.parentUnlocked = true;
        copyState.boundDeviceId = getDeviceId();
        writeJson(STORAGE_STATE, copyState);
        logActivity('تفعيل نسخة ولي الأمر', 'تم الفتح بنجاح بكود الطفل ' + MANIFEST.childCode);
        boot();
      } else {
        document.getElementById('gateErr').textContent = 'كود الطفل غير صحيح، يرجى التأكد من المركز.';
      }
    }

    function tryUserLogin() {
      const cfg = readJson(STORAGE_LOGIN, null);
      const u = (document.getElementById('loginUser')?.value || '').trim();
      const p = (document.getElementById('loginPass')?.value || '');
      if (cfg && u.toLowerCase() === cfg.username.toLowerCase() && hashSimple(p) === cfg.passwordHash) {
        sessionStorage.setItem('rehab_copy_logged_' + MANIFEST.copyId, '1');
        boot();
      } else {
        document.getElementById('gateErr').textContent = 'اسم المستخدم أو كلمة المرور غير صحيحة.';
      }
    }

    function boot() {
      const myDev = getDeviceId();

      if (copyState.status === 'موقوفة') {
        return renderGate('<h2 style="color:#991b1b">هذه النسخة موقوفة مؤقتاً</h2><p>بياناتك محفوظة ولم يتم حذفها. تواصل مع المركز: ' + escHtml(MANIFEST.centerPhone || MANIFEST.centerName) + '</p><input id="updateFileGate" type="file" accept=".json" onchange="importUpdateFile(this.files[0])" /><p style="font-size:11px;color:#64748b">إذا وصلك ملف تحديث من المركز اختره بالأعلى.</p>');
      }

      const dLeft = daysLeft();
      if (dLeft !== null && dLeft < 0) {
        return renderGate('<h2 style="color:#991b1b">انتهت صلاحية هذه النسخة</h2><p>تاريخ الانتهاء: ' + escHtml(copyState.expiresAt) + '. بياناتك محفوظة ولم يتم حذفها. تواصل مع المركز للتجديد: ' + escHtml(MANIFEST.centerPhone || MANIFEST.centerName) + '</p><input id="updateFileGate" type="file" accept=".json" onchange="importUpdateFile(this.files[0])" /><p style="font-size:11px;color:#64748b">إذا وصلك ملف تحديث أو تمديد من المركز اختره بالأعلى.</p>');
      }

      if (MANIFEST.copyType === 'parent' && !copyState.parentUnlocked) {
        return renderGate('<h2>نسخة ولي الأمر — ' + escHtml(MANIFEST.centerName) + '</h2><p>أدخل كود الطفل بالمركز لفتح النسخة وتفعيلها على هذا الجهاز:</p><input id="parentCodeInput" placeholder="مثال: C-001" dir="ltr" style="margin:8px 0;text-align:center" /><button class="btn btn-pri" style="width:100%;justify-content:center" onclick="tryParentCode()">فتح النسخة</button><p id="gateErr" style="color:#dc2626;font-size:12px"></p>');
      }

      if (!copyState.boundDeviceId) {
        copyState.boundDeviceId = myDev;
        writeJson(STORAGE_STATE, copyState);
      } else if (copyState.boundDeviceId !== myDev) {
        return renderGate('<h2 style="color:#991b1b">هذه النسخة مفعلة لجهاز واحد فقط، تواصل مع المركز</h2><p>إذا كان لديك كود فك ربط الجهاز لمرة واحدة أدخله هنا:</p><input id="unbindInput" placeholder="XXXX-XXXX" dir="ltr" style="margin:8px 0;text-align:center" /><button class="btn btn-pri" style="width:100%;justify-content:center" onclick="tryUnbind()">فك الربط ونقل لهذا الجهاز</button><p id="gateErr" style="color:#dc2626;font-size:12px"></p>');
      }

      const loginCfg = readJson(STORAGE_LOGIN, null);
      if (loginCfg && loginCfg.enabled && sessionStorage.getItem('rehab_copy_logged_' + MANIFEST.copyId) !== '1') {
        return renderGate('<h2>تسجيل الدخول الاختياري</h2><input id="loginUser" placeholder="اسم المستخدم" style="margin:6px 0" /><input id="loginPass" type="password" placeholder="كلمة المرور" style="margin:6px 0" /><button class="btn btn-pri" style="width:100%;justify-content:center" onclick="tryUserLogin()">دخول</button><p id="gateErr" style="color:#dc2626;font-size:12px"></p>');
      }

      document.getElementById('gateRoot').innerHTML = '';
      document.getElementById('appRoot').classList.remove('hidden');
      logActivity('فتح النسخة', 'تم فتح النسخة على الجهاز');
      renderAlerts();
      renderTabs();
      renderTab();
    }

    function renderAlerts() {
      const box = document.getElementById('alertsBox');
      const msgs = [];
      const dLeft = daysLeft();
      if (dLeft !== null && dLeft <= 3) {
        msgs.push('<div class="alert alert-warn">تنبيه: متبقي <strong>' + dLeft + '</strong> يوم على انتهاء صلاحية هذه النسخة (' + escHtml(copyState.expiresAt) + ').</div>');
      }
      if (copyState.lastSyncAt) {
        const diffDays = (Date.now() - new Date(copyState.lastSyncAt).getTime()) / 86400000;
        if (diffDays > 3) {
          msgs.push('<div class="alert alert-warn">تنبيه مزامنة: مر أكثر من 3 أيام على آخر مزامنة. يرجى إرسال/استقبال ملف مزامنة.</div>');
        }
      }
      box.innerHTML = msgs.join('');
    }

    function getAllowedTabs() {
      const p = copyState.permissions || {};
      const list = [{ id: 'overview', label: 'الرئيسية' }];
      if (p.viewChildren) list.push({ id: 'children', label: MANIFEST.copyType === 'parent' ? 'بيانات طفلي' : 'الأطفال والحالات' });
      if (p.viewAppointments || p.viewSessions) list.push({ id: 'sessions', label: 'الجلسات والمواعيد' });
      if (p.viewPlans) list.push({ id: 'plans', label: 'الخطط والتقدم' });
      if (p.viewFinance && MANIFEST.copyType !== 'parent') list.push({ id: 'finance', label: 'المالية' });
      if (p.sendParentCopy && (MANIFEST.copyType === 'manager' || MANIFEST.copyType === 'secretary')) {
        list.push({ id: 'parent_copy', label: 'إرسال نسخة ولي أمر' });
      }
      if (p.exportSync) list.push({ id: 'sync', label: 'المزامنة والتحديث' });
      list.push({ id: 'security', label: 'اسم المستخدم وكلمة المرور' });
      return list;
    }

    function renderTabs() {
      const tabs = getAllowedTabs();
      document.getElementById('tabsBar').innerHTML = tabs.map(t =>
        '<button type="button" class="tab ' + (currentTab === t.id ? 'active' : '') + '" onclick="switchTab(\\'' + t.id + '\\')">' + escHtml(t.label) + '</button>'
      ).join('');
    }

    function switchTab(id) { currentTab = id; renderTabs(); renderTab(); }

    function renderTab() {
      const el = document.getElementById('tabContent');
      const tables = appData.tables || {};
      const kids = tables.children || [];
      const sessions = tables.sessions || [];
      const plans = tables.plans || [];
      const payments = tables.payments || [];
      const p = copyState.permissions || {};

      if (currentTab === 'overview') {
        el.innerHTML = '<div class="card"><h3 style="margin:0 0 8px">' + escHtml(MANIFEST.copyTypeLabel) + '</h3>' +
          '<p>المستلم: <strong>' + escHtml(MANIFEST.recipientName) + '</strong> · رقم النسخة: <strong>' + escHtml(MANIFEST.copyNumber) + '</strong></p>' +
          '<p>الصلاحية: <strong>' + escHtml(copyState.expiresAt || 'بدون انتهاء') + '</strong> · آخر مزامنة: <strong>' + escHtml(copyState.lastSyncAt ? new Date(copyState.lastSyncAt).toLocaleString('ar-EG') : 'لم تتم مزامنة بعد') + '</strong></p>' +
          '<div class="grid" style="margin-top:10px">' +
          '<div class="card" style="margin:0"><strong>الأطفال المتاحين:</strong> ' + kids.length + '</div>' +
          '<div class="card" style="margin:0"><strong>الجلسات المسجلة:</strong> ' + sessions.length + '</div>' +
          '<div class="card" style="margin:0"><strong>الخطط:</strong> ' + plans.length + '</div>' +
          '</div></div>';
        return;
      }

      if (currentTab === 'children') {
        const addForm = p.editChildren ? '<div class="card"><h4 style="margin:0 0 8px">تسجيل طفل جديد</h4><div class="grid"><input id="newChildName" placeholder="الاسم الكامل الثلاثي" /><input id="newChildCode" placeholder="كود الطفل (مثال C-101)" /><input id="newChildMother" placeholder="اسم الأم" /><input id="newChildPhone" placeholder="واتساب ولي الأمر" /></div><button class="btn btn-suc" style="margin-top:8px" onclick="addChildRecord()">حفظ الطفل</button></div>' : '';
        const rows = kids.length === 0 ? '<p>لا توجد بيانات مسجلة بعد</p>' : kids.map(c =>
          '<div class="card" style="margin-bottom:8px"><strong>' + escHtml(c.fullName || c.name || c.title) + '</strong> (' + escHtml(c.code || '-') + ')<div style="font-size:12px;color:#64748b">الأم: ' + escHtml(c.motherName || '-') + ' · الهاتف: ' + escHtml(c.guardianWhatsapp || c.phone || '-') + '</div></div>'
        ).join('');
        el.innerHTML = addForm + rows;
        return;
      }

      if (currentTab === 'sessions') {
        const addNote = p.editSessionNotes ? '<div class="card"><h4 style="margin:0 0 8px">إضافة ملاحظة جلسة / تقدم</h4><div class="grid"><select id="noteChildCode">' + kids.map(c => '<option value="' + escHtml(c.code) + '">' + escHtml(c.fullName) + ' (' + escHtml(c.code) + ')</option>').join('') + '</select><input id="noteDate" type="date" value="' + new Date().toISOString().slice(0,10) + '" /><textarea id="noteText" placeholder="ملاحظات الجلسة والتقدم..."></textarea></div><button class="btn btn-suc" style="margin-top:8px" onclick="addSessionNote()">حفظ الملاحظة</button></div>' : '';
        const rows = sessions.length === 0 ? '<p>لا توجد جلسات مسجلة بعد</p>' : sessions.slice(0, 40).map(s =>
          '<div class="card" style="margin-bottom:8px"><strong>' + escHtml(s.childName || s.childCode || '-') + '</strong> — ' + escHtml(s.sessionDate || s.createdAt?.slice(0,10) || '-') + ' (' + escHtml(s.status || 'جلسة') + ')<div style="font-size:12px;color:#475569;margin-top:4px">' + escHtml(s.notes || s.sessionNotes || s.title || '') + '</div></div>'
        ).join('');
        el.innerHTML = addNote + rows;
        return;
      }

      if (currentTab === 'plans') {
        el.innerHTML = plans.length === 0 ? '<div class="card">لا توجد خطط مسجلة بعد</div>' : plans.map(pl =>
          '<div class="card"><strong>' + escHtml(pl.title || pl.name || '-') + '</strong> (' + escHtml(pl.childCode || '-') + ')<div style="font-size:12px;color:#64748b">' + escHtml(pl.description || pl.notes || '') + '</div></div>'
        ).join('');
        return;
      }

      if (currentTab === 'finance') {
        el.innerHTML = payments.length === 0 ? '<div class="card">لا توجد مدفوعات مسجلة بعد</div>' : payments.slice(0, 40).map(pm =>
          '<div class="card"><strong>' + escHtml(pm.childName || pm.title || '-') + '</strong> — ' + escHtml(pm.amount || 0) + ' (' + escHtml(pm.paymentDate || pm.createdAt?.slice(0,10) || '-') + ')</div>'
        ).join('');
        return;
      }

      if (currentTab === 'parent_copy') {
        const pLog = readJson(STORAGE_PARENTS_LOG, []);
        el.innerHTML = '<div class="card"><h3 style="margin:0 0 8px">إرسال نسخة ولي أمر</h3>' +
          '<p style="font-size:12px;color:#64748b">اختر الطفل لتوليد نسخة ولي أمر مقفلة بكود الطفل الخاص به. يتم تسجيلها في السجل وإدراجها تلقائياً في ملف المزامنة التالي للمركز.</p>' +
          '<div class="grid"><select id="pChildSelect">' + kids.map(c => '<option value="' + escHtml(c.code) + '">' + escHtml(c.fullName) + ' (' + escHtml(c.code) + ')</option>').join('') + '</select>' +
          '<input id="pParentName" placeholder="اسم ولي الأمر" />' +
          '<input id="pParentPhone" placeholder="رقم واتساب ولي الأمر" /></div>' +
          '<button class="btn btn-suc" style="margin-top:8px" onclick="generateParentCopyFromHere()">توليد نسخة ولي أمر مفعلة</button></div>' +
          '<div class="card"><strong>النسخ الصادرة لأولياء الأمور (' + pLog.length + '):</strong>' +
          (pLog.length === 0 ? '<p>لم يتم إصدار نسخ أولياء أمور بعد.</p>' : pLog.map(x => {
            let digits = String(x.recipientPhone || '').replace(/\\D+/g, '');
            if (digits.startsWith('00')) digits = digits.slice(2);
            if (/^01[0125]\\d{8}$/.test(digits)) digits = '2' + digits;
            const rawMsg = 'السلام عليكم ' + x.recipientName + '\\nمرفق نسخة ولي الأمر الخاصة بالطفل: ' + x.childName + '\\nكود الطفل لفتح النسخة أول مرة: ' + x.childCode + '\\nلإضافة البرنامج للشاشة الرئيسية كتطبيق: افتح الرابط ثم من قائمة المتصفح اختر "إضافة إلى الشاشة الرئيسية".';
            const msg = encodeURIComponent(rawMsg);
            const isMob = /Android|iPhone|iPad|iPod|Huawei|HarmonyOS/i.test(navigator.userAgent || '');
            const waDeep = 'whatsapp://send?phone=' + digits + '&text=' + msg;
            const waWeb = 'https://web.whatsapp.com/send?phone=' + digits + '&text=' + msg;
            const waSafeUrl = (isMob ? waDeep : waWeb).replace(/'/g, '%27');
            const waClickJs = isMob
              ? "window.location.href='" + waSafeUrl + "';"
              : "window.open('" + waSafeUrl + "','_blank','noopener');";
            return '<p style="font-size:12px">' + escHtml(x.copyNumber) + ' — ' + escHtml(x.childName) + ' (' + escHtml(x.childCode) + ') — ' + escHtml(x.recipientName) + ' <button type="button" class="btn btn-suc" style="padding:3px 8px;font-size:11px" onclick="' + waClickJs + '">واتساب</button></p>';
          }).join('')) + '</div>';
        return;
      }

      if (currentTab === 'sync') {
        const hasPre = Boolean(localStorage.getItem(STORAGE_PRESYNC));
        el.innerHTML = '<div class="card"><h3 style="margin:0 0 8px">المزامنة الذكية والتحديثات</h3>' +
          '<p style="font-size:12px;color:#64748b">آخر مزامنة: <strong>' + escHtml(copyState.lastSyncAt ? new Date(copyState.lastSyncAt).toLocaleString('ar-EG') : 'لم تتم بعد') + '</strong></p>' +
          '<div class="row" style="margin-bottom:10px">' +
          '<button class="btn btn-pri" onclick="exportSyncFile()">إرسال مزامنة</button>' +
          '<label class="btn btn-suc" style="cursor:pointer">استقبال مزامنة<input type="file" accept=".json" class="hidden" onchange="importSyncFile(this.files[0]);this.value=\\'\\'" /></label>' +
          '<label class="btn btn-warn" style="cursor:pointer">استيراد ملف تحديث<input type="file" accept=".json" class="hidden" onchange="importUpdateFile(this.files[0]);this.value=\\'\\'" /></label>' +
          (hasPre ? '<button class="btn btn-dan" onclick="restorePreSync()">استعادة ما قبل آخر مزامنة</button>' : '') +
          '</div></div>';
        return;
      }

      if (currentTab === 'security') {
        const cfg = readJson(STORAGE_LOGIN, { enabled: false, username: '', passwordHash: '' });
        el.innerHTML = '<div class="card"><h3 style="margin:0 0 8px">تغيير اسم المستخدم وكلمة المرور (اختياري)</h3>' +
          '<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" id="optLoginEn" style="width:auto" ' + (cfg.enabled ? 'checked' : '') + ' /> تفعيل الدخول باسم مستخدم وكلمة مرور</label>' +
          '<div class="grid"><input id="optLoginU" value="' + escHtml(cfg.username || '') + '" placeholder="اسم المستخدم" /><input id="optLoginP" type="password" placeholder="كلمة المرور الجديدة" /></div>' +
          '<button class="btn btn-suc" style="margin-top:8px" onclick="saveOptionalLogin()">حفظ إعدادات الدخول</button></div>';
      }
    }

    function addChildRecord() {
      const name = (document.getElementById('newChildName')?.value || '').trim();
      const code = (document.getElementById('newChildCode')?.value || '').trim().toUpperCase();
      if (!name || !code) return notify('يرجى إدخال اسم الطفل وكوده.', true);
      const now = new Date().toISOString();
      appData.tables.children = appData.tables.children || [];
      appData.tables.children.push({
        id: 'ch_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
        code, fullName: name,
        motherName: (document.getElementById('newChildMother')?.value || '').trim(),
        guardianWhatsapp: (document.getElementById('newChildPhone')?.value || '').trim(),
        createdAt: now, updatedAt: now,
        createdByCopy: MANIFEST.copyNumber, createdByRole: MANIFEST.copyType
      });
      writeJson(STORAGE_DATA, appData);
      logActivity('إضافة طفل', name + ' (' + code + ')');
      notify('تم حفظ الطفل بنجاح على الجهاز.');
      renderTab();
    }

    function addSessionNote() {
      const childCode = document.getElementById('noteChildCode')?.value || '';
      const date = document.getElementById('noteDate')?.value || new Date().toISOString().slice(0,10);
      const text = (document.getElementById('noteText')?.value || '').trim();
      if (!childCode || !text) return notify('اختر الطفل واكتب الملاحظة.', true);
      const child = (appData.tables.children || []).find(c => c.code === childCode);
      const now = new Date().toISOString();
      appData.tables.sessions = appData.tables.sessions || [];
      appData.tables.sessions.unshift({
        id: 'ses_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
        childCode, childName: child ? child.fullName : childCode,
        sessionDate: date, status: 'تمت', notes: text,
        createdAt: now, updatedAt: now,
        createdByCopy: MANIFEST.copyNumber, createdByRole: MANIFEST.copyType
      });
      writeJson(STORAGE_DATA, appData);
      logActivity('ملاحظة جلسة', childCode + ': ' + text.slice(0, 60));
      notify('تم حفظ ملاحظة الجلسة بنجاح.');
      renderTab();
    }

    function exportSyncFile() {
      try {
        const since = copyState.lastSyncAt || null;
        const deltaTables = {};
        for (const [k, list] of Object.entries(appData.tables || {})) {
          if (!Array.isArray(list)) continue;
          const changed = since ? list.filter(r => String(r.updatedAt || r.createdAt || '') > since) : list;
          if (changed.length > 0) deltaTables[k] = changed;
        }
        const payload = {
          kind: 'rehab_smart_sync_v1',
          exportedAt: new Date().toISOString(),
          since,
          senderCopyId: MANIFEST.copyId,
          senderCopyNumber: MANIFEST.copyNumber,
          senderCopyType: MANIFEST.copyType,
          senderName: MANIFEST.recipientName,
          tables: deltaTables,
          parentCopiesLog: readJson(STORAGE_PARENTS_LOG, []),
          activityLog: readJson(STORAGE_ACT, [])
        };
        const fileName = 'sync-' + MANIFEST.copyNumber + '-' + new Date().toISOString().slice(0,10) + '.json';
        safeDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), fileName);
        copyState.lastSyncAt = payload.exportedAt;
        writeJson(STORAGE_STATE, copyState);
        notify('تم تصدير ملف المزامنة: ' + fileName);
        renderAlerts();
      } catch (err) { notify('خطأ في تصدير المزامنة: ' + err.message, true); }
    }

    function importSyncFile(file) {
      if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const parsed = JSON.parse(String(r.result || ''));
          if (!parsed || parsed.kind !== 'rehab_smart_sync_v1' || typeof parsed.tables !== 'object') {
            return notify('ملف المزامنة غير صالح. لم تتغير أي بيانات.', true);
          }
          writeJson(STORAGE_PRESYNC, appData);
          let added = 0, updated = 0, conflicts = 0;
          for (const [tbl, incoming] of Object.entries(parsed.tables)) {
            if (!Array.isArray(incoming)) continue;
            const cur = Array.isArray(appData.tables[tbl]) ? appData.tables[tbl] : [];
            const map = new Map(cur.map(x => [x.id, x]));
            for (const item of incoming) {
              if (!item || !item.id) continue;
              const prev = map.get(item.id);
              if (!prev) { map.set(item.id, item); added++; }
              else {
                const pt = String(prev.updatedAt || prev.createdAt || '');
                const it = String(item.updatedAt || item.createdAt || '');
                if (it > pt) { map.set(item.id, item); updated++; if (pt) conflicts++; }
              }
            }
            appData.tables[tbl] = Array.from(map.values());
          }
          writeJson(STORAGE_DATA, appData);
          copyState.lastSyncAt = new Date().toISOString();
          writeJson(STORAGE_STATE, copyState);
          logActivity('استقبال مزامنة', 'جديد: ' + added + ' · محدث: ' + updated + ' · تعارض: ' + conflicts);
          notify('تمت المزامنة: ' + added + ' جديد، ' + updated + ' تحديث، ' + conflicts + ' تعارض.');
          renderTab();
        } catch (err) { notify('ملف المزامنة تالف: ' + err.message, true); }
      };
      r.readAsText(file);
    }

    function restorePreSync() {
      const snap = readJson(STORAGE_PRESYNC, null);
      if (!snap) return notify('لا توجد نسخة احتياطية قبل المزامنة.', true);
      appData = snap;
      writeJson(STORAGE_DATA, appData);
      notify('تمت استعادة البيانات قبل آخر مزامنة بنجاح.');
      renderTab();
    }

    function importUpdateFile(file) {
      if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const u = JSON.parse(String(r.result || ''));
          if (!u || u.kind !== 'rehab_copy_update_v1' || u.copyId !== MANIFEST.copyId) {
            return notify('ملف التحديث لا يخص هذه النسخة أو غير صالح.', true);
          }
          if (u.action === 'stop') copyState.status = 'موقوفة';
          if (u.action === 'reactivate') copyState.status = 'مفعلة';
          if (u.action === 'extend') copyState.expiresAt = u.newExpiresAt ?? null;
          if (u.action === 'update_permissions' && u.customPermissions) copyState.permissions = u.customPermissions;
          if (u.action === 'unbind_device' && u.unbindCode) copyState.remoteUnbindHash = hashSimple(String(u.unbindCode).toUpperCase());
          writeJson(STORAGE_STATE, copyState);
          logActivity('تطبيق ملف تحديث', u.action + ' — ' + (u.message || ''));
          notify('تم تطبيق ملف التحديث بنجاح.');
          boot();
        } catch (err) { notify('تعذر قراءة ملف التحديث: ' + err.message, true); }
      };
      r.readAsText(file);
    }

    function saveOptionalLogin() {
      const enabled = Boolean(document.getElementById('optLoginEn')?.checked);
      const username = (document.getElementById('optLoginU')?.value || '').trim();
      const pass = (document.getElementById('optLoginP')?.value || '');
      const prev = readJson(STORAGE_LOGIN, null);
      writeJson(STORAGE_LOGIN, {
        enabled, username,
        passwordHash: pass ? hashSimple(pass) : (prev?.passwordHash || ''),
        updatedAt: new Date().toISOString()
      });
      notify(enabled ? 'تم تفعيل وحفظ اسم المستخدم وكلمة المرور.' : 'تم إيقاف كلمة المرور الاختيارية.');
    }

    function generateParentCopyFromHere() {
      const code = document.getElementById('pChildSelect')?.value || '';
      const parentName = (document.getElementById('pParentName')?.value || '').trim() || ('ولي أمر ' + code);
      const parentPhone = (document.getElementById('pParentPhone')?.value || '').trim();
      const child = (appData.tables.children || []).find(c => c.code === code);
      if (!child) return notify('اختر طفلاً مسجلاً أولاً.', true);
      const pLog = readJson(STORAGE_PARENTS_LOG, []);
      const num = 'CP-P-' + String(pLog.length + 1).padStart(3, '0');
      const rec = {
        copyId: 'copy_parent_' + Date.now(),
        copyNumber: num,
        copyType: 'parent',
        recipientName: parentName,
        recipientPhone: parentPhone,
        createdByRole: MANIFEST.copyType,
        createdByName: MANIFEST.recipientName,
        createdAt: new Date().toISOString(),
        expiresAt: null,
        status: 'مفعلة',
        activationToken: 'ACT-' + Date.now().toString(36).toUpperCase(),
        assignedChildCodes: [code],
        childCode: code,
        childName: child.fullName || code,
        customPermissions: { viewChildren: true, viewAppointments: true, viewSessions: true, viewPlans: true, exportSync: true },
        lastFollowUpAt: new Date().toISOString(),
        notes: 'صادرة من ' + MANIFEST.copyTypeLabel,
        problems: [],
        activityLog: []
      };
      pLog.unshift(rec);
      writeJson(STORAGE_PARENTS_LOG, pLog);
      logActivity('توليد نسخة ولي أمر', child.fullName + ' (' + code + ')');
      const childSessions = (appData.tables.sessions || []).filter(s => s.childCode === code);
      const childPlans = (appData.tables.plans || []).filter(s => s.childCode === code);
      const pData = {
        centerName: MANIFEST.centerName,
        centerPhone: MANIFEST.centerPhone,
        copyNumber: num,
        recipientName: parentName,
        childCode: code,
        childName: child.fullName || code,
        child: child,
        sessions: childSessions,
        plans: childPlans
      };
      const safeData = JSON.stringify(pData).replace(/<\\/script>/gi, '<\\\\/script>');
      const parentHtml = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>نسخة ولي الأمر — ' + escHtml(child.fullName || code) + '</title>' +
        '<style>*{box-sizing:border-box;font-family:Cairo,system-ui,sans-serif}body{margin:0;background:#f1f5f9;color:#0f172a;padding-bottom:34px}.card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin:12px auto;max-width:760px}.wm{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:18px;font-weight:800;color:rgba(15,23,42,.05);pointer-events:none;white-space:nowrap}.ft{position:fixed;bottom:0;left:0;right:0;height:22px;background:#fff;border-top:1px solid #e2e8f0;display:flex;align-items:center;justify-content:center;font-size:10.5px;opacity:.65;pointer-events:none}input{width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:7px;margin:8px 0;text-align:center}button{background:' + escHtml(MANIFEST.primaryColor || '#0f766e') + ';color:#fff;border:0;border-radius:7px;padding:9px 16px;font-weight:700;cursor:pointer;width:100%}</style>' +
        '</head><body><div class="wm">' + escHtml(parentName) + ' · ' + escHtml(num) + '</div><div id="root"></div>' +
        '<div class="ft">حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757</div>' +
        '<script>const D=' + safeData + ';const SK="rehab_pc_"+D.copyNumber;const DK="rehab_device_fp_v1";' +
        'function eh(s){return String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}' +
        'function dev(){try{let d=localStorage.getItem(DK);if(!d){d="DEV-"+Date.now().toString(36).toUpperCase();localStorage.setItem(DK,d);}return d;}catch{return "DEV";}}' +
        'function rs(){try{return JSON.parse(localStorage.getItem(SK)||"null")||{};}catch{return {};}}' +
        'function ws(o){try{localStorage.setItem(SK,JSON.stringify(o));}catch{}}' +
        'function show(){const r=document.getElementById("root");let h="<div class=card><h2>"+eh(D.centerName)+" — متابعة "+eh(D.childName)+"</h2><p>كود الطفل: <b>"+eh(D.childCode)+"</b> · نسخة عرض فقط</p></div>";' +
        'h+="<div class=card><h3>الجلسات ("+D.sessions.length+")</h3>"+(D.sessions.length?D.sessions.map(s=>"<p><b>"+eh(s.sessionDate||"-")+"</b> — "+eh(s.status||"")+"<br>"+eh(s.notes||s.sessionNotes||"")+"</p>").join(""):"<p>لا توجد جلسات مسجلة بعد.</p>")+"</div>";' +
        'h+="<div class=card><h3>الخطط ("+D.plans.length+")</h3>"+(D.plans.length?D.plans.map(p=>"<p><b>"+eh(p.title||p.name||"-")+"</b><br>"+eh(p.description||p.notes||"")+"</p>").join(""):"<p>لا توجد خطط مسجلة بعد.</p>")+"</div>";r.innerHTML=h;}' +
        'function unlock(){const v=(document.getElementById("ci")?.value||"").trim().toUpperCase();if(v===String(D.childCode).trim().toUpperCase()){ws({ok:true,dev:dev()});boot();}else{document.getElementById("er").textContent="كود الطفل غير صحيح";}}' +
        'function boot(){const st=rs(),md=dev();if(!st.ok){document.getElementById("root").innerHTML="<div class=card style=max-width:420px;margin-top:60px;text-align:center><h2>نسخة ولي الأمر</h2><p>أدخل كود الطفل لفتح النسخة:</p><input id=ci placeholder=C-001 dir=ltr><button onclick=unlock()>فتح النسخة</button><p id=er style=color:#dc2626></p></div>";return;}if(st.dev&&st.dev!==md){document.getElementById("root").innerHTML="<div class=card style=max-width:420px;margin-top:60px;text-align:center><h2 style=color:#991b1b>هذه النسخة مفعلة لجهاز واحد فقط، تواصل مع المركز</h2></div>";return;}show();}' +
        'boot();<\\/script></body></html>';
      const fileName = 'نسخة-ولي-أمر-' + (child.fullName || code).replace(/\\s+/g, '-') + '.html';
      safeDownload(new Blob([parentHtml], { type: 'text/html;charset=utf-8' }), fileName);
      notify('تم توليد نسخة ولي الأمر وتوثيقها في السجل لإرسالها مع المزامنة القادمة. كود الطفل: ' + code);
      renderTab();
    }

    boot();
  </script>
</body>
</html>`;
}
