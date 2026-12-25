import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Award,
  CheckCircle2,
  CheckSquare,
  Edit3,
  Eye,
  FileCheck2,
  GraduationCap,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  Star,
  Trash2,
  UserPlus,
  X,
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
  putTableRecord,
  restoreRecord,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { computeTraineeAccount } from '../core/financeEngine';
import { buildWhatsappChatUrl, isRealWhatsappPhone, openWhatsApp } from '../core/notificationsEngine';
import type {
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  ReferralDoctorRecord,
  ReferralSourceType,
  ScreenDefinition,
  SpecialistRecord,
  SystemSettings,
  TraineeCalcMethod,
  TraineeFinanceRecord,
  TraineeStatusType,
  TrainerRatingRecord,
  TrainingAttendanceDay,
  TrainingPostTestAttempt,
  TrainingPostTestQuestion,
  TrainingProgramKind,
  TrainingProgramRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface TrainingScreenProps {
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

const TRAINEE_CALC_METHODS: TraineeCalcMethod[] = [
  'عن كل جلسة يحضرها',
  'عن كل ورشة',
  'يومي',
  'أسبوعي',
  'شهري',
  'كورس محدد',
  'دبلومة محددة',
  'تدريب عملي محدد',
];

const TRAINEE_STATUSES: TraineeStatusType[] = ['نشط', 'منقطع', 'انتظار', 'أنهى'];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const TrainingScreen: React.FC<TrainingScreenProps> = ({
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
  const programKind = (currentTab.id as TrainingProgramKind) || 'courses';
  const currency = settings.currency || 'ج.م';
  const todayKey = getLocalDateKey();

  const [programs, setPrograms] = useState<TrainingProgramRecord[]>([]);
  const [trainees, setTrainees] = useState<TraineeFinanceRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [referringDoctors, setReferringDoctors] = useState<ReferralDoctorRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Add/Edit Course Form
  const [courseFormOpen, setCourseFormOpen] = useState(false);
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null);
  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cTrainerId, setCTrainerId] = useState('');
  const [cStartDate, setCStartDate] = useState(todayKey);
  const [cDuration, setCDuration] = useState('');
  const [cPrice, setCPrice] = useState('');
  const [cSeats, setCSeats] = useState('');
  const [cNotes, setCNotes] = useState('');

  // Program Details / Attendance / Enrolled Trainees Modal
  const [viewingProgramId, setViewingProgramId] = useState<string | null>(null);
  const [attendanceDateInput, setAttendanceDateInput] = useState(todayKey);

  // Enroll Existing or New Trainee Modal (and standalone edit)
  const [enrollModalProgramId, setEnrollModalProgramId] = useState<string | null>(null);
  const [standaloneEditTraineeOpen, setStandaloneEditTraineeOpen] = useState(false);
  const [enrollMode, setEnrollMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingTraineeId, setSelectedExistingTraineeId] = useState('');
  const [tFullName, setTFullName] = useState('');
  const [tBirthDate, setTBirthDate] = useState('');
  const [tNationalId, setTNationalId] = useState('');
  const [tReferralSourceType, setTReferralSourceType] = useState<ReferralSourceType | ''>('');
  const [tReferralDoctorId, setTReferralDoctorId] = useState('');
  const [tReferralEntityDetails, setTReferralEntityDetails] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tWhatsapp, setTWhatsapp] = useState('');
  const [tTrainingType, setTTrainingType] = useState('');
  const [tCalcMethod, setTCalcMethod] = useState<TraineeCalcMethod>('كورس محدد');
  const [tAmount, setTAmount] = useState('');
  const [tStatus, setTStatus] = useState<TraineeStatusType>('نشط');
  const [tNotes, setTNotes] = useState('');
  const [dupNidAlert, setDupNidAlert] = useState<{
    otherName: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Edit / View Trainee Modal
  const [viewingTrainee, setViewingTrainee] = useState<TraineeFinanceRecord | null>(null);
  const [editingTraineeId, setEditingTraineeId] = useState<string | null>(null);

  // Completion Certificate Modal (100% WYSIWYG Printable)
  const [certificateInfo, setCertificateInfo] = useState<{
    trainee: TraineeFinanceRecord;
    program: TrainingProgramRecord;
  } | null>(null);
  const [certShowNationalId, setCertShowNationalId] = useState(false);
  const [certShowAge, setCertShowAge] = useState(false);
  const [certShowReferral, setCertShowReferral] = useState(false);

  // Post-test Builder, Test Runner & Trainer Ratings
  const [trainerRatings, setTrainerRatings] = useState<TrainerRatingRecord[]>([]);
  const [testBuilderProgramId, setTestBuilderProgramId] = useState<string | null>(null);
  const [draftQuestions, setDraftQuestions] = useState<TrainingPostTestQuestion[]>([]);
  const [qTextInput, setQTextInput] = useState('');
  const [qOpt0, setQOpt0] = useState('');
  const [qOpt1, setQOpt1] = useState('');
  const [qOpt2, setQOpt2] = useState('');
  const [qOpt3, setQOpt3] = useState('');
  const [qCorrectIdx, setQCorrectIdx] = useState<0 | 1 | 2 | 3>(0);

  const [takingTestProgramId, setTakingTestProgramId] = useState<string | null>(null);
  const [takingTraineeId, setTakingTraineeId] = useState('');
  const [runnerAnswers, setRunnerAnswers] = useState<Record<string, number>>({});
  const [lastAttemptResult, setLastAttemptResult] = useState<TrainingPostTestAttempt | null>(null);

  const [rateTrainerProgram, setRateTrainerProgram] = useState<TrainingProgramRecord | null>(null);
  const [rateTraineeId, setRateTraineeId] = useState('');
  const [rateStars, setRateStars] = useState<number>(5);
  const [rateComment, setRateComment] = useState('');

  const traineeLiveAge = useMemo(
    () => (tBirthDate && !isFutureDate(tBirthDate) ? calculateChronologicalAge(tBirthDate) : null),
    [tBirthDate]
  );

  useForceCloseModals(() => {
    setViewingProgramId(null);
    setEnrollModalProgramId(null);
    setStandaloneEditTraineeOpen(false);
    setEditingTraineeId(null);
    setDupNidAlert(null);
    setViewingTrainee(null);
    setCertificateInfo(null);
    setTestBuilderProgramId(null);
    setTakingTestProgramId(null);
    setRateTrainerProgram(null);
  });

  const loadData = useCallback(async () => {
    const [courseRows, specRows, docRows, entityRows] = await Promise.all([
      getTableRecords<BaseEntityRecord>('courses_trainees'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<ReferralDoctorRecord>('referring_doctors'),
      getTableRecords<BaseEntityRecord>('entities'),
    ]);
    setPrograms(
      (courseRows as unknown as TrainingProgramRecord[]).filter(
        (r) => r.recordType === 'training_program'
      )
    );
    setTrainees(
      (courseRows as unknown as TraineeFinanceRecord[]).filter((r) => r.recordType === 'trainee')
    );
    setSpecialists(specRows.filter((s) => !s.archived));
    setReferringDoctors(docRows.filter((d) => !d.archived));
    setTrainerRatings(
      (entityRows as unknown as TrainerRatingRecord[]).filter(
        (r) => r.recordType === 'trainer_rating'
      )
    );
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [programKind, showArchived, searchQuery]);

  const filteredPrograms = useMemo(() => {
    const base = programs.filter(
      (p) => p.kind === programKind && (showArchived ? p.archived : !p.archived)
    );
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (p) => [
      p.name,
      p.trainerName,
      p.description,
    ]).map((m) => m.item);
  }, [programs, programKind, showArchived, searchQuery]);

  const activeTrainees = useMemo(
    () => trainees.filter((t) => (showArchived ? t.archived : !t.archived)),
    [trainees, showArchived]
  );

  const filteredTrainees = useMemo(() => {
    if (!searchQuery.trim()) return activeTrainees;
    return smartSearch(activeTrainees, searchQuery, (tr) => [
      tr.fullName,
      tr.phone,
      tr.whatsapp ?? '',
      tr.trainingType,
      tr.nationalId ?? '',
      tr.birthDate ? calculateChronologicalAge(tr.birthDate)?.formattedDetailed ?? '' : '',
      formatReferralDisplay(tr),
    ]).map((m) => m.item);
  }, [activeTrainees, searchQuery]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || filteredPrograms.length <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, filteredPrograms.length));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [filteredPrograms.length, visibleLimit]);

  const openNewCourseForm = () => {
    setEditingProgramId(null);
    setCName('');
    setCDesc('');
    setCTrainerId(specialists[0]?.id ?? '');
    setCStartDate(todayKey);
    setCDuration('');
    setCPrice('');
    setCSeats('');
    setCNotes('');
    setCourseFormOpen(true);
  };

  const openEditCourseForm = (prog: TrainingProgramRecord) => {
    setEditingProgramId(prog.id);
    setCName(prog.name);
    setCDesc(prog.description);
    setCTrainerId(prog.trainerId);
    setCStartDate(prog.startDate || todayKey);
    setCDuration(prog.duration);
    setCPrice(prog.price !== null ? String(prog.price) : '');
    setCSeats(prog.seatsCount !== null ? String(prog.seatsCount) : '');
    setCNotes(prog.notes);
    setCourseFormOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) {
      onNotify('يرجى إدخال اسم البرنامج التدريبي كاملاً.');
      return;
    }
    const trainer = specialists.find((s) => s.id === cTrainerId);
    const existing = editingProgramId
      ? programs.find((p) => p.id === editingProgramId)
      : undefined;
    const now = new Date().toISOString();

    const record: TrainingProgramRecord = {
      id: existing?.id ?? uid('tprog'),
      title: cName.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      recordType: 'training_program',
      kind: existing?.kind ?? programKind,
      name: cName.trim(),
      description: cDesc.trim(),
      trainerId: trainer?.id ?? '',
      trainerName: trainer?.fullName ?? '',
      startDate: cStartDate,
      duration: cDuration.trim(),
      price: cPrice.trim() !== '' ? Number(cPrice) : null,
      seatsCount: cSeats.trim() !== '' ? Number(cSeats) : null,
      notes: cNotes.trim(),
      enrolledTraineeIds: existing?.enrolledTraineeIds ?? [],
      attendanceDays: existing?.attendanceDays ?? [],
      postTestQuestions: existing?.postTestQuestions ?? [],
      postTestAttempts: existing?.postTestAttempts ?? [],
      archived: existing?.archived ?? false,
    };

    await putTableRecord('courses_trainees', record);
    setCourseFormOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حفظ البرنامج التدريبي بنجاح.');
  };

  const openEnrollModal = (prog: TrainingProgramRecord) => {
    setStandaloneEditTraineeOpen(false);
    setEnrollModalProgramId(prog.id);
    setEditingTraineeId(null);
    setEnrollMode(activeTrainees.length > 0 ? 'existing' : 'new');
    setSelectedExistingTraineeId(activeTrainees[0]?.id ?? '');
    setTFullName('');
    setTBirthDate('');
    setTNationalId('');
    setTReferralSourceType('');
    setTReferralDoctorId('');
    setTReferralEntityDetails('');
    setTPhone('');
    setTWhatsapp('');
    setTTrainingType(prog.name);
    setTCalcMethod(
      prog.kind === 'diplomas'
        ? 'دبلومة محددة'
        : prog.kind === 'workshops'
          ? 'عن كل ورشة'
          : prog.kind === 'practical'
            ? 'تدريب عملي محدد'
            : 'كورس محدد'
    );
    setTAmount(prog.price !== null ? String(prog.price) : '');
    setTStatus('نشط');
    setTNotes('');
  };

  const openStandaloneEditTrainee = (tr: TraineeFinanceRecord) => {
    setEnrollModalProgramId(null);
    setEditingTraineeId(tr.id);
    setEnrollMode('new');
    setTFullName(tr.fullName);
    setTBirthDate(tr.birthDate ?? '');
    setTNationalId(tr.nationalId ?? '');
    setTReferralSourceType(tr.referralSourceType ?? '');
    setTReferralDoctorId(tr.referralDoctorId ?? '');
    setTReferralEntityDetails(tr.referralEntityDetails ?? '');
    setTPhone(tr.phone ?? '');
    setTWhatsapp(tr.whatsapp ?? '');
    setTTrainingType(tr.trainingType ?? '');
    setTCalcMethod(tr.calcMethod);
    setTAmount(tr.unitRate !== null && tr.unitRate !== undefined ? String(tr.unitRate) : '');
    setTStatus(tr.status ?? 'نشط');
    setTNotes(tr.notes ?? '');
    setStandaloneEditTraineeOpen(true);
  };

  const handleConfirmEnrollTrainee = async (e: React.FormEvent) => {
    e.preventDefault();
    const prog = enrollModalProgramId
      ? programs.find((p) => p.id === enrollModalProgramId)
      : undefined;
    if (!prog && !standaloneEditTraineeOpen) return;

    if (enrollMode === 'existing' && !editingTraineeId && prog) {
      if (!selectedExistingTraineeId) {
        onNotify('يرجى اختيار متدرب.');
        return;
      }
      if (!prog.enrolledTraineeIds.includes(selectedExistingTraineeId)) {
        const updatedProg: TrainingProgramRecord = {
          ...prog,
          enrolledTraineeIds: [...prog.enrolledTraineeIds, selectedExistingTraineeId],
          updatedAt: new Date().toISOString(),
        };
        await putTableRecord('courses_trainees', updatedProg);
      }
      setEnrollModalProgramId(null);
      await loadData();
      await onRefreshDatabaseSummary();
      onNotify('تم ربط المتدرب بالبرنامج التدريبي.');
      return;
    }

    const nameCheck = validateTripleName(tFullName);
    if (!nameCheck.valid) {
      onNotify(nameCheck.reason!);
      return;
    }
    if (tBirthDate && isFutureDate(tBirthDate)) {
      onNotify('تاريخ الميلاد لا يمكن أن يكون في المستقبل');
      return;
    }
    const nidCheck = validateNationalId(tNationalId);
    if (!nidCheck.valid) {
      onNotify(nidCheck.reason!);
      return;
    }
    if (
      (tReferralSourceType === 'جهة خارجية' || tReferralSourceType === 'أخرى') &&
      !tReferralEntityDetails.trim()
    ) {
      onNotify('يرجى كتابة تفاصيل الجهة أو المصدر في حقل محول من.');
      return;
    }

    const persistTrainee = async () => {
      const existing = editingTraineeId
        ? trainees.find((t) => t.id === editingTraineeId)
        : undefined;
      const now = new Date().toISOString();
      const refDoc =
        tReferralSourceType === 'طبيب'
          ? referringDoctors.find((d) => d.id === tReferralDoctorId)
          : undefined;
      const rec: TraineeFinanceRecord = {
        id: existing?.id ?? uid('trn'),
        title: tFullName.trim(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        recordType: 'trainee',
        fullName: tFullName.trim(),
        birthDate: tBirthDate || undefined,
        nationalId: nidCheck.cleaned || undefined,
        referralSourceType: tReferralSourceType || undefined,
        referralDoctorId: refDoc?.id,
        referralDoctorName: refDoc?.fullName,
        referralEntityDetails: tReferralEntityDetails.trim() || undefined,
        phone: tPhone.trim(),
        whatsapp: tWhatsapp.trim() || tPhone.trim(),
        trainingType: tTrainingType.trim() || prog?.name || 'تدريب عملي',
        calcMethod: tCalcMethod,
        unitRate: tAmount.trim() !== '' ? Number(tAmount) : null,
        attendanceLogs: existing?.attendanceLogs ?? [],
        paymentsLogs: existing?.paymentsLogs ?? [],
        points: existing?.points ?? 0,
        trainingCompleted: tStatus === 'أنهى',
        completionDate: tStatus === 'أنهى' ? existing?.completionDate || todayKey : undefined,
        status: tStatus,
        notes: tNotes.trim(),
        archived: existing?.archived ?? false,
      };
      await putTableRecord('courses_trainees', rec);

      if (prog && !editingTraineeId && !prog.enrolledTraineeIds.includes(rec.id)) {
        const updatedProg: TrainingProgramRecord = {
          ...prog,
          enrolledTraineeIds: [...prog.enrolledTraineeIds, rec.id],
          updatedAt: now,
        };
        await putTableRecord('courses_trainees', updatedProg);
      }

      setEnrollModalProgramId(null);
      setStandaloneEditTraineeOpen(false);
      setEditingTraineeId(null);
      await loadData();
      await onRefreshDatabaseSummary();
      onNotify(
        prog
          ? 'تم حفظ بيانات المتدرب وربطه بالبرنامج التدريبي.'
          : 'تم تحديث بيانات المتدرب بنجاح.'
      );
    };

    if (nidCheck.cleaned) {
      const dup = trainees.find(
        (t) => t.id !== editingTraineeId && t.nationalId === nidCheck.cleaned
      );
      if (dup) {
        setDupNidAlert({
          otherName: dup.fullName,
          onConfirm: persistTrainee,
        });
        return;
      }
    }

    await persistTrainee();
  };

  // Toggle attendance checkbox for trainee in a course on attendanceDateInput & auto-update points + attendanceLogs
  const handleToggleTraineeAttendance = async (
    prog: TrainingProgramRecord,
    trainee: TraineeFinanceRecord,
    dateStr: string
  ) => {
    const dayIndex = prog.attendanceDays.findIndex((d) => d.date === dateStr);
    let nextDays: TrainingAttendanceDay[];
    let isNowPresent = false;

    if (dayIndex >= 0) {
      const day = prog.attendanceDays[dayIndex];
      const exists = day.presentTraineeIds.includes(trainee.id);
      isNowPresent = !exists;
      const nextPresent = exists
        ? day.presentTraineeIds.filter((id) => id !== trainee.id)
        : [...day.presentTraineeIds, trainee.id];
      nextDays = prog.attendanceDays.map((d, i) =>
        i === dayIndex ? { ...d, presentTraineeIds: nextPresent } : d
      );
    } else {
      isNowPresent = true;
      nextDays = [
        ...prog.attendanceDays,
        { id: uid('attd'), date: dateStr, presentTraineeIds: [trainee.id] },
      ];
    }

    const updatedProg: TrainingProgramRecord = {
      ...prog,
      attendanceDays: nextDays,
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('courses_trainees', updatedProg);

    // Sync real attendanceLogs & auto points (1 point per real attendance) on TraineeFinanceRecord
    const attId = `tatt_${prog.id}_${dateStr}`;
    const existingLogs = trainee.attendanceLogs ?? [];
    const nextLogs = isNowPresent
      ? existingLogs.some((l) => l.id === attId)
        ? existingLogs
        : [...existingLogs, { id: attId, date: dateStr, unitsCount: 1, notes: prog.name }]
      : existingLogs.filter((l) => l.id !== attId);

    const updatedTrainee: TraineeFinanceRecord = {
      ...trainee,
      attendanceLogs: nextLogs,
      points: nextLogs.reduce((sum, l) => sum + (Number(l.unitsCount) || 1), 0),
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('courses_trainees', updatedTrainee);
    await loadData();
    onNotify(isNowPresent ? 'تم تسجيل الحضور وإضافة نقطة تلقائياً.' : 'تم تحديث الحضور.');
  };

  const handleUpdateTraineeStatus = async (
    trainee: TraineeFinanceRecord,
    nextStatus: TraineeStatusType
  ) => {
    const updated: TraineeFinanceRecord = {
      ...trainee,
      status: nextStatus,
      trainingCompleted: nextStatus === 'أنهى',
      completionDate: nextStatus === 'أنهى' ? todayKey : undefined,
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('courses_trainees', updated);
    await loadData();
    onNotify(`تم تحديث حالة المتدرب إلى: ${nextStatus}`);
  };

  const viewingProgram = viewingProgramId
    ? programs.find((p) => p.id === viewingProgramId) ?? null
    : null;

  const testBuilderProgram = testBuilderProgramId
    ? programs.find((p) => p.id === testBuilderProgramId) ?? null
    : null;

  const takingTestProgram = takingTestProgramId
    ? programs.find((p) => p.id === takingTestProgramId) ?? null
    : null;

  const getTrainerRatingSummary = useCallback(
    (trainerId: string) => {
      if (!trainerId) return null;
      const list = trainerRatings.filter((r) => r.trainerId === trainerId);
      if (list.length === 0) return null;
      const avg = Number(
        (list.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / list.length).toFixed(1)
      );
      return { avg, count: list.length };
    },
    [trainerRatings]
  );

  const openTestBuilder = (prog: TrainingProgramRecord) => {
    setTestBuilderProgramId(prog.id);
    setDraftQuestions([...(prog.postTestQuestions ?? [])]);
    setQTextInput('');
    setQOpt0('');
    setQOpt1('');
    setQOpt2('');
    setQOpt3('');
    setQCorrectIdx(0);
  };

  const handleAddPostTestQuestion = () => {
    if (
      !qTextInput.trim() ||
      !qOpt0.trim() ||
      !qOpt1.trim() ||
      !qOpt2.trim() ||
      !qOpt3.trim()
    ) {
      onNotify('يرجى كتابة نص السؤال والـ 4 خيارات كاملة.');
      return;
    }
    const q: TrainingPostTestQuestion = {
      id: uid('tq'),
      text: qTextInput.trim(),
      options: [qOpt0.trim(), qOpt1.trim(), qOpt2.trim(), qOpt3.trim()],
      correctIndex: qCorrectIdx,
    };
    setDraftQuestions((prev) => [...prev, q]);
    setQTextInput('');
    setQOpt0('');
    setQOpt1('');
    setQOpt2('');
    setQOpt3('');
    setQCorrectIdx(0);
  };

  const handleSavePostTest = async () => {
    if (!testBuilderProgram) return;
    if (draftQuestions.length < 10) {
      onNotify(
        `الاختبار البعدي يجب أن يحتوي على 10 أسئلة على الأقل (الحالي: ${draftQuestions.length}).`
      );
      return;
    }
    const updatedProg: TrainingProgramRecord = {
      ...testBuilderProgram,
      postTestQuestions: draftQuestions,
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('courses_trainees', updatedProg);
    setTestBuilderProgramId(null);
    await loadData();
    onNotify(`تم حفظ الاختبار البعدي (${draftQuestions.length} سؤال) بنجاح.`);
  };

  const openTestRunner = (prog: TrainingProgramRecord) => {
    setTakingTestProgramId(prog.id);
    setTakingTraineeId(prog.enrolledTraineeIds[0] ?? '');
    setRunnerAnswers({});
    setLastAttemptResult(null);
  };

  const handleSubmitTestAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!takingTestProgram) return;
    const questions = takingTestProgram.postTestQuestions ?? [];
    if (questions.length < 10) {
      onNotify('هذا الاختبار غير مكتمل (أقل من 10 أسئلة).');
      return;
    }
    const trainee = trainees.find((t) => t.id === takingTraineeId);
    if (!trainee) {
      onNotify('يرجى اختيار المتدرب أولاً.');
      return;
    }

    let score = 0;
    for (const q of questions) {
      if (runnerAnswers[q.id] === q.correctIndex) score += 1;
    }
    const percent = Math.round((score / questions.length) * 100);
    const passed = percent >= 50;
    const now = new Date().toISOString();

    const attempt: TrainingPostTestAttempt = {
      id: uid('tatt_exam'),
      traineeId: trainee.id,
      traineeName: trainee.fullName,
      score,
      totalQuestions: questions.length,
      percent,
      passed,
      attemptDate: todayKey,
    };

    const updatedProg: TrainingProgramRecord = {
      ...takingTestProgram,
      postTestAttempts: [...(takingTestProgram.postTestAttempts ?? []), attempt],
      updatedAt: now,
    };
    await putTableRecord('courses_trainees', updatedProg);

    if (passed) {
      await putTableRecord('courses_trainees', {
        ...trainee,
        trainingCompleted: true,
        completionDate: trainee.completionDate || todayKey,
        status: 'أنهى',
        updatedAt: now,
      });
    }

    setLastAttemptResult(attempt);
    await loadData();
    onNotify(
      passed
        ? `نجح المتدرب بنسبة ${percent}% (${score}/${questions.length}) وتم فتح الشهادة!`
        : `لم ينجح (${percent}%) — مطلوب 50% على الأقل، يمكن إعادة الاختبار.`
    );
  };

  const handleSaveTrainerRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateTrainerProgram || !rateTrainerProgram.trainerId) {
      onNotify('لا يوجد مدرب مرتبط بهذا البرنامج.');
      return;
    }
    const trainee = trainees.find((t) => t.id === rateTraineeId);
    if (!trainee) {
      onNotify('يرجى اختيار المتدرب المُقيّم.');
      return;
    }
    const now = new Date().toISOString();
    const rec: TrainerRatingRecord = {
      id: uid('trat'),
      createdAt: now,
      updatedAt: now,
      recordType: 'trainer_rating',
      trainerId: rateTrainerProgram.trainerId,
      trainerName: rateTrainerProgram.trainerName,
      traineeId: trainee.id,
      traineeName: trainee.fullName,
      rating: rateStars,
      comment: rateComment.trim(),
      ratingDate: todayKey,
    };
    await putTableRecord('entities', rec);
    setRateTrainerProgram(null);
    setRateComment('');
    await loadData();
    onNotify(`تم حفظ تقييم المدرب (${rateStars} / 5) بنجاح.`);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Header + 4 Tabs */}
      <div className="no-print flex flex-col gap-1 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">{screen.label}</h1>
            <p className="text-xs text-slate-500">
              إدارة الكورسات والدبلومات وورش العمل والتدريب العملي والحضور والشهادات المعتمدة
            </p>
          </div>
          <button
            type="button"
            onClick={openNewCourseForm}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded text-xs font-medium text-white shrink-0"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ إضافة {currentTab.label} جديد</span>
          </button>
        </div>

        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات تدريب الكوادر"
        >
          {screen.tabs.map((tab) => {
            const isActive = tab.id === currentTab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
                style={isActive ? { backgroundColor: 'var(--color-primary)' } : undefined}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Search & Archive Filter */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="بحث في البرامج أو المتدربين..."
          className="flex-1 min-w-[200px] h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
        />
        <button
          type="button"
          onClick={() => setShowArchived((prev) => !prev)}
          className={`h-8 px-3 rounded border text-xs font-medium ${
            showArchived
              ? 'border-teal-600 bg-teal-50 text-teal-800'
              : 'border-slate-200 bg-white text-slate-700'
          }`}
        >
          {showArchived ? 'عرض النشط' : 'عرض الأرشيف'}
        </button>
      </div>

      {/* Add/Edit Course Form */}
      {courseFormOpen && (
        <form
          onSubmit={handleSaveCourse}
          className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">
              {editingProgramId ? 'تعديل البرنامج التدريبي' : `إضافة ${currentTab.label} جديد`}
            </h2>
            <button type="button" onClick={() => setCourseFormOpen(false)} className="text-slate-500">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اسم البرنامج التدريبي كاملاً</span>
              <input
                type="text"
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">المدرب (من قائمة الأخصائيين)</span>
              <select
                value={cTrainerId}
                onChange={(e) => setCTrainerId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white"
              >
                <option value="">-- اختر المدرب --</option>
                {specialists.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} — {s.specialty}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">التاريخ</span>
              <input
                type="date"
                value={cStartDate}
                onChange={(e) => setCStartDate(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">المدة</span>
              <input
                type="text"
                value={cDuration}
                onChange={(e) => setCDuration(e.target.value)}
                placeholder="مثال: 6 أسابيع / 20 ساعة"
                className="h-9 px-2.5 rounded border border-slate-200"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">السعر ({currency})</span>
              <input
                type="number"
                value={cPrice}
                onChange={(e) => setCPrice(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">عدد المقاعد</span>
              <input
                type="number"
                value={cSeats}
                onChange={(e) => setCSeats(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="font-medium text-slate-700">الوصف</span>
              <textarea
                rows={2}
                value={cDesc}
                onChange={(e) => setCDesc(e.target.value)}
                className="p-2 rounded border border-slate-200"
              />
            </label>

            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="font-medium text-slate-700">ملاحظات</span>
              <input
                type="text"
                value={cNotes}
                onChange={(e) => setCNotes(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCourseFormOpen(false)}
              className="h-8 px-3 rounded border border-slate-200 text-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="h-8 px-4 rounded text-white font-medium"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              حفظ
            </button>
          </div>
        </form>
      )}

      {/* Programs Vertical List */}
      {filteredPrograms.length === 0 ? (
        <div className="no-print bg-white border border-slate-200 rounded-lg p-8 text-center">
          <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
        </div>
      ) : (
        <div className="no-print flex flex-col gap-3">
          {filteredPrograms.slice(0, visibleLimit).map((prog) => (
            <article
              key={prog.id}
              className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs text-slate-700"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 full-name-display flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>{prog.name}</span>
                  </h3>
                  <p className="text-slate-600 full-name-display">
                    {prog.trainerName ? `المدرب: ${prog.trainerName} · ` : ''}
                    التاريخ: {prog.startDate || '-'}
                    {prog.duration ? ` · المدة: ${prog.duration}` : ''}
                    {prog.price !== null ? ` · السعر: ${prog.price} ${currency}` : ''}
                    {` · المتدربون المسجلون: ${prog.enrolledTraineeIds.length}`}
                    {(prog.postTestQuestions ?? []).length > 0
                      ? ` · اختبار بعدي: ${(prog.postTestQuestions ?? []).length} سؤال`
                      : ''}
                  </p>
                  {prog.trainerId && (() => {
                    const trSummary = getTrainerRatingSummary(prog.trainerId);
                    if (!trSummary) return null;
                    return (
                      <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        <span>
                          تقييم المدرب: {trSummary.avg} / 5 ({trSummary.count} تقييم)
                        </span>
                      </p>
                    );
                  })()}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEnrollModal(prog)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ إضافة متدرب للكورس</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openTestBuilder(prog)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>
                      {(prog.postTestQuestions ?? []).length >= 10
                        ? `الاختبار البعدي (${(prog.postTestQuestions ?? []).length})`
                        : '+ إضافة اختبار'}
                    </span>
                  </button>
                  {(prog.postTestQuestions ?? []).length >= 10 &&
                    prog.enrolledTraineeIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openTestRunner(prog)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>بدء الاختبار</span>
                      </button>
                    )}
                  {prog.trainerId && prog.enrolledTraineeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRateTrainerProgram(prog);
                        setRateTraineeId(prog.enrolledTraineeIds[0] ?? '');
                        setRateStars(5);
                        setRateComment('');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>تقييم المدرب</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingProgramId(prog.id)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>عرض والحضور</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditCourseForm(prog)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>تعديل</span>
                  </button>
                  {!prog.archived ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await archiveRecord('courses_trainees', prog.id);
                        await loadData();
                        onNotify('تم نقل البرنامج للأرشيف (بدون حذف نهائي).');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>أرشفة</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreRecord('courses_trainees', prog.id);
                        await loadData();
                        onNotify('تمت استعادة البرنامج.');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-teal-700 hover:bg-teal-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>استعادة</span>
                    </button>
                  )}
                </div>
              </div>
              {prog.description && <p className="text-slate-600">{prog.description}</p>}
            </article>
          ))}

          {filteredPrograms.length > visibleLimit && (
            <div ref={loadMoreRef} className="py-3 text-center">
              <button
                type="button"
                onClick={() =>
                  setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, filteredPrograms.length))
                }
                className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
              >
                عرض المزيد
              </button>
            </div>
          )}
        </div>
      )}

      {/* Registered Trainees Vertical Cards Summary */}
      <section className="no-print flex flex-col gap-2 pt-2">
        <h2 className="text-sm font-bold text-slate-900">سجل المتدربين</h2>
        {filteredTrainees.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-600">
            لا توجد بيانات مسجلة بعد
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {filteredTrainees.slice(0, PAGE_SIZE).map((tr) => {
              const acc = computeTraineeAccount(tr);
              const pts = tr.points ?? acc.attendanceUnitsTotal;
              const waPhone = tr.whatsapp || tr.phone || '';
              const trAge = tr.birthDate ? calculateChronologicalAge(tr.birthDate) : null;
              const trRef = formatReferralDisplay(tr);
              return (
                <article
                  key={tr.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700"
                >
                  <div className="flex flex-col gap-0.5">
                    <h3 className="text-sm font-bold text-slate-900 full-name-display">
                      {tr.fullName}
                    </h3>
                    <p className="text-slate-600">
                      {tr.trainingType} · {tr.calcMethod} · النقاط (الحضور): {pts} · الحالة:{' '}
                      <strong>{tr.status || 'نشط'}</strong>
                    </p>
                    {(trAge || tr.nationalId || trRef) && (
                      <p className="text-slate-500 tabular-nums">
                        {trAge ? `السن: ${trAge.formattedShort}` : ''}
                        {trAge && tr.nationalId ? ' · ' : ''}
                        {tr.nationalId ? `الرقم القومي: ${maskNationalId(tr.nationalId)}` : ''}
                        {(trAge || tr.nationalId) && trRef ? ' · ' : ''}
                        {trRef ? `محول من: ${trRef}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={tr.status || 'نشط'}
                      onChange={(e) =>
                        handleUpdateTraineeStatus(tr, e.target.value as TraineeStatusType)
                      }
                      aria-label="حالة المتدرب"
                      className="h-7 px-2 rounded border border-slate-200 bg-white text-xs"
                    >
                      {TRAINEE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setViewingTrainee(tr)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openStandaloneEditTrainee(tr)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    {isRealWhatsappPhone(waPhone) && (
                      <a
                        href={buildWhatsappChatUrl(
                          waPhone,
                          `مرحباً ${tr.fullName} — تفاصيل تدريب ${tr.trainingType} في ${settings.centerName}`
                        )}
                        onClick={(e) => {
                          e.preventDefault();
                          openWhatsApp(
                            waPhone,
                            `مرحباً ${tr.fullName} — تفاصيل تدريب ${tr.trainingType} في ${settings.centerName}`,
                            { onNotify }
                          );
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2 rounded border border-emerald-200 bg-emerald-50 text-emerald-800"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>واتساب</span>
                      </a>
                    )}
                    {!tr.archived ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await archiveRecord('courses_trainees', tr.id);
                          await loadData();
                          onNotify('تم أرشفة المتدرب (بدون حذف نهائي).');
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-slate-600"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>أرشفة</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await restoreRecord('courses_trainees', tr.id);
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-teal-700"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>استعادة</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <div className="no-print">
        <CustomFieldsSection
          screenId={screen.id}
          tabId={currentTab.id}
          activeChildCode={`training:${currentTab.id}`}
          customFields={customFields}
          customFieldValues={customFieldValues}
          onAddCustomField={onAddCustomField}
          onUpdateCustomFieldValue={onUpdateCustomFieldValue}
          onRequestAutofillConfirm={onRequestAutofillConfirm}
          onNotify={onNotify}
        />
      </div>

      {/* Program Details & Attendance Checkboxes Modal */}
      {viewingProgram && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingProgramId(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-4 flex flex-col gap-3 max-h-[90vh] overflow-y-auto text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900 full-name-display">
                {viewingProgram.name} — الحضور والمتدربين
              </h3>
              <button
                type="button"
                onClick={() => setViewingProgramId(null)}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 rounded p-2.5">
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-700">تاريخ جلسة / يوم التدريب:</span>
                <input
                  type="date"
                  value={attendanceDateInput}
                  onChange={(e) => setAttendanceDateInput(e.target.value)}
                  className="h-8 px-2 rounded border border-slate-200 bg-white"
                />
              </label>
              <span className="text-slate-600">كل حضور مسجل يضيف نقطة للمتدرب تلقائياً</span>
            </div>

            {viewingProgram.enrolledTraineeIds.length === 0 ? (
              <p className="text-center text-slate-600 py-4">لا توجد بيانات مسجلة بعد</p>
            ) : (
              <div className="flex flex-col gap-2">
                {viewingProgram.enrolledTraineeIds.map((tId) => {
                  const tr = trainees.find((item) => item.id === tId);
                  if (!tr) return null;
                  const dayRec = viewingProgram.attendanceDays.find(
                    (d) => d.date === attendanceDateInput
                  );
                  const isPresent = dayRec?.presentTraineeIds.includes(tr.id) ?? false;
                  const pts = tr.points ?? (tr.attendanceLogs ?? []).length;

                  return (
                    <div
                      key={tr.id}
                      className="border border-slate-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isPresent}
                          onChange={() =>
                            handleToggleTraineeAttendance(viewingProgram, tr, attendanceDateInput)
                          }
                        />
                        <CheckSquare className="w-3.5 h-3.5 text-teal-700" />
                        <span className="font-bold text-slate-900 full-name-display">
                          {tr.fullName}
                        </span>
                        <span className="text-slate-500">
                          (النقاط: {pts} · الحالة: {tr.status || 'نشط'})
                        </span>
                      </label>

                      {(tr.status === 'أنهى' || tr.trainingCompleted) && (
                        <button
                          type="button"
                          onClick={() =>
                            setCertificateInfo({ trainee: tr, program: viewingProgram })
                          }
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-medium"
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>طباعة شهادة إتمام</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Enroll Existing or Add / Edit Trainee Modal */}
      {(enrollModalProgramId || standaloneEditTraineeOpen) && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setEnrollModalProgramId(null); setStandaloneEditTraineeOpen(false); setEditingTraineeId(null);; }}
        >
          <form
            onSubmit={handleConfirmEnrollTrainee}
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[92vh] overflow-y-auto p-4 flex flex-col gap-3 text-xs"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                {standaloneEditTraineeOpen ? 'تعديل بيانات المتدرب' : 'إضافة متدرب للبرنامج'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEnrollModalProgramId(null);
                  setStandaloneEditTraineeOpen(false);
                  setEditingTraineeId(null);
                }}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!standaloneEditTraineeOpen && activeTrainees.length > 0 && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEnrollMode('existing')}
                  className={`flex-1 h-8 rounded border font-medium ${
                    enrollMode === 'existing'
                      ? 'border-teal-600 bg-teal-50 text-teal-800'
                      : 'border-slate-200'
                  }`}
                >
                  اختيار متدرب مسجل
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollMode('new')}
                  className={`flex-1 h-8 rounded border font-medium ${
                    enrollMode === 'new'
                      ? 'border-teal-600 bg-teal-50 text-teal-800'
                      : 'border-slate-200'
                  }`}
                >
                  تسجيل متدرب جديد
                </button>
              </div>
            )}

            {enrollMode === 'existing' && !standaloneEditTraineeOpen ? (
              <label className="flex flex-col gap-1">
                <span className="font-medium text-slate-700">اختر المتدرب</span>
                <select
                  value={selectedExistingTraineeId}
                  onChange={(e) => setSelectedExistingTraineeId(e.target.value)}
                  className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                >
                  {activeTrainees.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} — {t.phone || t.trainingType}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">الاسم الكامل (ثلاثي على الأقل)</span>
                  <input
                    type="text"
                    required
                    value={tFullName}
                    onChange={(e) => setTFullName(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">تاريخ الميلاد</span>
                  <input
                    type="date"
                    max={todayKey}
                    value={tBirthDate}
                    onChange={(e) => setTBirthDate(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200 font-mono-tabular"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">السن (تلقائي)</span>
                  <input
                    type="text"
                    readOnly
                    value={
                      tBirthDate && isFutureDate(tBirthDate)
                        ? 'تاريخ الميلاد لا يمكن أن يكون في المستقبل'
                        : traineeLiveAge
                          ? traineeLiveAge.formattedDetailed
                          : 'لا توجد بيانات مسجلة بعد'
                    }
                    className={`h-9 px-2.5 rounded border text-xs ${
                      tBirthDate && isFutureDate(tBirthDate)
                        ? 'border-red-300 bg-red-50 text-red-700'
                        : 'border-slate-200 bg-slate-100 text-slate-700'
                    }`}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">الرقم القومي (14 رقم - اختياري)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={tNationalId}
                    onChange={(e) => setTNationalId(e.target.value)}
                    placeholder="أرقام فقط - 14 رقم"
                    className="h-9 px-2.5 rounded border border-slate-200 font-mono-tabular"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">محول من</span>
                  <select
                    value={tReferralSourceType}
                    onChange={(e) => {
                      const val = e.target.value as ReferralSourceType | '';
                      setTReferralSourceType(val);
                      if (val !== 'طبيب') setTReferralDoctorId('');
                    }}
                    className="h-9 px-2 rounded border border-slate-200 bg-white"
                  >
                    <option value="">-- غير محدد --</option>
                    {REFERRAL_SOURCE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                {tReferralSourceType === 'طبيب' && (
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-slate-700">اختيار الطبيب المحول</span>
                    <select
                      value={tReferralDoctorId}
                      onChange={(e) => setTReferralDoctorId(e.target.value)}
                      className="h-9 px-2 rounded border border-slate-200 bg-white"
                    >
                      <option value="">-- اختر الطبيب --</option>
                      {referringDoctors.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.fullName} {doc.specialty ? `— ${doc.specialty}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {tReferralSourceType && tReferralSourceType !== 'طبيب' && (
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="font-medium text-slate-700">
                      {tReferralSourceType === 'جهة خارجية' || tReferralSourceType === 'أخرى'
                        ? 'تفاصيل الجهة أو المصدر *'
                        : 'تفاصيل إضافية (اختياري)'}
                    </span>
                    <input
                      type="text"
                      value={tReferralEntityDetails}
                      onChange={(e) => setTReferralEntityDetails(e.target.value)}
                      placeholder="اسم الجهة أو المرشح..."
                      className="h-9 px-2.5 rounded border border-slate-200"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">التليفون</span>
                  <input
                    type="tel"
                    value={tPhone}
                    onChange={(e) => setTPhone(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200 font-mono-tabular"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">واتساب</span>
                  <input
                    type="tel"
                    value={tWhatsapp}
                    onChange={(e) => setTWhatsapp(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200 font-mono-tabular"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">نوع التدريب</span>
                  <input
                    type="text"
                    value={tTrainingType}
                    onChange={(e) => setTTrainingType(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">طريقة الحساب</span>
                  <select
                    value={tCalcMethod}
                    onChange={(e) => setTCalcMethod(e.target.value as TraineeCalcMethod)}
                    className="h-9 px-2 rounded border border-slate-200 bg-white"
                  >
                    {TRAINEE_CALC_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">المبلغ ({currency})</span>
                  <input
                    type="number"
                    value={tAmount}
                    onChange={(e) => setTAmount(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200 tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-medium text-slate-700">الحالة</span>
                  <select
                    value={tStatus}
                    onChange={(e) => setTStatus(e.target.value as TraineeStatusType)}
                    className="h-9 px-2 rounded border border-slate-200 bg-white"
                  >
                    {TRAINEE_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">ملاحظات</span>
                  <input
                    type="text"
                    value={tNotes}
                    onChange={(e) => setTNotes(e.target.value)}
                    className="h-9 px-2.5 rounded border border-slate-200"
                  />
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEnrollModalProgramId(null);
                  setStandaloneEditTraineeOpen(false);
                  setEditingTraineeId(null);
                }}
                className="h-8 px-3 rounded border border-slate-200"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-white font-medium"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                {standaloneEditTraineeOpen ? 'حفظ التعديلات' : 'حفظ وإضافة'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Duplicate National ID Confirmation Modal */}
      {dupNidAlert && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setDupNidAlert(null); }}
        >
          <div className="bg-white border border-amber-300 rounded-lg max-w-md w-full p-5 flex flex-col gap-3 text-xs text-slate-800" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-amber-800">تنبيه: رقم قومي مكرر</h3>
            <p>
              هذا الرقم القومي مسجل مسبقاً للمتدرب: <strong>{dupNidAlert.otherName}</strong>. هل
              تريد المتابعة والحفظ أم التراجع؟
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDupNidAlert(null)}
                className="h-8 px-3 rounded border border-slate-200 bg-white text-slate-700"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = dupNidAlert.onConfirm;
                  setDupNidAlert(null);
                  await fn();
                }}
                className="h-8 px-3 rounded text-white font-medium"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                متابعة وحفظ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Trainee Details Modal */}
      {viewingTrainee && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingTrainee(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900 full-name-display">
                {viewingTrainee.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setViewingTrainee(null)}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>تاريخ الميلاد:</strong> {viewingTrainee.birthDate || '-'} ·{' '}
              <strong>السن:</strong>{' '}
              {viewingTrainee.birthDate
                ? calculateChronologicalAge(viewingTrainee.birthDate)?.formattedDetailed || '-'
                : 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p className="tabular-nums">
              <strong>الرقم القومي:</strong> {viewingTrainee.nationalId || '-'} ·{' '}
              <strong>محول من:</strong> {formatReferralDisplay(viewingTrainee) || '-'}
            </p>
            <p>
              <strong>التدريب:</strong> {viewingTrainee.trainingType} ·{' '}
              <strong>طريقة الحساب:</strong> {viewingTrainee.calcMethod}
            </p>
            <p>
              <strong>الحالة:</strong> {viewingTrainee.status || 'نشط'} ·{' '}
              <strong>النقاط (الحضور الحقيقي):</strong>{' '}
              {viewingTrainee.points ?? (viewingTrainee.attendanceLogs ?? []).length}
            </p>
            <p>
              <strong>الهاتف:</strong> {viewingTrainee.phone || '-'} · <strong>واتساب:</strong>{' '}
              {viewingTrainee.whatsapp || '-'}
            </p>
            {viewingTrainee.notes && (
              <p>
                <strong>ملاحظات:</strong> {viewingTrainee.notes}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 100% WYSIWYG Completion Certificate Printable Modal */}
      {certificateInfo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print-only-full"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setCertificateInfo(null); }}
        >
          <div className="bg-white border-2 border-amber-500 rounded-lg max-w-2xl w-full p-6 flex flex-col gap-4 print-only-full" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex flex-col gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  شهادة إتمام تدريب (مطابقة 100% للمعاينة)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة الشهادة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCertificateInfo(null)}
                    className="h-8 px-2.5 rounded border border-slate-200 text-xs"
                  >
                    إغلاق
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded">
                <span className="font-semibold">حقول إضافية في الشهادة (اختياري):</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={certShowNationalId}
                    onChange={(e) => setCertShowNationalId(e.target.checked)}
                  />
                  <span>عرض الرقم القومي</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={certShowAge}
                    onChange={(e) => setCertShowAge(e.target.checked)}
                  />
                  <span>عرض السن</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={certShowReferral}
                    onChange={(e) => setCertShowReferral(e.target.checked)}
                  />
                  <span>عرض محول من</span>
                </label>
              </div>
            </div>

            <div className="border-4 border-double border-teal-700 rounded p-6 text-center flex flex-col items-center gap-3">
              {settings.logoDataUrl && (
                <img
                  src={settings.logoDataUrl}
                  alt={settings.centerName}
                  className="w-16 h-16 rounded object-cover border border-slate-200"
                />
              )}
              <h2 className="text-lg font-bold text-slate-900">{settings.centerName}</h2>
              <h3 className="text-base font-bold text-teal-800">شهادة إتمام تدريب</h3>
              <p className="text-xs text-slate-600">يشهد المركز بأن المتدرب / المتدربة:</p>
              <p className="text-base font-bold text-slate-900 full-name-display">
                {certificateInfo.trainee.fullName}
              </p>
              {certShowNationalId && certificateInfo.trainee.nationalId && (
                <p className="text-xs text-slate-700 tabular-nums">
                  الرقم القومي: <strong>{certificateInfo.trainee.nationalId}</strong>
                </p>
              )}
              {certShowAge && certificateInfo.trainee.birthDate && (
                <p className="text-xs text-slate-700">
                  السن:{' '}
                  <strong>
                    {calculateChronologicalAge(certificateInfo.trainee.birthDate)
                      ?.formattedDetailed || '-'}
                  </strong>
                </p>
              )}
              {certShowReferral && formatReferralDisplay(certificateInfo.trainee) && (
                <p className="text-xs text-slate-700">
                  محول من: <strong>{formatReferralDisplay(certificateInfo.trainee)}</strong>
                </p>
              )}
              <p className="text-xs text-slate-700">
                قد أتم بنجاح برنامج: <strong>{certificateInfo.program.name}</strong>
              </p>
              {certificateInfo.program.trainerName && (
                <p className="text-xs text-slate-700 full-name-display">
                  بإشراف المدرب: <strong>{certificateInfo.program.trainerName}</strong>
                </p>
              )}
              <p className="text-xs text-slate-600 tabular-nums">
                التاريخ: {certificateInfo.trainee.completionDate || todayKey}
              </p>
              <div className="w-full pt-6 flex items-center justify-between text-xs text-slate-600">
                <span>توقيع إدارة المركز</span>
                <span>ختم المركز</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post-Test Builder Modal (>= 10 Questions) */}
      {testBuilderProgram && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setTestBuilderProgramId(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                إعداد الاختبار البعدي — {testBuilderProgram.name} ({draftQuestions.length} / 10 أسئلة على الأقل)
              </h3>
              <button
                type="button"
                onClick={() => setTestBuilderProgramId(null)}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-3 flex flex-col gap-2">
              <input
                type="text"
                value={qTextInput}
                onChange={(e) => setQTextInput(e.target.value)}
                placeholder="اكتب نص السؤال..."
                className="h-9 px-2.5 rounded border border-slate-200 bg-white"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={qOpt0}
                  onChange={(e) => setQOpt0(e.target.value)}
                  placeholder="الاختيار الأول..."
                  className="h-8 px-2 rounded border border-slate-200 bg-white"
                />
                <input
                  type="text"
                  value={qOpt1}
                  onChange={(e) => setQOpt1(e.target.value)}
                  placeholder="الاختيار الثاني..."
                  className="h-8 px-2 rounded border border-slate-200 bg-white"
                />
                <input
                  type="text"
                  value={qOpt2}
                  onChange={(e) => setQOpt2(e.target.value)}
                  placeholder="الاختيار الثالث..."
                  className="h-8 px-2 rounded border border-slate-200 bg-white"
                />
                <input
                  type="text"
                  value={qOpt3}
                  onChange={(e) => setQOpt3(e.target.value)}
                  placeholder="الاختيار الرابع..."
                  className="h-8 px-2 rounded border border-slate-200 bg-white"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2">
                  <span className="font-medium text-slate-700">الإجابة الصحيحة:</span>
                  <select
                    value={qCorrectIdx}
                    onChange={(e) => setQCorrectIdx(Number(e.target.value) as 0 | 1 | 2 | 3)}
                    className="h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    <option value={0}>الاختيار 1</option>
                    <option value={1}>الاختيار 2</option>
                    <option value={2}>الاختيار 3</option>
                    <option value={3}>الاختيار 4</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleAddPostTestQuestion}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded border border-teal-600 text-teal-800 bg-white hover:bg-teal-50 font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة سؤال للقائمة</span>
                </button>
              </div>
            </div>

            {draftQuestions.length === 0 ? (
              <p className="text-center text-slate-500 py-3">لم تُضف أسئلة بعد — الحد الأدنى 10 أسئلة.</p>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                {draftQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="border border-slate-200 rounded p-2 flex items-start justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {idx + 1}. {q.text}
                      </p>
                      <p className="text-slate-600">
                        الصحيح: {q.options[q.correctIndex]}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftQuestions((prev) => prev.filter((item) => item.id !== q.id))
                      }
                      className="text-rose-600 hover:text-rose-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className={draftQuestions.length >= 10 ? 'text-emerald-700 font-bold' : 'text-amber-700 font-medium'}>
                {draftQuestions.length >= 10
                  ? `الاختبار جاهز (${draftQuestions.length} سؤال)`
                  : `متبقي ${10 - draftQuestions.length} أسئلة للحد الأدنى`}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTestBuilderProgramId(null)}
                  className="h-8 px-3 rounded border border-slate-200"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  onClick={handleSavePostTest}
                  className="h-8 px-4 rounded text-white font-medium"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  حفظ الاختبار
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Post-Test Runner Modal */}
      {takingTestProgram && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setTakingTestProgramId(null); }}
        >
          <form
            onSubmit={handleSubmitTestAttempt}
            className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-3 text-xs"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                الاختبار البعدي — {takingTestProgram.name} (النجاح من 50%)
              </h3>
              <button
                type="button"
                onClick={() => setTakingTestProgramId(null)}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">المتدرب الممتحن:</span>
              <select
                value={takingTraineeId}
                onChange={(e) => setTakingTraineeId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                required
              >
                <option value="">-- اختر المتدرب --</option>
                {takingTestProgram.enrolledTraineeIds.map((tId) => {
                  const tr = trainees.find((item) => item.id === tId);
                  if (!tr) return null;
                  return (
                    <option key={tr.id} value={tr.id}>
                      {tr.fullName}
                    </option>
                  );
                })}
              </select>
            </label>

            {lastAttemptResult ? (
              <div
                className={`border rounded p-4 flex flex-col gap-2 ${
                  lastAttemptResult.passed
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                <p className="text-sm font-bold">
                  {lastAttemptResult.passed
                    ? `ناجح! النتيجة: ${lastAttemptResult.score} / ${lastAttemptResult.totalQuestions} (${lastAttemptResult.percent}%)`
                    : `لم ينجح - يمكن إعادة الاختبار (النتيجة: ${lastAttemptResult.score} / ${lastAttemptResult.totalQuestions} — ${lastAttemptResult.percent}%)`}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {lastAttemptResult.passed ? (
                    <button
                      type="button"
                      onClick={() => {
                        const tr = trainees.find((t) => t.id === lastAttemptResult.traineeId);
                        if (tr) {
                          setCertificateInfo({ trainee: tr, program: takingTestProgram });
                          setTakingTestProgramId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-amber-600 text-white font-medium"
                    >
                      <Award className="w-3.5 h-3.5" />
                      <span>فتح وطباعة شهادة إتمام</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setRunnerAnswers({});
                        setLastAttemptResult(null);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-amber-400 bg-white text-amber-900 font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة الاختبار</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2.5">
                  {(takingTestProgram.postTestQuestions ?? []).map((q, idx) => (
                    <div key={q.id} className="border border-slate-200 rounded p-3 flex flex-col gap-1.5">
                      <p className="font-bold text-slate-900">
                        {idx + 1}. {q.text}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {q.options.map((opt, optIdx) => (
                          <label
                            key={optIdx}
                            className={`flex items-center gap-2 border rounded px-2.5 py-1.5 cursor-pointer ${
                              runnerAnswers[q.id] === optIdx
                                ? 'border-teal-600 bg-teal-50 font-medium'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`q_${q.id}`}
                              checked={runnerAnswers[q.id] === optIdx}
                              onChange={() =>
                                setRunnerAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                              }
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setTakingTestProgramId(null)}
                    className="h-8 px-3 rounded border border-slate-200"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="h-8 px-4 rounded text-white font-medium"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    تسليم وتصحيح الاختبار
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* Trainer Rating Modal (1-5 Stars) */}
      {rateTrainerProgram && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setRateTrainerProgram(null); }}
        >
          <form
            onSubmit={handleSaveTrainerRating}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 flex flex-col gap-3 text-xs"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                تقييم المدرب — {rateTrainerProgram.trainerName}
              </h3>
              <button
                type="button"
                onClick={() => setRateTrainerProgram(null)}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">المتدرب المُقيّم:</span>
              <select
                value={rateTraineeId}
                onChange={(e) => setRateTraineeId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                required
              >
                <option value="">-- اختر المتدرب --</option>
                {rateTrainerProgram.enrolledTraineeIds.map((tId) => {
                  const tr = trainees.find((item) => item.id === tId);
                  if (!tr) return null;
                  return (
                    <option key={tr.id} value={tr.id}>
                      {tr.fullName}
                    </option>
                  );
                })}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">التقييم (من 1 إلى 5 نجوم):</span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRateStars(n)}
                    className={`h-8 px-2.5 rounded border flex items-center gap-1 ${
                      rateStars >= n
                        ? 'border-amber-400 bg-amber-50 text-amber-900 font-bold'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        rateStars >= n ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                      }`}
                    />
                    <span>{n}</span>
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={2}
              value={rateComment}
              onChange={(e) => setRateComment(e.target.value)}
              placeholder="ملاحظات المتدرب عن أداء المدرب (اختياري)..."
              className="p-2 rounded border border-slate-200"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRateTrainerProgram(null)}
                className="h-8 px-3 rounded border border-slate-200"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-white font-medium"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                حفظ التقييم
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
