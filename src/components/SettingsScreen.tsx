import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Building2,
  CheckCircle2,
  Download,
  FileCode,
  History,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AUTO_SAVE_EVENT,
  buildSuggestedBackupBaseName,
  formatAutoSaveClock,
  getLastAutoSaveTimestamp,
  saveBlobToDevice,
  validateBackupPayload,
} from '../core/backupManager';
import {
  createFullBackupPayload,
  ensureDailyAutoBackup,
  getTableRecords,
  importFullBackupPayload,
  putTableRecord,
  recordAutofillValue,
  recordSettingsAudit,
  ROLE_LABELS,
  saveSettings,
  smartAutofill,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { smartSearch } from '../core/arabicUtils';
import { ALL_21_TABLES, SCREENS, WEEK_DAYS } from '../core/navigation';
import { buildStandaloneOfflineHtml } from '../core/offlineHtmlExport';
import type {
  AuditLogRecord,
  AutoAlertToggles,
  AutofillConfirmationRequest,
  BackupPayload,
  BaseEntityRecord,
  CenterRoomRecord,
  CenterRoomStatus,
  CustomFieldDefinition,
  CustomFieldScope,
  CustomFieldType,
  CustomFieldValueRecord,
  CustomWhatsappTemplate,
  DailyAutoBackupRecord,
  FontSizeOption,
  NotificationRecipientMode,
  NotificationSendTiming,
  NotificationToggles,
  RolePermissionConfig,
  ScreenDefinition,
  ScreenId,
  SessionDurationOption,
  SystemSettings,
  TableName,
  UserRoleId,
  WeekDayId,
} from '../types/system';
import { CopyCenterSection } from './CopyCenterSection';
import { CustomFieldsSection } from './CustomFieldsSection';

interface SettingsScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  settings: SystemSettings;
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  tableCounts: Record<TableName, number>;
  dailyBackup: DailyAutoBackupRecord | null;
  onSelectTab: (tabId: string) => void;
  onUpdateSettings: (updater: (prev: SystemSettings) => SystemSettings) => void;
  onAddCustomField: (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => void;
  onUpdateCustomFieldValue: (fieldId: string, entityKey: string, value: string) => void;
  onRequestAutofillConfirm: (req: AutofillConfirmationRequest) => void;
  onRefreshDatabaseCounts: () => Promise<void>;
  onBackupRestored: () => void;
  onOpenSaveBackupModal?: () => void;
  onDailyBackupUpdated?: () => Promise<void> | void;
  onNotify: (message: string) => void;
  isNonMainCopy?: boolean;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  screen,
  activeTabId,
  settings,
  customFields,
  customFieldValues,
  tableCounts,
  dailyBackup,
  onSelectTab,
  onUpdateSettings,
  onAddCustomField,
  onUpdateCustomFieldValue,
  onRequestAutofillConfirm,
  onRefreshDatabaseCounts,
  onBackupRestored,
  onOpenSaveBackupModal,
  onDailyBackupUpdated,
  onNotify,
  isNonMainCopy = false,
}) => {
  const visibleTabs = useMemo(
    () => (isNonMainCopy ? screen.tabs.filter((t) => t.id !== 'copy_center') : screen.tabs),
    [isNonMainCopy, screen.tabs]
  );
  const currentTab = visibleTabs.find((t) => t.id === activeTabId) ?? visibleTabs[0];
  const [newPaymentLabel, setNewPaymentLabel] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [lastSavedIso, setLastSavedIso] = useState<string | null>(() =>
    getLastAutoSaveTimestamp()
  );

  useEffect(() => {
    const onAutoSaved = (e: Event) => {
      const custom = e as CustomEvent<{ savedAt?: string }>;
      setLastSavedIso(custom.detail?.savedAt || getLastAutoSaveTimestamp());
    };
    window.addEventListener(AUTO_SAVE_EVENT, onAutoSaved);
    return () => window.removeEventListener(AUTO_SAVE_EVENT, onAutoSaved);
  }, []);
  const [installPromptEvent, setInstallPromptEvent] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        }
      );
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleSaveAllSettingsNow = () => {
    try {
      const ok = saveSettings(settings);
      if (!ok) {
        onNotify('تعذر حفظ الإعدادات على الجهاز (قد تكون مساحة التخزين ممتلئة).');
        return;
      }
      onNotify('تم الحفظ بنجاح');
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `حدث خطأ أثناء حفظ الإعدادات: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء حفظ الإعدادات.'
      );
    }
  };

  const handleInstallApp = async () => {
    if (installPromptEvent) {
      try {
        await installPromptEvent.prompt();
        const choice = await installPromptEvent.userChoice;
        setInstallPromptEvent(null);
        if (choice.outcome === 'accepted') {
          onNotify('تم تثبيت التطبيق بنجاح.');
        } else {
          onNotify('تم إلغاء تثبيت التطبيق.');
        }
      } catch {
        onNotify('تعذر تشغيل نافذة التثبيت التلقائية، يمكنك التثبيت من قائمة المتصفح.');
      }
      return;
    }
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      onNotify('التطبيق مثبت بالفعل ويعمل بوضع التطبيق المستقل.');
    } else {
      onNotify('لتثبيت التطبيق على جهازك: افتح قائمة المتصفح واختر "تثبيت التطبيق" أو "إضافة للشاشة الرئيسية".');
    }
  };

  // Custom field builder state inside Settings -> custom_fields tab
  const [cfScreenId, setCfScreenId] = useState<ScreenId>('children');
  const [cfTabId, setCfTabId] = useState<string>('files');
  const [cfLabel, setCfLabel] = useState('');
  const [cfType, setCfType] = useState<CustomFieldType>('text');
  const [cfOptions, setCfOptions] = useState('');
  const [cfScope, setCfScope] = useState<CustomFieldScope>('all_children');
  const [cfChildCode, setCfChildCode] = useState('');

  // Rooms management state (operations tab)
  const [roomsList, setRoomsList] = useState<CenterRoomRecord[]>([]);
  const [roomFormOpen, setRoomFormOpen] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [rmNumber, setRmNumber] = useState('');
  const [rmName, setRmName] = useState('');
  const [rmSpecialty, setRmSpecialty] = useState('تخاطب');
  const [rmStatus, setRmStatus] = useState<CenterRoomStatus>('فاضية');
  const [rmNotes, setRmNotes] = useState('');

  // Custom WhatsApp Templates state
  const [tplTitle, setTplTitle] = useState('');
  const [tplText, setTplText] = useState('');

  // Backup restore inline confirmation
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);

  // Audit Log state (read-only)
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditSearch, setAuditSearch] = useState('');

  const selectedScreenDef = SCREENS.find((s) => s.id === cfScreenId) ?? SCREENS[1];

  useForceCloseModals(() => {
    setRestoreModalOpen(false);
  });

  const loadRoomsAndAudit = useCallback(async () => {
    const entRows = await getTableRecords<BaseEntityRecord>('entities');
    setRoomsList(
      (entRows as unknown as CenterRoomRecord[]).filter((r) => r.recordType === 'center_room')
    );
    setAuditLogs(
      (entRows as unknown as AuditLogRecord[])
        .filter((r) => r.recordType === 'audit_log')
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    );
  }, []);

  useEffect(() => {
    loadRoomsAndAudit();
  }, [loadRoomsAndAudit, currentTab.id]);

  const filteredAuditLogs = useMemo(() => {
    if (!auditSearch.trim()) return auditLogs;
    return smartSearch(auditLogs, auditSearch, (l) => [
      l.actorName,
      ROLE_LABELS[l.actorRole] ?? l.actorRole,
      l.actionLabel,
      l.entityLabel,
      l.oldSummary,
      l.newSummary,
    ]).map((m) => m.item);
  }, [auditLogs, auditSearch]);

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rmNumber.trim() || !rmName.trim()) {
      onNotify('يرجى إدخال رقم الغرفة واسمها.');
      return;
    }
    const existing = editingRoomId ? roomsList.find((r) => r.id === editingRoomId) : undefined;
    const now = new Date().toISOString();
    const record: CenterRoomRecord = {
      id: existing?.id ?? `room_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      recordType: 'center_room',
      roomNumber: rmNumber.trim(),
      name: rmName.trim(),
      specialty: rmSpecialty.trim(),
      status: rmStatus,
      notes: rmNotes.trim(),
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await putTableRecord('entities', record);
    setRoomFormOpen(false);
    setEditingRoomId(null);
    setRmNumber('');
    setRmName('');
    setRmNotes('');
    await loadRoomsAndAudit();
    await onRefreshDatabaseCounts();
    onNotify(editingRoomId ? 'تم تحديث بيانات الغرفة.' : 'تمت إضافة الغرفة بنجاح.');
  };

  const handleToggleRoomArchive = async (rm: CenterRoomRecord) => {
    await putTableRecord('entities', {
      ...rm,
      archived: !rm.archived,
      updatedAt: new Date().toISOString(),
    });
    await loadRoomsAndAudit();
    onNotify(rm.archived ? 'تمت استعادة الغرفة من الأرشيف.' : 'تمت أرشفة الغرفة.');
  };

  const handleAddCustomTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplTitle.trim() || !tplText.trim()) {
      onNotify('يرجى كتابة عنوان القالب ونصه.');
      return;
    }
    const newItem: CustomWhatsappTemplate = {
      id: `ctpl_${Date.now()}`,
      title: tplTitle.trim(),
      text: tplText.trim(),
    };
    onUpdateSettings((prev) => ({
      ...prev,
      customWhatsappTemplates: [...(prev.customWhatsappTemplates ?? []), newItem],
    }));
    recordSettingsAudit('إضافة قالب واتساب', '-', newItem.title);
    setTplTitle('');
    setTplText('');
    onNotify('تمت إضافة القالب بنجاح.');
  };

  const handleTogglePermission = (roleId: UserRoleId, key: keyof RolePermissionConfig) => {
    onUpdateSettings((prev) => {
      const currentPerms = prev.rolePermissions ?? {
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
          canViewMedicalReports: true,
          canEditMedicalReports: false,
          canViewAttendance: false,
          canEditAttendance: false,
          canEditSettings: false,
        },
      };
      const oldVal = Boolean(currentPerms[roleId]?.[key]);
      const updatedRole = {
        ...currentPerms[roleId],
        [key]: !oldVal,
      };
      recordSettingsAudit(
        'تعديل صلاحيات المستخدم',
        `${ROLE_LABELS[roleId]} (${key}): ${oldVal ? 'مفعل' : 'معطل'}`,
        `${ROLE_LABELS[roleId]} (${key}): ${!oldVal ? 'مفعل' : 'معطل'}`
      );
      return {
        ...prev,
        rolePermissions: {
          ...currentPerms,
          [roleId]: updatedRole,
        },
      };
    });
  };

  const handleConfirmRestoreLatestBackup = async () => {
    try {
      if (!dailyBackup) {
        const msg = 'لا توجد نسخة تلقائية محفوظة بعد.';
        setBackupStatus({ type: 'error', text: msg });
        onNotify(msg);
        setRestoreModalOpen(false);
        return;
      }
      const { recordCount } = await importFullBackupPayload(dailyBackup.payload);
      await onRefreshDatabaseCounts();
      await loadRoomsAndAudit();
      onBackupRestored();
      await onDailyBackupUpdated?.();
      await recordSettingsAudit(
        'استعادة آخر نسخة تلقائية',
        'البيانات قبل الاستعادة',
        `نسخة بتاريخ ${dailyBackup.dateKey}`
      );
      setRestoreModalOpen(false);
      const msg = `تمت استعادة البيانات من آخر حفظ بنجاح (${dailyBackup.dateKey} · ${recordCount} سجل).`;
      setBackupStatus({ type: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      setRestoreModalOpen(false);
      const msg =
        err instanceof Error
          ? `تعذر استعادة آخر حفظ: ${err.message}`
          : 'تعذر استعادة النسخة الاحتياطية.';
      setBackupStatus({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleLogoUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const result = reader.result;
        onUpdateSettings((prev) => ({ ...prev, logoDataUrl: result }));
        onNotify('تم تحديث شعار المركز في الهيدر والتقارير فوراً.');
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleWorkingDay = (dayId: WeekDayId) => {
    onUpdateSettings((prev) => {
      const isWorking = prev.workingDays.includes(dayId);
      const nextWorking = isWorking
        ? prev.workingDays.filter((d) => d !== dayId)
        : [...prev.workingDays, dayId];
      const nextOff = WEEK_DAYS.map((d) => d.id).filter((d) => !nextWorking.includes(d));
      return {
        ...prev,
        workingDays: nextWorking,
        offDays: nextOff,
      };
    });
  };

  const handleAddPaymentMethod = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPaymentLabel.trim();
    if (!trimmed) return;
    onUpdateSettings((prev) => ({
      ...prev,
      paymentMethods: [
        ...prev.paymentMethods,
        {
          id: `pm_${Date.now()}`,
          label: trimmed,
          enabled: true,
        },
      ],
    }));
    setNewPaymentLabel('');
    onNotify('تمت إضافة طريقة الدفع الجديدة.');
  };

  const handlePaymentLabelEdit = (id: string, label: string) => {
    onUpdateSettings((prev) => ({
      ...prev,
      paymentMethods: prev.paymentMethods.map((pm) =>
        pm.id === id ? { ...pm, label } : pm
      ),
    }));
  };

  const handleTogglePaymentMethod = (id: string) => {
    onUpdateSettings((prev) => ({
      ...prev,
      paymentMethods: prev.paymentMethods.map((pm) =>
        pm.id === id ? { ...pm, enabled: !pm.enabled } : pm
      ),
    }));
  };

  const handleToggleNotification = (key: keyof NotificationToggles) => {
    onUpdateSettings((prev) => ({
      ...prev,
      notificationToggles: {
        ...prev.notificationToggles,
        [key]: !prev.notificationToggles[key],
      },
    }));
  };

  const handleTemplateAutofill = (
    fieldKey: string,
    fieldLabel: string,
    currentVal: string,
    setter: (val: string) => void
  ) => {
    const res = smartAutofill(fieldKey, fieldLabel, currentVal, onRequestAutofillConfirm, setter);
    if (res.status === 'no_history') {
      onNotify('لا توجد نصوص محفوظة مسبقاً لهذا الحقل بعد. اكتب النص وسيتم حفظه تلقائياً للاستخدام القادم.');
    } else if (res.status === 'applied') {
      onNotify(`تم تطبيق الملء التلقائي لحقل "${fieldLabel}".`);
    }
  };

  const handleDownloadJsonBackup = async () => {
    setBackupStatus(null);
    try {
      const payload = await createFullBackupPayload();
      const jsonText = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const suggested = buildSuggestedBackupBaseName();
      const result = await saveBlobToDevice({
        blob,
        rawFileName: suggested,
        format: 'json',
        preferPicker: false,
      });
      if (!result.saved) {
        const msg = result.error || 'تعذر تصدير ملف النسخة الاحتياطية.';
        setBackupStatus({ type: 'error', text: msg });
        onNotify(msg);
        return;
      }
      try {
        await ensureDailyAutoBackup(true);
        await onDailyBackupUpdated?.();
      } catch {
        // Non-blocking snapshot refresh
      }
      const msg = `تم تصدير جميع بيانات المشروع بنجاح باسم: ${result.fileName}`;
      setBackupStatus({ type: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `حدث خطأ أثناء التصدير: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء تصدير البيانات.';
      setBackupStatus({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleDownloadOfflineHtml = async () => {
    setBackupStatus(null);
    try {
      const payload = await createFullBackupPayload();
      const html = buildStandaloneOfflineHtml(payload);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const result = await saveBlobToDevice({
        blob,
        rawFileName: `rehab-center-offline-${new Date().toISOString().slice(0, 10)}`,
        format: 'html',
        preferPicker: false,
      });
      if (!result.saved) {
        const msg = result.error || 'تعذر تصدير ملف HTML أوفلاين.';
        setBackupStatus({ type: 'error', text: msg });
        onNotify(msg);
        return;
      }
      const msg = `تم تصدير نسخة HTML أوفلاين بنجاح باسم: ${result.fileName}`;
      setBackupStatus({ type: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `حدث خطأ أثناء تصدير HTML: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء تصدير نسخة HTML.';
      setBackupStatus({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleDownloadDailyBackup = async () => {
    setBackupStatus(null);
    try {
      if (!dailyBackup) {
        const msg = 'لا توجد نسخة يومية محفوظة بعد.';
        setBackupStatus({ type: 'error', text: msg });
        onNotify(msg);
        return;
      }
      const blob = new Blob([JSON.stringify(dailyBackup.payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const result = await saveBlobToDevice({
        blob,
        rawFileName: `rehab-daily-backup-${dailyBackup.dateKey}`,
        format: 'json',
        preferPicker: false,
      });
      if (!result.saved) {
        const msg = result.error || 'تعذر تحميل النسخة اليومية.';
        setBackupStatus({ type: 'error', text: msg });
        onNotify(msg);
        return;
      }
      const msg = `تم تحميل النسخة التلقائية اليومية بنجاح: ${result.fileName}`;
      setBackupStatus({ type: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `حدث خطأ أثناء تحميل النسخة اليومية: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء تحميل النسخة اليومية.';
      setBackupStatus({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleImportJson = (file: File | null) => {
    if (!file) return;
    setBackupStatus(null);
    try {
      const reader = new FileReader();
      reader.onerror = () => {
        const msg = 'تعذر قراءة الملف من الجهاز. تأكد أن الملف غير تالف وحاول مرة أخرى.';
        setBackupStatus({ type: 'error', text: msg });
        onNotify(msg);
      };
      reader.onload = async () => {
        try {
          const text = String(reader.result ?? '');
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            throw new Error('الملف المختار ليس بصيغة JSON سليمة أو قد يكون تالفاً. لم يتم تغيير أي بيانات حالية.');
          }
          const validation = validateBackupPayload(parsed);
          if (!validation.valid || !validation.payload) {
            throw new Error(validation.error || 'ملف النسخة الاحتياطية غير صالح. لم يتم تغيير أي بيانات حالية.');
          }
          const { recordCount } = await importFullBackupPayload(validation.payload);
          await onRefreshDatabaseCounts();
          await loadRoomsAndAudit();
          onBackupRestored();
          await onDailyBackupUpdated?.();
          const msg = `تم استيراد البيانات بنجاح من "${file.name}" (${recordCount} سجل) وتم تحديث الواجهة فوراً.`;
          setBackupStatus({ type: 'success', text: msg });
          onNotify(msg);
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'تعذر استيراد ملف النسخة الاحتياطية. بقيت بياناتك الحالية كما هي.';
          setBackupStatus({ type: 'error', text: msg });
          onNotify(msg);
        }
      };
      reader.readAsText(file);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `تعذر فتح الملف للاستيراد: ${err.message}`
          : 'تعذر فتح الملف للاستيراد.';
      setBackupStatus({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleCreateGlobalCustomField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfLabel.trim()) {
      onNotify('يرجى إدخال اسم الحقل.');
      return;
    }
    const parsedOptions =
      cfType === 'select'
        ? cfOptions
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    if (cfType === 'select' && (!parsedOptions || parsedOptions.length === 0)) {
      onNotify('يرجى إدخال خيارات القائمة المنسدلة.');
      return;
    }
    if (cfScope === 'single_child' && !cfChildCode.trim()) {
      onNotify('يرجى إدخال كود الطفل.');
      return;
    }

    onAddCustomField({
      screenId: cfScreenId,
      tabId: cfTabId,
      label: cfLabel.trim(),
      type: cfType,
      options: parsedOptions,
      scope: cfScope,
      targetChildCode: cfScope === 'single_child' ? cfChildCode.trim().toUpperCase() : undefined,
    });
    setCfLabel('');
    setCfOptions('');
    onNotify('تمت إضافة الحقل المخصص إلى التبويب بنجاح بدون حذف أي حقل قديم.');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="toolbar mb-0 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-bold full-name-display">{screen.label}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleInstallApp}
              className="btn btn-sec btn-sm inline-flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>تثبيت التطبيق</span>
            </button>
            <button
              type="button"
              onClick={handleSaveAllSettingsNow}
              className="btn btn-suc btn-sm inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ الإعدادات</span>
            </button>
          </div>
        </div>
        <div
          className="filters mb-0"
          role="tablist"
          aria-label="تبويبات الإعدادات"
        >
          <div className="top-tabs-bar">
            {visibleTabs.map((tab) => {
              const isActive = tab.id === currentTab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectTab(tab.id)}
                  className={`tab-btn ${isActive ? 'active' : ''}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tab 1: هوية المشروع */}
      {currentTab.id === 'identity' && (
        <div className="cards-stack">
          <div className="card gap-3">
            <h2 className="dash-c-title">البيانات الأساسية والهوية البصرية</h2>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">
                اسم المركز (يظهر في الهيدر وكل التقارير فوراً)
              </label>
              <input
                type="text"
                value={settings.centerName}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, centerName: e.target.value }))
                }
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">
                شعار المركز (اللوجو - يظهر في الهيدر والتقارير)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                {settings.logoDataUrl && (
                  <img
                    src={settings.logoDataUrl}
                    alt="شعار المركز"
                    className="w-14 h-14 rounded object-cover border border-slate-200"
                  />
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleLogoUpload(e.target.files?.[0] ?? null)}
                  className="text-xs text-slate-600"
                />
                {settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings((prev) => ({ ...prev, logoDataUrl: '' }))
                    }
                    className="btn btn-dan btn-sm"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>إزالة الشعار</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">العنوان</label>
              <input
                type="text"
                value={settings.address}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, address: e.target.value }))
                }
                placeholder="أدخل عنوان المركز"
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">التليفون</label>
              <input
                type="tel"
                value={settings.phone}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, phone: e.target.value }))
                }
                placeholder="رقم هاتف المركز"
                className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">رقم واتساب المركز</label>
              <input
                type="tel"
                value={settings.whatsapp}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, whatsapp: e.target.value }))
                }
                placeholder="رقم الواتساب المعتمد للمركز"
                className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">الإيميل</label>
              <input
                type="email"
                value={settings.email}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, email: e.target.value }))
                }
                placeholder="البريد الإلكتروني للمركز"
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <h2 className="text-sm font-bold text-slate-900">الألوان واللغة والتاريخ والعملة</h2>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">اللون الأساسي</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={settings.primaryColor}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, primaryColor: e.target.value }))
                  }
                  className="w-10 h-9 p-0.5 border border-slate-200 rounded cursor-pointer"
                />
                <input
                  type="text"
                  value={settings.primaryColor}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, primaryColor: e.target.value }))
                  }
                  className="h-9 px-3 text-xs font-mono-tabular border border-slate-200 rounded-md w-32"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">اللون الثانوي</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={settings.secondaryColor}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, secondaryColor: e.target.value }))
                  }
                  className="w-10 h-9 p-0.5 border border-slate-200 rounded cursor-pointer"
                />
                <input
                  type="text"
                  value={settings.secondaryColor}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, secondaryColor: e.target.value }))
                  }
                  className="h-9 px-3 text-xs font-mono-tabular border border-slate-200 rounded-md w-32"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">لغة النظام</span>
              <p className="text-xs text-slate-600">
                العربية (RTL) هي اللغة الأساسية للنظام، ويتوفر زر التحويل بين العربية والإنجليزية داخل شاشة التقارير فقط.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700">التقويم والتاريخ</span>
              <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.reportIncludeHijri}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      reportIncludeHijri: e.target.checked,
                    }))
                  }
                />
                <span>عرض التاريخ الهجري اختيارياً بجانب التاريخ الميلادي الأساسي في التقارير</span>
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">العملة</label>
              <input
                type="text"
                value={settings.currency}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, currency: e.target.value }))
                }
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: التشغيل والخط */}
      {currentTab.id === 'operations' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <h2 className="text-sm font-bold text-slate-900">مواعيد العمل ومدة الجلسة</h2>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">بداية العمل اليومي</label>
              <input
                type="time"
                value={settings.workStart}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, workStart: e.target.value }))
                }
                className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-44"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">نهاية العمل اليومي</label>
              <input
                type="time"
                value={settings.workEnd}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, workEnd: e.target.value }))
                }
                className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-44"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700">
                أيام العمل (الأيام غير المحددة تُحتسب أيام إجازة)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((day) => {
                  const active = settings.workingDays.includes(day.id);
                  return (
                    <button
                      key={day.id}
                      type="button"
                      onClick={() => toggleWorkingDay(day.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                        active
                          ? 'text-white border-transparent'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                      style={
                        active ? { backgroundColor: 'var(--color-primary)' } : undefined
                      }
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">
                أيام الإجازة الحالية:{' '}
                {settings.offDays.length > 0
                  ? settings.offDays
                      .map((id) => WEEK_DAYS.find((d) => d.id === id)?.label ?? id)
                      .join(' · ')
                  : 'لا توجد أيام إجازة محددة'}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">مدة الجلسة الافتراضية</label>
              <select
                value={settings.defaultSessionDuration}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    defaultSessionDuration: Number(e.target.value) as SessionDurationOption,
                  }))
                }
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md w-44"
              >
                <option value={30}>30 دقيقة</option>
                <option value={45}>45 دقيقة</option>
                <option value={60}>60 دقيقة</option>
              </select>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">حجم الخط العام للنظام</h2>
              <button
                type="button"
                onClick={() => {
                  onUpdateSettings((prev) => ({ ...prev, fontSize: 'medium' }));
                  onNotify('تمت إعادة تعيين حجم الخط إلى المتوسط.');
                }}
                className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة تعيين للمتوسط</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'small', label: 'صغير' },
                  { id: 'medium', label: 'متوسط (الافتراضي)' },
                  { id: 'large', label: 'كبير' },
                ] as { id: FontSizeOption; label: string }[]
              ).map((opt) => {
                const isSelected = settings.fontSize === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings((prev) => ({ ...prev, fontSize: opt.id }))
                    }
                    className={`px-3.5 py-2 rounded-md text-xs font-medium border transition-colors ${
                      isSelected
                        ? 'text-white border-transparent'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                    style={
                      isSelected ? { backgroundColor: 'var(--color-primary)' } : undefined
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <h2 className="text-sm font-bold text-slate-900">طرق الدفع المعتمدة</h2>

            <div className="flex flex-col gap-2">
              {settings.paymentMethods.map((pm) => (
                <div
                  key={pm.id}
                  className="flex items-center gap-2 border border-slate-200 rounded-md p-2"
                >
                  <input
                    type="checkbox"
                    checked={pm.enabled}
                    onChange={() => handleTogglePaymentMethod(pm.id)}
                    aria-label={`تفعيل ${pm.label}`}
                  />
                  <input
                    type="text"
                    value={pm.label}
                    onChange={(e) => handlePaymentLabelEdit(pm.id, e.target.value)}
                    className="flex-1 h-8 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                  />
                </div>
              ))}
            </div>

            <form onSubmit={handleAddPaymentMethod} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newPaymentLabel}
                onChange={(e) => setNewPaymentLabel(e.target.value)}
                placeholder="إضافة طريقة دفع جديدة..."
                className="flex-1 h-9 px-3 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
              <button
                type="submit"
                className="btn btn-suc btn-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة</span>
              </button>
            </form>
          </div>

          {/* Center Rooms Management */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-teal-700" />
                <span>إدارة غرف المركز ({roomsList.filter((r) => !r.archived).length} نشطة)</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditingRoomId(null);
                  setRmNumber('');
                  setRmName('');
                  setRmSpecialty('تخاطب');
                  setRmStatus('فاضية');
                  setRmNotes('');
                  setRoomFormOpen((prev) => !prev);
                }}
                className="btn btn-pri btn-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ إضافة غرفة</span>
              </button>
            </div>

            {roomFormOpen && (
              <form
                onSubmit={handleSaveRoom}
                className="border border-slate-200 bg-slate-50 rounded-md p-3 flex flex-col gap-2.5 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={rmNumber}
                    onChange={(e) => setRmNumber(e.target.value)}
                    placeholder="رقم الغرفة * (مثال: غرفة 101)"
                    className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                    required
                  />
                  <input
                    type="text"
                    value={rmName}
                    onChange={(e) => setRmName(e.target.value)}
                    placeholder="اسم الغرفة * (مثال: عيادة التخاطب 1)"
                    className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                    required
                  />
                  <input
                    type="text"
                    value={rmSpecialty}
                    onChange={(e) => setRmSpecialty(e.target.value)}
                    placeholder="التخصص"
                    className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                  />
                  <select
                    value={rmStatus}
                    onChange={(e) => setRmStatus(e.target.value as CenterRoomStatus)}
                    className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                  >
                    <option value="فاضية">فاضية</option>
                    <option value="مشغولة">مشغولة</option>
                    <option value="تحت الصيانة">تحت الصيانة</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={rmNotes}
                    onChange={(e) => setRmNotes(e.target.value)}
                    placeholder="ملاحظات الغرفة..."
                    className="flex-1 h-8 px-2.5 rounded border border-slate-200 bg-white"
                  />
                  <button
                    type="submit"
                    className="h-8 px-3 rounded text-white font-medium"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    {editingRoomId ? 'حفظ التعديلات' : 'حفظ الغرفة'}
                  </button>
                </div>
              </form>
            )}

            {roomsList.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد غرف مسجلة بعد</p>
            ) : (
              <div className="flex flex-col gap-2">
                {roomsList.map((rm) => (
                  <div
                    key={rm.id}
                    className={`border rounded-md p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                      rm.archived ? 'bg-slate-50 border-slate-200 opacity-70' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {rm.roomNumber} — {rm.name} ({rm.status})
                      </p>
                      <p className="text-slate-600">
                        التخصص: {rm.specialty || '-'} {rm.notes ? `· ${rm.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRoomId(rm.id);
                          setRmNumber(rm.roomNumber);
                          setRmName(rm.name);
                          setRmSpecialty(rm.specialty);
                          setRmStatus(rm.status);
                          setRmNotes(rm.notes);
                          setRoomFormOpen(true);
                        }}
                        className="h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleRoomArchive(rm)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      >
                        <Archive className="w-3 h-3" />
                        <span>{rm.archived ? 'استعادة' : 'أرشفة'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: الرسائل والإشعارات */}
      {currentTab.id === 'notifications' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <h2 className="text-sm font-bold text-slate-900">تفعيل الإشعارات الفردية</h2>

            {(
              [
                { key: 'welcome', label: 'رسالة الترحيب عند التسجيل' },
                { key: 'appointmentReminder', label: 'تذكير الموعد قبل الجلسة' },
                { key: 'weeklyReport', label: 'إشعار التقرير الأسبوعي' },
                { key: 'paymentNotice', label: 'إشعار السداد والاشتراكات' },
                { key: 'sessionChange', label: 'إشعار تعديل أو تأجيل الجلسة' },
              ] as { key: keyof NotificationToggles; label: string }[]
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-3 border border-slate-200 rounded-md p-2.5 cursor-pointer"
              >
                <span className="text-xs font-medium text-slate-800">{item.label}</span>
                <input
                  type="checkbox"
                  checked={settings.notificationToggles[item.key]}
                  onChange={() => handleToggleNotification(item.key)}
                />
              </label>
            ))}

            <h3 className="text-xs font-bold text-slate-800 pt-2 border-t border-slate-100">
              التنبيهات التلقائية الذكية (تشغيل / إيقاف كل تنبيه على حدة)
            </h3>
            {(
              [
                { key: 'tomorrowSession', label: 'تنبيه موعد بكرة (قبل 24 ساعة)' },
                { key: 'cancelledSession', label: 'تنبيه جلسة ملغية' },
                { key: 'overdueInstallment', label: 'تنبيه قسط متأخر' },
                { key: 'readyReport', label: 'تنبيه تقرير جاهز' },
                { key: 'childBirthday', label: 'تنبيه عيد ميلاد الطفل' },
                { key: 'lowPackage', label: 'تنبيه باقة قربت تخلص (باقي 2 جلسة)' },
                { key: 'inactive14Days', label: 'تنبيه طفل منقطع (14 يوم بدون جلسة)' },
                { key: 'subscriptionEnded', label: 'تنبيه انتهاء اشتراك' },
                { key: 'planExpiring7Days', label: 'تنبيه قرب انتهاء خطة خلال 7 أيام' },
                { key: 'certificateExpiring30Days', label: 'تنبيه قرب انتهاء شهادة أخصائي خلال 30 يوم' },
              ] as { key: keyof AutoAlertToggles; label: string }[]
            ).map((item) => {
              const currentToggles: AutoAlertToggles = settings.autoAlertToggles ?? {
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
              };
              const isChecked =
                currentToggles[item.key] !== undefined ? Boolean(currentToggles[item.key]) : true;
              return (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 border border-slate-200 rounded-md p-2.5 cursor-pointer"
                >
                  <span className="text-xs font-medium text-slate-800">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        autoAlertToggles: {
                          ...(prev.autoAlertToggles ?? currentToggles),
                          [item.key]: !isChecked,
                        },
                      }))
                    }
                  />
                </label>
              );
            })}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <h2 className="text-sm font-bold text-slate-900">نصوص الرسائل وتوقيت الإرسال</h2>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700">نص رسالة الترحيب</label>
                <button
                  type="button"
                  onClick={() =>
                    handleTemplateAutofill(
                      'tpl_welcome',
                      'نص رسالة الترحيب',
                      settings.welcomeMessage,
                      (val) => onUpdateSettings((prev) => ({ ...prev, welcomeMessage: val }))
                    )
                  }
                  className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>ملء تلقائي</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={settings.welcomeMessage}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, welcomeMessage: e.target.value }))
                }
                onBlur={(e) => recordAutofillValue('tpl_welcome', e.target.value)}
                placeholder="اكتب نص رسالة الترحيب المعتمد للمركز"
                className="p-2.5 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700">نص رسالة تذكير الموعد</label>
                <button
                  type="button"
                  onClick={() =>
                    handleTemplateAutofill(
                      'tpl_reminder',
                      'نص رسالة تذكير الموعد',
                      settings.appointmentReminderMessage,
                      (val) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          appointmentReminderMessage: val,
                        }))
                    )
                  }
                  className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>ملء تلقائي</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={settings.appointmentReminderMessage}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    appointmentReminderMessage: e.target.value,
                  }))
                }
                onBlur={(e) => recordAutofillValue('tpl_reminder', e.target.value)}
                placeholder="اكتب نص رسالة تذكير الموعد"
                className="p-2.5 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700">نص رسالة التقرير الأسبوعي</label>
                <button
                  type="button"
                  onClick={() =>
                    handleTemplateAutofill(
                      'tpl_weekly',
                      'نص رسالة التقرير الأسبوعي',
                      settings.weeklyReportMessage,
                      (val) =>
                        onUpdateSettings((prev) => ({ ...prev, weeklyReportMessage: val }))
                    )
                  }
                  className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>ملء تلقائي</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={settings.weeklyReportMessage}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({ ...prev, weeklyReportMessage: e.target.value }))
                }
                onBlur={(e) => recordAutofillValue('tpl_weekly', e.target.value)}
                placeholder="اكتب نص رسالة التقرير الأسبوعي"
                className="p-2.5 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">مستلمو الإشعارات</label>
              <select
                value={settings.recipientMode}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    recipientMode: e.target.value as NotificationRecipientMode,
                  }))
                }
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                <option value="parent_only">ولي الأمر فقط</option>
                <option value="parent_and_specialist">ولي الأمر + الأخصائي</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">توقيت الإرسال</label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={settings.sendTiming}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      sendTiming: e.target.value as NotificationSendTiming,
                    }))
                  }
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="before_24h">قبل الموعد بـ 24 ساعة</option>
                  <option value="before_2h">قبل الموعد بساعتين</option>
                  <option value="daily_fixed">إرسال يومي في توقيت محدد</option>
                  <option value="weekly_fixed">إرسال أسبوعي في توقيت محدد</option>
                </select>
                <input
                  type="time"
                  value={settings.sendClockTime}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, sendClockTime: e.target.value }))
                  }
                  className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
                />
                <select
                  value={settings.weeklyAutoSendDay || 'thursday'}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      weeklyAutoSendDay: e.target.value as WeekDayId,
                    }))
                  }
                  aria-label="يوم إرسال التقرير الأسبوعي التلقائي"
                  className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                >
                  {WEEK_DAYS.map((wd) => (
                    <option key={wd.id} value={wd.id}>
                      يوم التقرير الأسبوعي: {wd.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Extra Built-in & Custom WhatsApp Templates + Monthly Auto Report */}
            <div className="border-t border-slate-100 pt-3 flex flex-col gap-3">
              <h3 className="text-xs font-bold text-slate-800">
                قوالب رسائل واتساب الإضافية (المتغيرات المتاحة: {'{الطفل}'} {'{المركز}'} {'{المتبقي}'})
              </h3>
              {(
                [
                  { key: 'birthdayMessage', label: 'نص رسالة عيد ميلاد الطفل' },
                  { key: 'absenceMessage', label: 'نص رسالة الغياب' },
                  { key: 'rescheduleMessage', label: 'نص رسالة تأجيل الجلسة' },
                  { key: 'installmentReminderMessage', label: 'نص رسالة تذكير القسط' },
                  { key: 'goalAchievedMessage', label: 'نص رسالة تحقيق هدف' },
                ] as const
              ).map((fld) => (
                <div key={fld.key} className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">{fld.label}</label>
                  <textarea
                    rows={2}
                    value={settings[fld.key] ?? ''}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({ ...prev, [fld.key]: e.target.value }))
                    }
                    placeholder={`اكتب ${fld.label}...`}
                    className="p-2 text-xs bg-white border border-slate-200 rounded-md"
                  />
                </div>
              ))}

              {/* Custom WhatsApp Templates (+ إضافة قالب) */}
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-2 text-xs">
                <p className="font-bold text-slate-800">قوالب واتساب مخصصة إضافية</p>
                <form onSubmit={handleAddCustomTemplate} className="flex flex-col gap-2">
                  <input
                    type="text"
                    value={tplTitle}
                    onChange={(e) => setTplTitle(e.target.value)}
                    placeholder="عنوان القالب الجديد..."
                    className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                  />
                  <textarea
                    rows={2}
                    value={tplText}
                    onChange={(e) => setTplText(e.target.value)}
                    placeholder="نص القالب..."
                    className="p-2 rounded border border-slate-200 bg-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 self-start h-8 px-3 rounded text-white font-medium"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ إضافة قالب</span>
                  </button>
                </form>

                {(settings.customWhatsappTemplates ?? []).map((ct) => (
                  <div
                    key={ct.id}
                    className="border border-slate-200 rounded bg-white p-2 flex flex-col gap-1"
                  >
                    <input
                      type="text"
                      value={ct.title}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          customWhatsappTemplates: (prev.customWhatsappTemplates ?? []).map((x) =>
                            x.id === ct.id ? { ...x, title: e.target.value } : x
                          ),
                        }))
                      }
                      className="h-7 px-2 rounded border border-slate-200 font-bold text-slate-800"
                    />
                    <textarea
                      rows={2}
                      value={ct.text}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          customWhatsappTemplates: (prev.customWhatsappTemplates ?? []).map((x) =>
                            x.id === ct.id ? { ...x, text: e.target.value } : x
                          ),
                        }))
                      }
                      className="p-1.5 rounded border border-slate-200 text-slate-700"
                    />
                  </div>
                ))}
              </div>

              {/* Monthly Auto Report Schedule */}
              <div className="border border-slate-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.monthlyAutoReportEnabled)}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        monthlyAutoReportEnabled: e.target.checked,
                      }))
                    }
                  />
                  <span>تفعيل التقرير الشهري التلقائي في شاشة التقارير</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">يوم التجهيز من كل شهر:</span>
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={settings.monthlyAutoReportDay ?? 1}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        monthlyAutoReportDay: Math.min(28, Math.max(1, Number(e.target.value) || 1)),
                      }))
                    }
                    className="h-8 w-20 px-2 rounded border border-slate-200 font-mono-tabular"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: الحقول المخصصة وقاعدة البيانات (21 جدول) */}
      {currentTab.id === 'custom_fields' && (
        <div className="flex flex-col gap-3">
          <form
            onSubmit={handleCreateGlobalCustomField}
            className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
          >
            <h2 className="text-sm font-bold text-slate-900">
              إضافة حقل مخصص داخل أي تبويب (بدون حذف أي حقل قديم)
            </h2>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">الشاشة المستهدفة</label>
              <select
                value={cfScreenId}
                onChange={(e) => {
                  const nextScreen = e.target.value as ScreenId;
                  setCfScreenId(nextScreen);
                  const found = SCREENS.find((s) => s.id === nextScreen);
                  if (found && found.tabs.length > 0) setCfTabId(found.tabs[0].id);
                }}
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                {SCREENS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">التبويب المستهدف</label>
              <select
                value={cfTabId}
                onChange={(e) => setCfTabId(e.target.value)}
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                {selectedScreenDef.tabs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">اسم الحقل</label>
              <input
                type="text"
                value={cfLabel}
                onChange={(e) => setCfLabel(e.target.value)}
                placeholder="مثال: رقم الملف الورقي أو ملاحظات طبية"
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">نوع الحقل</label>
              <select
                value={cfType}
                onChange={(e) => setCfType(e.target.value as CustomFieldType)}
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                <option value="text">نص</option>
                <option value="number">رقم</option>
                <option value="date">تاريخ</option>
                <option value="select">قائمة منسدلة</option>
                <option value="image">صورة</option>
              </select>
            </div>

            {cfType === 'select' && (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  خيارات القائمة (مفصولة بفاصلة)
                </label>
                <input
                  type="text"
                  value={cfOptions}
                  onChange={(e) => setCfOptions(e.target.value)}
                  placeholder="خيار 1، خيار 2"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">النطاق</label>
              <select
                value={cfScope}
                onChange={(e) => setCfScope(e.target.value as CustomFieldScope)}
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                <option value="all_children">كل الأطفال</option>
                <option value="single_child">طفل واحد (بالكود)</option>
              </select>
            </div>

            {cfScope === 'single_child' && (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">كود الطفل</label>
                <input
                  type="text"
                  value={cfChildCode}
                  onChange={(e) => setCfChildCode(e.target.value)}
                  placeholder="C-001"
                  className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
                />
              </div>
            )}

            <button
              type="submit"
              className="btn btn-suc btn-sm self-start"
            >
              إضافة الحقل للتبويب
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2">
            <h3 className="text-sm font-bold text-slate-900">الحقول المخصصة المضافة</h3>
            {customFields.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد بيانات مسجلة بعد</p>
            ) : (
              <div className="flex flex-col gap-2">
                {customFields.map((f) => {
                  const s = SCREENS.find((item) => item.id === f.screenId);
                  const t = s?.tabs.find((tab) => tab.id === f.tabId);
                  return (
                    <div
                      key={f.id}
                      className="border border-slate-200 rounded-md p-2.5 flex flex-col gap-0.5"
                    >
                      <span className="text-xs font-semibold text-slate-900 full-name-display">
                        {f.label}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {s?.label} · {t?.label} ·{' '}
                        {f.scope === 'single_child'
                          ? `طفل: ${f.targetChildCode}`
                          : 'كل الأطفال'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              جداول قاعدة البيانات المحلية (21 جدول)
            </h3>
            <div className="flex flex-col gap-2">
              {ALL_21_TABLES.map((tbl) => {
                const count = tableCounts[tbl.name] ?? 0;
                return (
                  <div
                    key={tbl.name}
                    className="border border-slate-200 rounded-md px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium text-slate-800">{tbl.arabicLabel}</span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {count > 0 ? `${count} سجل` : 'لا توجد بيانات مسجلة بعد'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: النسخ الاحتياطي */}
      {currentTab.id === 'backup' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">تصدير واستيراد النسخة الاحتياطية</h2>
              {lastSavedIso && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>تم الحفظ على الجهاز · {formatAutoSaveClock(lastSavedIso)}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBackupStatus(null);
                  onOpenSaveBackupModal?.();
                }}
                className="btn btn-suc btn-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ نسخة من البيانات</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadJsonBackup}
                className="btn btn-pri btn-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBackupStatus(null);
                  importInputRef.current?.click();
                }}
                className="btn btn-soft btn-sm"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!dailyBackup) {
                    const msg = 'لا توجد نسخة محفوظة على الجهاز بعد.';
                    setBackupStatus({ type: 'error', text: msg });
                    onNotify(msg);
                    return;
                  }
                  setRestoreModalOpen(true);
                }}
                className="btn btn-dan btn-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة آخر حفظ</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadOfflineHtml}
                className="btn btn-sec btn-sm"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>تصدير نسخة HTML أوفلاين</span>
              </button>

              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  handleImportJson(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            {backupStatus && (
              <div
                role="status"
                className={`rounded border p-2.5 text-xs font-medium flex items-start gap-2 ${
                  backupStatus.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {backupStatus.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                )}
                <span className="break-words">{backupStatus.text}</span>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={settings.autoBackupEnabled !== false}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, autoBackupEnabled: e.target.checked }))
                  }
                />
                <span>تفعيل النسخ الاحتياطي التلقائي اليومي</span>
              </label>
              <div className="flex items-center gap-2">
                <span className="text-slate-600">الساعة المجدولة يومياً:</span>
                <input
                  type="time"
                  value={settings.autoBackupTime || '23:00'}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, autoBackupTime: e.target.value }))
                  }
                  className="h-8 px-2 rounded border border-slate-200 font-mono-tabular"
                />
              </div>
            </div>
          </div>

          <div className="card gap-2">
            <h2 className="dash-c-title">النسخة التلقائية اليومية</h2>
            {dailyBackup ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  آخر نسخة يومية تلقائية محفوظة بتاريخ: {dailyBackup.dateKey}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadDailyBackup}
                    className="btn btn-pri btn-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تحميل النسخة اليومية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreModalOpen(true)}
                    className="btn btn-dan btn-sm"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>استعادة آخر نسخة</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            )}
          </div>

          {restoreModalOpen && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-label="تأكيد استعادة آخر نسخة"
            
          onClick={() => { setRestoreModalOpen(false); }}
        >
              <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                  <AlertTriangle className="w-4 h-4" />
                  <span>تأكيد استعادة النسخة الاحتياطية</span>
                </div>
                <p className="text-slate-700 leading-relaxed font-medium">
                  هل أنت متأكد؟ سيتم استعادة البيانات من آخر نسخة واستبدال البيانات الحالية
                </p>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRestoreModalOpen(false)}
                    className="h-8 px-3 rounded border border-slate-200 text-slate-600"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRestoreLatestBackup}
                    className="h-8 px-4 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium"
                  >
                    تأكيد الاستعادة
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 6: صلاحيات المستخدمين (RBAC) */}
      {currentTab.id === 'permissions' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3 text-xs">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <span>تحديد المستخدم النشط والدور الحالي</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-slate-700">الدور النشط في الجلسة</span>
                <select
                  value={settings.activeUserRole || 'manager'}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRoleId;
                    onUpdateSettings((prev) => ({ ...prev, activeUserRole: nextRole }));
                    recordSettingsAudit(
                      'تغيير الدور النشط',
                      ROLE_LABELS[settings.activeUserRole || 'manager'],
                      ROLE_LABELS[nextRole]
                    );
                  }}
                  className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                >
                  {(Object.keys(ROLE_LABELS) as UserRoleId[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-slate-700">اسم المستخدم المسجل في سجل التعديلات</span>
                <input
                  type="text"
                  value={settings.activeActorName ?? ''}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, activeActorName: e.target.value }))
                  }
                  placeholder="مثال: المدير العام / أ. سارة"
                  className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                />
              </label>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3 text-xs">
            <h2 className="text-sm font-bold text-slate-900">مصفوفة الصلاحيات لكل دور</h2>
            <div className="flex flex-col gap-3">
              {(Object.keys(ROLE_LABELS) as UserRoleId[]).map((roleId) => {
                const cfg = settings.rolePermissions?.[roleId];
                const permItems: { key: keyof RolePermissionConfig; label: string }[] = [
                  { key: 'canViewAllChildren', label: 'عرض كل الأطفال' },
                  { key: 'canEditChildren', label: 'تعديل ملفات الأطفال' },
                  { key: 'canViewFinance', label: 'عرض المالية' },
                  { key: 'canEditFinance', label: 'تسجيل/تعديل المالية' },
                  { key: 'canViewMedicalReports', label: 'عرض التقييمات والتقارير' },
                  { key: 'canEditMedicalReports', label: 'تعديل التقييمات والخطط' },
                  { key: 'canViewAttendance', label: 'عرض الحضور' },
                  { key: 'canEditAttendance', label: 'تسجيل الحضور والانصراف' },
                  { key: 'canEditSettings', label: 'تعديل الإعدادات والصلاحيات' },
                ];
                return (
                  <div key={roleId} className="border border-slate-200 rounded-md p-3 flex flex-col gap-2">
                    <h3 className="font-bold text-slate-900">{ROLE_LABELS[roleId]}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {permItems.map((pm) => (
                        <label
                          key={pm.key}
                          className="inline-flex items-center gap-2 cursor-pointer text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(cfg?.[pm.key])}
                            onChange={() => handleTogglePermission(roleId, pm.key)}
                          />
                          <span>{pm.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab 6.5: مركز توليد النسخ والمزامنة الذكية */}
      {!isNonMainCopy && currentTab.id === 'copy_center' && (
        <CopyCenterSection
          settings={settings}
          onNotify={onNotify}
          onDataChanged={async () => {
            await onRefreshDatabaseCounts();
            await loadRoomsAndAudit();
            onBackupRestored();
            await onDailyBackupUpdated?.();
          }}
        />
      )}

      {/* Tab 7: سجل التعديلات (للقراءة فقط - ممنوع الحذف أو التعديل) */}
      {currentTab.id === 'audit_log' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <History className="w-4 h-4 text-teal-700" />
              <span>سجل التعديلات والمراجعة (للقراءة فقط — {filteredAuditLogs.length} حركة)</span>
            </div>
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="بحث باسم المستخدم، نوع التعديل، أو السجل..."
                className="w-full h-8 pr-8 pl-2.5 rounded border border-slate-200 bg-slate-50"
              />
            </div>
          </div>

          {filteredAuditLogs.length === 0 ? (
            <div className="card">
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            </div>
          ) : (
            <div className="cards-stack">
              {filteredAuditLogs.slice(0, 100).map((log) => (
                <article key={log.id} className="card flex flex-col gap-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {log.actionLabel} — {log.entityLabel}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono-tabular">
                      {log.createdAt.replace('T', ' ').slice(0, 19)}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    <strong>بواسطة:</strong> {log.actorName} ({ROLE_LABELS[log.actorRole] ?? log.actorRole})
                  </p>
                  <p className="text-slate-600">
                    <strong>قبل:</strong> {log.oldSummary}
                  </p>
                  <p className="text-teal-800">
                    <strong>بعد:</strong> {log.newSummary}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      <CustomFieldsSection
        screenId="settings"
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />
    </div>
  );
};
