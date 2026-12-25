import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  KeyRound,
  Lock,
  MessageCircle,
  Monitor,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Smartphone,
  Trash2,
  Unlock,
  Upload,
  UserCog,
  Wrench,
  X,
} from 'lucide-react';
import { getLocalDateKey, smartSearch } from '../core/arabicUtils';
import { saveBlobToDevice } from '../core/backupManager';
import {
  appendCopyActivity,
  buildActivatedCopyHtml,
  buildCopyDownloadFileName,
  buildCopyShareUrl,
  buildCopyUpdateFile,
  buildCopyWhatsappUrls,
  COPY_PERMISSION_LABELS,
  COPY_TYPE_LABELS,
  copyTextToClipboard,
  createCopyRecord,
  deleteCopyFromLog,
  filterBackupForCopy,
  GENERATABLE_COPY_TYPES,
  generateOneTimeUnbindCode,
  getDaysUntilExpiry,
  getDefaultPermissionsForCopyType,
  getEffectiveCopyStatus,
  getOrCreateDeviceId,
  hasDeveloperPin,
  isMobileDevice,
  loadCopiesLog,
  loadCopyActivityLog,
  loadUserLoginConfig,
  markCopyWhatsappSent,
  normalizeEgyptPhone,
  saveUserLoginConfig,
  setDeveloperPin,
  updateCopyRecord,
  validateCopyUpdateFile,
  verifyDeveloperPin,
} from '../core/copyCenterEngine';
import { createFullBackupPayload, getTableRecords } from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import {
  buildMainSyncPayload,
  getDaysSinceLastSync,
  getLastSyncAt,
  hasPreSyncBackup,
  mergeSmartSyncPayload,
  restorePreSyncBackup,
  validateSyncPayload,
} from '../core/smartSyncEngine';
import type {
  ChildProfileRecord,
  CopyActivityEntry,
  CopyPermissionsMap,
  CopyStatusLabel,
  CopyTypeId,
  CopyUpdateFilePayload,
  GeneratedCopyRecord,
  SmartSyncMergeReport,
  SystemSettings,
} from '../types/system';

interface CopyCenterSectionProps {
  settings: SystemSettings;
  onNotify: (message: string) => void;
  onDataChanged: () => Promise<void> | void;
}

export const CopyCenterSection: React.FC<CopyCenterSectionProps> = ({
  settings,
  onNotify,
  onDataChanged,
}) => {
  // Developer PIN Gate State
  const [pinConfigured, setPinConfigured] = useState(() => hasDeveloperPin());
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [changingPinOpen, setChangingPinOpen] = useState(false);
  const [newPinValue, setNewPinValue] = useState('');

  // Data State
  const [copiesLog, setCopiesLog] = useState<GeneratedCopyRecord[]>(() => loadCopiesLog());
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [centerFeedback, setCenterFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Generation Form State
  const [genType, setGenType] = useState<CopyTypeId>('secretary');
  const [genName, setGenName] = useState('');
  const [genPhone, setGenPhone] = useState('');
  const [genNoExpiry, setGenNoExpiry] = useState(false);
  const [genExpiryDate, setGenExpiryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return getLocalDateKey(d);
  });
  const [genTrialDays, setGenTrialDays] = useState(7);
  const [genPerms, setGenPerms] = useState<CopyPermissionsMap>(() =>
    getDefaultPermissionsForCopyType('secretary')
  );
  const [genAssignedCodes, setGenAssignedCodes] = useState<string[]>([]);
  const [genParentChildCode, setGenParentChildCode] = useState('');
  const [genNotes, setGenNotes] = useState('');
  const [generating, setGenerating] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<CopyTypeId | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<CopyStatusLabel | 'all'>('all');

  // Modals
  const [extendTarget, setExtendTarget] = useState<GeneratedCopyRecord | null>(null);
  const [extendDate, setExtendDate] = useState('');
  const [unbindTarget, setUnbindTarget] = useState<GeneratedCopyRecord | null>(null);
  const [problemTarget, setProblemTarget] = useState<GeneratedCopyRecord | null>(null);
  const [problemDesc, setProblemDesc] = useState('');
  const [problemSolution, setProblemSolution] = useState('');
  const [resolveTarget, setResolveTarget] = useState<{
    copy: GeneratedCopyRecord;
    problemId: string;
  } | null>(null);
  const [resolveSteps, setResolveSteps] = useState('');
  const [activityTarget, setActivityTarget] = useState<GeneratedCopyRecord | null>(null);
  const [updateFileTarget, setUpdateFileTarget] = useState<GeneratedCopyRecord | null>(null);
  const [updateAction, setUpdateAction] = useState<CopyUpdateFilePayload['action']>('stop');
  const [updateDate, setUpdateDate] = useState('');
  const [updateMsg, setUpdateMsg] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<GeneratedCopyRecord | null>(null);
  const [lastGeneratedCopy, setLastGeneratedCopy] = useState<GeneratedCopyRecord | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<GeneratedCopyRecord | null>(null);
  const [waPhoneDraft, setWaPhoneDraft] = useState('');
  const [waError, setWaError] = useState('');

  // Smart Sync State
  const syncInputRef = useRef<HTMLInputElement | null>(null);
  const updateImportRef = useRef<HTMLInputElement | null>(null);
  const [lastSyncAt, setLastSyncAtState] = useState<string | null>(() => getLastSyncAt());
  const [syncReport, setSyncReport] = useState<SmartSyncMergeReport | null>(null);

  // Optional User Login State
  const [loginCfg, setLoginCfg] = useState(() =>
    loadUserLoginConfig() ?? { enabled: false, username: '', passwordHash: '', updatedAt: '' }
  );
  const [loginPassInput, setLoginPassInput] = useState('');

  const isCurrentDeviceMobile = useMemo(() => isMobileDevice(), []);

  useForceCloseModals(() => {
    setExtendTarget(null);
    setUnbindTarget(null);
    setProblemTarget(null);
    setResolveTarget(null);
    setActivityTarget(null);
    setUpdateFileTarget(null);
    setDeleteTarget(null);
    setWhatsappTarget(null);
    setChangingPinOpen(false);
  });

  const refreshLogAndChildren = useCallback(async () => {
    try {
      setCopiesLog(loadCopiesLog());
      setLastSyncAtState(getLastSyncAt());
      const kids = await getTableRecords<ChildProfileRecord>('children');
      setChildrenList(kids.filter((k) => !k.archived));
    } catch {
      // keep existing state on error
    }
  }, []);

  useEffect(() => {
    void refreshLogAndChildren();
  }, [refreshLogAndChildren]);

  // Update default permissions when copy type changes
  const handleChangeCopyType = (next: CopyTypeId) => {
    setGenType(next);
    setGenPerms(getDefaultPermissionsForCopyType(next));
    if (next === 'trial') {
      setGenNoExpiry(false);
      const d = new Date();
      d.setDate(d.getDate() + Math.max(1, genTrialDays || 7));
      setGenExpiryDate(getLocalDateKey(d));
    }
  };

  // Developer PIN handlers
  const handleSetupPin = (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    if (pinInput.trim().length < 4) {
      setPinError('يرجى إدخال رمز مطور من 4 خانات على الأقل.');
      return;
    }
    if (pinInput !== pinConfirmInput) {
      setPinError('الرمزان غير متطابقين.');
      return;
    }
    const res = setDeveloperPin(pinInput);
    if (!res.ok) {
      setPinError(res.error || 'تعذر حفظ الرمز.');
      return;
    }
    setPinConfigured(true);
    setIsUnlocked(true);
    setPinInput('');
    setPinConfirmInput('');
    onNotify('تم تعيين رمز المطور وفتح مركز توليد النسخ.');
  };

  const handleUnlockPin = (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    if (!verifyDeveloperPin(pinInput)) {
      setPinError('رمز المطور غير صحيح.');
      return;
    }
    setIsUnlocked(true);
    setPinInput('');
    onNotify('تم فتح مركز توليد النسخ بنجاح.');
  };

  const handleChangePin = (e: React.FormEvent) => {
    e.preventDefault();
    const res = setDeveloperPin(newPinValue);
    if (!res.ok) {
      onNotify(res.error || 'تعذر تغيير رمز المطور.');
      return;
    }
    setChangingPinOpen(false);
    setNewPinValue('');
    onNotify('تم تحديث رمز المطور بنجاح.');
  };

  // Generate Activated Copy with Real Share Link & Verified Log Save
  const handleGenerateCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    setCenterFeedback(null);
    if (!genName.trim()) {
      const msg = 'يرجى كتابة اسم المستلم.';
      setCenterFeedback({ type: 'error', text: msg });
      onNotify(msg);
      return;
    }
    if (genType === 'parent' && !genParentChildCode) {
      const msg = 'يرجى اختيار الطفل لتضمين كود الحالة داخل نسخة ولي الأمر.';
      setCenterFeedback({ type: 'error', text: msg });
      onNotify(msg);
      return;
    }

    const phoneTrimmed = genPhone.trim();
    if (phoneTrimmed) {
      const phoneCheck = normalizeEgyptPhone(phoneTrimmed);
      if (!phoneCheck.valid) {
        const msg = phoneCheck.error || 'رقم الموبايل غير صحيح.';
        setCenterFeedback({ type: 'error', text: msg });
        onNotify(msg);
        return;
      }
    }

    setGenerating(true);
    try {
      const selectedChild = childrenList.find((c) => c.code === genParentChildCode);
      let finalExpiry: string | null = genNoExpiry ? null : genExpiryDate || null;
      if (genType === 'trial') {
        const d = new Date();
        d.setDate(d.getDate() + Math.max(1, genTrialDays || 7));
        finalExpiry = getLocalDateKey(d);
      }

      const normalizedPhoneForSave = phoneTrimmed
        ? normalizeEgyptPhone(phoneTrimmed).normalized || phoneTrimmed
        : '';

      const newRec = createCopyRecord({
        copyType: genType,
        recipientName: genName.trim(),
        recipientPhone: normalizedPhoneForSave,
        createdByRole: 'main_center',
        createdByName: settings.activeActorName || 'المطور / المركز الأساسي',
        expiresAt: finalExpiry,
        customPermissions: genPerms,
        assignedChildCodes:
          genType === 'parent'
            ? [genParentChildCode]
            : genType === 'specialist'
              ? genAssignedCodes
              : [],
        childCode: genType === 'parent' ? genParentChildCode : undefined,
        childName: genType === 'parent' ? selectedChild?.fullName : undefined,
        notes: genNotes.trim(),
      });

      const refreshedLog = loadCopiesLog();
      const confirmedInLog = refreshedLog.find((item) => item.copyId === newRec.copyId);
      if (!confirmedInLog || !confirmedInLog.shareUrl) {
        throw new Error('تعذر إنشاء رابط النسخة أو تأكيد حفظها في سجل النسخ.');
      }

      setCopiesLog(refreshedLog);
      setLastGeneratedCopy(confirmedInLog);
      setGenName('');
      setGenPhone('');
      setGenNotes('');
      setGenAssignedCodes([]);

      const msg = `تم توليد النسخة (${confirmedInLog.copyNumber}) وحفظها في سجل النسخ وإنشاء الرابط بنجاح.`;
      setCenterFeedback({ type: 'success', text: msg });
      onNotify(msg);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `فشل توليد النسخة: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء توليد النسخة. لم يتم حفظ أي نسخة.';
      setCenterFeedback({ type: 'error', text: msg });
      onNotify(msg);
    } finally {
      setGenerating(false);
    }
  };

  const getCopyLink = (copy: GeneratedCopyRecord): string =>
    copy.shareUrl || buildCopyShareUrl(copy);

  const handleCopyLink = async (copy: GeneratedCopyRecord) => {
    const link = getCopyLink(copy);
    const ok = await copyTextToClipboard(link);
    if (ok) {
      onNotify(`تم نسخ لينك النسخة (${copy.copyNumber}) بنجاح.`);
    } else {
      setCenterFeedback({
        type: 'error',
        text: `تعذر النسخ التلقائي على هذا المتصفح. يمكنك تحديد الرابط ونسخه يدوياً: ${link}`,
      });
      onNotify('تعذر النسخ التلقائي — يرجى نسخ الرابط يدوياً.');
    }
  };

  const handleOpenWhatsappModal = (copy: GeneratedCopyRecord) => {
    setWaError('');
    setWaPhoneDraft(copy.recipientPhone || '');
    setWhatsappTarget(copy);
  };

  const handleSendWhatsappViaDevice = (target: 'mobile' | 'desktop') => {
    if (!whatsappTarget) return;
    setWaError('');
    const result = buildCopyWhatsappUrls(
      whatsappTarget,
      settings.centerName || 'مركز التأهيل المتكامل',
      settings.whatsapp || settings.phone || '',
      waPhoneDraft
    );
    if (!result.valid) {
      const msg = result.error || 'رقم الموبايل غير صحيح، لم يتم فتح واتساب.';
      setWaError(msg);
      onNotify(msg);
      return;
    }

    // Save normalized phone if changed
    if (result.normalizedPhone !== whatsappTarget.recipientPhone) {
      updateCopyRecord(whatsappTarget.copyId, (prev) => ({
        ...prev,
        recipientPhone: result.normalizedPhone,
      }));
    }

    const url = target === 'mobile' ? result.mobileUrl : result.desktopUrl;

    // Record WhatsApp send in log immediately
    const updated = markCopyWhatsappSent(whatsappTarget.copyId, target);
    setCopiesLog(loadCopiesLog());
    if (updated) {
      setWhatsappTarget(updated);
      if (lastGeneratedCopy?.copyId === updated.copyId) {
        setLastGeneratedCopy(updated);
      }
    }

    // Open WhatsApp using a safe anchor click (no window.alert / safer for mobile)
    try {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 1000);
      onNotify(
        `تم فتح واتساب (${target === 'mobile' ? 'موبايل' : 'كمبيوتر'}) على الرقم ${result.normalizedPhone} — اضغط إرسال فقط.`
      );
    } catch {
      setWaError('تعذر فتح واتساب تلقائياً من المتصفح. يمكنك استخدام الرابط الظاهر بالأسفل.');
    }
  };

  const handleRegenerateFile = async (copy: GeneratedCopyRecord) => {
    setCenterFeedback(null);
    try {
      const fullBackup = await createFullBackupPayload();
      const filtered = filterBackupForCopy(fullBackup, copy);
      const html = buildActivatedCopyHtml(copy, filtered, settings);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const fileName = buildCopyDownloadFileName(copy);
      const res = await saveBlobToDevice({
        blob,
        rawFileName: fileName.replace(/\.html$/i, ''),
        format: 'html',
        preferPicker: true,
      });
      if (res.saved) {
        updateCopyRecord(copy.copyId, (prev) => ({
          ...prev,
          lastFollowUpAt: new Date().toISOString(),
        }));
        setCopiesLog(loadCopiesLog());
        const msg = `تمت إعادة توليد النسخة البديلة بنجاح: ${res.fileName}`;
        setCenterFeedback({ type: 'success', text: msg });
        onNotify(msg);
      } else if (!res.cancelled) {
        const msg = res.error || 'تعذر حفظ النسخة البديلة.';
        setCenterFeedback({ type: 'error', text: msg });
        onNotify(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إعادة توليد النسخة.';
      setCenterFeedback({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleToggleStopCopy = (copy: GeneratedCopyRecord) => {
    const isStopped = copy.status === 'موقوفة';
    updateCopyRecord(copy.copyId, (prev) => ({
      ...prev,
      status: isStopped ? (prev.copyType === 'trial' ? 'تجريبية' : 'مفعلة') : 'موقوفة',
      lastFollowUpAt: new Date().toISOString(),
    }));
    setCopiesLog(loadCopiesLog());
    onNotify(isStopped ? `تمت إعادة تفعيل النسخة ${copy.copyNumber}.` : `تم إيقاف النسخة ${copy.copyNumber}.`);
  };

  const handleConfirmExtend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget) return;
    updateCopyRecord(extendTarget.copyId, (prev) => ({
      ...prev,
      expiresAt: extendDate || null,
      status: prev.status === 'منتهية' ? (prev.copyType === 'trial' ? 'تجريبية' : 'مفعلة') : prev.status,
      lastFollowUpAt: new Date().toISOString(),
    }));
    setCopiesLog(loadCopiesLog());
    onNotify(`تم تمديد صلاحية النسخة ${extendTarget.copyNumber}.`);
    setExtendTarget(null);
  };

  const handleGenerateUnbind = (copy: GeneratedCopyRecord) => {
    const newCode = generateOneTimeUnbindCode();
    const updated = updateCopyRecord(copy.copyId, (prev) => ({
      ...prev,
      unbindCode: newCode,
      unbindCodeUsed: false,
      lastFollowUpAt: new Date().toISOString(),
    }));
    setCopiesLog(loadCopiesLog());
    if (updated) setUnbindTarget(updated);
    onNotify(`تم توليد كود فك ربط الجهاز للنسخة ${copy.copyNumber}.`);
  };

  const handleConfirmProblem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!problemTarget || !problemDesc.trim()) return;
    updateCopyRecord(problemTarget.copyId, (prev) => ({
      ...prev,
      status: 'بها مشكلة',
      lastFollowUpAt: new Date().toISOString(),
      problems: [
        {
          id: `prb_${Date.now()}`,
          description: problemDesc.trim(),
          date: getLocalDateKey(new Date()),
          solutionSteps: problemSolution.trim(),
          resolved: false,
        },
        ...(prev.problems || []),
      ],
    }));
    setCopiesLog(loadCopiesLog());
    setProblemTarget(null);
    setProblemDesc('');
    setProblemSolution('');
    onNotify('تم تسجيل المشكلة وتحديث حالة النسخة إلى "بها مشكلة".');
  };

  const handleConfirmResolveProblem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    updateCopyRecord(resolveTarget.copy.copyId, (prev) => {
      const nextProblems = (prev.problems || []).map((p) =>
        p.id === resolveTarget.problemId
          ? {
              ...p,
              resolved: true,
              solutionSteps: resolveSteps.trim() || p.solutionSteps,
              resolvedAt: new Date().toISOString(),
            }
          : p
      );
      const stillOpen = nextProblems.some((p) => !p.resolved);
      return {
        ...prev,
        problems: nextProblems,
        status: stillOpen ? 'بها مشكلة' : prev.copyType === 'trial' ? 'تجريبية' : 'مفعلة',
        lastFollowUpAt: new Date().toISOString(),
      };
    });
    setCopiesLog(loadCopiesLog());
    setResolveTarget(null);
    setResolveSteps('');
    onNotify('تم حل المشكلة وإعادة حالة النسخة إلى مفعلة.');
  };

  const handleDownloadUpdateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateFileTarget) return;
    try {
      const unbindCode =
        updateAction === 'unbind_device'
          ? updateFileTarget.unbindCode || generateOneTimeUnbindCode()
          : undefined;
      if (updateAction === 'unbind_device' && !updateFileTarget.unbindCode) {
        updateCopyRecord(updateFileTarget.copyId, (prev) => ({
          ...prev,
          unbindCode,
          unbindCodeUsed: false,
        }));
      }
      const payload = buildCopyUpdateFile({
        copy: updateFileTarget,
        action: updateAction,
        newExpiresAt: updateAction === 'extend' ? updateDate || null : undefined,
        customPermissions:
          updateAction === 'update_permissions' ? updateFileTarget.customPermissions : undefined,
        unbindCode,
        message: updateMsg.trim() || `تحديث للنسخة ${updateFileTarget.copyNumber}`,
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const res = await saveBlobToDevice({
        blob,
        rawFileName: `update-${updateFileTarget.copyNumber}-${updateAction}`,
        format: 'json',
        preferPicker: false,
      });
      if (res.saved) {
        onNotify(`تم إنشاء ملف التحديث بنجاح: ${res.fileName} (يمكنك إرساله بالواتساب).`);
        setUpdateFileTarget(null);
        setUpdateMsg('');
      } else {
        onNotify(res.error || 'تعذر حفظ ملف التحديث.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'حدث خطأ أثناء إنشاء ملف التحديث.');
    }
  };

  const handleImportUpdateFile = (file: File | null) => {
    if (!file) return;
    try {
      const r = new FileReader();
      r.onload = () => {
        try {
          const parsed = JSON.parse(String(r.result || ''));
          const check = validateCopyUpdateFile(parsed);
          if (!check.valid || !check.payload) {
            onNotify(check.error || 'ملف التحديث غير صالح.');
            return;
          }
          const u = check.payload;
          const updated = updateCopyRecord(u.copyId, (prev) => ({
            ...prev,
            status:
              u.action === 'stop'
                ? 'موقوفة'
                : u.action === 'reactivate'
                  ? prev.copyType === 'trial'
                    ? 'تجريبية'
                    : 'مفعلة'
                  : prev.status,
            expiresAt: u.action === 'extend' ? u.newExpiresAt ?? null : prev.expiresAt,
            customPermissions:
              u.action === 'update_permissions' && u.customPermissions
                ? u.customPermissions
                : prev.customPermissions,
            unbindCode: u.action === 'unbind_device' ? u.unbindCode : prev.unbindCode,
            lastFollowUpAt: new Date().toISOString(),
          }));
          setCopiesLog(loadCopiesLog());
          onNotify(
            updated
              ? `تم تطبيق ملف التحديث على النسخة ${u.copyNumber} بنجاح.`
              : `تمت قراءة ملف التحديث (${u.copyNumber}) بنجاح.`
          );
        } catch {
          onNotify('ملف التحديث تالف أو ليس JSON صحيح.');
        }
      };
      r.readAsText(file);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر قراءة ملف التحديث.');
    }
  };

  // Smart Sync Handlers
  const handleExportSync = async () => {
    setCenterFeedback(null);
    try {
      const payload = await buildMainSyncPayload({
        senderName: settings.centerName || 'نسخة جهاز المركز الأساسي',
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const res = await saveBlobToDevice({
        blob,
        rawFileName: `sync-main-${getLocalDateKey(new Date())}`,
        format: 'json',
        preferPicker: false,
      });
      if (res.saved) {
        const msg = `تم تصدير ملف المزامنة الذكية بنجاح: ${res.fileName}`;
        setCenterFeedback({ type: 'success', text: msg });
        onNotify(msg);
      } else {
        const msg = res.error || 'تعذر تصدير ملف المزامنة.';
        setCenterFeedback({ type: 'error', text: msg });
        onNotify(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'حدث خطأ أثناء تصدير المزامنة.';
      setCenterFeedback({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  const handleImportSync = (file: File | null) => {
    if (!file) return;
    setCenterFeedback(null);
    try {
      const r = new FileReader();
      r.onerror = () => {
        onNotify('تعذر قراءة ملف المزامنة من الجهاز.');
      };
      r.onload = async () => {
        try {
          let parsed: unknown;
          try {
            parsed = JSON.parse(String(r.result || ''));
          } catch {
            throw new Error('ملف المزامنة ليس بصيغة JSON سليمة أو تالف.');
          }
          const check = validateSyncPayload(parsed);
          if (!check.valid || !check.payload) {
            throw new Error(check.error || 'ملف المزامنة غير صالح.');
          }
          const report = await mergeSmartSyncPayload(check.payload);
          setSyncReport(report);
          setCopiesLog(loadCopiesLog());
          setLastSyncAtState(report.syncedAt);
          await onDataChanged();
          const msg = `تمت المزامنة من ${report.sourceCopyLabel}: ${report.addedCount} جديد، ${report.updatedCount} تحديث، ${report.conflictCount} تعارض.`;
          setCenterFeedback({ type: 'success', text: msg });
          onNotify(msg);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'تعذر دمج ملف المزامنة.';
          setCenterFeedback({ type: 'error', text: msg });
          onNotify(msg);
        }
      };
      r.readAsText(file);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر فتح ملف المزامنة.');
    }
  };

  const handleRestorePreSync = async () => {
    const res = await restorePreSyncBackup();
    if (res.restored) {
      await refreshLogAndChildren();
      await onDataChanged();
      const msg = `تمت استعادة البيانات لما قبل آخر مزامنة بنجاح (${res.recordCount ?? 0} سجل).`;
      setCenterFeedback({ type: 'success', text: msg });
      onNotify(msg);
    } else {
      const msg = res.error || 'تعذر الاستعادة.';
      setCenterFeedback({ type: 'error', text: msg });
      onNotify(msg);
    }
  };

  // Optional user login save
  const handleSaveUserLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (loginCfg.enabled && !loginCfg.username.trim()) {
      onNotify('يرجى كتابة اسم المستخدم عند تفعيل الدخول.');
      return;
    }
    const saved = saveUserLoginConfig({
      enabled: loginCfg.enabled,
      username: loginCfg.username,
      plainPassword: loginPassInput,
    });
    setLoginCfg(saved);
    setLoginPassInput('');
    onNotify(
      saved.enabled
        ? 'تم تفعيل وحفظ اسم المستخدم وكلمة المرور الاختيارية.'
        : 'تم إيقاف اسم المستخدم وكلمة المرور (تفتح النسخة مباشرة).'
    );
  };

  // Alerts: copies expiring within 7 days
  const expiringAlerts = useMemo(() => {
    return copiesLog
      .map((c) => ({ copy: c, days: getDaysUntilExpiry(c.expiresAt) }))
      .filter((x) => x.days !== null && x.days <= 7 && x.copy.status !== 'موقوفة');
  }, [copiesLog]);

  const filteredCopies = useMemo(() => {
    let list = copiesLog;
    if (filterType !== 'all') list = list.filter((c) => c.copyType === filterType);
    if (filterStatus !== 'all') list = list.filter((c) => getEffectiveCopyStatus(c) === filterStatus);
    if (searchQuery.trim()) {
      list = smartSearch(list, searchQuery.trim(), (c) => [
        c.copyNumber,
        c.recipientName,
        c.recipientPhone,
        c.childCode || '',
        COPY_TYPE_LABELS[c.copyType],
      ]).map((m) => m.item);
    }
    return list;
  }, [copiesLog, filterType, filterStatus, searchQuery]);

  const daysSinceSync = getDaysSinceLastSync();
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);
  const allActivity = useMemo<CopyActivityEntry[]>(() => {
    if (!activityTarget) return [];
    const globalList = loadCopyActivityLog().filter((a) => a.copyId === activityTarget.copyId);
    const localList = activityTarget.activityLog || [];
    const seen = new Set<string>();
    return [...localList, ...globalList]
      .filter((a) => {
        if (!a?.id || seen.has(a.id)) return false;
        seen.add(a.id);
        return true;
      })
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  }, [activityTarget]);

  // --- PIN LOCK SCREEN ---
  if (!isUnlocked) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md mx-auto flex flex-col gap-4 text-xs">
        <div className="flex items-center gap-2 text-slate-900">
          <Lock className="w-5 h-5" style={{ color: 'var(--color-primary)' }} />
          <div>
            <h2 className="text-sm font-bold">مركز توليد النسخ (محمي برمز المطور)</h2>
            <p className="text-[11px] text-slate-500">
              هذا الرمز يحمي مركز التوليد فقط — النسخ المولدة تفتح تلقائياً بدون كلمة مرور.
            </p>
          </div>
        </div>

        {!pinConfigured ? (
          <form onSubmit={handleSetupPin} className="flex flex-col gap-2.5">
            <p className="text-slate-700 font-medium">
              الإعداد لأول مرة: اختر رمز المطور (PIN) لقفل مركز توليد النسخ.
            </p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="أدخل رمز المطور (4 خانات على الأقل)"
              dir="ltr"
              className="h-9 px-3 rounded border border-slate-200 bg-white text-center font-mono-tabular"
            />
            <input
              type="password"
              value={pinConfirmInput}
              onChange={(e) => setPinConfirmInput(e.target.value)}
              placeholder="تأكيد رمز المطور"
              dir="ltr"
              className="h-9 px-3 rounded border border-slate-200 bg-white text-center font-mono-tabular"
            />
            {pinError && <p className="text-rose-700 font-medium">{pinError}</p>}
            <button type="submit" className="btn btn-suc btn-sm justify-center">
              <KeyRound className="w-3.5 h-3.5" />
              <span>حفظ الرمز وفتح مركز التوليد</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockPin} className="flex flex-col gap-2.5">
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="أدخل رمز المطور لفتح المركز"
              dir="ltr"
              className="h-9 px-3 rounded border border-slate-200 bg-white text-center font-mono-tabular"
            />
            {pinError && <p className="text-rose-700 font-medium">{pinError}</p>}
            <button type="submit" className="btn btn-pri btn-sm justify-center">
              <Unlock className="w-3.5 h-3.5" />
              <span>فتح مركز توليد النسخ</span>
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-xs">
      {/* Header Controls & Watermark Preview */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Shield className="w-4 h-4" style={{ color: 'var(--color-primary)' }} />
            <span>مركز توليد النسخ والمزامنة الذكية — نسخة جهاز المركز الأساسي</span>
          </h2>
          <p className="text-[11px] text-slate-500">
            معرّف هذا الجهاز: <span dir="ltr" className="font-mono-tabular">{deviceId}</span> · العلامة المائية: {settings.activeActorName || 'المركز الأساسي'} (MAIN-0001)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setChangingPinOpen(true)}
            className="btn btn-sec btn-sm"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>تغيير رمز المطور</span>
          </button>
          <button
            type="button"
            onClick={() => setIsUnlocked(false)}
            className="btn btn-soft btn-sm"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>قفل المركز</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {centerFeedback && (
        <div
          role="status"
          className={`rounded border p-2.5 font-medium flex items-start gap-2 ${
            centerFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {centerFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          )}
          <span className="break-words">{centerFeedback.text}</span>
        </div>
      )}

      {/* 7-day Expiry Alerts */}
      {expiringAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 flex flex-col gap-1 text-amber-900">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            <span>تنبيهات انتهاء النسخ (خلال 7 أيام أو منتهية):</span>
          </div>
          {expiringAlerts.map(({ copy, days }) => (
            <p key={copy.copyId} className="text-[11px]">
              • <strong>{copy.copyNumber}</strong> — {copy.recipientName} ({COPY_TYPE_LABELS[copy.copyType]}):{' '}
              {days !== null && days < 0 ? `منتهية منذ ${Math.abs(days)} يوم` : `متبقي ${days} يوم (${copy.expiresAt})`}
            </p>
          ))}
        </div>
      )}

      {/* Generation Form */}
      <form
        onSubmit={handleGenerateCopy}
        className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
      >
        <h3 className="text-sm font-bold text-slate-900">توليد نسخة مفعلة جديدة</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-bold text-slate-700">نوع النسخة</span>
            <select
              value={genType}
              onChange={(e) => handleChangeCopyType(e.target.value as CopyTypeId)}
              className="h-9 px-2.5 rounded border border-slate-200 bg-white"
            >
              {GENERATABLE_COPY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {COPY_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-bold text-slate-700">اسم المستلم *</span>
            <input
              type="text"
              value={genName}
              onChange={(e) => setGenName(e.target.value)}
              placeholder="الاسم الكامل للمستلم"
              className="h-9 px-3 rounded border border-slate-200 bg-white"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-bold text-slate-700">رقم الموبايل / واتساب</span>
            <input
              type="tel"
              value={genPhone}
              onChange={(e) => setGenPhone(e.target.value)}
              placeholder="مثال: 01012345678"
              dir="ltr"
              className="h-9 px-3 rounded border border-slate-200 bg-white text-left"
            />
            <span className="text-[10.5px] text-slate-500">
              الأرقام المصرية التي تبدأ بـ 01 تُحوّل تلقائياً إلى 201xxxxxxxxx
            </span>
          </label>

          {genType === 'trial' ? (
            <label className="flex flex-col gap-1">
              <span className="font-bold text-slate-700">عدد أيام التجربة</span>
              <input
                type="number"
                min={1}
                max={90}
                value={genTrialDays}
                onChange={(e) => setGenTrialDays(Math.max(1, Number(e.target.value) || 7))}
                className="h-9 px-3 rounded border border-slate-200 bg-white"
              />
            </label>
          ) : (
            <div className="flex flex-col gap-1">
              <span className="font-bold text-slate-700">تاريخ الانتهاء</span>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  disabled={genNoExpiry}
                  value={genExpiryDate}
                  onChange={(e) => setGenExpiryDate(e.target.value)}
                  className="h-9 px-2.5 rounded border border-slate-200 bg-white flex-1 disabled:opacity-40"
                />
                <label className="inline-flex items-center gap-1 whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    checked={genNoExpiry}
                    onChange={(e) => setGenNoExpiry(e.target.checked)}
                  />
                  <span>بدون انتهاء</span>
                </label>
              </div>
            </div>
          )}

          {genType === 'parent' && (
            <label className="flex flex-col gap-1">
              <span className="font-bold text-slate-700">الطفل (كود الحالة لفتح النسخة) *</span>
              <select
                value={genParentChildCode}
                onChange={(e) => setGenParentChildCode(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white"
              >
                <option value="">-- اختر الطفل --</option>
                {childrenList.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.fullName} ({c.code})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="font-bold text-slate-700">ملاحظات</span>
            <input
              type="text"
              value={genNotes}
              onChange={(e) => setGenNotes(e.target.value)}
              placeholder="ملاحظات اختيارية"
              className="h-9 px-3 rounded border border-slate-200 bg-white"
            />
          </label>
        </div>

        {/* Specialist Assigned Cases */}
        {genType === 'specialist' && (
          <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-col gap-2">
            <span className="font-bold text-slate-800">
              ربط الحالات المسندة للأخصائي ({genAssignedCodes.length} محددة):
            </span>
            {childrenList.length === 0 ? (
              <p className="text-slate-500">لا توجد حالات مسجلة بعد في ملف الأطفال.</p>
            ) : (
              <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                {childrenList.map((c) => {
                  const checked = genAssignedCodes.includes(c.code);
                  return (
                    <label
                      key={c.id}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 bg-white cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setGenAssignedCodes((prev) =>
                            e.target.checked
                              ? [...prev, c.code]
                              : prev.filter((x) => x !== c.code)
                          )
                        }
                      />
                      <span>
                        {c.fullName} ({c.code})
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Custom Permissions Checkboxes */}
        <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-col gap-2">
          <span className="font-bold text-slate-800">الصلاحيات المخصصة لهذه النسخة:</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {COPY_PERMISSION_LABELS.map((perm) => (
              <label key={perm.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(genPerms[perm.key])}
                  onChange={(e) =>
                    setGenPerms((prev) => ({
                      ...prev,
                      [perm.key]: e.target.checked,
                    }))
                  }
                />
                <span>{perm.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="submit"
            disabled={generating}
            className="btn btn-suc btn-sm inline-flex items-center gap-1.5"
          >
            <FileCheck2 className="w-4 h-4" />
            <span>{generating ? 'جارٍ التوليد...' : 'توليد نسخة مفعلة'}</span>
          </button>
        </div>
      </form>

      {/* Prominent Generated Link Box */}
      {lastGeneratedCopy && (
        <div
          className="bg-emerald-50 border-2 border-emerald-400 rounded-lg p-4 flex flex-col gap-3"
          role="region"
          aria-label="رابط النسخة المولدة"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-950 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                تم توليد النسخة ({lastGeneratedCopy.copyNumber}) — {COPY_TYPE_LABELS[lastGeneratedCopy.copyType]} باسم {lastGeneratedCopy.recipientName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastGeneratedCopy(null)}
              className="text-emerald-800 hover:text-emerald-950"
              aria-label="إخفاء الصندوق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {lastGeneratedCopy.copyType === 'parent' && lastGeneratedCopy.childCode && (
            <p className="text-xs font-bold text-blue-900 bg-blue-50 border border-blue-200 rounded px-2.5 py-1.5">
              كود الطفل لفتح نسخة ولي الأمر: <span dir="ltr" className="font-mono-tabular">{lastGeneratedCopy.childCode}</span>
            </p>
          )}

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-emerald-900">رابط النسخة الجاهز للإرسال:</span>
            <input
              type="text"
              readOnly
              dir="ltr"
              value={getCopyLink(lastGeneratedCopy)}
              onFocus={(e) => e.currentTarget.select()}
              className="h-9 px-3 rounded border border-emerald-300 bg-white text-[11.5px] font-mono-tabular text-slate-900 select-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyLink(lastGeneratedCopy)}
              className="btn btn-pri btn-sm inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>نسخ اللينك</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenWhatsappModal(lastGeneratedCopy)}
              className="btn btn-suc btn-sm inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>إرسال واتساب</span>
            </button>
            <a
              href={getCopyLink(lastGeneratedCopy)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sec btn-sm inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>فتح اللينك للتجربة</span>
            </a>
            <button
              type="button"
              onClick={() => void handleRegenerateFile(lastGeneratedCopy)}
              className="btn btn-soft btn-sm inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل ملف HTML أوفلاين</span>
            </button>
          </div>
          <p className="text-[11px] text-emerald-900">
            تم حفظ النسخة فوراً في سجل النسخ بالأسفل. سيفتح واتساب على رقم المستلم والرسالة جاهزة، اضغط إرسال فقط.
          </p>
        </div>
      )}

      {/* Smart Sync & Department Harmony Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <RefreshCw className="w-4 h-4" style={{ color: 'var(--color-primary)' }} />
            <span>المزامنة الذكية والتناغم بين الأقسام</span>
          </h3>
          <span className="text-[11px] text-slate-600">
            آخر مزامنة:{' '}
            <strong>
              {lastSyncAt ? new Date(lastSyncAt).toLocaleString('ar-EG') : 'لم تتم مزامنة بعد'}
            </strong>
          </span>
        </div>

        {daysSinceSync !== null && daysSinceSync > 3 && (
          <div className="bg-amber-50 border border-amber-300 rounded p-2.5 text-amber-900 font-medium">
            تذكير: مر <strong>{daysSinceSync}</strong> أيام منذ آخر مزامنة. يرجى المزامنة لضمان تناغم البيانات بين جميع الأقسام.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleExportSync} className="btn btn-pri btn-sm">
            <Download className="w-3.5 h-3.5" />
            <span>إرسال مزامنة</span>
          </button>
          <button
            type="button"
            onClick={() => syncInputRef.current?.click()}
            className="btn btn-suc btn-sm"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>استقبال مزامنة</span>
          </button>
          <button
            type="button"
            onClick={() => updateImportRef.current?.click()}
            className="btn btn-soft btn-sm"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>استيراد ملف تحديث</span>
          </button>
          {hasPreSyncBackup() && (
            <button type="button" onClick={handleRestorePreSync} className="btn btn-dan btn-sm">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة ما قبل آخر مزامنة</span>
            </button>
          )}
          <input
            ref={syncInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              handleImportSync(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          <input
            ref={updateImportRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              handleImportUpdateFile(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
        </div>

        {syncReport && (
          <div className="border border-emerald-200 bg-emerald-50 rounded p-3 flex flex-col gap-1.5 text-emerald-950">
            <p className="font-bold">تقرير آخر مزامنة — من: {syncReport.sourceCopyLabel}</p>
            <p>
              جديد: <strong>{syncReport.addedCount}</strong> · محدث:{' '}
              <strong>{syncReport.updatedCount}</strong> · تعارض:{' '}
              <strong>{syncReport.conflictCount}</strong> · نسخ أولياء أمور مدمجة:{' '}
              <strong>{syncReport.parentCopiesMerged}</strong> · أنشطة مدمجة:{' '}
              <strong>{syncReport.activityEntriesMerged}</strong>
            </p>
            {syncReport.conflicts.length > 0 && (
              <div className="border-t border-emerald-200 pt-1.5 mt-1">
                <p className="font-bold text-amber-900">تقرير التعارضات (تم الاحتفاظ بالأحدث تلقائياً):</p>
                <ul className="list-disc pr-4 mt-1 space-y-0.5 text-[11px]">
                  {syncReport.conflicts.slice(0, 15).map((cf, idx) => (
                    <li key={`${cf.recordId}-${idx}`}>
                      [{cf.tableName}] {cf.recordLabel} — تم اعتماد:{' '}
                      {cf.keptSource === 'incoming' ? `النسخة الواردة (${cf.sourceCopyLabel})` : 'النسخة المحلية الأحدث'}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Copies Log & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">سجل النسخ ({filteredCopies.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالاسم أو الرقم..."
                className="h-8 pr-7 pl-2 rounded border border-slate-200 bg-white w-44"
              />
            </div>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as CopyTypeId | 'all')}
              className="h-8 px-2 rounded border border-slate-200 bg-white"
            >
              <option value="all">كل الأنواع</option>
              {GENERATABLE_COPY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {COPY_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as CopyStatusLabel | 'all')}
              className="h-8 px-2 rounded border border-slate-200 bg-white"
            >
              <option value="all">كل الحالات</option>
              <option value="مفعلة">مفعلة</option>
              <option value="تجريبية">تجريبية</option>
              <option value="منتهية">منتهية</option>
              <option value="موقوفة">موقوفة</option>
              <option value="بها مشكلة">بها مشكلة</option>
            </select>
          </div>
        </div>

        {copiesLog.length === 0 ? (
          <div className="empty-card-state">لا توجد نسخ مولدة بعد</div>
        ) : filteredCopies.length === 0 ? (
          <div className="empty-card-state">لا توجد نسخ مطابقة للبحث أو التصفية الحالية.</div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredCopies.map((copy) => {
              const effStatus = getEffectiveCopyStatus(copy);
              const openProblems = (copy.problems || []).filter((p) => !p.resolved);
              const copyLink = getCopyLink(copy);
              return (
                <article
                  key={copy.copyId}
                  className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold font-mono-tabular text-slate-900">
                        {copy.copyNumber}
                      </span>
                      <span className="font-bold text-slate-900 full-name-display">
                        {copy.recipientName}
                      </span>
                      <span className="text-slate-600">{COPY_TYPE_LABELS[copy.copyType]}</span>
                      {copy.childCode && (
                        <span className="text-[11px] bg-blue-50 text-blue-800 border border-blue-200 px-1.5 py-0.5 rounded">
                          كود الطفل: {copy.childCode}
                        </span>
                      )}
                      {copy.whatsappSent ? (
                        <span className="text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded font-medium">
                          تم الإرسال واتساب{copy.lastWhatsappTarget ? ` (${copy.lastWhatsappTarget === 'mobile' ? 'موبايل' : 'كمبيوتر'})` : ''}
                        </span>
                      ) : (
                        <span className="text-[11px] bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded">
                          لم يُرسل واتساب بعد
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                        effStatus === 'مفعلة'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : effStatus === 'تجريبية'
                            ? 'bg-blue-50 text-blue-800 border-blue-200'
                            : effStatus === 'بها مشكلة'
                              ? 'bg-amber-50 text-amber-900 border-amber-300'
                              : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}
                    >
                      {effStatus}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                    <span dir="ltr">الموبايل: {copy.recipientPhone || '-'}</span>
                    <span>أنشأها: {copy.createdByName}</span>
                    <span>التوليد: {copy.createdAt.slice(0, 10)}</span>
                    <span>الانتهاء: {copy.expiresAt || 'بدون انتهاء'}</span>
                    <span>
                      آخر إرسال واتساب:{' '}
                      {copy.lastWhatsappSentAt
                        ? new Date(copy.lastWhatsappSentAt).toLocaleString('ar-EG')
                        : 'لم يُرسل بعد'}
                    </span>
                    <span>آخر متابعة: {copy.lastFollowUpAt?.slice(0, 10) || '-'}</span>
                    {copy.notes && <span>ملاحظات: {copy.notes}</span>}
                  </div>

                  <div className="flex items-center gap-2 bg-white border border-slate-200 rounded px-2 py-1">
                    <span className="text-[10.5px] font-bold text-slate-500 shrink-0">اللينك:</span>
                    <input
                      type="text"
                      readOnly
                      dir="ltr"
                      value={copyLink}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 min-w-0 bg-transparent text-[11px] font-mono-tabular text-slate-700 outline-none"
                    />
                  </div>

                  {openProblems.length > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded p-2 text-[11px] text-amber-900">
                      {openProblems.map((p) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <strong>مشكلة ({p.date}):</strong> {p.description}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setResolveTarget({ copy, problemId: p.id });
                              setResolveSteps(p.solutionSteps || '');
                            }}
                            className="btn btn-suc btn-sm"
                          >
                            حل المشكلة
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenWhatsappModal(copy)}
                      className="btn btn-suc btn-sm inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إرسال واتساب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyLink(copy)}
                      className="btn btn-pri btn-sm inline-flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ اللينك</span>
                    </button>
                    <a
                      href={copyLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sec btn-sm inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>فتح اللينك</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleToggleStopCopy(copy)}
                      className="btn btn-sec btn-sm inline-flex items-center gap-1"
                    >
                      {copy.status === 'موقوفة' ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>إعادة تفعيل</span>
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>إيقاف</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExtendTarget(copy);
                        setExtendDate(copy.expiresAt || getLocalDateKey(new Date()));
                      }}
                      className="btn btn-sec btn-sm"
                    >
                      تمديد الانتهاء
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRegenerateFile(copy)}
                      className="btn btn-pri btn-sm"
                    >
                      إعادة توليد نسخة بديلة
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateUnbind(copy)}
                      className="btn btn-soft btn-sm"
                    >
                      كود فك ربط الجهاز
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProblemTarget(copy);
                        setProblemDesc('');
                        setProblemSolution('');
                      }}
                      className="btn btn-sec btn-sm inline-flex items-center gap-1"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>تسجيل مشكلة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateFileTarget(copy);
                        setUpdateAction('stop');
                        setUpdateDate(copy.expiresAt || getLocalDateKey(new Date()));
                        setUpdateMsg('');
                      }}
                      className="btn btn-sec btn-sm"
                    >
                      ملف تحديث
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivityTarget(copy)}
                      className="btn btn-sec btn-sm inline-flex items-center gap-1"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>سجل النشاط</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(copy)}
                      className="btn btn-dan btn-sm inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف من السجل</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional Username & Password */}
      <form
        onSubmit={handleSaveUserLogin}
        className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
      >
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
          <UserCog className="w-4 h-4" style={{ color: 'var(--color-primary)' }} />
          <span>تغيير اسم المستخدم وكلمة المرور (اختياري)</span>
        </h3>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={loginCfg.enabled}
            onChange={(e) => setLoginCfg((p) => ({ ...p, enabled: e.target.checked }))}
          />
          <span>تفعيل الدخول باسم مستخدم وكلمة مرور عند فتح هذه النسخة</span>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={loginCfg.username}
            onChange={(e) => setLoginCfg((p) => ({ ...p, username: e.target.value }))}
            placeholder="اسم المستخدم"
            className="h-9 px-3 rounded border border-slate-200 bg-white"
          />
          <input
            type="password"
            value={loginPassInput}
            onChange={(e) => setLoginPassInput(e.target.value)}
            placeholder="كلمة المرور الجديدة"
            className="h-9 px-3 rounded border border-slate-200 bg-white"
          />
        </div>
        <div className="flex justify-end">
          <button type="submit" className="btn btn-suc btn-sm">
            <Save className="w-3.5 h-3.5" />
            <span>حفظ إعدادات الدخول</span>
          </button>
        </div>
      </form>

      {/* --- Modals (all 4-way close) --- */}

      {changingPinOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setChangingPinOpen(false)}
        >
          <form
            onSubmit={handleChangePin}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">تغيير رمز المطور</h3>
              <button type="button" onClick={() => setChangingPinOpen(false)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="password"
              value={newPinValue}
              onChange={(e) => setNewPinValue(e.target.value)}
              placeholder="الرمز الجديد (4 خانات على الأقل)"
              dir="ltr"
              className="h-9 px-3 rounded border border-slate-200 text-center font-mono-tabular"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setChangingPinOpen(false)} className="btn btn-sec btn-sm">
                إغلاق
              </button>
              <button type="submit" className="btn btn-suc btn-sm">حفظ الرمز</button>
            </div>
          </form>
        </div>
      )}

      {extendTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setExtendTarget(null)}
        >
          <form
            onSubmit={handleConfirmExtend}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">تمديد الانتهاء — {extendTarget.copyNumber}</h3>
              <button type="button" onClick={() => setExtendTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="date"
              value={extendDate}
              onChange={(e) => setExtendDate(e.target.value)}
              className="h-9 px-3 rounded border border-slate-200"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setExtendTarget(null)} className="btn btn-sec btn-sm">إغلاق</button>
              <button type="submit" className="btn btn-suc btn-sm">تأكيد التمديد</button>
            </div>
          </form>
        </div>
      )}

      {unbindTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setUnbindTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-4 flex flex-col gap-3 text-center"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">كود فك ربط الجهاز (مرة واحدة)</h3>
              <button type="button" onClick={() => setUnbindTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">{unbindTarget.recipientName} ({unbindTarget.copyNumber})</p>
            <div
              dir="ltr"
              className="text-lg font-extrabold font-mono-tabular bg-slate-100 border border-slate-300 rounded p-3 tracking-widest"
            >
              {unbindTarget.unbindCode}
            </div>
            <p className="text-[11px] text-slate-500">
              يُرسل هذا الكود للمستلم لفتح نفس النسخة على جهاز جديد مرة واحدة دون توليد نسخة جديدة.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setUnbindTarget(null)} className="btn btn-pri btn-sm">إغلاق</button>
            </div>
          </div>
        </div>
      )}

      {problemTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setProblemTarget(null)}
        >
          <form
            onSubmit={handleConfirmProblem}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">تسجيل مشكلة — {problemTarget.copyNumber}</h3>
              <button type="button" onClick={() => setProblemTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              value={problemDesc}
              onChange={(e) => setProblemDesc(e.target.value)}
              placeholder="وصف المشكلة..."
              className="p-2.5 rounded border border-slate-200"
            />
            <textarea
              rows={2}
              value={problemSolution}
              onChange={(e) => setProblemSolution(e.target.value)}
              placeholder="خطوات الحل (اختياري)..."
              className="p-2.5 rounded border border-slate-200"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setProblemTarget(null)} className="btn btn-sec btn-sm">إغلاق</button>
              <button type="submit" className="btn btn-dan btn-sm">تسجيل المشكلة</button>
            </div>
          </form>
        </div>
      )}

      {resolveTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setResolveTarget(null)}
        >
          <form
            onSubmit={handleConfirmResolveProblem}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">حل المشكلة — {resolveTarget.copy.copyNumber}</h3>
              <button type="button" onClick={() => setResolveTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={resolveSteps}
              onChange={(e) => setResolveSteps(e.target.value)}
              placeholder="خطوات الحل المنفذة..."
              className="p-2.5 rounded border border-slate-200"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResolveTarget(null)} className="btn btn-sec btn-sm">إغلاق</button>
              <button type="submit" className="btn btn-suc btn-sm">تأكيد الحل وتفعيل النسخة</button>
            </div>
          </form>
        </div>
      )}

      {updateFileTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setUpdateFileTarget(null)}
        >
          <form
            onSubmit={handleDownloadUpdateFile}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">توليد ملف تحديث أوفلاين — {updateFileTarget.copyNumber}</h3>
              <button type="button" onClick={() => setUpdateFileTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={updateAction}
              onChange={(e) => setUpdateAction(e.target.value as CopyUpdateFilePayload['action'])}
              className="h-9 px-2.5 rounded border border-slate-200 bg-white"
            >
              <option value="stop">إيقاف النسخة</option>
              <option value="reactivate">إعادة تفعيل النسخة</option>
              <option value="extend">تمديد تاريخ الانتهاء</option>
              <option value="update_permissions">تحديث الصلاحيات المخصصة</option>
              <option value="unbind_device">إرسال كود فك ربط الجهاز</option>
            </select>
            {updateAction === 'extend' && (
              <input
                type="date"
                value={updateDate}
                onChange={(e) => setUpdateDate(e.target.value)}
                className="h-9 px-3 rounded border border-slate-200"
              />
            )}
            <input
              type="text"
              value={updateMsg}
              onChange={(e) => setUpdateMsg(e.target.value)}
              placeholder="رسالة توضيحية للمستلم (اختياري)"
              className="h-9 px-3 rounded border border-slate-200"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setUpdateFileTarget(null)} className="btn btn-sec btn-sm">إغلاق</button>
              <button type="submit" className="btn btn-pri btn-sm">تحميل ملف التحديث</button>
            </div>
          </form>
        </div>
      )}

      {activityTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setActivityTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[85vh] overflow-y-auto p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold">سجل نشاط النسخة — {activityTarget.copyNumber}</h3>
              <button type="button" onClick={() => setActivityTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            {allActivity.length === 0 ? (
              <p className="text-slate-500">لا توجد أنشطة مسجلة بعد.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {allActivity.slice(0, 50).map((a) => (
                  <div key={a.id} className="border border-slate-200 rounded p-2 bg-slate-50">
                    <p className="font-bold">{a.action}</p>
                    <p className="text-slate-600">{a.details}</p>
                    <p className="text-[11px] text-slate-400">
                      {a.actorName} · {new Date(a.timestamp).toLocaleString('ar-EG')}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setActivityTarget(null)} className="btn btn-sec btn-sm">إغلاق</button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-rose-800">تأكيد الحذف من السجل</h3>
              <button type="button" onClick={() => setDeleteTarget(null)} aria-label="إغلاق">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-700">
              هل تريد حذف سجل النسخة <strong>{deleteTarget.copyNumber}</strong> ({deleteTarget.recipientName})؟
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="btn btn-sec btn-sm">إلغاء</button>
              <button
                type="button"
                onClick={() => {
                  deleteCopyFromLog(deleteTarget.copyId);
                  setCopiesLog(loadCopiesLog());
                  setDeleteTarget(null);
                  onNotify('تم حذف النسخة من السجل.');
                }}
                className="btn btn-dan btn-sm"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Mobile vs Computer Chooser Modal (4-way close) */}
      {whatsappTarget && (() => {
        const waInfo = buildCopyWhatsappUrls(
          whatsappTarget,
          settings.centerName || 'مركز التأهيل المتكامل',
          settings.whatsapp || settings.phone || '',
          waPhoneDraft
        );
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="إرسال النسخة عبر واتساب"
            onClick={() => setWhatsappTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-4 flex flex-col gap-3 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  <span>إرسال واتساب — {whatsappTarget.copyNumber} ({whatsappTarget.recipientName})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setWhatsappTarget(null)}
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-bold text-slate-700">رقم موبايل المستلم (مثال مصري: 01012345678):</span>
                <input
                  type="tel"
                  value={waPhoneDraft}
                  onChange={(e) => {
                    setWaPhoneDraft(e.target.value);
                    setWaError('');
                  }}
                  placeholder="01012345678"
                  dir="ltr"
                  className="h-10 px-3 rounded border border-slate-300 bg-white text-left font-mono-tabular text-sm"
                />
                {waInfo.valid && (
                  <span className="text-[11px] text-emerald-700 font-medium">
                    الرقم الدولي الجاهز للإرسال: <strong dir="ltr">{waInfo.normalizedPhone}</strong>
                  </span>
                )}
              </label>

              {(waError || (!waInfo.valid && waPhoneDraft.trim().length > 0) || !waPhoneDraft.trim()) && (
                <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded p-2.5 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>{waError || waInfo.error}</span>
                </div>
              )}

              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-600">معاينة الرسالة الجاهزة (عربي + الرابط):</span>
                <textarea
                  readOnly
                  rows={6}
                  value={waInfo.message}
                  className="w-full p-2.5 rounded border border-slate-200 bg-slate-50 text-xs leading-relaxed"
                />
              </div>

              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded p-2 text-xs font-medium text-center">
                سيفتح واتساب على رقم المستلم والرسالة جاهزة، اضغط إرسال فقط.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSendWhatsappViaDevice('mobile')}
                  className={`p-3 rounded-lg border-2 font-bold text-xs flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                    isCurrentDeviceMobile
                      ? 'bg-emerald-600 border-emerald-700 text-white shadow'
                      : 'bg-white border-emerald-600 text-emerald-800 hover:bg-emerald-50'
                  }`}
                >
                  <Smartphone className="w-5 h-5" />
                  <span>إرسال واتساب - موبايل</span>
                  {isCurrentDeviceMobile && (
                    <span className="text-[10.5px] bg-white/20 px-2 py-0.5 rounded">
                      هذا جهازك الحالي
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleSendWhatsappViaDevice('desktop')}
                  className={`p-3 rounded-lg border-2 font-bold text-xs flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                    !isCurrentDeviceMobile
                      ? 'bg-emerald-600 border-emerald-700 text-white shadow'
                      : 'bg-white border-emerald-600 text-emerald-800 hover:bg-emerald-50'
                  }`}
                >
                  <Monitor className="w-5 h-5" />
                  <span>إرسال واتساب - كمبيوتر</span>
                  {!isCurrentDeviceMobile && (
                    <span className="text-[10.5px] bg-white/20 px-2 py-0.5 rounded">
                      هذا جهازك الحالي
                    </span>
                  )}
                </button>
              </div>

              {whatsappTarget.whatsappSent && whatsappTarget.lastWhatsappSentAt && (
                <p className="text-[11px] text-emerald-800 text-center">
                  تم فتح واتساب آخر مرة في: {new Date(whatsappTarget.lastWhatsappSentAt).toLocaleString('ar-EG')} ({whatsappTarget.lastWhatsappTarget === 'mobile' ? 'موبايل' : 'كمبيوتر'})
                </p>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setWhatsappTarget(null)}
                  className="btn btn-sec btn-sm"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
