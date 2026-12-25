import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Award,
  Briefcase,
  CalendarOff,
  CheckCircle2,
  Edit3,
  Eye,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  calculateChronologicalAge,
  formatReferralDisplay,
  getLocalDateKey,
  isFutureDate,
  maskNationalId,
  REFERRAL_SOURCE_OPTIONS,
  smartSearch,
  validateNationalId,
  validateTripleName,
} from '../core/arabicUtils';
import {
  archiveRecord,
  getTableRecords,
  loadSettings,
  putTableRecord,
  restoreRecord,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { buildWhatsappChatUrl, isRealWhatsappPhone, openWhatsApp } from '../core/notificationsEngine';
import {
  formatTimeArabic,
  getArabicDayLabel,
  getAvailableSlotsForSpecialistAndChild,
  getWeekDayIdForDate,
} from '../core/sessionEngine';
import type {
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CenterPresenceRecord,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  EmployeeJobTitle,
  EmployeeRecord,
  EmployeeStatus,
  ParentSatisfactionRatingRecord,
  ReferralDoctorRecord,
  ReferralSourceType,
  ScreenDefinition,
  SessionRecord,
  SpecialistCertificateItem,
  SpecialistLeaveRequestRecord,
  SpecialistPayMethod,
  SpecialistRecord,
  SpecialistSpecialty,
  SpecialistStatus,
  TreatmentPlanRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface StaffScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  onSelectTab: (tabId: string) => void;
  onAddCustomField: (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => void;
  onUpdateCustomFieldValue: (fieldId: string, entityKey: string, value: string) => void;
  onRequestAutofillConfirm: (req: AutofillConfirmationRequest) => void;
  onRefreshDatabaseSummary: () => Promise<void>;
  onNotify: (message: string) => void;
}

const PAGE_SIZE = 20;

const SPECIALTIES: SpecialistSpecialty[] = [
  'تخاطب',
  'تنمية مهارات',
  'تكامل حسي',
  'علاج وظيفي',
  'تأهيل حركي',
  'علاج طبيعي',
  'إرشاد نفسي',
  'صعوبات تعلم',
  'غيره',
];

const PAY_METHODS: SpecialistPayMethod[] = [
  'نسبة من إيراد الجلسة',
  'مكافأة',
  'شهري ثابت',
  'إضافة أخرى',
];

const SPECIALIST_STATUSES: SpecialistStatus[] = [
  'نشط',
  'منقطع',
  'انتظار',
  'أنهى برامجه',
];

const JOB_TITLES: EmployeeJobTitle[] = [
  'استقبال',
  'محاسب',
  'مشرف',
  'سائق',
  'عامل',
  'غيره',
];

const EMPLOYEE_STATUSES: EmployeeStatus[] = ['نشط', 'منقطع', 'انتظار', 'أنهى'];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const StaffScreen: React.FC<StaffScreenProps> = ({
  screen,
  activeTabId,
  customFields,
  customFieldValues,
  onSelectTab,
  onAddCustomField,
  onUpdateCustomFieldValue,
  onRequestAutofillConfirm,
  onRefreshDatabaseSummary,
  onNotify,
}) => {
  const currentTab = screen.tabs.find((t) => t.id === activeTabId) ?? screen.tabs[0];

  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [referringDoctors, setReferringDoctors] = useState<ReferralDoctorRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [plans, setPlans] = useState<TreatmentPlanRecord[]>([]);
  const [presenceRows, setPresenceRows] = useState<CenterPresenceRecord[]>([]);
  const [parentRatings, setParentRatings] = useState<ParentSatisfactionRatingRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<SpecialistLeaveRequestRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const currentSettings = useMemo(() => loadSettings(), []);
  const todayKey = getLocalDateKey();
  const [perfMonth, setPerfMonth] = useState(todayKey.slice(0, 7));

  // Specialist Form / View + Certificates
  const [specFormOpen, setSpecFormOpen] = useState(false);
  const [editingSpecId, setEditingSpecId] = useState<string | null>(null);
  const [sFullName, setSFullName] = useState('');
  const [sBirthDate, setSBirthDate] = useState('');
  const [sNationalId, setSNationalId] = useState('');
  const [sReferralSourceType, setSReferralSourceType] = useState<ReferralSourceType | ''>('');
  const [sReferralDoctorId, setSReferralDoctorId] = useState('');
  const [sReferralEntityDetails, setSReferralEntityDetails] = useState('');
  const [sSpecialty, setSSpecialty] = useState<SpecialistSpecialty>('تخاطب');
  const [sPhone, setSPhone] = useState('');
  const [sWhatsapp, setSWhatsapp] = useState('');
  const [sWorkSchedule, setSWorkSchedule] = useState('');
  const [sSessionPrice, setSSessionPrice] = useState('');
  const [sPayMethod, setSPayMethod] =
    useState<SpecialistPayMethod>('نسبة من إيراد الجلسة');
  const [sPayValue, setSPayValue] = useState('');
  const [sStatus, setSStatus] = useState<SpecialistStatus>('نشط');
  const [sNotes, setSNotes] = useState('');
  const [sCertificates, setSCertificates] = useState<SpecialistCertificateItem[]>([]);
  const [certName, setCertName] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certIssueDate, setCertIssueDate] = useState('');
  const [certExpiryDate, setCertExpiryDate] = useState('');
  const [certImageDataUrl, setCertImageDataUrl] = useState('');
  const [viewingSpec, setViewingSpec] = useState<SpecialistRecord | null>(null);

  // Leave Request Modal & Affected Rescheduled Links
  const [leavePanelOpen, setLeavePanelOpen] = useState(false);
  const [leaveModalSpecId, setLeaveModalSpecId] = useState('');
  const [leaveFromDate, setLeaveFromDate] = useState(todayKey);
  const [leaveToDate, setLeaveToDate] = useState(todayKey);
  const [leaveReason, setLeaveReason] = useState('');
  const [postponedWaAlerts, setPostponedWaAlerts] = useState<
    {
      sessionId: string;
      childName: string;
      guardianWhatsapp: string;
      oldDate: string;
      newDate: string;
      newTime: string;
      specialistName: string;
    }[]
  >([]);

  // Employee Form / View
  const [empFormOpen, setEmpFormOpen] = useState(false);
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [eFullName, setEFullName] = useState('');
  const [eBirthDate, setEBirthDate] = useState('');
  const [eNationalId, setENationalId] = useState('');
  const [eReferralSourceType, setEReferralSourceType] = useState<ReferralSourceType | ''>('');
  const [eReferralDoctorId, setEReferralDoctorId] = useState('');
  const [eReferralEntityDetails, setEReferralEntityDetails] = useState('');
  const [eJobTitle, setEJobTitle] = useState<EmployeeJobTitle>('استقبال');
  const [ePhone, setEPhone] = useState('');
  const [eSalary, setESalary] = useState('');
  const [ePayMethod, setEPayMethod] = useState('شهري ثابت');
  const [eHireDate, setEHireDate] = useState('');
  const [eStatus, setEStatus] = useState<EmployeeStatus>('نشط');
  const [eNotes, setENotes] = useState('');
  const [viewingEmp, setViewingEmp] = useState<EmployeeRecord | null>(null);

  useForceCloseModals(() => {
    setViewingSpec(null);
    setViewingEmp(null);
  });

  const loadData = useCallback(async () => {
    const [specs, emps, sessRows, docRows, kidRows, planRows, apptRows, entityRows] =
      await Promise.all([
        getTableRecords<SpecialistRecord>('specialists'),
        getTableRecords<EmployeeRecord>('employees'),
        getTableRecords<SessionRecord>('sessions'),
        getTableRecords<ReferralDoctorRecord>('referring_doctors'),
        getTableRecords<ChildProfileRecord>('children'),
        getTableRecords<TreatmentPlanRecord>('plans'),
        getTableRecords<BaseEntityRecord>('appointments'),
        getTableRecords<BaseEntityRecord>('entities'),
      ]);
    setSpecialists(specs);
    setEmployees(emps);
    setSessions(sessRows);
    setReferringDoctors(docRows.filter((d) => !d.archived));
    setChildrenList(kidRows.filter((k) => !k.archived));
    setPlans(planRows.filter((p) => !p.archived));
    setPresenceRows(
      (apptRows as unknown as CenterPresenceRecord[]).filter(
        (r) => r.recordType === 'presence_checkin'
      )
    );
    setParentRatings(
      (entityRows as unknown as ParentSatisfactionRatingRecord[]).filter(
        (r) => r.recordType === 'parent_rating'
      )
    );
    setLeaveRequests(
      (entityRows as unknown as SpecialistLeaveRequestRecord[])
        .filter((r) => r.recordType === 'specialist_leave')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setSearchQuery('');
  }, [currentTab.id]);

  const activeSpecialists = useMemo(() => {
    const base = specialists.filter((s) => !s.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (s) => {
      const age = s.birthDate ? calculateChronologicalAge(s.birthDate) : null;
      return [
        s.fullName,
        s.specialty,
        s.phone,
        s.status,
        s.nationalId ?? '',
        age ? `${age.formattedShort} ${age.formattedDetailed} ${age.years} سنة` : '',
        formatReferralDisplay(s),
        s.referralDoctorName ?? '',
        s.referralEntityDetails ?? '',
      ];
    }).map((m) => m.item);
  }, [specialists, searchQuery]);

  const activeEmployees = useMemo(() => {
    const base = employees.filter((e) => !e.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (e) => {
      const age = e.birthDate ? calculateChronologicalAge(e.birthDate) : null;
      return [
        e.fullName,
        e.jobTitle,
        e.phone,
        e.status,
        e.nationalId ?? '',
        age ? `${age.formattedShort} ${age.formattedDetailed} ${age.years} سنة` : '',
        formatReferralDisplay(e),
        e.referralDoctorName ?? '',
        e.referralEntityDetails ?? '',
      ];
    }).map((m) => m.item);
  }, [employees, searchQuery]);

  const archivedItems = useMemo(() => {
    const list: Array<
      | { kind: 'specialist'; item: SpecialistRecord }
      | { kind: 'employee'; item: EmployeeRecord }
    > = [];
    specialists
      .filter((s) => s.archived)
      .forEach((item) => list.push({ kind: 'specialist', item }));
    employees
      .filter((e) => e.archived)
      .forEach((item) => list.push({ kind: 'employee', item }));
    if (!searchQuery.trim()) return list;
    return smartSearch(list, searchQuery, (entry) => [
      entry.item.fullName,
      entry.item.phone,
      entry.item.nationalId ?? '',
      formatReferralDisplay(entry.item),
    ]).map((m) => m.item);
  }, [specialists, employees, searchQuery]);

  const currentCount =
    currentTab.id === 'specialists'
      ? activeSpecialists.length
      : currentTab.id === 'employees'
        ? activeEmployees.length
        : archivedItems.length;

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || currentCount <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentCount));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentCount, visibleLimit]);

  const computedSpecAge = useMemo(
    () => (sBirthDate ? calculateChronologicalAge(sBirthDate) : null),
    [sBirthDate]
  );

  const computedEmpAge = useMemo(
    () => (eBirthDate ? calculateChronologicalAge(eBirthDate) : null),
    [eBirthDate]
  );

  const computeSpecialistPerf = useCallback(
    (specId: string, monthKey: string) => {
      const presenceDays = new Set(
        presenceRows
          .filter(
            (p) =>
              p.personKind === 'specialist' &&
              p.personId === specId &&
              p.dateKey.startsWith(monthKey)
          )
          .map((p) => p.dateKey)
      ).size;

      const completedSessions = sessions.filter(
        (s) =>
          !s.archived &&
          s.specialistId === specId &&
          s.status === 'تمت' &&
          s.sessionDate.startsWith(monthKey)
      ).length;

      const directRatings = parentRatings
        .filter((r) => r.specialistId === specId && r.ratingDate.startsWith(monthKey))
        .map((r) => r.rating);
      const sessionRatings = sessions
        .filter(
          (s) =>
            !s.archived &&
            s.specialistId === specId &&
            s.sessionDate.startsWith(monthKey) &&
            typeof s.parentResponseRating === 'number' &&
            s.parentResponseRating > 0
        )
        .map((s) => s.parentResponseRating as number);
      const allRatings = [...directRatings, ...sessionRatings];
      const avgRating =
        allRatings.length > 0
          ? Number((allRatings.reduce((a, b) => a + b, 0) / allRatings.length).toFixed(1))
          : null;

      const specGoals = plans
        .filter((p) => p.specialistId === specId)
        .flatMap((p) => p.goals ?? []);
      const goalAchievementPct =
        specGoals.length > 0
          ? Math.round(
              (specGoals.filter((g) => g.status === 'تحقق').length / specGoals.length) * 100
            )
          : null;

      return {
        presenceDays,
        completedSessions,
        avgRating,
        ratingsCount: allRatings.length,
        goalAchievementPct,
        goalsTotal: specGoals.length,
      };
    },
    [presenceRows, sessions, parentRatings, plans]
  );

  const getExpiringCertificatesCount = useCallback(
    (spec: SpecialistRecord) => {
      const todayMs = new Date(`${todayKey}T12:00:00`).getTime();
      return (spec.certificates ?? []).filter((cert) => {
        if (!cert.expiryDate) return false;
        const expMs = new Date(`${cert.expiryDate}T12:00:00`).getTime();
        const diffDays = Math.ceil((expMs - todayMs) / 86400000);
        return diffDays <= 30;
      }).length;
    },
    [todayKey]
  );

  const openNewSpecialist = () => {
    setEditingSpecId(null);
    setSFullName('');
    setSBirthDate('');
    setSNationalId('');
    setSReferralSourceType('');
    setSReferralDoctorId('');
    setSReferralEntityDetails('');
    setSSpecialty('تخاطب');
    setSPhone('');
    setSWhatsapp('');
    setSWorkSchedule('');
    setSSessionPrice('');
    setSPayMethod('نسبة من إيراد الجلسة');
    setSPayValue('');
    setSStatus('نشط');
    setSNotes('');
    setSCertificates([]);
    setCertName('');
    setCertIssuer('');
    setCertIssueDate('');
    setCertExpiryDate('');
    setCertImageDataUrl('');
    setSpecFormOpen(true);
  };

  const openEditSpecialist = (spec: SpecialistRecord) => {
    setEditingSpecId(spec.id);
    setSFullName(spec.fullName);
    setSBirthDate(spec.birthDate ?? '');
    setSNationalId(spec.nationalId ?? '');
    setSReferralSourceType(spec.referralSourceType ?? '');
    setSReferralDoctorId(spec.referralDoctorId ?? '');
    setSReferralEntityDetails(spec.referralEntityDetails ?? '');
    setSSpecialty(spec.specialty);
    setSPhone(spec.phone);
    setSWhatsapp(spec.whatsapp);
    setSWorkSchedule(spec.workSchedule);
    setSSessionPrice(spec.sessionPrice);
    setSPayMethod(spec.payMethod);
    setSPayValue(spec.payValue);
    setSStatus(spec.status);
    setSNotes(spec.notes);
    setSCertificates(spec.certificates ?? []);
    setCertName('');
    setCertIssuer('');
    setCertIssueDate('');
    setCertExpiryDate('');
    setCertImageDataUrl('');
    setSpecFormOpen(true);
  };

  const handleCertImageUpload = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('يرجى اختيار ملف صورة للشهادة.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCertImageDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleAddCertificateDraft = () => {
    if (!certName.trim() || !certIssuer.trim()) {
      onNotify('يرجى إدخال اسم الشهادة والجهة المانحة.');
      return;
    }
    const item: SpecialistCertificateItem = {
      id: uid('cert'),
      name: certName.trim(),
      issuer: certIssuer.trim(),
      issueDate: certIssueDate,
      expiryDate: certExpiryDate,
      imageDataUrl: certImageDataUrl || undefined,
    };
    setSCertificates((prev) => [...prev, item]);
    setCertName('');
    setCertIssuer('');
    setCertIssueDate('');
    setCertExpiryDate('');
    setCertImageDataUrl('');
    onNotify('تمت إضافة الشهادة للقائمة — اضغط حفظ الأخصائي لتأكيد التغييرات.');
  };

  const handleCreateLeaveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const spec = specialists.find((s) => s.id === leaveModalSpecId && !s.archived);
    if (!spec) {
      onNotify('يرجى اختيار الأخصائي.');
      return;
    }
    if (!leaveFromDate || !leaveToDate || leaveToDate < leaveFromDate) {
      onNotify('يرجى تحديد تاريخ البداية والنهاية للإجازة بشكل صحيح.');
      return;
    }
    const now = new Date().toISOString();
    const req: SpecialistLeaveRequestRecord = {
      id: uid('leave'),
      createdAt: now,
      updatedAt: now,
      recordType: 'specialist_leave',
      specialistId: spec.id,
      specialistName: spec.fullName,
      fromDate: leaveFromDate,
      toDate: leaveToDate,
      reason: leaveReason.trim() || 'إجازة رسمية',
      status: 'انتظار',
    };
    await putTableRecord('entities', req);
    setLeaveReason('');
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(`تم تسجيل طلب إجازة للأخصائي ${spec.fullName} (بانتظار الموافقة).`);
  };

  const handleDecideLeave = async (
    req: SpecialistLeaveRequestRecord,
    decision: 'موافقة' | 'رفض'
  ) => {
    const now = new Date().toISOString();
    if (decision === 'رفض') {
      await putTableRecord('entities', {
        ...req,
        status: 'رفض',
        decidedAt: now,
        updatedAt: now,
      });
      await loadData();
      onNotify(`تم رفض طلب إجازة الأخصائي ${req.specialistName}.`);
      return;
    }

    // Approval: postpone booked sessions within [fromDate, toDate] safely with conflict checks
    const affected = sessions.filter(
      (s) =>
        !s.archived &&
        s.specialistId === req.specialistId &&
        s.sessionDate >= req.fromDate &&
        s.sessionDate <= req.toDate &&
        (s.status === 'محجوزة' || s.status === 'تأجيل')
    );

    const workingSessionsPool = [...sessions];
    const alerts: {
      sessionId: string;
      childName: string;
      guardianWhatsapp: string;
      oldDate: string;
      newDate: string;
      newTime: string;
      specialistName: string;
    }[] = [];

    for (const sess of affected) {
      const dur = (Number(sess.durationMinutes) || currentSettings.defaultSessionDuration || 45) as
        | 30
        | 45
        | 60;
      const startScan = new Date(`${req.toDate}T12:00:00`);
      let chosenDate = '';
      let chosenTime = '';

      for (let dOffset = 1; dOffset <= 45; dOffset++) {
        const cand = new Date(startScan);
        cand.setDate(startScan.getDate() + dOffset);
        const candKey = getLocalDateKey(cand);
        const wId = getWeekDayIdForDate(candKey);
        if (
          !wId ||
          currentSettings.offDays.includes(wId) ||
          !currentSettings.workingDays.includes(wId)
        ) {
          continue;
        }
        const slots = getAvailableSlotsForSpecialistAndChild({
          childId: sess.childId,
          specialistId: sess.specialistId,
          sessionDate: candKey,
          durationMinutes: dur,
          excludeSessionId: sess.id,
          settings: currentSettings,
          existingSessions: workingSessionsPool,
        });
        if (slots.length > 0) {
          chosenDate = candKey;
          chosenTime = slots.includes(sess.sessionTime) ? sess.sessionTime : slots[0];
          break;
        }
      }

      if (chosenDate && chosenTime) {
        const updatedSess: SessionRecord = {
          ...sess,
          sessionDate: chosenDate,
          sessionTime: chosenTime,
          dayLabel: getArabicDayLabel(chosenDate),
          status: 'تأجيل',
          postponeReason: `إجازة الأخصائي (${req.fromDate} - ${req.toDate})`,
          updatedAt: now,
        };
        await putTableRecord('sessions', updatedSess);
        const idx = workingSessionsPool.findIndex((item) => item.id === sess.id);
        if (idx >= 0) workingSessionsPool[idx] = updatedSess;
        const kid = childrenList.find((k) => k.id === sess.childId);
        alerts.push({
          sessionId: sess.id,
          childName: sess.childName,
          guardianWhatsapp: kid?.guardianWhatsapp || kid?.guardianPhone || '',
          oldDate: sess.sessionDate,
          newDate: chosenDate,
          newTime: chosenTime,
          specialistName: sess.specialistName,
        });
      } else {
        const updatedSess: SessionRecord = {
          ...sess,
          status: 'تأجيل',
          postponeReason: `إجازة الأخصائي (يحتاج تحديد موعد جديد)`,
          updatedAt: now,
        };
        await putTableRecord('sessions', updatedSess);
      }
    }

    await putTableRecord('entities', {
      ...req,
      status: 'موافقة',
      decidedAt: now,
      affectedRescheduledCount: affected.length,
      updatedAt: now,
    });

    if (alerts.length > 0) {
      setPostponedWaAlerts(alerts);
    }
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(
      affected.length > 0
        ? `تمت الموافقة على الإجازة وترحيل ${affected.length} جلسة متأثرة تلقائياً.`
        : `تمت الموافقة على إجازة الأخصائي ${req.specialistName}.`
    );
  };

  const handleSaveSpecialist = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateTripleName(sFullName);
    if (!check.valid) {
      onNotify('اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار');
      return;
    }
    if (!sPhone.trim()) {
      onNotify('يرجى إدخال رقم التليفون.');
      return;
    }
    if (sBirthDate && isFutureDate(sBirthDate)) {
      onNotify('تاريخ الميلاد لا يمكن أن يكون في المستقبل');
      return;
    }
    const nidCheck = validateNationalId(sNationalId);
    if (!nidCheck.valid) {
      onNotify(nidCheck.reason ?? 'الرقم القومي يجب أن يكون 14 رقم');
      return;
    }
    if (nidCheck.cleaned) {
      const dupSpec = specialists.find(
        (s) => s.id !== editingSpecId && (s.nationalId ?? '').trim() === nidCheck.cleaned
      );
      if (dupSpec) {
        onNotify(
          `تنبيه: هذا الرقم القومي مسجل لأخصائي آخر (${dupSpec.fullName}). يرجى مراجعة الرقم.`
        );
        return;
      }
    }
    if (sReferralSourceType === 'طبيب' && !sReferralDoctorId) {
      onNotify('يرجى اختيار الطبيب المحول.');
      return;
    }
    if (
      (sReferralSourceType === 'جهة خارجية' || sReferralSourceType === 'أخرى') &&
      !sReferralEntityDetails.trim()
    ) {
      onNotify('يرجى كتابة اسم الجهة / التفاصيل لحقل محول من.');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingSpecId
      ? specialists.find((s) => s.id === editingSpecId)
      : undefined;
    const refDoc =
      sReferralSourceType === 'طبيب'
        ? referringDoctors.find((d) => d.id === sReferralDoctorId)
        : undefined;

    const record: SpecialistRecord = {
      id: existing?.id ?? uid('spec'),
      fullName: sFullName.trim().replace(/\s+/g, ' '),
      birthDate: sBirthDate,
      nationalId: nidCheck.cleaned,
      referralSourceType: sReferralSourceType,
      referralDoctorId: refDoc ? refDoc.id : '',
      referralDoctorName: refDoc ? refDoc.fullName : '',
      referralEntityDetails:
        sReferralSourceType === 'طبيب' ? '' : sReferralEntityDetails.trim(),
      specialty: sSpecialty,
      phone: sPhone.trim(),
      whatsapp: sWhatsapp.trim(),
      workSchedule: sWorkSchedule.trim(),
      sessionPrice: sSessionPrice.trim(),
      payMethod: sPayMethod,
      payValue: sPayValue.trim(),
      notes: sNotes.trim(),
      status: sStatus,
      certificates: sCertificates,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('specialists', record);
    setSpecFormOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(editingSpecId ? 'تم تحديث بيانات الأخصائي.' : 'تمت إضافة الأخصائي بنجاح.');
  };

  const openNewEmployee = () => {
    setEditingEmpId(null);
    setEFullName('');
    setEBirthDate('');
    setENationalId('');
    setEReferralSourceType('');
    setEReferralDoctorId('');
    setEReferralEntityDetails('');
    setEJobTitle('استقبال');
    setEPhone('');
    setESalary('');
    setEPayMethod('شهري ثابت');
    setEHireDate('');
    setEStatus('نشط');
    setENotes('');
    setEmpFormOpen(true);
  };

  const openEditEmployee = (emp: EmployeeRecord) => {
    setEditingEmpId(emp.id);
    setEFullName(emp.fullName);
    setEBirthDate(emp.birthDate ?? '');
    setENationalId(emp.nationalId ?? '');
    setEReferralSourceType(emp.referralSourceType ?? '');
    setEReferralDoctorId(emp.referralDoctorId ?? '');
    setEReferralEntityDetails(emp.referralEntityDetails ?? '');
    setEJobTitle(emp.jobTitle);
    setEPhone(emp.phone);
    setESalary(emp.salary);
    setEPayMethod(emp.payMethod);
    setEHireDate(emp.hireDate);
    setEStatus(emp.status);
    setENotes(emp.notes);
    setEmpFormOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateTripleName(eFullName);
    if (!check.valid) {
      onNotify('اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار');
      return;
    }
    if (!ePhone.trim()) {
      onNotify('يرجى إدخال رقم التليفون.');
      return;
    }
    if (eBirthDate && isFutureDate(eBirthDate)) {
      onNotify('تاريخ الميلاد لا يمكن أن يكون في المستقبل');
      return;
    }
    const nidCheck = validateNationalId(eNationalId);
    if (!nidCheck.valid) {
      onNotify(nidCheck.reason ?? 'الرقم القومي يجب أن يكون 14 رقم');
      return;
    }
    if (nidCheck.cleaned) {
      const dupEmp = employees.find(
        (emp) => emp.id !== editingEmpId && (emp.nationalId ?? '').trim() === nidCheck.cleaned
      );
      if (dupEmp) {
        onNotify(
          `تنبيه: هذا الرقم القومي مسجل لموظف آخر (${dupEmp.fullName}). يرجى مراجعة الرقم.`
        );
        return;
      }
    }
    if (eReferralSourceType === 'طبيب' && !eReferralDoctorId) {
      onNotify('يرجى اختيار الطبيب المحول.');
      return;
    }
    if (
      (eReferralSourceType === 'جهة خارجية' || eReferralSourceType === 'أخرى') &&
      !eReferralEntityDetails.trim()
    ) {
      onNotify('يرجى كتابة اسم الجهة / التفاصيل لحقل محول من.');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingEmpId
      ? employees.find((item) => item.id === editingEmpId)
      : undefined;
    const refDoc =
      eReferralSourceType === 'طبيب'
        ? referringDoctors.find((d) => d.id === eReferralDoctorId)
        : undefined;

    const record: EmployeeRecord = {
      id: existing?.id ?? uid('emp'),
      fullName: eFullName.trim().replace(/\s+/g, ' '),
      birthDate: eBirthDate,
      nationalId: nidCheck.cleaned,
      referralSourceType: eReferralSourceType,
      referralDoctorId: refDoc ? refDoc.id : '',
      referralDoctorName: refDoc ? refDoc.fullName : '',
      referralEntityDetails:
        eReferralSourceType === 'طبيب' ? '' : eReferralEntityDetails.trim(),
      jobTitle: eJobTitle,
      phone: ePhone.trim(),
      salary: eSalary.trim(),
      payMethod: ePayMethod.trim(),
      hireDate: eHireDate,
      notes: eNotes.trim(),
      status: eStatus,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('employees', record);
    setEmpFormOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(editingEmpId ? 'تم تحديث بيانات الموظف.' : 'تمت إضافة الموظف بنجاح.');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات الأخصائيين والموظفين"
        >
          {screen.tabs.map((tab) => {
            const active = tab.id === currentTab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                style={active ? { backgroundColor: 'var(--color-primary)' } : undefined}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: الأخصائيين */}
      {currentTab.id === 'specialists' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث ذكي في الأخصائيين..."
                className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setLeaveModalSpecId(activeSpecialists[0]?.id ?? '');
                setLeavePanelOpen((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
            >
              <CalendarOff className="w-3.5 h-3.5" />
              <span>جدول الإجازات ({leaveRequests.filter((l) => l.status === 'انتظار').length})</span>
            </button>

            <button
              type="button"
              onClick={openNewSpecialist}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ إضافة أخصائي جديد</span>
            </button>
          </div>

          {/* Leave Schedule & Postponement Panel */}
          {leavePanelOpen && (
            <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <CalendarOff className="w-4 h-4 text-teal-700" />
                  <span>جدول إجازات الأخصائيين والموافقات</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setLeavePanelOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateLeaveRequest} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded p-3">
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">الأخصائي</span>
                  <select
                    value={leaveModalSpecId}
                    onChange={(e) => setLeaveModalSpecId(e.target.value)}
                    className="h-8 px-2 rounded border border-slate-200 bg-white"
                    required
                  >
                    <option value="">-- اختر الأخصائي --</option>
                    {specialists
                      .filter((s) => !s.archived)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">من تاريخ</span>
                  <input
                    type="date"
                    value={leaveFromDate}
                    onChange={(e) => setLeaveFromDate(e.target.value)}
                    className="h-8 px-2 rounded border border-slate-200 bg-white"
                    required
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">إلى تاريخ</span>
                  <input
                    type="date"
                    value={leaveToDate}
                    onChange={(e) => setLeaveToDate(e.target.value)}
                    className="h-8 px-2 rounded border border-slate-200 bg-white"
                    required
                  />
                </label>
                <div className="flex items-end gap-1.5">
                  <input
                    type="text"
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="سبب الإجازة..."
                    className="flex-1 h-8 px-2 rounded border border-slate-200 bg-white"
                  />
                  <button
                    type="submit"
                    className="h-8 px-3 rounded text-white font-medium shrink-0"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    + طلب إجازة
                  </button>
                </div>
              </form>

              {postponedWaAlerts.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded p-3 flex flex-col gap-2">
                  <p className="font-bold text-amber-900">
                    تم تأجيل وترحيل الجلسات التالية تلقائياً — يمكنك إبلاغ أولياء الأمور عبر واتساب:
                  </p>
                  {postponedWaAlerts.map((item) => {
                    const waText = `مرحباً ولي أمر ${item.childName}، نحيطكم بتأجيل جلسة ${item.oldDate} مع ${item.specialistName} إلى موعد جديد يوم ${item.newDate} الساعة ${formatTimeArabic(item.newTime)}.`;
                    return (
                      <div
                        key={item.sessionId}
                        className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded px-2.5 py-1.5"
                      >
                        <span className="full-name-display">
                          {item.childName}: {item.oldDate} ⟵ <strong>{item.newDate}</strong> (
                          {formatTimeArabic(item.newTime)})
                        </span>
                        {isRealWhatsappPhone(item.guardianWhatsapp) ? (
                          <a
                            href={buildWhatsappChatUrl(item.guardianWhatsapp, waText)}
                            onClick={(e) => {
                              e.preventDefault();
                              openWhatsApp(item.guardianWhatsapp, waText, { onNotify });
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-emerald-600 text-white"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>إبلاغ ولي الأمر واتساب</span>
                          </a>
                        ) : (
                          <span className="text-slate-500">لا يوجد واتساب مسجل</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {leaveRequests.length === 0 ? (
                <p className="text-center text-slate-500 py-3">لا توجد بيانات مسجلة بعد</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {leaveRequests.slice(0, PAGE_SIZE).map((req) => (
                    <div
                      key={req.id}
                      className="border border-slate-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-slate-900 full-name-display">
                          {req.specialistName} · ({req.fromDate} إلى {req.toDate})
                        </p>
                        <p className="text-slate-600">
                          السبب: {req.reason} · الحالة: <strong>{req.status}</strong>
                          {req.affectedRescheduledCount
                            ? ` · تم تأجيل ${req.affectedRescheduledCount} جلسة`
                            : ''}
                        </p>
                      </div>
                      {req.status === 'انتظار' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDecideLeave(req, 'موافقة')}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>موافقة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecideLeave(req, 'رفض')}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>رفض</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {specFormOpen && (
            <form
              onSubmit={handleSaveSpecialist}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingSpecId ? 'تعديل بيانات الأخصائي' : 'إضافة أخصائي جديد'}
                </h2>
                <button
                  type="button"
                  onClick={() => setSpecFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  الاسم الكامل (ثلاثي على الأقل) *
                </label>
                <input
                  type="text"
                  value={sFullName}
                  onChange={(e) => setSFullName(e.target.value)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">تاريخ الميلاد</label>
                  <input
                    type="date"
                    value={sBirthDate}
                    onChange={(e) => setSBirthDate(e.target.value)}
                    className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    السن (محسوب تلقائياً - للقراءة فقط)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      sBirthDate && isFutureDate(sBirthDate)
                        ? 'تاريخ الميلاد لا يمكن أن يكون في المستقبل'
                        : computedSpecAge
                          ? computedSpecAge.formattedDetailed
                          : 'لا توجد بيانات مسجلة بعد'
                    }
                    className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700 tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  الرقم القومي (اختياري - 14 رقم)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={14}
                  value={sNationalId}
                  onChange={(e) => setSNationalId(e.target.value)}
                  placeholder="14 رقم (اختياري)"
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التخصص</label>
                <select
                  value={sSpecialty}
                  onChange={(e) => setSSpecialty(e.target.value as SpecialistSpecialty)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {SPECIALTIES.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التليفون *</label>
                <input
                  type="tel"
                  value={sPhone}
                  onChange={(e) => setSPhone(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">واتساب</label>
                <input
                  type="tel"
                  value={sWhatsapp}
                  onChange={(e) => setSWhatsapp(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">مواعيد العمل</label>
                <input
                  type="text"
                  value={sWorkSchedule}
                  onChange={(e) => setSWorkSchedule(e.target.value)}
                  placeholder="مثال: من 9 صباحاً حتى 4 عصراً"
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">سعر الجلسة</label>
                <input
                  type="number"
                  value={sSessionPrice}
                  onChange={(e) => setSSessionPrice(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">طريقة الحساب</label>
                <select
                  value={sPayMethod}
                  onChange={(e) => setSPayMethod(e.target.value as SpecialistPayMethod)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {PAY_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  قيمة النسبة أو المرتب أو المكافأة
                </label>
                <input
                  type="text"
                  value={sPayValue}
                  onChange={(e) => setSPayValue(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">حالة الأخصائي</label>
                <select
                  value={sStatus}
                  onChange={(e) => setSStatus(e.target.value as SpecialistStatus)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {SPECIALIST_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2 border border-slate-200 rounded-md p-3 bg-slate-50/70">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">محول من (اختياري)</label>
                  <select
                    value={sReferralSourceType}
                    onChange={(e) => {
                      const val = e.target.value as ReferralSourceType | '';
                      setSReferralSourceType(val);
                      if (val !== 'طبيب') setSReferralDoctorId('');
                    }}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  >
                    <option value="">-- غير محدد --</option>
                    {REFERRAL_SOURCE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                {sReferralSourceType === 'طبيب' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-700">اختر الطبيب *</label>
                    <select
                      value={sReferralDoctorId}
                      onChange={(e) => setSReferralDoctorId(e.target.value)}
                      className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                      required
                    >
                      <option value="">-- اختر الطبيب --</option>
                      {referringDoctors.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {sReferralSourceType && sReferralSourceType !== 'طبيب' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-700">
                      {sReferralSourceType === 'جهة خارجية' || sReferralSourceType === 'أخرى'
                        ? 'اسم الجهة / التفاصيل *'
                        : 'تفاصيل إضافية (اختياري)'}
                    </label>
                    <input
                      type="text"
                      value={sReferralEntityDetails}
                      onChange={(e) => setSReferralEntityDetails(e.target.value)}
                      placeholder="اكتب اسم الجهة أو التفاصيل..."
                      required={
                        sReferralSourceType === 'جهة خارجية' || sReferralSourceType === 'أخرى'
                      }
                      className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">ملاحظات</label>
                <textarea
                  rows={2}
                  value={sNotes}
                  onChange={(e) => setSNotes(e.target.value)}
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
              </div>

              {/* Specialist Certificates Section */}
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-2 text-xs">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-teal-700" />
                  <span>الشهادات والدورات (تظهر تنبيهات قبل الانتهاء بـ 30 يوم)</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={certName}
                    onChange={(e) => setCertName(e.target.value)}
                    placeholder="اسم الشهادة..."
                    className="h-8 px-2 bg-white border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    value={certIssuer}
                    onChange={(e) => setCertIssuer(e.target.value)}
                    placeholder="الجهة المانحة..."
                    className="h-8 px-2 bg-white border border-slate-200 rounded"
                  />
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] text-slate-600">تاريخ الإصدار</span>
                    <input
                      type="date"
                      value={certIssueDate}
                      onChange={(e) => setCertIssueDate(e.target.value)}
                      className="h-8 px-2 bg-white border border-slate-200 rounded"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] text-slate-600">تاريخ الانتهاء</span>
                    <input
                      type="date"
                      value={certExpiryDate}
                      onChange={(e) => setCertExpiryDate(e.target.value)}
                      className="h-8 px-2 bg-white border border-slate-200 rounded"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleCertImageUpload(e.target.files?.[0] ?? null)}
                    className="text-[11px] text-slate-600"
                  />
                  <button
                    type="button"
                    onClick={handleAddCertificateDraft}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded border border-teal-600 text-teal-800 bg-white hover:bg-teal-50 font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ إضافة شهادة</span>
                  </button>
                </div>
                {sCertificates.length > 0 && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    {sCertificates.map((c) => (
                      <div
                        key={c.id}
                        className="bg-white border border-slate-200 rounded px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <span>
                          <strong>{c.name}</strong> — {c.issuer}
                          {c.expiryDate ? ` · انتهاء: ${c.expiryDate}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSCertificates((prev) => prev.filter((item) => item.id !== c.id))
                          }
                          className="text-rose-600 hover:text-rose-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSpecFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  حفظ الأخصائي
                </button>
              </div>
            </form>
          )}

          {activeSpecialists.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activeSpecialists.slice(0, visibleLimit).map((spec) => {
                const specAge = spec.birthDate ? calculateChronologicalAge(spec.birthDate) : null;
                const refText = formatReferralDisplay(spec);
                return (
                <article
                  key={spec.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <UserCheck
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {spec.fullName}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 font-mono-tabular">
                    {spec.specialty}
                    {specAge ? ` · السن: ${specAge.formattedShort}` : ''}
                    {spec.nationalId ? ` · الرقم القومي: ${maskNationalId(spec.nationalId)}` : ''}
                    {refText ? ` · محول من: ${refText}` : ''} · {spec.phone} · {spec.status}
                    {(() => {
                      const activeSpecSessions = sessions.filter(
                        (s) =>
                          s.specialistId === spec.id &&
                          !s.archived &&
                          s.status !== 'إلغاء'
                      );
                      return activeSpecSessions.length > 0
                        ? ` · الجلسات المجدولة: ${activeSpecSessions.length}`
                        : '';
                    })()}
                  </p>

                  {(() => {
                    const expCerts = getExpiringCertificatesCount(spec);
                    const perf = computeSpecialistPerf(spec.id, perfMonth);
                    return (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {perf.avgRating !== null && (
                          <span className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-900 rounded px-2 py-0.5 font-medium">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                            <span>
                              رضا أولياء الأمور: {perf.avgRating} / 5 ({perf.ratingsCount})
                            </span>
                          </span>
                        )}
                        {(spec.certificates ?? []).length > 0 && (
                          <span className="bg-slate-100 border border-slate-200 text-slate-700 rounded px-2 py-0.5">
                            الشهادات: {(spec.certificates ?? []).length}
                          </span>
                        )}
                        {expCerts > 0 && (
                          <span className="bg-rose-50 border border-rose-200 text-rose-800 rounded px-2 py-0.5 font-bold">
                            تحذير: {expCerts} شهادة تقترب من الانتهاء
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingSpec(spec)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض والأداء</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditSpecialist(spec)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل / شهادات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLeaveModalSpecId(spec.id);
                        setLeavePanelOpen(true);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <CalendarOff className="w-3 h-3" />
                      <span>طلب إجازة</span>
                    </button>
                    {isRealWhatsappPhone(spec.whatsapp || spec.phone) && (
                      <a
                        href={buildWhatsappChatUrl(
                          spec.whatsapp || spec.phone,
                          `مرحباً أ/ ${spec.fullName}، بخصوص جدول الجلسات.`
                        )}
                        onClick={(e) => {
                          e.preventDefault();
                          openWhatsApp(
                            spec.whatsapp || spec.phone,
                            `مرحباً أ/ ${spec.fullName}، بخصوص جدول الجلسات.`,
                            { onNotify }
                          );
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>واتساب</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await archiveRecord('specialists', spec.id);
                        await loadData();
                        await onRefreshDatabaseSummary();
                        onNotify(`تمت أرشفة الأخصائي ${spec.fullName}.`);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Archive className="w-3 h-3" />
                      <span>أرشفة</span>
                    </button>
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: الموظفين */}
      {currentTab.id === 'employees' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث ذكي في الموظفين..."
                className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
              />
            </div>

            <button
              type="button"
              onClick={openNewEmployee}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ إضافة موظف جديد</span>
            </button>
          </div>

          {empFormOpen && (
            <form
              onSubmit={handleSaveEmployee}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingEmpId ? 'تعديل بيانات الموظف' : 'إضافة موظف جديد'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEmpFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  الاسم الكامل (ثلاثي على الأقل) *
                </label>
                <input
                  type="text"
                  value={eFullName}
                  onChange={(e) => setEFullName(e.target.value)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">تاريخ الميلاد</label>
                  <input
                    type="date"
                    value={eBirthDate}
                    onChange={(e) => setEBirthDate(e.target.value)}
                    className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    السن (محسوب تلقائياً - للقراءة فقط)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      eBirthDate && isFutureDate(eBirthDate)
                        ? 'تاريخ الميلاد لا يمكن أن يكون في المستقبل'
                        : computedEmpAge
                          ? computedEmpAge.formattedDetailed
                          : 'لا توجد بيانات مسجلة بعد'
                    }
                    className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700 tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  الرقم القومي (اختياري - 14 رقم)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={14}
                  value={eNationalId}
                  onChange={(e) => setENationalId(e.target.value)}
                  placeholder="14 رقم (اختياري)"
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الوظيفة</label>
                <select
                  value={eJobTitle}
                  onChange={(e) => setEJobTitle(e.target.value as EmployeeJobTitle)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {JOB_TITLES.map((jb) => (
                    <option key={jb} value={jb}>
                      {jb}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التليفون *</label>
                <input
                  type="tel"
                  value={ePhone}
                  onChange={(e) => setEPhone(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">المرتب</label>
                <input
                  type="number"
                  value={eSalary}
                  onChange={(e) => setESalary(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">طريقة الحساب</label>
                <input
                  type="text"
                  value={ePayMethod}
                  onChange={(e) => setEPayMethod(e.target.value)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">تاريخ التعيين</label>
                <input
                  type="date"
                  value={eHireDate}
                  onChange={(e) => setEHireDate(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md w-52"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">حالة الموظف</label>
                <select
                  value={eStatus}
                  onChange={(e) => setEStatus(e.target.value as EmployeeStatus)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {EMPLOYEE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2 border border-slate-200 rounded-md p-3 bg-slate-50/70">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">محول من (اختياري)</label>
                  <select
                    value={eReferralSourceType}
                    onChange={(e) => {
                      const val = e.target.value as ReferralSourceType | '';
                      setEReferralSourceType(val);
                      if (val !== 'طبيب') setEReferralDoctorId('');
                    }}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  >
                    <option value="">-- غير محدد --</option>
                    {REFERRAL_SOURCE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                {eReferralSourceType === 'طبيب' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-700">اختر الطبيب *</label>
                    <select
                      value={eReferralDoctorId}
                      onChange={(e) => setEReferralDoctorId(e.target.value)}
                      className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                      required
                    >
                      <option value="">-- اختر الطبيب --</option>
                      {referringDoctors.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {eReferralSourceType && eReferralSourceType !== 'طبيب' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-700">
                      {eReferralSourceType === 'جهة خارجية' || eReferralSourceType === 'أخرى'
                        ? 'اسم الجهة / التفاصيل *'
                        : 'تفاصيل إضافية (اختياري)'}
                    </label>
                    <input
                      type="text"
                      value={eReferralEntityDetails}
                      onChange={(e) => setEReferralEntityDetails(e.target.value)}
                      placeholder="اكتب اسم الجهة أو التفاصيل..."
                      required={
                        eReferralSourceType === 'جهة خارجية' || eReferralSourceType === 'أخرى'
                      }
                      className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">ملاحظات</label>
                <textarea
                  rows={2}
                  value={eNotes}
                  onChange={(e) => setENotes(e.target.value)}
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEmpFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  حفظ الموظف
                </button>
              </div>
            </form>
          )}

          {activeEmployees.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activeEmployees.slice(0, visibleLimit).map((emp) => {
                const empAge = emp.birthDate ? calculateChronologicalAge(emp.birthDate) : null;
                const refText = formatReferralDisplay(emp);
                return (
                <article
                  key={emp.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <Briefcase
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {emp.fullName}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 font-mono-tabular">
                    {emp.jobTitle}
                    {empAge ? ` · السن: ${empAge.formattedShort}` : ''}
                    {emp.nationalId ? ` · الرقم القومي: ${maskNationalId(emp.nationalId)}` : ''}
                    {refText ? ` · محول من: ${refText}` : ''} · {emp.phone} · {emp.status}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingEmp(emp)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEmployee(emp)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await archiveRecord('employees', emp.id);
                        await loadData();
                        await onRefreshDatabaseSummary();
                        onNotify(`تمت أرشفة الموظف ${emp.fullName}.`);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Archive className="w-3 h-3" />
                      <span>أرشفة</span>
                    </button>
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: الأرشيف */}
      {currentTab.id === 'archive' && (
        <div className="flex flex-col gap-3">
          {archivedItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {archivedItems.slice(0, visibleLimit).map((entry) => (
                <article
                  key={`${entry.kind}_${entry.item.id}`}
                  className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {entry.item.fullName}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {entry.kind === 'specialist'
                      ? `أخصائي · ${entry.item.specialty}`
                      : `موظف · ${entry.item.jobTitle}`}{' '}
                    · {entry.item.phone}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        entry.kind === 'specialist'
                          ? setViewingSpec(entry.item)
                          : setViewingEmp(entry.item)
                      }
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const table =
                          entry.kind === 'specialist' ? 'specialists' : 'employees';
                        await restoreRecord(table, entry.item.id);
                        await loadData();
                        await onRefreshDatabaseSummary();
                        onNotify(`تمت استعادة ${entry.item.fullName}.`);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-3 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>استعادة</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {currentCount > visibleLimit && (
        <div ref={loadMoreRef} className="py-3 text-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentCount))}
            className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
          >
            عرض المزيد
          </button>
        </div>
      )}

      <CustomFieldsSection
        screenId="staff"
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />

      {viewingSpec && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingSpec(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-2.5 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                {viewingSpec.fullName}
              </h2>
              <button
                type="button"
                onClick={() => setViewingSpec(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>التخصص:</strong> {viewingSpec.specialty} · <strong>الحالة:</strong>{' '}
              {viewingSpec.status}
            </p>
            <p className="tabular-nums">
              <strong>تاريخ الميلاد:</strong> {viewingSpec.birthDate || '-'} ·{' '}
              <strong>السن:</strong>{' '}
              {viewingSpec.birthDate
                ? calculateChronologicalAge(viewingSpec.birthDate)?.formattedDetailed ||
                  'لا توجد بيانات مسجلة بعد'
                : 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p className="font-mono-tabular">
              <strong>الرقم القومي:</strong> {viewingSpec.nationalId || '-'}
            </p>
            <p className="full-name-display">
              <strong>محول من:</strong>{' '}
              {formatReferralDisplay(viewingSpec) || 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p>
              <strong>التليفون:</strong> {viewingSpec.phone}
              {viewingSpec.whatsapp ? ` · واتساب: ${viewingSpec.whatsapp}` : ''}
            </p>
            {viewingSpec.workSchedule && (
              <p>
                <strong>مواعيد العمل:</strong> {viewingSpec.workSchedule}
              </p>
            )}
            <p>
              <strong>طريقة الحساب:</strong> {viewingSpec.payMethod}
              {viewingSpec.payValue ? ` (${viewingSpec.payValue})` : ''}
            </p>
            {viewingSpec.sessionPrice && (
              <p>
                <strong>سعر الجلسة:</strong> {viewingSpec.sessionPrice}
              </p>
            )}
            {viewingSpec.notes && (
              <p>
                <strong>ملاحظات:</strong> {viewingSpec.notes}
              </p>
            )}

            {/* Monthly Performance Evaluation Card (Strictly Real Data) */}
            <div className="border border-slate-200 bg-slate-50 rounded-md p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-slate-900">تقييم الأداء الشهري:</strong>
                <input
                  type="month"
                  value={perfMonth}
                  onChange={(e) => setPerfMonth(e.target.value)}
                  className="h-7 px-2 rounded border border-slate-200 bg-white text-xs"
                />
              </div>
              {(() => {
                const perf = computeSpecialistPerf(viewingSpec.id, perfMonth);
                if (
                  perf.presenceDays === 0 &&
                  perf.completedSessions === 0 &&
                  perf.avgRating === null &&
                  perf.goalAchievementPct === null
                ) {
                  return <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>;
                }
                return (
                  <div className="grid grid-cols-2 gap-2 tabular-nums">
                    <div className="bg-white border border-slate-200 rounded p-2">
                      <span className="text-slate-500 block">نسبة/أيام الحضور بالشهر</span>
                      <strong className="text-slate-900">
                        {perf.presenceDays > 0 ? `${perf.presenceDays} يوم` : 'لا توجد بيانات مسجلة بعد'}
                      </strong>
                    </div>
                    <div className="bg-white border border-slate-200 rounded p-2">
                      <span className="text-slate-500 block">الجلسات المنجزة بالشهر</span>
                      <strong className="text-slate-900">{perf.completedSessions} جلسة</strong>
                    </div>
                    <div className="bg-white border border-slate-200 rounded p-2">
                      <span className="text-slate-500 block">متوسط رضا أولياء الأمور</span>
                      <strong className="text-slate-900">
                        {perf.avgRating !== null
                          ? `${perf.avgRating} / 5 (${perf.ratingsCount})`
                          : 'لا توجد بيانات مسجلة بعد'}
                      </strong>
                    </div>
                    <div className="bg-white border border-slate-200 rounded p-2">
                      <span className="text-slate-500 block">نسبة تحقيق الأهداف بالخطط</span>
                      <strong className="text-slate-900">
                        {perf.goalAchievementPct !== null
                          ? `${perf.goalAchievementPct}% (${perf.goalsTotal} هدف)`
                          : 'لا توجد بيانات مسجلة بعد'}
                      </strong>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Specialist Certificates Display */}
            <div className="border-t border-slate-100 pt-2 flex flex-col gap-1.5">
              <strong className="text-slate-900">الشهادات والاعتمادات:</strong>
              {(viewingSpec.certificates ?? []).length === 0 ? (
                <span className="text-slate-500">لا توجد بيانات مسجلة بعد</span>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {(viewingSpec.certificates ?? []).map((cert) => {
                    const expMs = cert.expiryDate
                      ? new Date(`${cert.expiryDate}T12:00:00`).getTime()
                      : null;
                    const diffDays = expMs
                      ? Math.ceil(
                          (expMs - new Date(`${todayKey}T12:00:00`).getTime()) / 86400000
                        )
                      : null;
                    return (
                      <div
                        key={cert.id}
                        className="border border-slate-200 rounded p-2 flex items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-bold text-slate-900">{cert.name}</p>
                          <p className="text-slate-600 tabular-nums">
                            {cert.issuer}
                            {cert.issueDate ? ` · صدور: ${cert.issueDate}` : ''}
                            {cert.expiryDate ? ` · انتهاء: ${cert.expiryDate}` : ''}
                          </p>
                          {diffDays !== null && diffDays <= 30 && (
                            <span className="inline-block mt-0.5 text-[11px] font-bold text-rose-700">
                              {diffDays < 0
                                ? 'منتهية الصلاحية!'
                                : `ستنتهي خلال ${diffDays} يوم!`}
                            </span>
                          )}
                        </div>
                        {cert.imageDataUrl && (
                          <img
                            src={cert.imageDataUrl}
                            alt={cert.name}
                            className="w-12 h-12 rounded object-cover border border-slate-200"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-2 mt-1 flex flex-col gap-1.5">
              <strong className="text-slate-900">جدول الأخصائي (متزامن تلقائياً):</strong>
              {(() => {
                const specSessions = sessions
                  .filter(
                    (s) =>
                      s.specialistId === viewingSpec.id &&
                      !s.archived &&
                      s.status !== 'إلغاء'
                  )
                  .sort((a, b) =>
                    `${a.sessionDate} ${a.sessionTime}`.localeCompare(
                      `${b.sessionDate} ${b.sessionTime}`
                    )
                  );
                if (specSessions.length === 0) {
                  return (
                    <span className="text-slate-500">لا توجد بيانات مسجلة بعد</span>
                  );
                }
                return (
                  <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                    {specSessions.map((s) => (
                      <div
                        key={s.id}
                        className="border border-slate-200 rounded p-2 flex flex-col gap-0.5 tabular-nums"
                      >
                        <span className="font-bold text-slate-900 full-name-display">
                          {s.childName} ({s.childCode})
                        </span>
                        <span className="text-slate-600">
                          {s.dayLabel} {s.sessionDate} · {formatTimeArabic(s.sessionTime)} ·{' '}
                          {s.specialty} · {s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {viewingEmp && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingEmp(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                {viewingEmp.fullName}
              </h2>
              <button
                type="button"
                onClick={() => setViewingEmp(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>الوظيفة:</strong> {viewingEmp.jobTitle} · <strong>الحالة:</strong>{' '}
              {viewingEmp.status}
            </p>
            <p className="tabular-nums">
              <strong>تاريخ الميلاد:</strong> {viewingEmp.birthDate || '-'} ·{' '}
              <strong>السن:</strong>{' '}
              {viewingEmp.birthDate
                ? calculateChronologicalAge(viewingEmp.birthDate)?.formattedDetailed ||
                  'لا توجد بيانات مسجلة بعد'
                : 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p className="font-mono-tabular">
              <strong>الرقم القومي:</strong> {viewingEmp.nationalId || '-'}
            </p>
            <p className="full-name-display">
              <strong>محول من:</strong>{' '}
              {formatReferralDisplay(viewingEmp) || 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p>
              <strong>التليفون:</strong> {viewingEmp.phone}
            </p>
            {viewingEmp.salary && (
              <p>
                <strong>المرتب:</strong> {viewingEmp.salary} ({viewingEmp.payMethod})
              </p>
            )}
            {viewingEmp.hireDate && (
              <p>
                <strong>تاريخ التعيين:</strong> {viewingEmp.hireDate}
              </p>
            )}
            {viewingEmp.notes && (
              <p>
                <strong>ملاحظات:</strong> {viewingEmp.notes}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
