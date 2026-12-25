import type { BackupPayload } from '../types/system';

export type BackupExportFormat = 'json' | 'html';

export const AUTO_SAVE_TIMESTAMP_KEY = 'rehab_last_autosave_at_v1';
export const AUTO_SAVE_SNAPSHOT_KEY = 'rehab_last_autosave_snapshot_v1';
export const AUTO_SAVE_EVENT = 'rehab:autosaved';

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<{
    name?: string;
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export function buildSuggestedBackupBaseName(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `backup-${y}-${m}-${d}_${hh}-${mm}`;
}

export function sanitizeBackupFileName(rawName: string, format: BackupExportFormat): string {
  const ext = `.${format}`;
  const cleaned = rawName
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/\.+$/g, '');
  const fallbackBase = buildSuggestedBackupBaseName();
  const base = cleaned || fallbackBase;
  return base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
}

export function isSaveFilePickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as SaveFilePickerWindow).showSaveFilePicker === 'function';
}

export interface SaveToDeviceResult {
  saved: boolean;
  cancelled?: boolean;
  method: 'picker' | 'download';
  fileName: string;
  error?: string;
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  // Remove link shortly after and delay revoking ObjectURL so mobile/Huawei browsers finish saving
  window.setTimeout(() => {
    try {
      if (a.parentNode) a.parentNode.removeChild(a);
    } catch {
      // ignore cleanup error
    }
  }, 1500);
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore cleanup error
    }
  }, 5000);
}

/**
 * Safely saves a Blob to the user's device:
 * - Tries window.showSaveFilePicker when supported and requested.
 * - Handles user cancel (AbortError) cleanly.
 * - Automatically falls back to <a download> on mobile/Huawei browsers or restricted iframes.
 * - Never throws unhandled exceptions or closes the active screen.
 */
export async function saveBlobToDevice(params: {
  blob: Blob;
  rawFileName: string;
  format: BackupExportFormat;
  preferPicker?: boolean;
}): Promise<SaveToDeviceResult> {
  const fileName = sanitizeBackupFileName(params.rawFileName, params.format);
  const preferPicker = params.preferPicker !== false;

  if (preferPicker && isSaveFilePickerSupported()) {
    try {
      const picker = (window as SaveFilePickerWindow).showSaveFilePicker!;
      const mimeType =
        params.format === 'html' ? 'text/html' : 'application/json';
      const handle = await picker({
        suggestedName: fileName,
        types: [
          {
            description:
              params.format === 'html'
                ? 'نسخة أوفلاين (HTML)'
                : 'نسخة بيانات كاملة (JSON)',
            accept: { [mimeType]: [`.${params.format}`] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(params.blob);
      await writable.close();
      return {
        saved: true,
        method: 'picker',
        fileName: handle.name || fileName,
      };
    } catch (err) {
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
      if (name === 'AbortError') {
        return {
          saved: false,
          cancelled: true,
          method: 'picker',
          fileName,
        };
      }
      // SecurityError / cross-origin iframe restriction / unsupported device -> fallback to download
      try {
        triggerBrowserDownload(params.blob, fileName);
        return {
          saved: true,
          method: 'download',
          fileName,
        };
      } catch (fallbackErr) {
        return {
          saved: false,
          method: 'download',
          fileName,
          error:
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'تعذر حفظ الملف على الجهاز.',
        };
      }
    }
  }

  try {
    triggerBrowserDownload(params.blob, fileName);
    return {
      saved: true,
      method: 'download',
      fileName,
    };
  } catch (err) {
    return {
      saved: false,
      method: 'download',
      fileName,
      error: err instanceof Error ? err.message : 'تعذر تحميل الملف على الجهاز.',
    };
  }
}

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  payload?: BackupPayload;
  recordCount?: number;
}

/**
 * Strictly validates an imported JSON object before any existing data is modified.
 */
export function validateBackupPayload(raw: unknown): BackupValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      error: 'ملف النسخة الاحتياطية غير صالح أو تالف (يجب أن يكون ملف JSON صحيح للنظام).',
    };
  }

  const obj = raw as Record<string, unknown>;
  if (!obj.settings || typeof obj.settings !== 'object' || Array.isArray(obj.settings)) {
    return {
      valid: false,
      error: 'الملف لا يحتوي على قسم الإعدادات (settings). لم يتم تغيير أي بيانات حالية.',
    };
  }

  if (!obj.tables || typeof obj.tables !== 'object' || Array.isArray(obj.tables)) {
    return {
      valid: false,
      error: 'الملف لا يحتوي على جداول البيانات (tables). لم يتم تغيير أي بيانات حالية.',
    };
  }

  const tablesObj = obj.tables as Record<string, unknown>;
  const tableKeys = Object.keys(tablesObj);
  if (tableKeys.length === 0) {
    return {
      valid: false,
      error: 'ملف النسخة الاحتياطية فارغ من الجداول. لم يتم تغيير أي بيانات حالية.',
    };
  }

  let recordCount = 0;
  for (const key of tableKeys) {
    const val = tablesObj[key];
    if (!Array.isArray(val)) {
      return {
        valid: false,
        error: `بنية الجدول "${key}" غير سليمة داخل الملف. لم يتم تغيير أي بيانات حالية.`,
      };
    }
    recordCount += val.length;
  }

  if (obj.customFields !== undefined && !Array.isArray(obj.customFields)) {
    return {
      valid: false,
      error: 'بنية الحقول المخصصة غير سليمة. لم يتم تغيير أي بيانات حالية.',
    };
  }

  if (obj.customFieldValues !== undefined && !Array.isArray(obj.customFieldValues)) {
    return {
      valid: false,
      error: 'بنية قيم الحقول المخصصة غير سليمة. لم يتم تغيير أي بيانات حالية.',
    };
  }

  return {
    valid: true,
    payload: raw as BackupPayload,
    recordCount,
  };
}

export function recordAutoSaveTimestamp(): string {
  const nowIso = new Date().toISOString();
  try {
    localStorage.setItem(AUTO_SAVE_TIMESTAMP_KEY, nowIso);
  } catch {
    // ignore storage quota errors
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTO_SAVE_EVENT, { detail: { savedAt: nowIso } }));
    }
  } catch {
    // ignore event dispatch errors
  }
  return nowIso;
}

export function getLastAutoSaveTimestamp(): string | null {
  try {
    return localStorage.getItem(AUTO_SAVE_TIMESTAMP_KEY);
  } catch {
    return null;
  }
}

export function formatAutoSaveClock(iso: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}
