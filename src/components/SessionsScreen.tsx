import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { getLocalDateKey, smartSearch } from '../core/arabicUtils';
import { getTableRecords, putTableRecord } from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { buildWhatsappChatUrl, isRealWhatsappPhone, openWhatsApp } from '../core/notificationsEngine';
import {
  formatTimeArabic,
  generateWorkingTimeSlots,
  getArabicDayLabel,
  getAvailableSlotsForSpecialistAndChild,
  getCurrentWeekDateRange,
  isPastDate,
  validateSessionBooking,
} from '../core/sessionEngine';
import { getChildPrepaidPackageStatus } from '../core/financeEngine';
import type {
  ActivityBankRecord,
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CenterRoomRecord,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  PaymentRecord,
  PlanSpecialty,
  ProgramCustomField,
  ScreenDefinition,
  SessionDurationOption,
  SessionPerformanceLevel,
  SessionRecord,
  SessionStatus,
  SpecialistRecord,
  SystemSettings,
  TreatmentPlanRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface SessionsScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  settings: SystemSettings;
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

const SPECIALTIES: PlanSpecialty[] = [
  'تخاطب',
  'تنمية مهارات',
  'تكامل حسي',
  'علاج وظيفي',
  'تأهيل حركي',
  'صعوبات تعلم',
  'إرشاد نفسي',
];

const SESSION_STATUSES: SessionStatus[] = ['محجوزة', 'تمت', 'غياب', 'تأجيل', 'إلغاء'];

const PERFORMANCE_LEVELS: SessionPerformanceLevel[] = [
  'ممتاز',
  'جيد جداً',
  'جيد',
  'ضعيف',
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const SessionsScreen: React.FC<SessionsScreenProps> = ({
  screen,
  activeTabId,
  settings,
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
  const todayKey = getLocalDateKey();

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [plans, setPlans] = useState<TreatmentPlanRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [activityBank, setActivityBank] = useState<ActivityBankRecord[]>([]);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSpecialty, setFilterSpecialty] = useState<string>('all');
  const [filterSpecialistId, setFilterSpecialistId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Booking / Edit Form State
  const [formOpen, setFormOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [fChildId, setFChildId] = useState('');
  const [fChildSpecialties, setFChildSpecialties] = useState('');
  const [fChildPlanId, setFChildPlanId] = useState('');
  const [fChildPlanName, setFChildPlanName] = useState('');
  const [fChildPackage, setFChildPackage] = useState('');
  const [fChildRemaining, setFChildRemaining] = useState('');
  const [fSpecialty, setFSpecialty] = useState<PlanSpecialty>('تخاطب');
  const [fSpecialistId, setFSpecialistId] = useState('');
  const [fDate, setFDate] = useState(todayKey);
  const [fDuration, setFDuration] = useState<SessionDurationOption>(
    settings.defaultSessionDuration || 45
  );
  const [fTime, setFTime] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fCustomFields, setFCustomFields] = useState<ProgramCustomField[]>([]);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [suggestedSlots, setSuggestedSlots] = useState<string[]>([]);

  // Inline Custom Field Builder inside Session Form or Execution Modal
  const [addingFieldTarget, setAddingFieldTarget] = useState<'form' | 'exec' | null>(null);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');

  // Workflow Modals
  const [viewingSession, setViewingSession] = useState<SessionRecord | null>(null);
  const [executingSession, setExecutingSession] = useState<SessionRecord | null>(null);
  const [execSummary, setExecSummary] = useState('');
  const [execSelectedActivityIds, setExecSelectedActivityIds] = useState<string[]>([]);
  const [execDropdownActId, setExecDropdownActId] = useState('');
  const [execPerformance, setExecPerformance] = useState<SessionPerformanceLevel | ''>('');
  const [execSpecNotes, setExecSpecNotes] = useState('');
  const [execParentNotes, setExecParentNotes] = useState('');
  const [execResponseRating, setExecResponseRating] = useState<number>(5);
  const [execSpecSessionNote, setExecSpecSessionNote] = useState('');
  const [execCustomFields, setExecCustomFields] = useState<ProgramCustomField[]>([]);

  const [rooms, setRooms] = useState<CenterRoomRecord[]>([]);
  const [fRoomId, setFRoomId] = useState('');

  // Bulk Postpone Modal ("تأجيل جماعي")
  const [bulkPostponeOpen, setBulkPostponeOpen] = useState(false);
  const [bulkSpecId, setBulkSpecId] = useState('');
  const [bulkFromDate, setBulkFromDate] = useState(todayKey);
  const [bulkToDate, setBulkToDate] = useState(todayKey);
  const [bulkReason, setBulkReason] = useState('');

  const [absenceSession, setAbsenceSession] = useState<SessionRecord | null>(null);
  const [absenceReasonText, setAbsenceReasonText] = useState('');

  const [postponingSession, setPostponingSession] = useState<SessionRecord | null>(null);
  const [postponeDate, setPostponeDate] = useState(todayKey);
  const [postponeTime, setPostponeTime] = useState('');
  const [postponeReason, setPostponeReason] = useState('');
  const [postponeError, setPostponeError] = useState<string | null>(null);
  const [postponeSuggestions, setPostponeSuggestions] = useState<string[]>([]);

  const [cancellingSession, setCancellingSession] = useState<SessionRecord | null>(null);
  const [cancelReasonText, setCancelReasonText] = useState('');

  useForceCloseModals(() => {
    setExecutingSession(null);
    setAbsenceSession(null);
    setPostponingSession(null);
    setCancellingSession(null);
    setViewingSession(null);
    setBulkPostponeOpen(false);
  });

  const loadData = useCallback(async () => {
    const [sessRows, kids, specs, planRows, payRows, bankRows, entRows] = await Promise.all([
      getTableRecords<SessionRecord>('sessions'),
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<TreatmentPlanRecord>('plans'),
      getTableRecords<PaymentRecord>('payments'),
      getTableRecords<ActivityBankRecord>('activity_bank'),
      getTableRecords<BaseEntityRecord>('entities'),
    ]);
    setSessions(sessRows);
    setChildrenList(kids.filter((k) => !k.archived));
    setSpecialists(specs.filter((s) => !s.archived));
    setPlans(planRows.filter((p) => !p.archived));
    setPayments(payRows);
    setActivityBank(bankRows.filter((a) => !a.archived));
    setRooms(
      entRows.filter((e): e is CenterRoomRecord => e.recordType === 'center_room' && !e.archived)
    );
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [currentTab.id, searchQuery, filterSpecialty, filterSpecialistId, filterStatus]);

  // Specialists matching currently selected specialty in booking form
  const formSpecialistsForSpecialty = useMemo(
    () => specialists.filter((s) => s.specialty === fSpecialty),
    [specialists, fSpecialty]
  );

  // Working slots for selected duration
  const workingSlotsForDuration = useMemo(
    () => generateWorkingTimeSlots(settings, fDuration),
    [settings, fDuration]
  );

  // Live available slots in form (for display indication)
  const formAvailableSlots = useMemo(
    () =>
      getAvailableSlotsForSpecialistAndChild({
        childId: fChildId,
        specialistId: fSpecialistId,
        sessionDate: fDate,
        durationMinutes: fDuration,
        excludeSessionId: editingSessionId ?? undefined,
        settings,
        existingSessions: sessions,
      }),
    [fChildId, fSpecialistId, fDate, fDuration, editingSessionId, settings, sessions]
  );

  const postponeWorkingSlots = useMemo(() => {
    const dur =
      postponingSession?.durationMinutes ?? settings.defaultSessionDuration ?? 45;
    return generateWorkingTimeSlots(settings, dur);
  }, [postponingSession, settings]);

  // Child autofill helper: specialties, specialist, plan, package, remaining balance
  const applyChildAutofill = useCallback(
    (childId: string) => {
      setFChildId(childId);
      setBookingError(null);
      setSuggestedSlots([]);
      const child = childrenList.find((c) => c.id === childId);
      if (!child) {
        setFChildSpecialties('');
        setFChildPlanId('');
        setFChildPlanName('');
        setFChildPackage('');
        setFChildRemaining('');
        return;
      }

      const childActivePlans = plans.filter((p) => p.childId === child.id && !p.archived);
      const distinctSpecialties = Array.from(
        new Set(childActivePlans.map((p) => p.specialty).filter(Boolean))
      );
      setFChildSpecialties(
        distinctSpecialties.length > 0 ? distinctSpecialties.join(' · ') : '-'
      );

      const primaryPlan = childActivePlans[0];
      setFChildPlanId(primaryPlan?.id ?? '');
      setFChildPlanName(primaryPlan?.name ?? '-');
      // Compute real remaining balance or prepaid sessions from PaymentRecords if recorded, else '-'
      const prepaidInfo = getChildPrepaidPackageStatus(child.id, payments);
      const childPays = payments.filter((pay) => pay.childId === child.id);
      if (prepaidInfo.hasPrepaidPackage) {
        setFChildPackage(
          childPays.find((p) => p.packageName)?.packageName ||
            (child.subscriptionType ? child.subscriptionType : 'مقدم عدد جلسات')
        );
        setFChildRemaining(prepaidInfo.alertMessage);
      } else {
        setFChildPackage(child.subscriptionType ? child.subscriptionType : '-');
        if (childPays.length > 0) {
          const totalInst = childPays
            .filter((p) => p.paymentMethod === 'تقسيط' && (p.installmentTotalAmount ?? 0) > 0)
            .reduce((acc, p) => acc + (Number(p.installmentTotalAmount) || 0), 0);
          const paidInst = childPays
            .filter((p) => p.paymentMethod === 'تقسيط')
            .reduce((acc, p) => acc + (Number(p.paidAmount) || 0), 0);
          const rem = totalInst > 0 ? Math.max(0, totalInst - paidInst) : 0;
          setFChildRemaining(totalInst > 0 ? `${rem} ${settings.currency}` : 'مسدد');
        } else {
          setFChildRemaining('-');
        }
      }

      // Autofill specialty + specialist from child's primary plan or previous session
      const targetSpec =
        primaryPlan?.specialty && SPECIALTIES.includes(primaryPlan.specialty)
          ? primaryPlan.specialty
          : fSpecialty;
      setFSpecialty(targetSpec);

      const specsForTarget = specialists.filter((s) => s.specialty === targetSpec);
      const matchedSpecId =
        primaryPlan?.specialistId &&
        specsForTarget.some((s) => s.id === primaryPlan.specialistId)
          ? primaryPlan.specialistId
          : specsForTarget[0]?.id ?? '';
      setFSpecialistId(matchedSpecId);
    },
    [childrenList, plans, payments, specialists, settings.currency, fSpecialty]
  );

  const openNewBookingForm = () => {
    setEditingSessionId(null);
    setBookingError(null);
    setSuggestedSlots([]);
    setFDate(todayKey);
    const defaultDur = settings.defaultSessionDuration || 45;
    setFDuration(defaultDur);
    const slots = generateWorkingTimeSlots(settings, defaultDur);
    setFTime(slots[0] ?? '');
    setFNotes('');
    setFCustomFields([]);
    setAddingFieldTarget(null);

    const firstChild = childrenList[0];
    if (firstChild) {
      applyChildAutofill(firstChild.id);
    } else {
      setFChildId('');
      setFChildSpecialties('-');
      setFChildPlanId('');
      setFChildPlanName('-');
      setFChildPackage('-');
      setFChildRemaining('-');
      const firstSpecs = specialists.filter((s) => s.specialty === 'تخاطب');
      setFSpecialty('تخاطب');
      setFSpecialistId(firstSpecs[0]?.id ?? '');
    }
    setFormOpen(true);
  };

  const openEditSessionForm = (sess: SessionRecord) => {
    setEditingSessionId(sess.id);
    setBookingError(null);
    setSuggestedSlots([]);
    setFChildId(sess.childId);
    setFChildSpecialties(sess.childSpecialtiesSnapshot || '-');
    setFChildPlanId(sess.childPlanId || '');
    setFChildPlanName(sess.childPlanName || '-');
    setFChildPackage(sess.childPackageSnapshot || '-');
    setFChildRemaining(sess.childRemainingBalance || '-');
    setFSpecialty(sess.specialty);
    setFSpecialistId(sess.specialistId);
    setFDate(sess.sessionDate);
    setFDuration(sess.durationMinutes || settings.defaultSessionDuration || 45);
    setFTime(sess.sessionTime);
    setFNotes(sess.notes || '');
    setFCustomFields(
      sess.customFields ? JSON.parse(JSON.stringify(sess.customFields)) : []
    );
    setAddingFieldTarget(null);
    setFormOpen(true);
  };

  const handleSaveBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError(null);
    setSuggestedSlots([]);

    const child = childrenList.find((c) => c.id === fChildId);
    if (!child) {
      onNotify('يرجى اختيار الطفل أولاً.');
      return;
    }

    const specialist = specialists.find((s) => s.id === fSpecialistId);
    if (!specialist) {
      onNotify('يرجى اختيار الأخصائي التابع للتخصص المختار.');
      return;
    }

    if (!fTime) {
      onNotify('يرجى اختيار وقت الجلسة.');
      return;
    }

    // Strict Overlap + Settings Validation
    const validation = validateSessionBooking({
      childId: child.id,
      childName: child.fullName,
      specialistId: specialist.id,
      specialistName: specialist.fullName,
      sessionDate: fDate,
      sessionTime: fTime,
      durationMinutes: fDuration,
      excludeSessionId: editingSessionId ?? undefined,
      settings,
      existingSessions: sessions,
    });

    if (!validation.valid) {
      setBookingError(validation.message);
      setSuggestedSlots(validation.suggestedTimes);
      onNotify(validation.message);
      return;
    }

    const now = new Date().toISOString();
    const existing = editingSessionId
      ? sessions.find((s) => s.id === editingSessionId)
      : undefined;
    const chosenRoom = rooms.find((r) => r.id === fRoomId);

    const sessionRecord: SessionRecord = {
      id: existing?.id ?? uid('sess'),
      childId: child.id,
      childCode: child.code,
      childName: child.fullName,
      childSpecialtiesSnapshot: fChildSpecialties || '-',
      childPlanId: fChildPlanId,
      childPlanName: fChildPlanName || '-',
      childPackageSnapshot: fChildPackage || '-',
      childRemainingBalance: fChildRemaining || '-',
      specialty: fSpecialty,
      specialistId: specialist.id,
      specialistName: specialist.fullName,
      sessionDate: fDate,
      dayLabel: getArabicDayLabel(fDate),
      sessionTime: fTime,
      durationMinutes: fDuration,
      status: existing?.status ?? 'محجوزة',
      notes: fNotes.trim(),
      sessionSummary: existing?.sessionSummary,
      completedActivityIds: existing?.completedActivityIds,
      completedActivityNames: existing?.completedActivityNames,
      performanceLevel: existing?.performanceLevel,
      specialistNotes: existing?.specialistNotes,
      parentNotes: existing?.parentNotes,
      parentResponseRating: existing?.parentResponseRating,
      specialistSessionNote: existing?.specialistSessionNote,
      roomId: chosenRoom?.id ?? existing?.roomId,
      roomName: chosenRoom ? `غرفة ${chosenRoom.roomNumber} - ${chosenRoom.name}` : existing?.roomName,
      absenceReason: existing?.absenceReason,
      rescheduleHistory: existing?.rescheduleHistory,
      cancelReason: existing?.cancelReason,
      archived: existing?.archived ?? false,
      customFields: fCustomFields,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('sessions', sessionRecord);
    setFormOpen(false);
    setEditingSessionId(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(
      editingSessionId
        ? 'تم تحديث موعد الجلسة ومزامنته مع جدول الأخصائي وملف الطفل.'
        : 'تم حجز الجلسة بنجاح ومزامنتها مع جدول الأخصائي وملف الطفل.'
    );
  };

  // Goal activities dropdown helper for a specific child's session
  const getActivitiesForChildSession = useCallback(
    (sess: SessionRecord): { id: string; label: string }[] => {
      const childPlans = plans.filter((p) => p.childId === sess.childId && !p.archived);
      const result: { id: string; label: string }[] = [];
      const seen = new Set<string>();

      for (const pl of childPlans) {
        for (const goal of pl.goals ?? []) {
          for (const act of goal.activities ?? []) {
            if (!act.name.trim() || seen.has(act.id)) continue;
            seen.add(act.id);
            result.push({
              id: act.id,
              label: `${act.name} (هدف: ${goal.title})`,
            });
          }
        }
      }

      const child = childrenList.find((c) => c.id === sess.childId);
      for (const prog of child?.independentPrograms ?? []) {
        for (const stg of prog.stages ?? []) {
          for (const g of stg.goals ?? []) {
            for (const act of g.activities ?? []) {
              if (!act.name.trim() || seen.has(act.id)) continue;
              seen.add(act.id);
              result.push({
                id: act.id,
                label: `${act.name} (هدف: ${g.title})`,
              });
            }
          }
        }
      }

      if (result.length === 0) {
        for (const ab of activityBank) {
          result.push({
            id: ab.id,
            label: `${ab.name} (${ab.category})`,
          });
        }
      }

      return result;
    },
    [plans, childrenList, activityBank]
  );

  // Workflow triggers
  const openAttendanceExecutionModal = (sess: SessionRecord) => {
    setExecutingSession(sess);
    setExecSummary(sess.sessionSummary ?? '');
    setExecSelectedActivityIds(sess.completedActivityIds ?? []);
    setExecDropdownActId('');
    setExecPerformance(sess.performanceLevel ?? '');
    setExecSpecNotes(sess.specialistNotes ?? '');
    setExecParentNotes(sess.parentNotes ?? '');
    setExecResponseRating(sess.parentResponseRating ?? 5);
    setExecSpecSessionNote(sess.specialistSessionNote ?? '');
    setExecCustomFields(
      sess.customFields ? JSON.parse(JSON.stringify(sess.customFields)) : []
    );
    setAddingFieldTarget(null);
  };

  const handleConfirmExecution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!executingSession) return;
    const availActs = getActivitiesForChildSession(executingSession);
    const chosenNames = execSelectedActivityIds
      .map((id) => availActs.find((a) => a.id === id)?.label)
      .filter((n): n is string => Boolean(n));

    const updated: SessionRecord = {
      ...executingSession,
      status: 'تمت',
      sessionSummary: execSummary.trim(),
      completedActivityIds: execSelectedActivityIds,
      completedActivityNames: chosenNames,
      performanceLevel: execPerformance,
      specialistNotes: execSpecNotes.trim(),
      parentNotes: execParentNotes.trim(),
      parentResponseRating: execResponseRating,
      specialistSessionNote: execSpecSessionNote.trim(),
      customFields: execCustomFields,
      updatedAt: new Date().toISOString(),
    };

    await putTableRecord('sessions', updated);

    // Phase 5 Auto-deduct 1 session from child's prepaid package ('مقدم عدد جلسات') if not already deducted
    const allPayments = await getTableRecords<PaymentRecord>('payments');
    const alreadyDeducted = allPayments.some(
      (p) =>
        p.childId === executingSession.childId &&
        Array.isArray(p.consumedSessionIds) &&
        p.consumedSessionIds.includes(executingSession.id)
    );

    let updatedPayments = allPayments;
    if (!alreadyDeducted) {
      const candidate = [...allPayments]
        .filter(
          (p) =>
            p.childId === executingSession.childId &&
            p.paymentMethod === 'مقدم عدد جلسات' &&
            (p.prepaidSessionsCount ?? 0) > (p.consumedSessionIds?.length ?? 0)
        )
        .sort((a, b) => (a.paymentDate || a.createdAt).localeCompare(b.paymentDate || b.createdAt))[0];

      if (candidate) {
        const nextConsumed = [...(candidate.consumedSessionIds ?? []), executingSession.id];
        const nextRecord: PaymentRecord = {
          ...candidate,
          consumedSessionIds: nextConsumed,
          updatedAt: new Date().toISOString(),
        };
        await putTableRecord('payments', nextRecord);
        updatedPayments = allPayments.map((p) => (p.id === candidate.id ? nextRecord : p));
      }
    }

    const pkgStatus = getChildPrepaidPackageStatus(executingSession.childId, updatedPayments);

    setExecutingSession(null);
    await loadData();
    await onRefreshDatabaseSummary();

    if (pkgStatus.hasPrepaidPackage) {
      onNotify(`تم تسجيل حضور الجلسة · ${pkgStatus.alertMessage}`);
    } else {
      onNotify('تم تسجيل حضور الجلسة وتحديث سجل الطفل وجدول الأخصائي.');
    }
  };

  const openAbsenceModal = (sess: SessionRecord) => {
    setAbsenceSession(sess);
    setAbsenceReasonText(sess.absenceReason ?? '');
  };

  const handleConfirmAbsence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!absenceSession) return;
    await putTableRecord('sessions', {
      ...absenceSession,
      status: 'غياب',
      absenceReason: absenceReasonText.trim(),
      updatedAt: new Date().toISOString(),
    });
    setAbsenceSession(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم تسجيل غياب الجلسة.');
  };

  const openPostponeModal = (sess: SessionRecord) => {
    setPostponingSession(sess);
    setPostponeDate(sess.sessionDate >= todayKey ? sess.sessionDate : todayKey);
    setPostponeTime(sess.sessionTime);
    setPostponeReason('');
    setPostponeError(null);
    setPostponeSuggestions([]);
  };

  const handleConfirmPostpone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postponingSession) return;
    setPostponeError(null);
    setPostponeSuggestions([]);

    const dur =
      postponingSession.durationMinutes || settings.defaultSessionDuration || 45;
    const validation = validateSessionBooking({
      childId: postponingSession.childId,
      childName: postponingSession.childName,
      specialistId: postponingSession.specialistId,
      specialistName: postponingSession.specialistName,
      sessionDate: postponeDate,
      sessionTime: postponeTime,
      durationMinutes: dur,
      excludeSessionId: postponingSession.id,
      settings,
      existingSessions: sessions,
    });

    if (!validation.valid) {
      setPostponeError(validation.message);
      setPostponeSuggestions(validation.suggestedTimes);
      onNotify(validation.message);
      return;
    }

    const now = new Date().toISOString();
    const history = Array.isArray(postponingSession.rescheduleHistory)
      ? postponingSession.rescheduleHistory
      : [];

    const updated: SessionRecord = {
      ...postponingSession,
      status: 'تأجيل',
      rescheduleHistory: [
        ...history,
        {
          previousDate: postponingSession.sessionDate,
          previousTime: postponingSession.sessionTime,
          changedAt: now,
          reason: postponeReason.trim() || undefined,
        },
      ],
      sessionDate: postponeDate,
      dayLabel: getArabicDayLabel(postponeDate),
      sessionTime: postponeTime,
      updatedAt: now,
    };

    await putTableRecord('sessions', updated);
    setPostponingSession(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم تأجيل الجلسة للموعد الجديد مع حفظ الموعد السابق في السجل.');
  };

  const bulkTargetSessions = useMemo(() => {
    if (!bulkSpecId || !bulkFromDate) return [];
    return sessions.filter(
      (s) =>
        !s.archived &&
        s.specialistId === bulkSpecId &&
        s.sessionDate === bulkFromDate &&
        (s.status === 'محجوزة' || s.status === 'تأجيل')
    );
  }, [bulkFromDate, bulkSpecId, sessions]);

  const handleConfirmBulkPostpone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkTargetSessions.length === 0) {
      onNotify('لا توجد جلسات مجدولة لهذا الأخصائي في التاريخ المحدد.');
      return;
    }
    if (!bulkToDate || bulkToDate === bulkFromDate) {
      onNotify('يرجى اختيار تاريخ جديد مختلف عن التاريخ الأصلي.');
      return;
    }
    if (isPastDate(bulkToDate)) {
      onNotify('لا يمكن التأجيل إلى تاريخ ماضي.');
      return;
    }

    let movedCount = 0;
    const conflictMsgs: string[] = [];
    let workingSnapshot = [...sessions];
    const now = new Date().toISOString();

    for (const s of bulkTargetSessions) {
      const check = validateSessionBooking({
        childId: s.childId,
        childName: s.childName,
        specialistId: s.specialistId,
        specialistName: s.specialistName,
        sessionDate: bulkToDate,
        sessionTime: s.sessionTime,
        durationMinutes: s.durationMinutes || settings.defaultSessionDuration || 45,
        excludeSessionId: s.id,
        settings,
        existingSessions: workingSnapshot,
      });

      if (!check.valid) {
        conflictMsgs.push(check.message);
        continue;
      }

      const hist = Array.isArray(s.rescheduleHistory) ? s.rescheduleHistory : [];
      const updated: SessionRecord = {
        ...s,
        status: 'تأجيل',
        sessionDate: bulkToDate,
        dayLabel: getArabicDayLabel(bulkToDate),
        rescheduleHistory: [
          ...hist,
          {
            previousDate: s.sessionDate,
            previousTime: s.sessionTime,
            changedAt: now,
            reason: bulkReason.trim() || 'تأجيل جماعي',
          },
        ],
        updatedAt: now,
      };
      await putTableRecord('sessions', updated);
      workingSnapshot = workingSnapshot.map((it) => (it.id === s.id ? updated : it));
      movedCount += 1;
    }

    setBulkPostponeOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();

    if (conflictMsgs.length > 0) {
      onNotify(`تم تأجيل ${movedCount} جلسة · تعارض في ${conflictMsgs.length}: ${conflictMsgs[0]}`);
    } else {
      onNotify(`تم تأجيل جميع الجلسات (${movedCount} جلسة) إلى تاريخ ${bulkToDate} بنجاح.`);
    }
  };

  const openCancelModal = (sess: SessionRecord) => {
    setCancellingSession(sess);
    setCancelReasonText(sess.cancelReason ?? '');
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingSession) return;
    await putTableRecord('sessions', {
      ...cancellingSession,
      status: 'إلغاء',
      cancelReason: cancelReasonText.trim(),
      archived: true,
      updatedAt: new Date().toISOString(),
    });
    setCancellingSession(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم إلغاء الجلسة ونقلها إلى الأرشيف.');
  };

  const handleRestoreSession = async (sess: SessionRecord) => {
    const dur = sess.durationMinutes || settings.defaultSessionDuration || 45;
    const validation = validateSessionBooking({
      childId: sess.childId,
      childName: sess.childName,
      specialistId: sess.specialistId,
      specialistName: sess.specialistName,
      sessionDate: sess.sessionDate,
      sessionTime: sess.sessionTime,
      durationMinutes: dur,
      excludeSessionId: sess.id,
      settings,
      existingSessions: sessions,
    });

    if (!validation.valid) {
      onNotify(`لا يمكن استعادة الموعد مباشرة: ${validation.message}`);
      openPostponeModal({ ...sess, archived: false, status: 'محجوزة' });
      return;
    }

    await putTableRecord('sessions', {
      ...sess,
      status: 'محجوزة',
      archived: false,
      updatedAt: new Date().toISOString(),
    });
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تمت استعادة الجلسة إلى الحالة "محجوزة" بنجاح.');
  };

  const handleStatusDropdownChange = async (
    sess: SessionRecord,
    nextStatus: SessionStatus
  ) => {
    if (nextStatus === sess.status) return;
    if (nextStatus === 'تمت') {
      openAttendanceExecutionModal(sess);
      return;
    }
    if (nextStatus === 'غياب') {
      openAbsenceModal(sess);
      return;
    }
    if (nextStatus === 'تأجيل') {
      openPostponeModal(sess);
      return;
    }
    if (nextStatus === 'إلغاء') {
      openCancelModal(sess);
      return;
    }
    // Back to 'محجوزة'
    await putTableRecord('sessions', {
      ...sess,
      status: 'محجوزة',
      updatedAt: new Date().toISOString(),
    });
    await loadData();
    onNotify('تم تحديث حالة الجلسة إلى محجوزة.');
  };

  const handleAddInlineCustomField = () => {
    const trimmed = newFieldLabel.trim();
    if (!trimmed) {
      onNotify('يرجى كتابة اسم الحقل.');
      return;
    }
    const opts =
      newFieldType === 'select'
        ? newFieldOptions
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    if (newFieldType === 'select' && (!opts || opts.length === 0)) {
      onNotify('يرجى إدخال خيارات القائمة المنسدلة.');
      return;
    }
    const newCf: ProgramCustomField = {
      id: uid('scf'),
      label: trimmed,
      type: newFieldType,
      options: opts,
      value: '',
      scope: 'single_program',
    };
    if (addingFieldTarget === 'form') {
      setFCustomFields((prev) => [...prev, newCf]);
    } else if (addingFieldTarget === 'exec') {
      setExecCustomFields((prev) => [...prev, newCf]);
    }
    setNewFieldLabel('');
    setNewFieldOptions('');
    setAddingFieldTarget(null);
    onNotify('تمت إضافة الحقل المخصص للجلسة.');
  };

  // Filtered lists per tab
  const applyCommonFilters = useCallback(
    (list: SessionRecord[]) => {
      let base = list;
      if (filterSpecialty !== 'all') {
        base = base.filter((s) => s.specialty === filterSpecialty);
      }
      if (filterSpecialistId !== 'all') {
        base = base.filter((s) => s.specialistId === filterSpecialistId);
      }
      if (filterStatus !== 'all') {
        base = base.filter((s) => s.status === filterStatus);
      }
      if (searchQuery.trim()) {
        base = smartSearch(base, searchQuery, (s) => [
          s.childName,
          s.childCode,
          s.specialistName,
          s.specialty,
        ]).map((m) => m.item);
      }
      return [...base].sort((a, b) =>
        `${a.sessionDate} ${a.sessionTime}`.localeCompare(
          `${b.sessionDate} ${b.sessionTime}`
        )
      );
    },
    [filterSpecialty, filterSpecialistId, filterStatus, searchQuery]
  );

  const activeNonArchived = useMemo(
    () => sessions.filter((s) => !s.archived && s.status !== 'إلغاء'),
    [sessions]
  );

  const todaySessions = useMemo(
    () => applyCommonFilters(activeNonArchived.filter((s) => s.sessionDate === todayKey)),
    [activeNonArchived, applyCommonFilters, todayKey]
  );

  const allActiveSessions = useMemo(
    () => applyCommonFilters(activeNonArchived),
    [activeNonArchived, applyCommonFilters]
  );

  const archivedSessions = useMemo(
    () =>
      applyCommonFilters(
        sessions.filter((s) => Boolean(s.archived) || s.status === 'إلغاء')
      ),
    [sessions, applyCommonFilters]
  );

  const weekDaysRange = useMemo(() => getCurrentWeekDateRange(), []);

  const currentListCount =
    currentTab.id === 'today'
      ? todaySessions.length
      : currentTab.id === 'all'
        ? allActiveSessions.length
        : archivedSessions.length;

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || currentTab.id === 'week' || currentListCount <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentListCount));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentTab.id, currentListCount, visibleLimit]);

  const renderSessionCard = (sess: SessionRecord, isArchiveView = false) => (
    <article
      key={sess.id}
      className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
    >
      {/* Line 1: Child Full Name + Code */}
      <div className="flex items-start gap-2">
        <Calendar
          className="w-4 h-4 mt-0.5 shrink-0"
          style={{ color: 'var(--color-primary)' }}
        />
        <span className="text-xs font-mono-tabular font-semibold text-slate-600 mt-0.5 shrink-0">
          {sess.childCode}
        </span>
        <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
          {sess.childName}
        </h3>
      </div>

      {/* Line 2: Specialty + Specialist + Day, Date & Time */}
      <p className="text-xs text-slate-600 full-name-display tabular-nums">
        {sess.specialty} · الأخصائي: {sess.specialistName} · {sess.dayLabel} {sess.sessionDate}{' '}
        · {formatTimeArabic(sess.sessionTime)} ({sess.durationMinutes} د)
      </p>

      {/* Line 3: Status + Action Buttons */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {!isArchiveView && (
          <select
            aria-label="حالة الجلسة"
            value={sess.status}
            onChange={(e) =>
              handleStatusDropdownChange(sess, e.target.value as SessionStatus)
            }
            className="h-7 px-2 text-xs bg-slate-50 border border-slate-200 rounded text-slate-800"
          >
            {SESSION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => setViewingSession(sess)}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
        >
          <Eye className="w-3 h-3" />
          <span>عرض</span>
        </button>

        {!isArchiveView ? (
          <>
            <button
              type="button"
              onClick={() => openEditSessionForm(sess)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
            >
              <Edit3 className="w-3 h-3" />
              <span>تعديل</span>
            </button>
            <button
              type="button"
              onClick={() => openAttendanceExecutionModal(sess)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>حضور</span>
            </button>
            <button
              type="button"
              onClick={() => openAbsenceModal(sess)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
            >
              <UserX className="w-3 h-3" />
              <span>غياب</span>
            </button>
            <button
              type="button"
              onClick={() => openPostponeModal(sess)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
            >
              <Clock className="w-3 h-3" />
              <span>تأجيل</span>
            </button>
            <button
              type="button"
              onClick={() => openCancelModal(sess)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-xs text-red-600 hover:bg-red-50"
            >
              <XCircle className="w-3 h-3" />
              <span>إلغاء</span>
            </button>
            {(() => {
              const childRec = childrenList.find((c) => c.id === sess.childId);
              const waPhone = childRec?.guardianWhatsapp || childRec?.guardianPhone || '';
              if (!isRealWhatsappPhone(waPhone)) return null;
              const reminderText = `تذكير: جلسة ${sess.childName} مع ${sess.specialistName} اليوم الساعة ${formatTimeArabic(sess.sessionTime)}`;
              return (
                <a
                  href={buildWhatsappChatUrl(waPhone, reminderText)}
                  onClick={(e) => {
                    e.preventDefault();
                    openWhatsApp(waPhone, reminderText, { onNotify });
                  }}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs text-emerald-700"
                >
                  <MessageCircle className="w-3 h-3" />
                  <span>تذكير قبل ساعة</span>
                </a>
              );
            })()}
          </>
        ) : (
          <button
            type="button"
            onClick={() => handleRestoreSession(sess)}
            className="inline-flex items-center gap-1 h-7 px-3 rounded text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <RotateCcw className="w-3 h-3" />
            <span>استعادة</span>
          </button>
        )}
      </div>
    </article>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Header & Tabs */}
      <div className="flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات الجلسات والمواعيد"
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

      {/* Top Search, Filters & "+ حجز جلسة جديدة" */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث ذكي بالاسم أو الكود أو اسم الأخصائي..."
              className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkSpecId(specialists[0]?.id ?? '');
                setBulkFromDate(todayKey);
                setBulkToDate(todayKey);
                setBulkReason('');
                setBulkPostponeOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0"
            >
              <CalendarRange className="w-3.5 h-3.5" />
              <span>تأجيل جماعي</span>
            </button>
            <button
              type="button"
              onClick={openNewBookingForm}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ حجز جلسة جديدة</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterSpecialty}
            onChange={(e) => setFilterSpecialty(e.target.value)}
            className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
          >
            <option value="all">كل التخصصات</option>
            {SPECIALTIES.map((sp) => (
              <option key={sp} value={sp}>
                {sp}
              </option>
            ))}
          </select>

          <select
            value={filterSpecialistId}
            onChange={(e) => setFilterSpecialistId(e.target.value)}
            className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
          >
            <option value="all">كل الأخصائيين (جدول الأخصائي)</option>
            {specialists.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} ({s.specialty})
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
          >
            <option value="all">كل الحالات</option>
            {SESSION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Booking / Edit Form */}
      {formOpen && (
        <form
          onSubmit={handleSaveBooking}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">
              {editingSessionId ? 'تعديل موعد جلسة' : 'حجز جلسة جديدة'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {childrenList.length === 0 ? (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
              لا توجد بيانات مسجلة بعد في شاشة الأطفال. أضف طفلاً أولاً لحجز جلسة.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  اختر الطفل (يمتلئ التخصص والأخصائي والخطة والباقة والمتبقي تلقائياً) *
                </label>
                <select
                  value={fChildId}
                  onChange={(e) => applyChildAutofill(e.target.value)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  required
                >
                  <option value="">-- اختر الطفل --</option>
                  {childrenList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </select>
              </div>

              {fChildId && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-col gap-1 text-xs text-slate-700">
                  <span>
                    <strong>تخصصات الطفل:</strong> {fChildSpecialties || '-'}
                  </span>
                  <span>
                    <strong>الخطة العلاجية:</strong> {fChildPlanName || '-'}
                  </span>
                  <span>
                    <strong>الباقة / الاشتراك:</strong> {fChildPackage || '-'} ·{' '}
                    <strong>المتبقي عليه:</strong> {fChildRemaining || '-'}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التخصص *</label>
                <select
                  value={fSpecialty}
                  onChange={(e) => {
                    const nextSpec = e.target.value as PlanSpecialty;
                    setFSpecialty(nextSpec);
                    const specs = specialists.filter((s) => s.specialty === nextSpec);
                    setFSpecialistId(specs[0]?.id ?? '');
                    setBookingError(null);
                  }}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {SPECIALTIES.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  الأخصائي (أخصائيو تخصص {fSpecialty} فقط) *
                </label>
                {formSpecialistsForSpecialty.length === 0 ? (
                  <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded p-2">
                    لا يوجد أخصائي مسجل لتخصص {fSpecialty} بعد. أضفه من شاشة الأخصائيين والموظفين.
                  </p>
                ) : (
                  <select
                    value={fSpecialistId}
                    onChange={(e) => {
                      setFSpecialistId(e.target.value);
                      setBookingError(null);
                    }}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الأخصائي --</option>
                    {formSpecialistsForSpecialty.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.fullName}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">التاريخ *</label>
                  <input
                    type="date"
                    min={todayKey}
                    value={fDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFDate(val);
                      if (isPastDate(val)) {
                        setBookingError('لا يمكن حجز موعد في تاريخ ماضي');
                      } else {
                        setBookingError(null);
                      }
                    }}
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-44"
                    required
                  />
                  <span className="text-[11px] text-slate-500">
                    اليوم: {getArabicDayLabel(fDate)}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    مدة الجلسة (لهذه الجلسة فقط)
                  </label>
                  <select
                    value={fDuration}
                    onChange={(e) => {
                      const dur = Number(e.target.value) as SessionDurationOption;
                      setFDuration(dur);
                      const nextSlots = generateWorkingTimeSlots(settings, dur);
                      if (!nextSlots.includes(fTime) && nextSlots.length > 0) {
                        setFTime(nextSlots[0]);
                      }
                    }}
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-40"
                  >
                    <option value={30}>30 دقيقة</option>
                    <option value={45}>45 دقيقة</option>
                    <option value={60}>60 دقيقة</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                  <label className="text-xs font-medium text-slate-700">
                    الوقت (مواعيد العمل: {settings.workStart} - {settings.workEnd}) *
                  </label>
                  <select
                    value={fTime}
                    onChange={(e) => {
                      setFTime(e.target.value);
                      setBookingError(null);
                    }}
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الوقت --</option>
                    {workingSlotsForDuration.map((slot) => {
                      const isFree = formAvailableSlots.includes(slot);
                      return (
                        <option key={slot} value={slot}>
                          {formatTimeArabic(slot)} {isFree ? '(متاح)' : '(محجوز)'}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {bookingError && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 rounded-md p-3 flex flex-col gap-2 text-xs text-red-700"
                >
                  <span className="font-bold">{bookingError}</span>
                  {suggestedSlots.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-700 font-medium">
                        الأوقات المتاحة القريبة:
                      </span>
                      {suggestedSlots.slice(0, 6).map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => {
                            setFTime(slot);
                            setBookingError(null);
                            setSuggestedSlots([]);
                          }}
                          className="h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 font-mono-tabular"
                        >
                          {formatTimeArabic(slot)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {rooms.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">الغرفة (اختياري)</label>
                  <select
                    value={fRoomId}
                    onChange={(e) => setFRoomId(e.target.value)}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  >
                    <option value="">-- بدون تحديد غرفة --</option>
                    {rooms.map((rm) => (
                      <option key={rm.id} value={rm.id}>
                        غرفة {rm.roomNumber} — {rm.name} ({rm.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  ملاحظات الجلسة (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
              </div>

              {/* + إضافة حقل للجلسة */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">حقول إضافية للجلسة</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAddingFieldTarget((prev) => (prev === 'form' ? null : 'form'))
                    }
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ إضافة حقل</span>
                  </button>
                </div>

                {addingFieldTarget === 'form' && (
                  <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-col gap-2">
                    <input
                      type="text"
                      value={newFieldLabel}
                      onChange={(e) => setNewFieldLabel(e.target.value)}
                      placeholder="اسم الحقل الجديد"
                      className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                    />
                    <select
                      value={newFieldType}
                      onChange={(e) => setNewFieldType(e.target.value as CustomFieldType)}
                      className="h-8 px-2 text-xs bg-white border border-slate-200 rounded w-44"
                    >
                      <option value="text">نص</option>
                      <option value="number">رقم</option>
                      <option value="date">تاريخ</option>
                      <option value="select">قائمة منسدلة</option>
                    </select>
                    {newFieldType === 'select' && (
                      <input
                        type="text"
                        value={newFieldOptions}
                        onChange={(e) => setNewFieldOptions(e.target.value)}
                        placeholder="خيارات القائمة مفصولة بفاصلة"
                        className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                      />
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAddingFieldTarget(null)}
                        className="h-7 px-2.5 rounded border border-slate-200 bg-white text-xs text-slate-600"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        onClick={handleAddInlineCustomField}
                        className="h-7 px-3 rounded text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        إدراج
                      </button>
                    </div>
                  </div>
                )}

                {fCustomFields.map((cf) => (
                  <div
                    key={cf.id}
                    className="border border-slate-200 rounded p-2.5 flex flex-col gap-1"
                  >
                    <label className="text-xs font-medium text-slate-800">{cf.label}</label>
                    {cf.type === 'select' ? (
                      <select
                        value={cf.value}
                        onChange={(e) =>
                          setFCustomFields((prev) =>
                            prev.map((item) =>
                              item.id === cf.id ? { ...item, value: e.target.value } : item
                            )
                          )
                        }
                        className="h-8 px-2 text-xs border border-slate-200 rounded"
                      >
                        <option value="">اختر...</option>
                        {(cf.options ?? []).map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={
                          cf.type === 'number'
                            ? 'number'
                            : cf.type === 'date'
                              ? 'date'
                              : 'text'
                        }
                        value={cf.value}
                        onChange={(e) =>
                          setFCustomFields((prev) =>
                            prev.map((item) =>
                              item.id === cf.id ? { ...item, value: e.target.value } : item
                            )
                          )
                        }
                        className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {editingSessionId ? 'حفظ التعديل' : 'تأكيد حجز الجلسة'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* TAB 1: مواعيد اليوم */}
      {currentTab.id === 'today' && (
        <div className="flex flex-col gap-3">
          {todaySessions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {todaySessions.slice(0, visibleLimit).map((sess) => renderSessionCard(sess))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: جدول الأسبوع (كل يوم بطاقة عمودية واحدة مرتبة بالوقت) */}
      {currentTab.id === 'week' && (
        <div className="flex flex-col gap-3">
          {allActiveSessions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {weekDaysRange.map((dayItem) => {
                const daySessions = allActiveSessions.filter(
                  (s) => s.sessionDate === dayItem.dateKey
                );
                return (
                  <article
                    key={dayItem.dateKey}
                    className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {dayItem.dayLabel} —{' '}
                        <span className="font-mono-tabular text-xs font-medium text-slate-600">
                          {dayItem.dateKey}
                        </span>
                      </h3>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {daySessions.length > 0 ? `${daySessions.length} جلسة` : 'لا توجد جلسات'}
                      </span>
                    </div>

                    {daySessions.length === 0 ? (
                      <p className="text-xs text-slate-500">لا توجد بيانات مسجلة بعد</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {daySessions.map((sess) => (
                          <div
                            key={sess.id}
                            className="border border-slate-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700"
                          >
                            <div className="flex flex-col gap-0.5 min-w-0">
                              <span className="font-bold text-slate-900 full-name-display">
                                {sess.childName} ({sess.childCode})
                              </span>
                              <span className="text-slate-600 tabular-nums">
                                {formatTimeArabic(sess.sessionTime)} · {sess.specialty} ·
                                الأخصائي: {sess.specialistName} · {sess.status}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setViewingSession(sess)}
                              className="h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700 shrink-0"
                            >
                              عرض
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: كل المواعيد */}
      {currentTab.id === 'all' && (
        <div className="flex flex-col gap-3">
          {allActiveSessions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {allActiveSessions.slice(0, visibleLimit).map((sess) => renderSessionCard(sess))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: الأرشيف (الجلسات الملغية) */}
      {currentTab.id === 'archive' && (
        <div className="flex flex-col gap-3">
          {archivedSessions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {archivedSessions
                .slice(0, visibleLimit)
                .map((sess) => renderSessionCard(sess, true))}
            </div>
          )}
        </div>
      )}

      {currentTab.id !== 'week' && currentListCount > visibleLimit && (
        <div ref={loadMoreRef} className="py-3 text-center">
          <button
            type="button"
            onClick={() =>
              setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentListCount))
            }
            className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
          >
            عرض المزيد
          </button>
        </div>
      )}

      <CustomFieldsSection
        screenId="sessions"
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />

      {/* Attendance / Session Execution Modal ("حضور" -> "تمت") */}
      {executingSession && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setExecutingSession(null); }}
        >
          <form
            onSubmit={handleConfirmExecution}
            className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[88vh] overflow-y-auto p-5 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 full-name-display">
                  تنفيذ الجلسة (حضور) — {executingSession.childName} ({executingSession.childCode})
                </h2>
                <span className="text-slate-500">
                  {executingSession.specialty} · {executingSession.sessionDate} ·{' '}
                  {formatTimeArabic(executingSession.sessionTime)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExecutingSession(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-slate-800">ماذا تم في الجلسة؟ *</label>
              <textarea
                rows={2}
                value={execSummary}
                onChange={(e) => setExecSummary(e.target.value)}
                placeholder="اكتب ملخص ما تم إنجازه وتدريبه في الجلسة..."
                className="p-2.5 text-sm border border-slate-200 rounded-md"
                required
              />
            </div>

            {/* Activities from child's goals dropdown & selection */}
            {(() => {
              const goalActs = getActivitiesForChildSession(executingSession);
              return (
                <div className="flex flex-col gap-1.5 border border-slate-200 rounded p-3 bg-slate-50">
                  <label className="font-medium text-slate-800">
                    ما هي الأنشطة التي تم تنفيذها؟ (من أنشطة هدف الطفل)
                  </label>
                  {goalActs.length === 0 ? (
                    <span className="text-slate-500">
                      لا توجد أنشطة مسجلة في خطة الطفل أو بنك الأنشطة بعد.
                    </span>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <select
                          value={execDropdownActId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setExecDropdownActId(id);
                            if (id && !execSelectedActivityIds.includes(id)) {
                              setExecSelectedActivityIds((prev) => [...prev, id]);
                            }
                          }}
                          className="flex-1 h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                        >
                          <option value="">-- اختر نشاطاً لإضافته للجلسة --</option>
                          {goalActs.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col gap-1 max-h-28 overflow-y-auto pt-1">
                        {goalActs.map((a) => {
                          const checked = execSelectedActivityIds.includes(a.id);
                          return (
                            <label
                              key={a.id}
                              className="inline-flex items-center gap-2 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setExecSelectedActivityIds((prev) =>
                                    checked
                                      ? prev.filter((item) => item !== a.id)
                                      : [...prev, a.id]
                                  )
                                }
                              />
                              <span>{a.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            <div className="flex flex-col gap-1">
              <label className="font-medium text-slate-800">
                مستوى أداء الطفل في الجلسة *
              </label>
              <select
                value={execPerformance}
                onChange={(e) =>
                  setExecPerformance(e.target.value as SessionPerformanceLevel | '')
                }
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                required
              >
                <option value="">-- اختر مستوى الأداء --</option>
                {PERFORMANCE_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-slate-800">ملاحظات للأخصائي</label>
              <textarea
                rows={2}
                value={execSpecNotes}
                onChange={(e) => setExecSpecNotes(e.target.value)}
                className="p-2 text-xs border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-slate-800">ملاحظات لولي الأمر</label>
              <textarea
                rows={2}
                value={execParentNotes}
                onChange={(e) => setExecParentNotes(e.target.value)}
                className="p-2 text-xs border border-slate-200 rounded-md"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border border-slate-200 rounded p-2.5 bg-slate-50">
              <div className="flex flex-col gap-1">
                <label className="font-medium text-slate-800">درجة استجابة الطفل (1 إلى 5)</label>
                <select
                  value={execResponseRating}
                  onChange={(e) => setExecResponseRating(Number(e.target.value))}
                  className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-medium text-slate-800">تقييم الأخصائي بعد الجلسة</label>
                <input
                  type="text"
                  value={execSpecSessionNote}
                  onChange={(e) => setExecSpecSessionNote(e.target.value)}
                  placeholder="ملاحظة تقييمية سريعة بعد الجلسة..."
                  className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                />
              </div>
            </div>

            {/* + إضافة حقل inside Session Execution */}
            <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">حقول إضافية للجلسة</span>
                <button
                  type="button"
                  onClick={() =>
                    setAddingFieldTarget((prev) => (prev === 'exec' ? null : 'exec'))
                  }
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                >
                  <Plus className="w-3 h-3" />
                  <span>+ إضافة حقل</span>
                </button>
              </div>

              {addingFieldTarget === 'exec' && (
                <div className="border border-slate-200 rounded p-2.5 bg-slate-50 flex flex-col gap-2">
                  <input
                    type="text"
                    value={newFieldLabel}
                    onChange={(e) => setNewFieldLabel(e.target.value)}
                    placeholder="اسم الحقل الجديد"
                    className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                  />
                  <select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as CustomFieldType)}
                    className="h-8 px-2 text-xs bg-white border border-slate-200 rounded w-40"
                  >
                    <option value="text">نص</option>
                    <option value="number">رقم</option>
                    <option value="date">تاريخ</option>
                    <option value="select">قائمة منسدلة</option>
                  </select>
                  {newFieldType === 'select' && (
                    <input
                      type="text"
                      value={newFieldOptions}
                      onChange={(e) => setNewFieldOptions(e.target.value)}
                      placeholder="خيارات القائمة مفصولة بفاصلة"
                      className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                    />
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingFieldTarget(null)}
                      className="h-7 px-2 rounded border border-slate-200 bg-white text-xs text-slate-600"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleAddInlineCustomField}
                      className="h-7 px-3 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      إدراج
                    </button>
                  </div>
                </div>
              )}

              {execCustomFields.map((cf) => (
                <div key={cf.id} className="flex flex-col gap-1">
                  <label className="font-medium text-slate-800">{cf.label}</label>
                  <input
                    type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                    value={cf.value}
                    onChange={(e) =>
                      setExecCustomFields((prev) =>
                        prev.map((item) =>
                          item.id === cf.id ? { ...item, value: e.target.value } : item
                        )
                      )
                    }
                    className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExecutingSession(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                حفظ حضور الجلسة (تمت)
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Absence Modal ("غياب") */}
      {absenceSession && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setAbsenceSession(null); }}
        >
          <form
            onSubmit={handleConfirmAbsence}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900">
              تسجيل غياب — {absenceSession.childName} ({absenceSession.childCode})
            </h2>
            <textarea
              rows={2}
              value={absenceReasonText}
              onChange={(e) => setAbsenceReasonText(e.target.value)}
              placeholder="سبب الغياب (اختياري)..."
              className="p-2.5 text-sm border border-slate-200 rounded-md"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAbsenceSession(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                تأكيد الغياب
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Postpone Modal ("تأجيل" with Overlap Check) */}
      {postponingSession && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setPostponingSession(null); }}
        >
          <form
            onSubmit={handleConfirmPostpone}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900 full-name-display">
              تأجيل موعد الجلسة — {postponingSession.childName}
            </h2>
            <span className="text-slate-500">
              الموعد الحالي: {postponingSession.sessionDate} الساعة{' '}
              {formatTimeArabic(postponingSession.sessionTime)}
            </span>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-slate-700">التاريخ الجديد *</label>
              <input
                type="date"
                min={todayKey}
                value={postponeDate}
                onChange={(e) => {
                  setPostponeDate(e.target.value);
                  setPostponeError(null);
                }}
                className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                required
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-slate-700">الوقت الجديد *</label>
              <select
                value={postponeTime}
                onChange={(e) => {
                  setPostponeTime(e.target.value);
                  setPostponeError(null);
                }}
                className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                required
              >
                <option value="">-- اختر الوقت --</option>
                {postponeWorkingSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {formatTimeArabic(slot)}
                  </option>
                ))}
              </select>
            </div>

            <input
              type="text"
              value={postponeReason}
              onChange={(e) => setPostponeReason(e.target.value)}
              placeholder="سبب التأجيل (اختياري)..."
              className="h-9 px-3 text-xs border border-slate-200 rounded-md"
            />

            {postponeError && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 rounded p-2.5 flex flex-col gap-1.5 text-red-700"
              >
                <span className="font-bold">{postponeError}</span>
                {postponeSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {postponeSuggestions.slice(0, 5).map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => {
                          setPostponeTime(slot);
                          setPostponeError(null);
                          setPostponeSuggestions([]);
                        }}
                        className="h-7 px-2 rounded border border-slate-200 bg-white text-slate-800 font-mono-tabular"
                      >
                        {formatTimeArabic(slot)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPostponingSession(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                تأكيد التأجيل
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Modal ("إلغاء" -> Archive, Never Permanently Deleted) */}
      {cancellingSession && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setCancellingSession(null); }}
        >
          <form
            onSubmit={handleConfirmCancel}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 text-red-700 font-bold text-sm">
              <Archive className="w-4 h-4" />
              <span>إلغاء الجلسة ونقلها للأرشيف</span>
            </div>
            <p className="full-name-display">
              الطفل: {cancellingSession.childName} ({cancellingSession.childCode}) ·{' '}
              {cancellingSession.sessionDate}
            </p>
            <textarea
              rows={2}
              value={cancelReasonText}
              onChange={(e) => setCancelReasonText(e.target.value)}
              placeholder="سبب الإلغاء (يُحفظ في الأرشيف)..."
              className="p-2.5 text-sm border border-slate-200 rounded-md"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancellingSession(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                تراجع
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white bg-red-600 hover:bg-red-700"
              >
                تأكيد الإلغاء والأرشفة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* View Session Details Modal */}
      {viewingSession && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingSession(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 full-name-display">
                  {viewingSession.childName} ({viewingSession.childCode})
                </h2>
                <span className="text-slate-500">
                  {viewingSession.specialty} · الحالة: {viewingSession.status}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setViewingSession(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p>
              <strong>الأخصائي:</strong> {viewingSession.specialistName}
            </p>
            <p className="tabular-nums">
              <strong>الموعد:</strong> {viewingSession.dayLabel} {viewingSession.sessionDate} ·{' '}
              {formatTimeArabic(viewingSession.sessionTime)} (المدة:{' '}
              {viewingSession.durationMinutes} دقيقة)
            </p>
            <p>
              <strong>الخطة العلاجية:</strong> {viewingSession.childPlanName || '-'} ·{' '}
              <strong>الباقة:</strong> {viewingSession.childPackageSnapshot || '-'}
            </p>
            {viewingSession.notes && (
              <p>
                <strong>ملاحظات الحجز:</strong> {viewingSession.notes}
              </p>
            )}
            {viewingSession.sessionSummary && (
              <div className="border-t border-slate-100 pt-2 flex flex-col gap-1">
                <p>
                  <strong>ماذا تم في الجلسة:</strong> {viewingSession.sessionSummary}
                </p>
                {viewingSession.performanceLevel && (
                  <p>
                    <strong>مستوى الأداء:</strong> {viewingSession.performanceLevel}
                  </p>
                )}
                {(viewingSession.completedActivityNames ?? []).length > 0 && (
                  <p>
                    <strong>الأنشطة المنفذة:</strong>{' '}
                    {viewingSession.completedActivityNames!.join(' · ')}
                  </p>
                )}
                {viewingSession.specialistNotes && (
                  <p>
                    <strong>ملاحظات للأخصائي:</strong> {viewingSession.specialistNotes}
                  </p>
                )}
                {viewingSession.parentNotes && (
                  <p>
                    <strong>ملاحظات لولي الأمر:</strong> {viewingSession.parentNotes}
                  </p>
                )}
              </div>
            )}
            {viewingSession.absenceReason && (
              <p className="text-red-700">
                <strong>سبب الغياب:</strong> {viewingSession.absenceReason}
              </p>
            )}
            {viewingSession.cancelReason && (
              <p className="text-red-700">
                <strong>سبب الإلغاء:</strong> {viewingSession.cancelReason}
              </p>
            )}
            {(viewingSession.rescheduleHistory ?? []).length > 0 && (
              <div className="border-t border-slate-100 pt-2 flex flex-col gap-1">
                <strong>سجل التأجيلات السابقة:</strong>
                {viewingSession.rescheduleHistory!.map((h, i) => (
                  <span key={i} className="text-slate-600 tabular-nums">
                    • الموعد السابق: {h.previousDate} {formatTimeArabic(h.previousTime)}
                    {h.reason ? ` (${h.reason})` : ''}
                  </span>
                ))}
              </div>
            )}
            {(viewingSession.customFields ?? []).length > 0 && (
              <div className="border-t border-slate-100 pt-2 flex flex-col gap-1">
                <strong>الحقول الإضافية:</strong>
                {viewingSession.customFields.map((cf) => (
                  <span key={cf.id}>
                    {cf.label}: {cf.value || '-'}
                  </span>
                ))}
              </div>
            )}
            {(viewingSession.parentResponseRating || viewingSession.specialistSessionNote) && (
              <div className="border-t border-slate-100 pt-2 flex flex-col gap-1">
                {viewingSession.parentResponseRating && (
                  <span><strong>درجة استجابة الطفل:</strong> {viewingSession.parentResponseRating} / 5</span>
                )}
                {viewingSession.specialistSessionNote && (
                  <span><strong>تقييم الأخصائي بعد الجلسة:</strong> {viewingSession.specialistSessionNote}</span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bulk Postpone Modal ("تأجيل جماعي") */}
      {bulkPostponeOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setBulkPostponeOpen(false); }}
        >
          <form
            onSubmit={handleConfirmBulkPostpone}
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[85vh] overflow-y-auto p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900">تأجيل جماعي لمواعيد أخصائي</h2>
              <button type="button" onClick={() => setBulkPostponeOpen(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="font-bold block mb-1">الأخصائي *</label>
                <select
                  value={bulkSpecId}
                  onChange={(e) => setBulkSpecId(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                  required
                >
                  <option value="">-- اختر الأخصائي --</option>
                  {specialists.map((sp) => (
                    <option key={sp.id} value={sp.id}>{sp.fullName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">اليوم الأصلي *</label>
                <input
                  type="date"
                  value={bulkFromDate}
                  onChange={(e) => setBulkFromDate(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                  required
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border border-slate-200 rounded p-2.5 bg-slate-50">
              <strong className="text-slate-900">
                الجلسات المجدولة في هذا اليوم ({bulkTargetSessions.length}):
              </strong>
              {bulkTargetSessions.length === 0 ? (
                <span className="text-slate-500">لا توجد بيانات مسجلة بعد</span>
              ) : (
                <div className="flex flex-col gap-1">
                  {bulkTargetSessions.map((s) => (
                    <div key={s.id} className="bg-white border border-slate-200 rounded p-2 flex justify-between">
                      <span className="font-medium full-name-display">{s.childName} ({s.childCode})</span>
                      <span>{formatTimeArabic(s.sessionTime)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="font-bold block mb-1">اليوم الجديد *</label>
                <input
                  type="date"
                  min={todayKey}
                  value={bulkToDate}
                  onChange={(e) => setBulkToDate(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                  required
                />
              </div>
              <div>
                <label className="font-bold block mb-1">سبب التأجيل (اختياري)</label>
                <input
                  type="text"
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder="إجازة أو ظرف طارئ..."
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBulkPostponeOpen(false)} className="h-8 px-3 rounded border border-slate-200">
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                تأجيل الكل (مع منع التداخل)
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
