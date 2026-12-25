import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, FileCode, FileJson, Save, X } from 'lucide-react';
import {
  type BackupExportFormat,
  buildSuggestedBackupBaseName,
  isSaveFilePickerSupported,
  sanitizeBackupFileName,
  saveBlobToDevice,
} from '../core/backupManager';
import { createFullBackupPayload, ensureDailyAutoBackup } from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { buildStandaloneOfflineHtml } from '../core/offlineHtmlExport';

interface SaveBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify: (message: string) => void;
  onBackupSaved?: () => void;
}

export const SaveBackupModal: React.FC<SaveBackupModalProps> = ({
  isOpen,
  onClose,
  onNotify,
  onBackupSaved,
}) => {
  const [fileNameBase, setFileNameBase] = useState(() => buildSuggestedBackupBaseName());
  const [format, setFormat] = useState<BackupExportFormat>('json');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (isOpen) {
      setFileNameBase(buildSuggestedBackupBaseName());
      setFeedback(null);
      setSaving(false);
    }
  }, [isOpen]);

  useForceCloseModals(() => {
    if (isOpen) onClose();
  });

  if (!isOpen) return null;

  const pickerAvailable = isSaveFilePickerSupported();
  const finalPreviewName = sanitizeBackupFileName(fileNameBase, format);

  const handleConfirmSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const payload = await createFullBackupPayload();
      const content =
        format === 'html'
          ? buildStandaloneOfflineHtml(payload)
          : JSON.stringify(payload, null, 2);
      const mimeType =
        format === 'html' ? 'text/html;charset=utf-8' : 'application/json;charset=utf-8';
      const blob = new Blob([content], { type: mimeType });

      const result = await saveBlobToDevice({
        blob,
        rawFileName: fileNameBase,
        format,
        preferPicker: true,
      });

      if (result.cancelled) {
        setFeedback({ type: 'error', text: 'تم إلغاء الحفظ — بياناتك محفوظة كما هي.' });
        onNotify('تم إلغاء حفظ الملف.');
        return;
      }

      if (!result.saved) {
        const msg = result.error || 'تعذر حفظ الملف على الجهاز.';
        setFeedback({ type: 'error', text: msg });
        onNotify(msg);
        return;
      }

      // Also refresh local device auto-backup snapshot
      try {
        await ensureDailyAutoBackup(true);
        onBackupSaved?.();
      } catch {
        // Non-blocking snapshot refresh
      }

      const methodNote =
        result.method === 'picker'
          ? 'في المكان الذي اخترته على الجهاز'
          : 'في مجلد التنزيلات (Downloads)';
      const successMsg = `تم حفظ نسخة البيانات بنجاح ${methodNote}: ${result.fileName}`;
      setFeedback({ type: 'success', text: successMsg });
      onNotify(successMsg);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `حدث خطأ أثناء الحفظ: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء حفظ نسخة البيانات.';
      setFeedback({ type: 'error', text: msg });
      onNotify(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="حفظ نسخة من البيانات"
      onClick={onClose}
    >
      <form
        onSubmit={handleConfirmSave}
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 flex flex-col gap-3 text-xs shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <Save className="w-4 h-4 shrink-0" style={{ color: 'var(--color-primary)' }} />
            <h2 className="text-sm font-bold text-slate-900">حفظ نسخة من البيانات</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-7 h-7 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="font-bold text-slate-700">اسم الملف (يمكنك تعديله قبل الحفظ)</span>
          <input
            type="text"
            value={fileNameBase}
            onChange={(e) => setFileNameBase(e.target.value)}
            placeholder="backup-2026-12-25"
            dir="ltr"
            className="h-9 px-3 rounded border border-slate-200 bg-white text-xs font-mono-tabular text-left"
          />
          <span className="text-[11px] text-slate-500">
            سيتم الحفظ باسم: <strong dir="ltr">{finalPreviewName}</strong>
          </span>
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="font-bold text-slate-700">صيغة الملف</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFormat('json')}
              className={`flex items-center justify-center gap-1.5 h-9 px-3 rounded border text-xs font-bold transition-colors ${
                format === 'json'
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileJson className="w-4 h-4" />
              <span>JSON (كاملة للاستيراد)</span>
            </button>
            <button
              type="button"
              onClick={() => setFormat('html')}
              className={`flex items-center justify-center gap-1.5 h-9 px-3 rounded border text-xs font-bold transition-colors ${
                format === 'html'
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileCode className="w-4 h-4" />
              <span>HTML (نسخة أوفلاين)</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed bg-slate-50 border border-slate-200 rounded p-2.5 text-slate-600">
          {pickerAvailable
            ? 'متصفحك يدعم اختيار مكان الحفظ على الجهاز مباشرة عند الضغط على "حفظ على الجهاز".'
            : 'على هذا المتصفح/الجوال سيتم حفظ الملف تلقائياً في مجلد التنزيلات (Downloads).'}
        </p>

        {feedback && (
          <div
            role="status"
            className={`flex items-start gap-2 rounded border p-2.5 text-xs font-medium ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
          <button
            type="button"
            onClick={onClose}
            className="btn btn-sec btn-sm"
          >
            إغلاق
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn btn-suc btn-sm inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ على الجهاز'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
