import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ClipboardList,
  Edit3,
  Eye,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getLocalDateKey, smartSearch } from '../core/arabicUtils';
import {
  formatMonthsAsYearsAndMonths,
  generateGoalsFromBlafWeaknesses,
} from '../core/blafEngine';
import {
  archiveRecord,
  getTableRecords,
  putTableRecord,
  restoreRecord,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import type {
  ActivityBankRecord,
  AssessmentRecord,
  AutofillConfirmationRequest,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  PlanDurationMonths,
  PlanGoalActivityItem,
  PlanGoalItem,
  PlanGoalStatus,
  PlanSpecialty,
  ProgramCustomField,
  RehabProgramRecord,
  ScreenDefinition,
  SpecialistRecord,
  TreatmentPlanRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface PlansScreenProps {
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

const PLAN_SPECIALTIES: PlanSpecialty[] = [
  'تخاطب',
  'تنمية مهارات',
  'تكامل حسي',
  'علاج وظيفي',
  'تأهيل حركي',
  'صعوبات تعلم',
  'إرشاد نفسي',
];

const GOAL_STATUSES: PlanGoalStatus[] = ['لم يبدأ', 'قيد التنفيذ', 'تحقق', 'تعثر'];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyThreeActivities(prefix = 'pga'): PlanGoalActivityItem[] {
  return [0, 1, 2].map((idx) => ({
    id: `${prefix}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    name: '',
    tools: '',
    executionMethod: '',
  }));
}

function computePlanProgress(goals: PlanGoalItem[]): number | null {
  if (!goals || goals.length === 0) return null;
  const total = goals.reduce((sum, g) => sum + (Number(g.progressPercent) || 0), 0);
  return Math.round(total / goals.length);
}

function computeExpectedEndByMonths(startDate: string, months: PlanDurationMonths): string {
  if (!startDate) return '';
  const d = new Date(`${startDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setMonth(d.getMonth() + months);
  return getLocalDateKey(d);
}

function defaultProgressForStatus(
  status: PlanGoalStatus,
  currentProgress: number
): number {
  if (status === 'تحقق') return 100;
  if (status === 'قيد التنفيذ') return currentProgress > 0 && currentProgress < 100 ? currentProgress : 50;
  return 0;
}

interface ActivityRuleModalState {
  goalId: string;
  goalTitle: string;
}

export const PlansScreen: React.FC<PlansScreenProps> = ({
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

  const [plans, setPlans] = useState<TreatmentPlanRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [libraryPrograms, setLibraryPrograms] = useState<RehabProgramRecord[]>([]);
  const [activityBank, setActivityBank] = useState<ActivityBankRecord[]>([]);
  const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Plan Form State
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);

  const [fChildId, setFChildId] = useState('');
  const [fChildDiagnosis, setFChildDiagnosis] = useState('');
  const [fLatestBlafSummary, setFLatestBlafSummary] = useState('');
  const [fStrengths, setFStrengths] = useState<string[]>([]);
  const [fWeaknesses, setFWeaknesses] = useState<string[]>([]);
  const [fSpecialty, setFSpecialty] = useState<PlanSpecialty>('تخاطب');
  const [fProgramId, setFProgramId] = useState('');
  const [fSpecialistId, setFSpecialistId] = useState('');
  const [fName, setFName] = useState('');
  const [fDurationMonths, setFDurationMonths] = useState<PlanDurationMonths>(3);
  const [fStartDate, setFStartDate] = useState(getLocalDateKey());
  const [fExpectedEndDate, setFExpectedEndDate] = useState(() =>
    computeExpectedEndByMonths(getLocalDateKey(), 3)
  );
  const [fExpectedSessions, setFExpectedSessions] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fGoals, setFGoals] = useState<PlanGoalItem[]>([]);

  // Inline Custom Fields inside Plan
  const [planCustomFields, setPlanCustomFields] = useState<ProgramCustomField[]>([]);
  const [addingFieldOpen, setAddingFieldOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');

  // 3-Activity Golden Rule Prompt Modal
  const [activityRuleModal, setActivityRuleModal] =
    useState<ActivityRuleModalState | null>(null);
  const [replaceSlotIndex, setReplaceSlotIndex] = useState<0 | 1 | 2>(0);
  const [replaceBankActivityId, setReplaceBankActivityId] = useState('');

  // View Plan Modal
  const [viewingPlan, setViewingPlan] = useState<TreatmentPlanRecord | null>(null);

  // Plan Renewal Modal (نقل الأهداف غير المحققة لخطة جديدة مستقلة)
  const [renewingPlan, setRenewingPlan] = useState<TreatmentPlanRecord | null>(null);
  const [renewSelectedMap, setRenewSelectedMap] = useState<Record<string, boolean>>({});
  const [renewCarriedGoals, setRenewCarriedGoals] = useState<PlanGoalItem[]>([]);
  const [renewAddedGoals, setRenewAddedGoals] = useState<PlanGoalItem[]>([]);
  const [renewDurationMonths, setRenewDurationMonths] = useState<PlanDurationMonths>(3);
  const [renewStartDate, setRenewStartDate] = useState(getLocalDateKey());
  const [renewEndDate, setRenewEndDate] = useState(() =>
    computeExpectedEndByMonths(getLocalDateKey(), 3)
  );
  const [renewPlanName, setRenewPlanName] = useState('');

  useForceCloseModals(() => {
    setActivityRuleModal(null);
    setViewingPlan(null);
    setRenewingPlan(null);
  });

  const loadData = useCallback(async () => {
    const [planRows, kids, specs, progs, bank, assRows] = await Promise.all([
      getTableRecords<TreatmentPlanRecord>('plans'),
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<RehabProgramRecord>('program_library'),
      getTableRecords<ActivityBankRecord>('activity_bank'),
      getTableRecords<AssessmentRecord>('assessments'),
    ]);
    // Keep full Phase 3 treatment plans and gracefully support Phase 1/2 copies without hiding real records
    setPlans(planRows);
    setChildrenList(kids.filter((k) => !k.archived));
    setSpecialists(specs.filter((s) => !s.archived));
    setLibraryPrograms(progs.filter((p) => !p.archived));
    setActivityBank(bank.filter((a) => !a.archived));
    setAssessments(assRows);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [currentTab.id, searchQuery]);

  const activePlans = useMemo(() => {
    const base = plans.filter((p) => !p.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (p) => [
      p.name ?? String((p as Record<string, unknown>).title ?? ''),
      p.childName ?? '',
      p.childCode ?? '',
      p.specialty ?? '',
      p.specialistName ?? '',
    ]).map((m) => m.item);
  }, [plans, searchQuery]);

  const archivedPlans = useMemo(() => {
    const base = plans.filter((p) => Boolean(p.archived));
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (p) => [
      p.name ?? String((p as Record<string, unknown>).title ?? ''),
      p.childName ?? '',
      p.childCode ?? '',
      p.specialty ?? '',
    ]).map((m) => m.item);
  }, [plans, searchQuery]);

  const allActiveGoals = useMemo(() => {
    const list: { plan: TreatmentPlanRecord; goal: PlanGoalItem }[] = [];
    for (const plan of activePlans) {
      for (const goal of plan.goals ?? []) {
        list.push({ plan, goal });
      }
    }
    return list;
  }, [activePlans]);

  const currentTabCount =
    currentTab.id === 'active'
      ? activePlans.length
      : currentTab.id === 'goals'
        ? allActiveGoals.length
        : currentTab.id === 'progress'
          ? activePlans.length
          : archivedPlans.length;

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || currentTabCount <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentTabCount));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentTabCount, visibleLimit]);

  const getLatestBlafForChild = useCallback(
    (childId: string): AssessmentRecord | null => {
      const childBlafs = assessments
        .filter((a) => a.childId === childId && a.testType === 'blaf')
        .sort((a, b) => (b.assessmentDate || '').localeCompare(a.assessmentDate || ''));
      return childBlafs[0] ?? null;
    },
    [assessments]
  );

  // Autofill child diagnosis, latest BLAF summary, strengths & weaknesses
  const applyChildAutofill = useCallback(
    (childId: string) => {
      setFChildId(childId);
      const child = childrenList.find((c) => c.id === childId);
      if (!child) {
        setFChildDiagnosis('');
        setFLatestBlafSummary('');
        setFStrengths([]);
        setFWeaknesses([]);
        return;
      }

      const latestBlaf = getLatestBlafForChild(childId);
      const guidedList = (latestBlaf?.guidedDiagnoses ?? []).filter(Boolean);
      const diagText =
        child.diagnosis?.trim() ||
        (guidedList.length > 0 ? guidedList.join(' · ') : '');

      setFChildDiagnosis(diagText);

      if (latestBlaf) {
        const mentalAgeFormatted = formatMonthsAsYearsAndMonths(
          latestBlaf.blafGeneralMentalAgeMonths ?? null
        );
        setFLatestBlafSummary(
          `تاريخ ${latestBlaf.assessmentDate} · المجموع: ${
            latestBlaf.blafTotalScore ?? '-'
          }/60 · العمر العقلي: ${mentalAgeFormatted}`
        );
        setFStrengths(latestBlaf.strengths ?? []);
        setFWeaknesses(latestBlaf.weaknesses ?? []);
      } else {
        setFLatestBlafSummary('');
        setFStrengths([]);
        setFWeaknesses([]);
      }
    },
    [childrenList, getLatestBlafForChild]
  );

  // Autofill goals + 3 activities per goal from selected program_library entry
  const handleSelectProgram = (programId: string) => {
    setFProgramId(programId);
    const prog = libraryPrograms.find((p) => p.id === programId);
    if (!prog) return;

    if (!fName.trim()) {
      setFName(`خطة: ${prog.name}`);
    }

    const importedGoals: PlanGoalItem[] = [];
    for (const stage of prog.stages ?? []) {
      for (const g of stage.goals ?? []) {
        const sourceActs = (g.activities ?? []).slice(0, 3);
        const bankMatches = activityBank
          .filter(
            (ab) =>
              ab.goalId === g.id ||
              ab.programId === prog.id ||
              ab.category === prog.category
          )
          .slice(0, 3);

        const threeActs: PlanGoalActivityItem[] = [0, 1, 2].map((idx) => {
          const sa = sourceActs[idx];
          if (sa) {
            return {
              id: uid('pga'),
              name: sa.name ?? '',
              tools: sa.tools ?? '',
              executionMethod: sa.executionMethod ?? '',
              sourceActivityId: sa.sourceActivityId ?? sa.id,
            };
          }
          const ba = bankMatches[idx];
          if (ba) {
            return {
              id: uid('pga'),
              name: ba.name,
              tools: ba.tools,
              executionMethod: ba.executionMethod,
              sourceActivityId: ba.id,
            };
          }
          return {
            id: uid('pga'),
            name: '',
            tools: '',
            executionMethod: '',
          };
        });

        importedGoals.push({
          id: uid('pgoal'),
          title: g.title,
          status: 'لم يبدأ',
          progressPercent: 0,
          expectedSessionsToAchieve: '',
          notes: '',
          activities: threeActs,
        });
      }
    }

    if (importedGoals.length > 0) {
      setFGoals(importedGoals);
      onNotify(
        `تم استيراد ${importedGoals.length} هدف مع 3 أنشطة لكل هدف من البرنامج المختار.`
      );
    } else {
      onNotify('البرنامج المختار لا يحتوي على أهداف مسجلة بعد، يمكنك إضافة الأهداف يدوياً.');
    }
  };

  const openNewPlanForm = () => {
    setEditingPlanId(null);
    const firstChild = childrenList[0];
    setFSpecialty('تخاطب');
    setFProgramId('');
    setFSpecialistId(specialists[0]?.id ?? '');
    setFName('');
    const todayStr = getLocalDateKey();
    setFDurationMonths(3);
    setFStartDate(todayStr);
    setFExpectedEndDate(computeExpectedEndByMonths(todayStr, 3));
    setFExpectedSessions('');
    setFNotes('');
    setFGoals([]);
    setPlanCustomFields([]);
    setAddingFieldOpen(false);
    if (firstChild) {
      applyChildAutofill(firstChild.id);
    } else {
      setFChildId('');
      setFChildDiagnosis('');
      setFLatestBlafSummary('');
      setFStrengths([]);
      setFWeaknesses([]);
    }
    setFormOpen(true);
    onSelectTab('active');
  };

  const openEditPlanForm = (plan: TreatmentPlanRecord) => {
    setEditingPlanId(plan.id);
    setFChildId(plan.childId);
    setFChildDiagnosis(plan.childDiagnosis ?? '');
    setFLatestBlafSummary(plan.latestBlafSummary ?? '');
    setFStrengths(plan.strengthsSnapshot ?? []);
    setFWeaknesses(plan.weaknessesSnapshot ?? []);
    setFSpecialty(plan.specialty ?? 'تخاطب');
    setFProgramId(plan.sourceProgramId ?? '');
    setFSpecialistId(plan.specialistId ?? '');
    setFName(plan.name ?? String((plan as Record<string, unknown>).title ?? ''));
    const start = plan.startDate || getLocalDateKey();
    const dur = plan.durationMonths ?? 3;
    setFDurationMonths(dur);
    setFStartDate(start);
    setFExpectedEndDate(plan.expectedEndDate || computeExpectedEndByMonths(start, dur));
    setFExpectedSessions(plan.expectedSessionsCount ?? '');
    setFNotes(plan.notes ?? '');
    setFGoals(
      (plan.goals ?? []).map((g) => ({
        ...g,
        activities:
          (g.activities ?? []).length > 0
            ? JSON.parse(JSON.stringify(g.activities.slice(0, 3)))
            : createEmptyThreeActivities(),
      }))
    );
    setPlanCustomFields(
      plan.customFields ? JSON.parse(JSON.stringify(plan.customFields)) : []
    );
    setAddingFieldOpen(false);
    setFormOpen(true);
    onSelectTab('active');
  };

  const handleAddEmptyGoal = () => {
    setFGoals((prev) => [
      ...prev,
      {
        id: uid('pgoal'),
        title: '',
        status: 'لم يبدأ',
        progressPercent: 0,
        expectedSessionsToAchieve: '',
        notes: '',
        activities: createEmptyThreeActivities(),
      },
    ]);
  };

  const handleAutoGenerateGoalsFromBlaf = () => {
    if (!fChildId) {
      onNotify('يرجى اختيار الطفل أولاً.');
      return;
    }
    const latestBlaf = getLatestBlafForChild(fChildId);
    const weaknesses = latestBlaf?.weaknesses ?? fWeaknesses;
    if (!latestBlaf || weaknesses.length === 0) {
      onNotify(
        'لا توجد نقاط ضعف مسجلة من تقييم BLAF لهذا الطفل بعد. طبّق اختبار BLAF أولاً.'
      );
      return;
    }
    const generated = generateGoalsFromBlafWeaknesses(weaknesses, activityBank);
    setFGoals((prev) => [...prev, ...generated]);
    onNotify(
      `تم توليد ${generated.length} هدف تلقائياً من نقاط الضعف في تقييم BLAF مع 3 أنشطة لكل هدف.`
    );
  };

  const handleRequestAddActivity = (goal: PlanGoalItem) => {
    if (goal.activities.length < 3) {
      setFGoals((prev) =>
        prev.map((g) =>
          g.id === goal.id
            ? {
                ...g,
                activities: [
                  ...g.activities,
                  {
                    id: uid('pga'),
                    name: '',
                    tools: '',
                    executionMethod: '',
                  },
                ],
              }
            : g
        )
      );
      return;
    }

    // Golden Rule: Goal already has 3 activities -> trigger confirmation alert
    setReplaceSlotIndex(0);
    setReplaceBankActivityId('');
    setActivityRuleModal({
      goalId: goal.id,
      goalTitle: goal.title || 'الهدف الحالي',
    });
  };

  const handleConfirmReplaceActivity = () => {
    if (!activityRuleModal) return;
    const bankItem = activityBank.find((a) => a.id === replaceBankActivityId);

    setFGoals((prev) =>
      prev.map((g) => {
        if (g.id !== activityRuleModal.goalId) return g;
        const nextActs = g.activities.map((act, idx) =>
          idx === replaceSlotIndex
            ? {
                id: uid('pga'),
                name: bankItem ? bankItem.name : '',
                tools: bankItem ? bankItem.tools : '',
                executionMethod: bankItem ? bankItem.executionMethod : '',
                sourceActivityId: bankItem?.id,
              }
            : act
        );
        return { ...g, activities: nextActs };
      })
    );
    setActivityRuleModal(null);
    onNotify(`تم استبدال النشاط رقم ${replaceSlotIndex + 1} بنجاح.`);
  };

  const handleConfirmAddNewGoalFromRule = () => {
    setActivityRuleModal(null);
    handleAddEmptyGoal();
    onNotify('تمت إضافة هدف جديد بـ 3 أنشطة.');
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
    setPlanCustomFields((prev) => [
      ...prev,
      {
        id: uid('pcf'),
        label: trimmed,
        type: newFieldType,
        options: opts,
        value: '',
        scope: 'single_program',
      },
    ]);
    setNewFieldLabel('');
    setNewFieldOptions('');
    setAddingFieldOpen(false);
    onNotify('تمت إضافة الحقل المخصص للخطة.');
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const child = childrenList.find((c) => c.id === fChildId);
    if (!child) {
      onNotify('يرجى اختيار الطفل أولاً.');
      return;
    }

    const specialist = specialists.find((s) => s.id === fSpecialistId);
    if (!specialist) {
      onNotify('يرجى اختيار الأخصائي المسؤول عن الخطة.');
      return;
    }

    if (!fName.trim()) {
      onNotify('يرجى كتابة اسم الخطة العلاجية.');
      return;
    }

    // Ensure every goal strictly keeps exactly 3 activities
    const sanitizedGoals: PlanGoalItem[] = fGoals
      .filter((g) => g.title.trim() !== '')
      .map((g, gIdx) => {
        const acts = [...(g.activities ?? [])].slice(0, 3);
        while (acts.length < 3) {
          acts.push({
            id: uid(`pga_${gIdx}_${acts.length}`),
            name: '',
            tools: '',
            executionMethod: '',
          });
        }
        return {
          ...g,
          title: g.title.trim(),
          lastProgressDate: g.lastProgressDate || getLocalDateKey(),
          activities: acts,
        };
      });

    if (sanitizedGoals.length < 10) {
      onNotify('الخطة يجب أن تحتوي على 10 أهداف على الأقل');
      return;
    }

    const existing = editingPlanId ? plans.find((p) => p.id === editingPlanId) : undefined;
    const prog = libraryPrograms.find((p) => p.id === fProgramId);
    const now = new Date().toISOString();

    const planRecord: TreatmentPlanRecord = {
      id: existing?.id ?? uid('plan'),
      childId: child.id,
      childCode: child.code,
      childName: child.fullName,
      childDiagnosis: fChildDiagnosis.trim(),
      latestBlafSummary: fLatestBlafSummary,
      strengthsSnapshot: fStrengths,
      weaknessesSnapshot: fWeaknesses,
      specialty: fSpecialty,
      sourceProgramId: prog?.id ?? existing?.sourceProgramId ?? '',
      sourceProgramName: prog?.name ?? existing?.sourceProgramName ?? '',
      specialistId: specialist.id,
      specialistName: specialist.fullName,
      name: fName.trim(),
      durationMonths: fDurationMonths,
      startDate: fStartDate || getLocalDateKey(),
      expectedEndDate:
        fExpectedEndDate || computeExpectedEndByMonths(fStartDate || getLocalDateKey(), fDurationMonths),
      expectedSessionsCount: fExpectedSessions.trim(),
      notes: fNotes.trim(),
      goals: sanitizedGoals,
      progressPercent: computePlanProgress(sanitizedGoals),
      status: existing?.status ?? 'نشطة',
      renewedFromPlanId: existing?.renewedFromPlanId,
      customFields: planCustomFields,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('plans', planRecord);

    // Sync individual goal snapshots into `goals` table as well
    for (const g of sanitizedGoals) {
      await putTableRecord('goals', {
        id: g.id,
        planId: planRecord.id,
        childId: child.id,
        childCode: child.code,
        childName: child.fullName,
        title: g.title,
        status: g.status,
        progressPercent: g.progressPercent,
        expectedSessionsToAchieve: g.expectedSessionsToAchieve,
        activities: g.activities,
        archived: false,
        createdAt: now,
        updatedAt: now,
      });
    }

    setFormOpen(false);
    setEditingPlanId(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حفظ الخطة العلاجية وربطها بملف الطفل بنجاح.');
  };

  const handleQuickGoalStatusUpdate = async (
    plan: TreatmentPlanRecord,
    goalId: string,
    newStatus: PlanGoalStatus
  ) => {
    const todayStr = getLocalDateKey();
    const updatedGoals = (plan.goals ?? []).map((g) =>
      g.id === goalId
        ? {
            ...g,
            status: newStatus,
            progressPercent: defaultProgressForStatus(newStatus, g.progressPercent),
            lastProgressDate: todayStr,
          }
        : g
    );
    const updatedPlan: TreatmentPlanRecord = {
      ...plan,
      goals: updatedGoals,
      progressPercent: computePlanProgress(updatedGoals),
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('plans', updatedPlan);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(`تم تحديث حالة الهدف إلى "${newStatus}" وتحديث نسبة إنجاز الخطة تلقائياً.`);
  };

  const openRenewPlanModal = (plan: TreatmentPlanRecord) => {
    const unachieved = (plan.goals ?? [])
      .filter((g) => g.status !== 'تحقق')
      .map((g) => ({
        ...JSON.parse(JSON.stringify(g)),
        id: uid('pgoal'),
        lastProgressDate: getLocalDateKey(),
      })) as PlanGoalItem[];

    const checkedMap: Record<string, boolean> = {};
    for (const g of unachieved) {
      checkedMap[g.id] = true;
    }

    const startStr = getLocalDateKey();
    setRenewingPlan(plan);
    setRenewSelectedMap(checkedMap);
    setRenewCarriedGoals(unachieved);
    setRenewAddedGoals([]);
    setRenewDurationMonths(plan.durationMonths ?? 3);
    setRenewStartDate(startStr);
    setRenewEndDate(computeExpectedEndByMonths(startStr, plan.durationMonths ?? 3));
    setRenewPlanName(`${plan.name} (مجددة)`);
  };

  const handleConfirmRenewPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewingPlan) return;
    const selectedCarried = renewCarriedGoals.filter((g) => renewSelectedMap[g.id] !== false);
    const validAdded = renewAddedGoals.filter((g) => g.title.trim() !== '');
    const combinedGoals = [...selectedCarried, ...validAdded].map((g, idx) => {
      const acts = [...(g.activities ?? [])].slice(0, 3);
      while (acts.length < 3) {
        acts.push({ id: uid(`rpga_${idx}_${acts.length}`), name: '', tools: '', executionMethod: '' });
      }
      return { ...g, title: g.title.trim(), activities: acts };
    });

    if (combinedGoals.length === 0) {
      onNotify('يرجى تحديد هدف منقول أو إضافة هدف جديد على الأقل للخطة الجديدة.');
      return;
    }

    const now = new Date().toISOString();
    const newPlan: TreatmentPlanRecord = {
      ...renewingPlan,
      id: uid('plan'),
      name: renewPlanName.trim() || `${renewingPlan.name} (مجددة)`,
      durationMonths: renewDurationMonths,
      startDate: renewStartDate || getLocalDateKey(),
      expectedEndDate:
        renewEndDate || computeExpectedEndByMonths(renewStartDate || getLocalDateKey(), renewDurationMonths),
      goals: combinedGoals,
      progressPercent: computePlanProgress(combinedGoals),
      status: 'نشطة',
      renewedFromPlanId: renewingPlan.id,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };

    // Mark old plan as منتهية without modifying its goals
    const closedOldPlan: TreatmentPlanRecord = {
      ...renewingPlan,
      status: 'منتهية',
      updatedAt: now,
    };

    await putTableRecord('plans', closedOldPlan);
    await putTableRecord('plans', newPlan);
    for (const g of combinedGoals) {
      await putTableRecord('goals', {
        id: g.id,
        planId: newPlan.id,
        childId: newPlan.childId,
        childCode: newPlan.childCode,
        childName: newPlan.childName,
        title: g.title,
        status: g.status,
        progressPercent: g.progressPercent,
        expectedSessionsToAchieve: g.expectedSessionsToAchieve,
        activities: g.activities,
        archived: false,
        createdAt: now,
        updatedAt: now,
      });
    }

    setRenewingPlan(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(
      `تم إنشاء خطة جديدة بـ ${selectedCarried.length} هدف منقول + ${validAdded.length} هدف جديد`
    );
  };

  const handleArchivePlan = async (id: string) => {
    await archiveRecord('plans', id);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم نقل الخطة إلى الأرشيف.');
  };

  const handleRestorePlan = async (id: string) => {
    await restoreRecord('plans', id);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تمت استعادة الخطة من الأرشيف.');
  };

  const formProgress = useMemo(() => computePlanProgress(fGoals), [fGoals]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات الخطط العلاجية"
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

      {/* Top Search & "+ خطة جديدة" */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث ذكي في الخطط باسم الطفل أو الخطة أو التخصص..."
            className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
          />
        </div>

        <button
          type="button"
          onClick={openNewPlanForm}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>+ خطة جديدة</span>
        </button>
      </div>

      {/* Add / Edit Plan Form */}
      {formOpen && (
        <form
          onSubmit={handleSavePlan}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">
              {editingPlanId ? 'تعديل الخطة العلاجية' : 'إنشاء خطة علاجية جديدة'}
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
              لا توجد بيانات مسجلة بعد في شاشة الأطفال. أضف طفلاً أولاً لإنشاء خطة علاجية.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  اختر الطفل (يمتلئ التشخيص وآخر تقييم BLAF ونقاط القوة والضعف تلقائياً) *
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
                    <strong>التشخيص المسجل:</strong> {fChildDiagnosis || '-'}
                  </span>
                  <span>
                    <strong>ملخص آخر تقييم BLAF:</strong>{' '}
                    {fLatestBlafSummary || 'لا يوجد تقييم BLAF مسجل لهذا الطفل بعد'}
                  </span>
                  <span>
                    <strong>نقاط القوة:</strong>{' '}
                    {fStrengths.length > 0 ? fStrengths.join(' · ') : '-'}
                  </span>
                  <span>
                    <strong>نقاط الضعف:</strong>{' '}
                    {fWeaknesses.length > 0 ? fWeaknesses.join(' · ') : '-'}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التخصص *</label>
                <select
                  value={fSpecialty}
                  onChange={(e) => setFSpecialty(e.target.value as PlanSpecialty)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {PLAN_SPECIALTIES.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  البرنامج الأساسي من المكتبة العامة (يمتلئ بأهدافه وأنشطته كنسخة مستقلة)
                </label>
                <select
                  value={fProgramId}
                  onChange={(e) => handleSelectProgram(e.target.value)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="">-- اختياري: اختر برنامجاً من المكتبة --</option>
                  {libraryPrograms.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.category})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الأخصائي المسؤول *</label>
                {specialists.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    لا توجد بيانات مسجلة بعد في الأخصائيين.
                  </p>
                ) : (
                  <select
                    value={fSpecialistId}
                    onChange={(e) => setFSpecialistId(e.target.value)}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الأخصائي --</option>
                    {specialists.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.fullName} ({sp.specialty})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">اسم الخطة العلاجية *</label>
                <input
                  type="text"
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  placeholder="اكتب اسم الخطة العلاجية..."
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">مدة الخطة *</label>
                  <select
                    value={fDurationMonths}
                    onChange={(e) => {
                      const months = Number(e.target.value) as PlanDurationMonths;
                      setFDurationMonths(months);
                      setFExpectedEndDate(computeExpectedEndByMonths(fStartDate, months));
                    }}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md w-36"
                  >
                    <option value={3}>3 شهور</option>
                    <option value={6}>6 شهور</option>
                    <option value={12}>12 شهر</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">تاريخ البداية</label>
                  <input
                    type="date"
                    value={fStartDate}
                    onChange={(e) => {
                      setFStartDate(e.target.value);
                      setFExpectedEndDate(computeExpectedEndByMonths(e.target.value, fDurationMonths));
                    }}
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-44"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    تاريخ النهاية المتوقع
                  </label>
                  <input
                    type="date"
                    value={fExpectedEndDate}
                    onChange={(e) => setFExpectedEndDate(e.target.value)}
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-44"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-slate-700">عدد الجلسات المتوقع</label>
                  <input
                    type="number"
                    min={1}
                    value={fExpectedSessions}
                    onChange={(e) => setFExpectedSessions(e.target.value)}
                    placeholder="-"
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-36"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">ملاحظات الخطة</label>
                <textarea
                  rows={2}
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
              </div>

              {/* Goals & 3-Activity Golden Rule Section */}
              <div className="flex flex-col gap-3 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      أهداف الخطة والأنشطة (القاعدة الذهبية: كل هدف = 3 أنشطة)
                    </h3>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      نسبة إنجاز الخطة المحسوبة تلقائياً:{' '}
                      {formProgress !== null ? `${formProgress}%` : '-'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleAutoGenerateGoalsFromBlaf}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>توليد أهداف تلقائي</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddEmptyGoal}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ إضافة هدف جديد</span>
                    </button>
                  </div>
                </div>

                {fGoals.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded p-3">
                    لا توجد بيانات مسجلة بعد. أضف هدفاً يدوياً أو اختر برنامجاً أو استخدم &quot;توليد أهداف تلقائي&quot;.
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {fGoals.map((goal, gIdx) => (
                      <div
                        key={goal.id}
                        className="border border-slate-200 rounded-md p-3 flex flex-col gap-2.5 bg-slate-50/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800">
                            هدف {gIdx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setFGoals((prev) => prev.filter((item) => item.id !== goal.id))
                            }
                            className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 bg-white text-xs text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>حذف الهدف</span>
                          </button>
                        </div>

                        <input
                          type="text"
                          value={goal.title}
                          onChange={(e) =>
                            setFGoals((prev) =>
                              prev.map((item) =>
                                item.id === goal.id
                                  ? { ...item, title: e.target.value }
                                  : item
                              )
                            )
                          }
                          placeholder="عنوان الهدف العلاجي..."
                          className="h-9 px-3 text-sm bg-white border border-slate-200 rounded"
                        />

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex flex-col gap-1">
                            <label className="text-[11px] text-slate-600">حالة الهدف</label>
                            <select
                              value={goal.status}
                              onChange={(e) => {
                                const nextSt = e.target.value as PlanGoalStatus;
                                setFGoals((prev) =>
                                  prev.map((item) =>
                                    item.id === goal.id
                                      ? {
                                          ...item,
                                          status: nextSt,
                                          progressPercent: defaultProgressForStatus(
                                            nextSt,
                                            item.progressPercent
                                          ),
                                        }
                                      : item
                                  )
                                );
                              }}
                              className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                            >
                              {GOAL_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-col gap-1">
                            <label className="text-[11px] text-slate-600">نسبة الإنجاز %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={goal.progressPercent}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Math.min(100, Number(e.target.value) || 0)
                                );
                                setFGoals((prev) =>
                                  prev.map((item) =>
                                    item.id === goal.id
                                      ? { ...item, progressPercent: val }
                                      : item
                                  )
                                );
                              }}
                              className="h-8 px-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded w-24"
                            />
                          </div>

                          <div className="flex flex-col gap-1 flex-1 min-w-[190px]">
                            <label className="text-[11px] text-slate-600">
                              متوقع تحقيق هذا الهدف بعد كام جلسة (تقدير ذكي قابل للتعديل)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={goal.expectedSessionsToAchieve}
                              onChange={(e) =>
                                setFGoals((prev) =>
                                  prev.map((item) =>
                                    item.id === goal.id
                                      ? {
                                          ...item,
                                          expectedSessionsToAchieve: e.target.value,
                                        }
                                      : item
                                  )
                                )
                              }
                              placeholder="مثال: 8 جلسات"
                              className="h-8 px-2.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded"
                            />
                          </div>
                        </div>

                        <input
                          type="text"
                          value={goal.notes}
                          onChange={(e) =>
                            setFGoals((prev) =>
                              prev.map((item) =>
                                item.id === goal.id ? { ...item, notes: e.target.value } : item
                              )
                            )
                          }
                          placeholder="ملاحظات على الهدف..."
                          className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                        />

                        {/* Strictly 3 Activities Section */}
                        <div className="flex flex-col gap-2 pt-2 border-t border-slate-200">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-700 tabular-nums">
                              الأنشطة المخصصة للهدف ({goal.activities.length} / 3)
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRequestAddActivity(goal)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs text-slate-700"
                            >
                              <Plus className="w-3 h-3" />
                              <span>+ إضافة نشاط</span>
                            </button>
                          </div>

                          {goal.activities.map((act, actIdx) => (
                            <div
                              key={act.id}
                              className="bg-white border border-slate-200 rounded p-2.5 flex flex-col gap-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-slate-700">
                                  النشاط {actIdx + 1}
                                </span>
                                {activityBank.length > 0 && (
                                  <select
                                    value={act.sourceActivityId ?? ''}
                                    onChange={(e) => {
                                      const picked = activityBank.find(
                                        (b) => b.id === e.target.value
                                      );
                                      if (!picked) return;
                                      setFGoals((prev) =>
                                        prev.map((gItem) => {
                                          if (gItem.id !== goal.id) return gItem;
                                          return {
                                            ...gItem,
                                            activities: gItem.activities.map((aItem) =>
                                              aItem.id === act.id
                                                ? {
                                                    ...aItem,
                                                    name: picked.name,
                                                    tools: picked.tools,
                                                    executionMethod: picked.executionMethod,
                                                    sourceActivityId: picked.id,
                                                  }
                                                : aItem
                                            ),
                                          };
                                        })
                                      );
                                    }}
                                    className="h-7 px-2 text-[11px] bg-slate-50 border border-slate-200 rounded max-w-[220px]"
                                  >
                                    <option value="">-- سحب من بنك الأنشطة --</option>
                                    {activityBank.map((b) => (
                                      <option key={b.id} value={b.id}>
                                        {b.name} ({b.category})
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>

                              <input
                                type="text"
                                value={act.name}
                                onChange={(e) =>
                                  setFGoals((prev) =>
                                    prev.map((gItem) =>
                                      gItem.id === goal.id
                                        ? {
                                            ...gItem,
                                            activities: gItem.activities.map((aItem) =>
                                              aItem.id === act.id
                                                ? { ...aItem, name: e.target.value }
                                                : aItem
                                            ),
                                          }
                                        : gItem
                                    )
                                  )
                                }
                                placeholder={`اسم النشاط ${actIdx + 1}`}
                                className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                              />
                              <input
                                type="text"
                                value={act.tools}
                                onChange={(e) =>
                                  setFGoals((prev) =>
                                    prev.map((gItem) =>
                                      gItem.id === goal.id
                                        ? {
                                            ...gItem,
                                            activities: gItem.activities.map((aItem) =>
                                              aItem.id === act.id
                                                ? { ...aItem, tools: e.target.value }
                                                : aItem
                                            ),
                                          }
                                        : gItem
                                    )
                                  )
                                }
                                placeholder="الأدوات المستخدمة..."
                                className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                              />
                              <input
                                type="text"
                                value={act.executionMethod}
                                onChange={(e) =>
                                  setFGoals((prev) =>
                                    prev.map((gItem) =>
                                      gItem.id === goal.id
                                        ? {
                                            ...gItem,
                                            activities: gItem.activities.map((aItem) =>
                                              aItem.id === act.id
                                                ? {
                                                    ...aItem,
                                                    executionMethod: e.target.value,
                                                  }
                                                : aItem
                                            ),
                                          }
                                        : gItem
                                    )
                                  )
                                }
                                placeholder="طريقة التنفيذ..."
                                className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Inline Custom Fields inside Plan */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">حقول إضافية للخطة</span>
                  <button
                    type="button"
                    onClick={() => setAddingFieldOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ إضافة حقل</span>
                  </button>
                </div>

                {addingFieldOpen && (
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
                        onClick={() => setAddingFieldOpen(false)}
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

                {planCustomFields.map((cf) => (
                  <div
                    key={cf.id}
                    className="border border-slate-200 rounded p-2.5 flex flex-col gap-1"
                  >
                    <label className="text-xs font-medium text-slate-800">{cf.label}</label>
                    {cf.type === 'select' ? (
                      <select
                        value={cf.value}
                        onChange={(e) =>
                          setPlanCustomFields((prev) =>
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
                          setPlanCustomFields((prev) =>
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
                  حفظ الخطة العلاجية
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* TAB 1: الخطط النشطة */}
      {currentTab.id === 'active' && (
        <div className="flex flex-col gap-3">
          {activePlans.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activePlans.slice(0, visibleLimit).map((plan) => {
                const planTitle =
                  plan.name || String((plan as Record<string, unknown>).title ?? '');
                const goalCount = (plan.goals ?? []).length;
                const progressLabel =
                  plan.progressPercent !== undefined && plan.progressPercent !== null
                    ? `${plan.progressPercent}%`
                    : '-';
                return (
                  <article
                    key={plan.id}
                    className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    <div className="flex items-start gap-2">
                      <ClipboardList
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{ color: 'var(--color-primary)' }}
                      />
                      <span className="text-xs font-mono-tabular font-semibold text-slate-600 mt-0.5 shrink-0">
                        {plan.childCode}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                        {plan.childName} — {planTitle}
                      </h3>
                    </div>

                    <p className="text-xs text-slate-600 tabular-nums">
                      التخصص: {plan.specialty || String((plan as Record<string, unknown>).category ?? '-')} ·
                      الأخصائي: {plan.specialistName || '-'} · الأهداف:{' '}
                      {goalCount > 0 ? goalCount : '-'} · نسبة الإنجاز: {progressLabel}
                      {plan.durationMonths ? ` · المدة: ${plan.durationMonths} شهور` : ''}
                      {plan.status ? ` · الحالة: ${plan.status}` : ''}
                    </p>

                    <div className="w-full h-2 bg-slate-100 rounded overflow-hidden">
                      <div
                        className="h-full transition-all"
                        style={{
                          width: `${plan.progressPercent !== null && plan.progressPercent !== undefined ? plan.progressPercent : 0}%`,
                          backgroundColor: 'var(--color-primary)',
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewingPlan(plan)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Eye className="w-3 h-3" />
                        <span>عرض</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPlanForm(plan)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openRenewPlanModal(plan)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-medium text-teal-800"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>تجديد الخطة - نقل الأهداف غير المحققة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchivePlan(plan.id)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-xs text-red-600 hover:bg-red-50"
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

      {/* TAB 2: الأهداف الفردية */}
      {currentTab.id === 'goals' && (
        <div className="flex flex-col gap-3">
          {allActiveGoals.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {allActiveGoals.slice(0, visibleLimit).map(({ plan, goal }) => (
                <article
                  key={`${plan.id}_${goal.id}`}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 full-name-display">
                      {goal.title}
                    </h3>
                    <select
                      value={goal.status}
                      onChange={(e) =>
                        handleQuickGoalStatusUpdate(
                          plan,
                          goal.id,
                          e.target.value as PlanGoalStatus
                        )
                      }
                      className="h-8 px-2 text-xs bg-slate-50 border border-slate-200 rounded"
                    >
                      {GOAL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-xs text-slate-600 full-name-display tabular-nums">
                    الطفل: {plan.childName} ({plan.childCode}) · الخطة: {plan.name} · الإنجاز:{' '}
                    {goal.progressPercent}% · التقدير المتوقع:{' '}
                    {goal.expectedSessionsToAchieve
                      ? `${goal.expectedSessionsToAchieve} جلسة`
                      : '-'}
                  </p>
                  <ul className="list-disc pr-5 text-xs text-slate-700">
                    {(goal.activities ?? []).map((act) => (
                      <li key={act.id}>{act.name || 'نشاط فارغ بانتظار التحديد'}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: متابعة التقدم */}
      {currentTab.id === 'progress' && (
        <div className="flex flex-col gap-3">
          {activePlans.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activePlans.slice(0, visibleLimit).map((plan) => {
                const goalsList = plan.goals ?? [];
                const achieved = goalsList.filter((g) => g.status === 'تحقق').length;
                const pct = plan.progressPercent ?? 0;
                return (
                  <article
                    key={plan.id}
                    className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    <h3 className="text-sm font-bold text-slate-900 full-name-display">
                      {plan.childName} ({plan.childCode}) — {plan.name}
                    </h3>
                    <p className="text-xs text-slate-600 tabular-nums">
                      تم تحقيق {goalsList.length > 0 ? `${achieved} من ${goalsList.length}` : '-'}{' '}
                      هدف · نسبة التقدم الكلية:{' '}
                      {plan.progressPercent !== null && plan.progressPercent !== undefined
                        ? `${plan.progressPercent}%`
                        : '-'}
                    </p>
                    <div className="w-full h-2.5 bg-slate-100 rounded overflow-hidden">
                      <div
                        className="h-full transition-all"
                        style={{
                          width: `${plan.progressPercent !== null ? pct : 0}%`,
                          backgroundColor: 'var(--color-primary)',
                        }}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: الأرشيف */}
      {currentTab.id === 'archive' && (
        <div className="flex flex-col gap-3">
          {archivedPlans.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {archivedPlans.slice(0, visibleLimit).map((plan) => (
                <article
                  key={plan.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {plan.childName} ({plan.childCode}) — {plan.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    التخصص: {plan.specialty} · الأخصائي: {plan.specialistName}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingPlan(plan)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRestorePlan(plan.id)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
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

      {currentTabCount > visibleLimit && (
        <div ref={loadMoreRef} className="py-3 text-center">
          <button
            type="button"
            onClick={() =>
              setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentTabCount))
            }
            className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
          >
            عرض المزيد
          </button>
        </div>
      )}

      <CustomFieldsSection
        screenId="plans"
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />

      {/* 3-Activity Golden Rule Alert Modal */}
      {activityRuleModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setActivityRuleModal(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900">تنبيه القاعدة الذهبية للأنشطة</h2>
            <p className="font-semibold text-slate-800">
              كل هدف = 3 أنشطة - هل تريد استبدال نشاط موجود أم إضافة هدف جديد؟
            </p>
            <span className="text-slate-500">الهدف: {activityRuleModal.goalTitle}</span>

            <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-col gap-2">
              <label className="text-xs font-medium text-slate-700">
                اختر رقم النشاط المراد استبداله:
              </label>
              <select
                value={replaceSlotIndex}
                onChange={(e) => setReplaceSlotIndex(Number(e.target.value) as 0 | 1 | 2)}
                className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
              >
                <option value={0}>النشاط 1</option>
                <option value={1}>النشاط 2</option>
                <option value={2}>النشاط 3</option>
              </select>

              {activityBank.length > 0 && (
                <>
                  <label className="text-xs font-medium text-slate-700">
                    اختر بديلاً من بنك الأنشطة (أو اتركه فارغاً للتعديل اليدوي):
                  </label>
                  <select
                    value={replaceBankActivityId}
                    onChange={(e) => setReplaceBankActivityId(e.target.value)}
                    className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                  >
                    <option value="">-- تفريغ الخانة للتعديل اليدوي --</option>
                    {activityBank.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.category})
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActivityRuleModal(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmAddNewGoalFromRule}
                className="h-8 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800"
              >
                إضافة هدف جديد
              </button>
              <button
                type="button"
                onClick={handleConfirmReplaceActivity}
                className="h-8 px-3 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                استبدال نشاط موجود
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Plan Details Modal */}
      {viewingPlan && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingPlan(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-3 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 full-name-display">
                  {viewingPlan.name} — {viewingPlan.childName} ({viewingPlan.childCode})
                </h2>
                <span className="text-slate-500">
                  التخصص: {viewingPlan.specialty} · الأخصائي: {viewingPlan.specialistName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setViewingPlan(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p>
              <strong>التشخيص:</strong> {viewingPlan.childDiagnosis || '-'} ·{' '}
              <strong>نسبة الإنجاز:</strong>{' '}
              {viewingPlan.progressPercent !== null && viewingPlan.progressPercent !== undefined
                ? `${viewingPlan.progressPercent}%`
                : '-'}
            </p>
            <p>
              <strong>ملخص آخر تقييم BLAF:</strong> {viewingPlan.latestBlafSummary || '-'}
            </p>
            <p>
              <strong>نقاط القوة:</strong>{' '}
              {(viewingPlan.strengthsSnapshot ?? []).join(' · ') || '-'}
            </p>
            <p>
              <strong>نقاط الضعف:</strong>{' '}
              {(viewingPlan.weaknessesSnapshot ?? []).join(' · ') || '-'}
            </p>

            {(viewingPlan.goals ?? []).length === 0 ? (
              <p className="text-slate-500">لا توجد أهداف مسجلة في هذه الخطة بعد.</p>
            ) : (
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <span className="font-bold text-slate-800">الأهداف والأنشطة:</span>
                {viewingPlan.goals.map((g, idx) => (
                  <div key={g.id} className="border border-slate-200 rounded p-2.5 flex flex-col gap-1">
                    <span className="font-bold text-slate-900">
                      {idx + 1}. {g.title} ({g.status} · {g.progressPercent}%)
                    </span>
                    {g.expectedSessionsToAchieve && (
                      <span className="text-slate-500">
                        متوقع التحقيق بعد: {g.expectedSessionsToAchieve} جلسة
                      </span>
                    )}
                    <ul className="list-disc pr-5 text-slate-700">
                      {(g.activities ?? []).map((a) => (
                        <li key={a.id}>
                          {a.name || 'نشاط غير مسمى'}
                          {a.tools ? ` · الأدوات: ${a.tools}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Renew Plan Modal (Carry Over Unachieved Goals + Add New Goals) */}
      {renewingPlan && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setRenewingPlan(null); }}
        >
          <form
            onSubmit={handleConfirmRenewPlan}
            className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  تجديد الخطة — نقل الأهداف غير المحققة
                </h2>
                <span className="text-slate-500">
                  الطفل: {renewingPlan.childName} ({renewingPlan.childCode}) · الخطة السابقة ستتحول إلى منتهية بدون تعديل
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRenewingPlan(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="font-bold block mb-1">اسم الخطة الجديدة *</label>
                <input
                  type="text"
                  value={renewPlanName}
                  onChange={(e) => setRenewPlanName(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                  required
                />
              </div>
              <div>
                <label className="font-bold block mb-1">المدة</label>
                <select
                  value={renewDurationMonths}
                  onChange={(e) => {
                    const m = Number(e.target.value) as PlanDurationMonths;
                    setRenewDurationMonths(m);
                    setRenewEndDate(computeExpectedEndByMonths(renewStartDate, m));
                  }}
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                >
                  <option value={3}>3 شهور</option>
                  <option value={6}>6 شهور</option>
                  <option value={12}>12 شهر</option>
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">تاريخ البداية</label>
                <input
                  type="date"
                  value={renewStartDate}
                  onChange={(e) => {
                    setRenewStartDate(e.target.value);
                    setRenewEndDate(computeExpectedEndByMonths(e.target.value, renewDurationMonths));
                  }}
                  className="w-full h-8 px-2 border border-slate-200 rounded"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
              <strong className="text-slate-900">
                الأهداف غير المحققة من الخطة السابقة ({renewCarriedGoals.length}) — محددة تلقائياً وقابلة للتعديل:
              </strong>
              {renewCarriedGoals.length === 0 ? (
                <p className="text-slate-500">تم تحقيق جميع أهداف الخطة السابقة!</p>
              ) : (
                renewCarriedGoals.map((g, gIdx) => (
                  <div key={g.id} className="border border-slate-200 rounded p-2.5 bg-slate-50 flex flex-col gap-1.5">
                    <label className="flex items-center gap-2 font-bold text-slate-900">
                      <input
                        type="checkbox"
                        checked={renewSelectedMap[g.id] !== false}
                        onChange={(e) =>
                          setRenewSelectedMap((prev) => ({ ...prev, [g.id]: e.target.checked }))
                        }
                      />
                      <span>نقل هدف {gIdx + 1} (الحالة السابقة: {g.status})</span>
                    </label>
                    <input
                      type="text"
                      value={g.title}
                      onChange={(e) =>
                        setRenewCarriedGoals((prev) =>
                          prev.map((item) => (item.id === g.id ? { ...item, title: e.target.value } : item))
                        )
                      }
                      className="h-8 px-2 bg-white border border-slate-200 rounded"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {(g.activities ?? []).slice(0, 3).map((act, aIdx) => (
                        <input
                          key={act.id}
                          type="text"
                          value={act.name}
                          onChange={(e) =>
                            setRenewCarriedGoals((prev) =>
                              prev.map((item) =>
                                item.id === g.id
                                  ? {
                                      ...item,
                                      activities: item.activities.map((a) =>
                                        a.id === act.id ? { ...a, name: e.target.value } : a
                                      ),
                                    }
                                  : item
                              )
                            )
                          }
                          placeholder={`نشاط ${aIdx + 1}`}
                          className="h-7 px-2 bg-white border border-slate-200 rounded text-[11px]"
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <strong className="text-slate-900">أهداف جديدة إضافية ({renewAddedGoals.length})</strong>
                <button
                  type="button"
                  onClick={() =>
                    setRenewAddedGoals((prev) => [
                      ...prev,
                      {
                        id: uid('pgoal'),
                        title: '',
                        status: 'لم يبدأ',
                        progressPercent: 0,
                        expectedSessionsToAchieve: '',
                        notes: '',
                        activities: createEmptyThreeActivities('rpga'),
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-white text-xs"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Plus className="w-3 h-3" />
                  <span>+ إضافة هدف جديد للخطة الجديدة</span>
                </button>
              </div>
              {renewAddedGoals.map((g, idx) => (
                <div key={g.id} className="border border-slate-200 rounded p-2.5 flex flex-col gap-1.5">
                  <input
                    type="text"
                    value={g.title}
                    onChange={(e) =>
                      setRenewAddedGoals((prev) =>
                        prev.map((it) => (it.id === g.id ? { ...it, title: e.target.value } : it))
                      )
                    }
                    placeholder={`عنوان الهدف الجديد ${idx + 1}...`}
                    className="h-8 px-2 border border-slate-200 rounded"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {g.activities.map((a, aIdx) => (
                      <input
                        key={a.id}
                        type="text"
                        value={a.name}
                        onChange={(e) =>
                          setRenewAddedGoals((prev) =>
                            prev.map((it) =>
                              it.id === g.id
                                ? {
                                    ...it,
                                    activities: it.activities.map((actItem) =>
                                      actItem.id === a.id ? { ...actItem, name: e.target.value } : actItem
                                    ),
                                  }
                                : it
                            )
                          )
                        }
                        placeholder={`نشاط ${aIdx + 1}`}
                        className="h-7 px-2 border border-slate-200 rounded text-[11px]"
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRenewingPlan(null)} className="h-8 px-3 rounded border border-slate-200 text-xs">
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                حفظ الخطة الجديدة المستقلة
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
