import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  ClipboardCheck,
  Copy,
  Edit3,
  Eye,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { normalizeArabic, smartSearch } from '../core/arabicUtils';
import {
  archiveLibraryItem,
  checkImportedTestDuplicate,
  copyActivityToGoal,
  copyProgramToChild,
  copyTestToChild,
  getAllGoalsIndex,
  getTableRecords,
  putTableRecord,
  recordAutofillValue,
  restoreLibraryItem,
  smartAutofill,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { parseImportedTestFile } from '../core/testImporter';
import type {
  ActivityBankRecord,
  AutofillConfirmationRequest,
  BaseEntityRecord,
  ChildProfileRecord,
  ChildRecord,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  GoalOptionItem,
  ImportedTestDraft,
  ProgramCategory,
  ProgramCustomField,
  ProgramGoal,
  ProgramGoalActivity,
  ProgramRatingRecord,
  ProgramStage,
  RehabProgramRecord,
  RehabTestRecord,
  ScreenDefinition,
  TestAnswerOption,
  TestCategory,
  TestQuestion,
  TreatmentPlanRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface LibraryScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  childrenRecords: ChildRecord[];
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

const PROGRAM_CATEGORIES: ProgramCategory[] = [
  'تخاطب',
  'تنمية مهارات',
  'تكامل حسي',
  'علاج وظيفي',
  'صعوبات تعلم',
  'غيره',
];

const TEST_CATEGORIES: TestCategory[] = [
  'تخاطب',
  'تنمية مهارات',
  'ذكاء وقدرات معرفية',
  'تكامل حسي',
  'صعوبات تعلم',
  'سلوكي ونفسي',
  'غيره',
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  screen,
  activeTabId,
  childrenRecords,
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

  const [programs, setPrograms] = useState<RehabProgramRecord[]>([]);
  const [tests, setTests] = useState<RehabTestRecord[]>([]);
  const [activities, setActivities] = useState<ActivityBankRecord[]>([]);
  const [goalsIndex, setGoalsIndex] = useState<GoalOptionItem[]>([]);
  const [programRatings, setProgramRatings] = useState<ProgramRatingRecord[]>([]);
  const [plansList, setPlansList] = useState<TreatmentPlanRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [unifiedSearchQuery, setUnifiedSearchQuery] = useState('');
  const [programSortMode, setProgramSortMode] = useState<'default' | 'most_used' | 'top_rated'>('default');
  const [ratingTargetProgram, setRatingTargetProgram] = useState<RehabProgramRecord | null>(null);
  const [rateSpecialistName, setRateSpecialistName] = useState('');
  const [rateStars, setRateStars] = useState(5);
  const [rateComment, setRateComment] = useState('');

  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreTriggerRef = useRef<HTMLDivElement | null>(null);

  // Activity Bank Filters
  const [activityFilterCategory, setActivityFilterCategory] = useState<string>('all');
  const [activityFilterGoal, setActivityFilterGoal] = useState<string>('all');
  const [activityFilterProgram, setActivityFilterProgram] = useState<string>('all');

  // Archive Filter
  const [archiveFilterType, setArchiveFilterType] = useState<
    'all' | 'programs' | 'tests' | 'activities'
  >('all');

  // --- Program Form / View State ---
  const [programFormOpen, setProgramFormOpen] = useState(false);
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null);
  const [progName, setProgName] = useState('');
  const [progDesc, setProgDesc] = useState('');
  const [progCat, setProgCat] = useState<ProgramCategory>('تخاطب');
  const [progStages, setProgStages] = useState<ProgramStage[]>([]);
  const [progCustomFields, setProgCustomFields] = useState<ProgramCustomField[]>([]);
  const [addingProgFieldOpen, setAddingProgFieldOpen] = useState(false);
  const [newProgFieldLabel, setNewProgFieldLabel] = useState('');
  const [newProgFieldType, setNewProgFieldType] = useState<CustomFieldType>('text');
  const [newProgFieldOptions, setNewProgFieldOptions] = useState('');
  const [newProgFieldScope, setNewProgFieldScope] = useState<'single_program' | 'all_programs'>(
    'single_program'
  );
  const [viewingProgram, setViewingProgram] = useState<RehabProgramRecord | null>(null);

  // --- Test Form / View / Import State ---
  const [testFormOpen, setTestFormOpen] = useState(false);
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [testName, setTestName] = useState('');
  const [testDesc, setTestDesc] = useState('');
  const [testCat, setTestCat] = useState<TestCategory>('تخاطب');
  const [testScoringMethod, setTestScoringMethod] = useState('');
  const [testQuestions, setTestQuestions] = useState<TestQuestion[]>([]);
  const [viewingTest, setViewingTest] = useState<RehabTestRecord | null>(null);

  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [importDraft, setImportDraft] = useState<ImportedTestDraft | null>(null);
  const [duplicateAlertTest, setDuplicateAlertTest] = useState<{
    draft: ImportedTestDraft;
    existingMatch: RehabTestRecord;
  } | null>(null);

  // --- Activity Form / View State ---
  const [activityFormOpen, setActivityFormOpen] = useState(false);
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [actName, setActName] = useState('');
  const [actGoalId, setActGoalId] = useState('');
  const [actCustomGoalTitle, setActCustomGoalTitle] = useState('');
  const [actCat, setActCat] = useState<ProgramCategory>('تخاطب');
  const [actTools, setActTools] = useState('');
  const [actDuration, setActDuration] = useState('');
  const [actMethod, setActMethod] = useState('');
  const [actNotes, setActNotes] = useState('');
  const [viewingActivity, setViewingActivity] = useState<ActivityBankRecord | null>(null);

  // --- Copy Modals ---
  const [copyToChildTarget, setCopyToChildTarget] = useState<{
    kind: 'program' | 'test';
    id: string;
    name: string;
  } | null>(null);
  const [selectedChildIdForCopy, setSelectedChildIdForCopy] = useState('');

  const [copyActivityTarget, setCopyActivityTarget] = useState<ActivityBankRecord | null>(null);
  const [selectedGoalIdForCopy, setSelectedGoalIdForCopy] = useState('');

  useForceCloseModals(() => {
    setViewingProgram(null);
    setViewingTest(null);
    setViewingActivity(null);
    setCopyToChildTarget(null);
    setCopyActivityTarget(null);
    setDuplicateAlertTest(null);
    setRatingTargetProgram(null);
  });

  const loadLibraryData = useCallback(async () => {
    const [progs, tsts, acts, goals, entitiesRows, planRows] = await Promise.all([
      getTableRecords<RehabProgramRecord>('program_library'),
      getTableRecords<RehabTestRecord>('test_library'),
      getTableRecords<ActivityBankRecord>('activity_bank'),
      getAllGoalsIndex(),
      getTableRecords<BaseEntityRecord>('entities'),
      getTableRecords<TreatmentPlanRecord>('plans'),
    ]);
    setPrograms(progs);
    setTests(tsts);
    setActivities(acts);
    setGoalsIndex(goals);
    setProgramRatings(
      (entitiesRows as unknown as ProgramRatingRecord[]).filter(
        (e) => e.recordType === 'program_rating'
      )
    );
    setPlansList(planRows.filter((p) => !p.archived));
  }, []);

  useEffect(() => {
    loadLibraryData();
  }, [loadLibraryData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setSearchQuery('');
  }, [currentTab.id]);

  // Compute real usage counts & average ratings per program
  const programUsageMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of childrenRecords as unknown as ChildProfileRecord[]) {
      const seen = new Set<string>();
      for (const ip of c.independentPrograms ?? []) {
        if (ip.sourceProgramId) seen.add(ip.sourceProgramId);
      }
      seen.forEach((pid) => counts.set(pid, (counts.get(pid) ?? 0) + 1));
    }
    for (const pl of plansList) {
      if (pl.sourceProgramId) {
        counts.set(pl.sourceProgramId, (counts.get(pl.sourceProgramId) ?? 0) + 1);
      }
    }
    return counts;
  }, [childrenRecords, plansList]);

  const programRatingSummaryMap = useMemo(() => {
    const map = new Map<string, { avg: number; count: number }>();
    for (const p of programs) {
      const matching = programRatings.filter((r) => r.programId === p.id);
      if (matching.length > 0) {
        const avg =
          Math.round(
            (matching.reduce((s, r) => s + r.rating, 0) / matching.length) * 10
          ) / 10;
        map.set(p.id, { avg, count: matching.length });
      }
    }
    return map;
  }, [programs, programRatings]);

  const unifiedResults = useMemo(() => {
    if (!unifiedSearchQuery.trim()) return null;
    const pHits = smartSearch(
      programs.filter((p) => !p.archived),
      unifiedSearchQuery,
      (p) => [p.name, p.category, p.description]
    ).map((m) => ({ kind: 'program' as const, item: m.item }));
    const tHits = smartSearch(
      tests.filter((t) => !t.archived),
      unifiedSearchQuery,
      (t) => [t.name, t.category, t.description]
    ).map((m) => ({ kind: 'test' as const, item: m.item }));
    const aHits = smartSearch(
      activities.filter((a) => !a.archived),
      unifiedSearchQuery,
      (a) => [a.name, a.goalTitle, a.category, a.tools, a.executionMethod]
    ).map((m) => ({ kind: 'activity' as const, item: m.item }));
    return [...pHits, ...tHits, ...aHits];
  }, [unifiedSearchQuery, programs, tests, activities]);

  // --- Filtered & Searched Lists ---
  const activePrograms = useMemo(() => {
    let base = programs.filter((p) => !p.archived);
    if (searchQuery.trim()) {
      base = smartSearch(base, searchQuery, (p) => [p.name, p.category, p.description]).map(
        (m) => m.item
      );
    }
    if (programSortMode === 'most_used') {
      base = [...base].sort(
        (a, b) => (programUsageMap.get(b.id) ?? 0) - (programUsageMap.get(a.id) ?? 0)
      );
    } else if (programSortMode === 'top_rated') {
      base = [...base].sort(
        (a, b) =>
          (programRatingSummaryMap.get(b.id)?.avg ?? 0) -
          (programRatingSummaryMap.get(a.id)?.avg ?? 0)
      );
    }
    return base;
  }, [programs, searchQuery, programSortMode, programUsageMap, programRatingSummaryMap]);

  const activeTests = useMemo(() => {
    const base = tests.filter((t) => !t.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (t) => [t.name, t.category, t.description]).map(
      (m) => m.item
    );
  }, [tests, searchQuery]);

  const activeActivities = useMemo(() => {
    let base = activities.filter((a) => !a.archived);
    if (activityFilterCategory !== 'all') {
      base = base.filter((a) => a.category === activityFilterCategory);
    }
    if (activityFilterGoal !== 'all') {
      base = base.filter((a) => a.goalId === activityFilterGoal);
    }
    if (activityFilterProgram !== 'all') {
      base = base.filter((a) => a.programId === activityFilterProgram);
    }
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (a) => [
      a.name,
      a.goalTitle,
      a.category,
      a.tools,
      a.executionMethod,
    ]).map((m) => m.item);
  }, [
    activities,
    activityFilterCategory,
    activityFilterGoal,
    activityFilterProgram,
    searchQuery,
  ]);

  const archivedEntries = useMemo(() => {
    type ArchivedItem =
      | { kind: 'program'; item: RehabProgramRecord }
      | { kind: 'test'; item: RehabTestRecord }
      | { kind: 'activity'; item: ActivityBankRecord };

    const list: ArchivedItem[] = [];
    if (archiveFilterType === 'all' || archiveFilterType === 'programs') {
      programs
        .filter((p) => p.archived)
        .forEach((item) => list.push({ kind: 'program', item }));
    }
    if (archiveFilterType === 'all' || archiveFilterType === 'tests') {
      tests
        .filter((t) => t.archived)
        .forEach((item) => list.push({ kind: 'test', item }));
    }
    if (archiveFilterType === 'all' || archiveFilterType === 'activities') {
      activities
        .filter((a) => a.archived)
        .forEach((item) => list.push({ kind: 'activity', item }));
    }

    if (!searchQuery.trim()) return list;
    return smartSearch(list, searchQuery, (entry) => [
      entry.item.name,
      entry.item.category,
    ]).map((m) => m.item);
  }, [programs, tests, activities, archiveFilterType, searchQuery]);

  const currentListLength =
    currentTab.id === 'programs'
      ? activePrograms.length
      : currentTab.id === 'tests'
        ? activeTests.length
        : currentTab.id === 'activities'
          ? activeActivities.length
          : archivedEntries.length;

  useEffect(() => {
    const el = loadMoreTriggerRef.current;
    if (!el || currentListLength <= visibleLimit) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentListLength));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentListLength, visibleLimit]);

  // --- Program CRUD Handlers ---
  const openNewProgramForm = () => {
    // Inherit any global program fields defined as 'all_programs'
    const sharedFieldsMap = new Map<string, ProgramCustomField>();
    for (const p of programs) {
      for (const cf of p.customFields ?? []) {
        if (cf.scope === 'all_programs' && !sharedFieldsMap.has(cf.label)) {
          sharedFieldsMap.set(cf.label, { ...cf, value: '' });
        }
      }
    }

    setEditingProgramId(null);
    setProgName('');
    setProgDesc('');
    setProgCat('تخاطب');
    setProgStages([]);
    setProgCustomFields(Array.from(sharedFieldsMap.values()));
    setAddingProgFieldOpen(false);
    setProgramFormOpen(true);
  };

  const openEditProgramForm = (program: RehabProgramRecord) => {
    setEditingProgramId(program.id);
    setProgName(program.name);
    setProgDesc(program.description);
    setProgCat(program.category);
    setProgStages(JSON.parse(JSON.stringify(program.stages ?? [])));
    setProgCustomFields(JSON.parse(JSON.stringify(program.customFields ?? [])));
    setAddingProgFieldOpen(false);
    setProgramFormOpen(true);
  };

  const handleAddStage = () => {
    setProgStages((prev) => [
      ...prev,
      { id: uid('stg'), title: '', goals: [] },
    ]);
  };

  const handleAddGoalToStage = (stageId: string) => {
    setProgStages((prev) =>
      prev.map((stg) =>
        stg.id === stageId
          ? {
              ...stg,
              goals: [
                ...stg.goals,
                {
                  id: uid('goal'),
                  title: '',
                  activities: [
                    { id: uid('act'), name: '' },
                    { id: uid('act'), name: '' },
                    { id: uid('act'), name: '' },
                  ],
                },
              ],
            }
          : stg
      )
    );
  };

  const handleAddActivityToProgramGoal = (stageId: string, goalId: string) => {
    setProgStages((prev) =>
      prev.map((stg) =>
        stg.id !== stageId
          ? stg
          : {
              ...stg,
              goals: stg.goals.map((g) =>
                g.id !== goalId
                  ? g
                  : {
                      ...g,
                      activities: [...g.activities, { id: uid('act'), name: '' }],
                    }
              ),
            }
      )
    );
  };

  const handleRemoveActivityFromProgramGoal = (
    stageId: string,
    goalId: string,
    actId: string
  ) => {
    setProgStages((prev) =>
      prev.map((stg) =>
        stg.id !== stageId
          ? stg
          : {
              ...stg,
              goals: stg.goals.map((g) =>
                g.id !== goalId
                  ? g
                  : {
                      ...g,
                      activities: g.activities.filter((a) => a.id !== actId),
                    }
              ),
            }
      )
    );
  };

  const handleAddProgramCustomField = () => {
    const trimmed = newProgFieldLabel.trim();
    if (!trimmed) {
      onNotify('يرجى إدخال اسم الحقل الجديد.');
      return;
    }
    const parsedOptions =
      newProgFieldType === 'select'
        ? newProgFieldOptions
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    if (newProgFieldType === 'select' && (!parsedOptions || parsedOptions.length === 0)) {
      onNotify('يرجى إدخال خيارات القائمة المنسدلة.');
      return;
    }

    const newField: ProgramCustomField = {
      id: uid('pcf'),
      label: trimmed,
      type: newProgFieldType,
      options: parsedOptions,
      value: '',
      scope: newProgFieldScope,
    };

    setProgCustomFields((prev) => [...prev, newField]);
    setNewProgFieldLabel('');
    setNewProgFieldOptions('');
    setAddingProgFieldOpen(false);
    onNotify('تمت إضافة الحقل الجديد بدون حذف أي حقول سابقة.');
  };

  const handleSaveProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = progName.trim();
    if (!trimmedName) {
      onNotify('يرجى إدخال اسم البرنامج كاملاً.');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingProgramId
      ? programs.find((p) => p.id === editingProgramId)
      : undefined;

    const cleanedStages: ProgramStage[] = progStages.map((s, sIdx) => ({
      ...s,
      title: s.title.trim() || `المرحلة ${sIdx + 1}`,
      goals: s.goals.map((g, gIdx) => ({
        ...g,
        title: g.title.trim() || `الهدف ${gIdx + 1}`,
        activities: g.activities
          .filter((a) => a.name.trim() !== '')
          .map((a) => ({ ...a, name: a.name.trim() })),
      })),
    }));

    const record: RehabProgramRecord = {
      id: existing?.id ?? uid('prog'),
      name: trimmedName,
      description: progDesc.trim(),
      category: progCat,
      stages: cleanedStages,
      customFields: progCustomFields,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('program_library', record);

    // Propagate any 'all_programs' custom fields to other existing programs without deleting old fields
    const allProgFields = progCustomFields.filter((f) => f.scope === 'all_programs');
    if (allProgFields.length > 0) {
      for (const other of programs) {
        if (other.id === record.id) continue;
        const existingLabels = new Set((other.customFields ?? []).map((f) => f.label));
        const missing = allProgFields
          .filter((f) => !existingLabels.has(f.label))
          .map((f) => ({ ...f, id: uid('pcf'), value: '' }));
        if (missing.length > 0) {
          await putTableRecord('program_library', {
            ...other,
            customFields: [...(other.customFields ?? []), ...missing],
            updatedAt: now,
          });
        }
      }
    }

    recordAutofillValue('lib_program_name', trimmedName);
    if (progDesc.trim()) {
      recordAutofillValue('lib_program_desc', progDesc.trim());
    }

    setProgramFormOpen(false);
    await loadLibraryData();
    await onRefreshDatabaseSummary();
    onNotify(editingProgramId ? 'تم تحديث بيانات البرنامج.' : 'تمت إضافة البرنامج إلى المكتبة العامة.');
  };

  // --- Test CRUD & Import Handlers ---
  const openNewTestForm = () => {
    setEditingTestId(null);
    setTestName('');
    setTestDesc('');
    setTestCat('تخاطب');
    setTestScoringMethod('');
    setTestQuestions([]);
    setTestFormOpen(true);
  };

  const openEditTestForm = (test: RehabTestRecord) => {
    setEditingTestId(test.id);
    setTestName(test.name);
    setTestDesc(test.description);
    setTestCat(test.category);
    setTestScoringMethod(test.scoringMethod);
    setTestQuestions(JSON.parse(JSON.stringify(test.questions ?? [])));
    setTestFormOpen(true);
  };

  const handleAddQuestion = (target: 'form' | 'import') => {
    const newQ: TestQuestion = {
      id: uid('q'),
      text: '',
      options: [
        {
          id: uid('opt'),
          label: '',
          score: 0,
          mentalAgeEquivalent: '',
          interpretation: '',
        },
      ],
    };
    if (target === 'form') {
      setTestQuestions((prev) => [...prev, newQ]);
    } else if (importDraft) {
      setImportDraft({ ...importDraft, questions: [...importDraft.questions, newQ] });
    }
  };

  const handleAddOption = (qId: string, target: 'form' | 'import') => {
    const newOpt: TestAnswerOption = {
      id: uid('opt'),
      label: '',
      score: 0,
      mentalAgeEquivalent: '',
      interpretation: '',
    };
    if (target === 'form') {
      setTestQuestions((prev) =>
        prev.map((q) => (q.id === qId ? { ...q, options: [...q.options, newOpt] } : q))
      );
    } else if (importDraft) {
      setImportDraft({
        ...importDraft,
        questions: importDraft.questions.map((q) =>
          q.id === qId ? { ...q, options: [...q.options, newOpt] } : q
        ),
      });
    }
  };

  const handleSaveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = testName.trim();
    if (!trimmedName) {
      onNotify('يرجى إدخال اسم الاختبار كاملاً.');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingTestId
      ? tests.find((t) => t.id === editingTestId)
      : undefined;

    const cleanedQuestions = testQuestions.map((q, idx) => ({
      ...q,
      text: q.text.trim() || `سؤال ${idx + 1}`,
      options: q.options.map((o, oIdx) => ({
        ...o,
        label: o.label.trim() || `خيار ${oIdx + 1}`,
      })),
    }));

    const record: RehabTestRecord = {
      id: existing?.id ?? uid('tst'),
      name: trimmedName,
      description: testDesc.trim(),
      category: testCat,
      questionCount: cleanedQuestions.length,
      scoringMethod: testScoringMethod.trim(),
      questions: cleanedQuestions,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('test_library', record);
    recordAutofillValue('lib_test_name', trimmedName);
    if (testScoringMethod.trim()) {
      recordAutofillValue('lib_test_scoring', testScoringMethod.trim());
    }

    setTestFormOpen(false);
    await loadLibraryData();
    await onRefreshDatabaseSummary();
    onNotify(editingTestId ? 'تم تحديث الاختبار بنجاح.' : 'تم حفظ الاختبار في المكتبة العامة.');
  };

  const handleImportTestFileSelect = async (file: File | null) => {
    if (!file) return;
    try {
      const draft = await parseImportedTestFile(file);
      setImportDraft(draft);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر قراءة الملف المستورد.');
    }
  };

  const finalizeSaveImportedTest = async (
    draft: ImportedTestDraft,
    mode: 'new_copy' | 'overwrite_existing',
    existingId?: string
  ) => {
    const now = new Date().toISOString();
    const existing = existingId ? tests.find((t) => t.id === existingId) : undefined;
    const cleanedQuestions = draft.questions.map((q, idx) => ({
      ...q,
      text: q.text.trim() || `سؤال ${idx + 1}`,
      options: q.options.map((o, oIdx) => ({
        ...o,
        label: o.label.trim() || `خيار ${oIdx + 1}`,
      })),
    }));

    const finalName =
      mode === 'new_copy' && existing
        ? `${draft.name.trim()} (نسخة مستوردة)`
        : draft.name.trim();

    const record: RehabTestRecord = {
      id: mode === 'overwrite_existing' && existing ? existing.id : uid('tst'),
      name: finalName,
      description: draft.description.trim(),
      category: draft.category,
      questionCount: cleanedQuestions.length,
      scoringMethod: draft.scoringMethod.trim(),
      questions: cleanedQuestions,
      archived: false,
      createdAt: mode === 'overwrite_existing' && existing ? existing.createdAt : now,
      updatedAt: now,
    };

    await putTableRecord('test_library', record);
    setImportDraft(null);
    setDuplicateAlertTest(null);
    await loadLibraryData();
    await onRefreshDatabaseSummary();
    onNotify('تم حفظ الاختبار المستورد في المكتبة العامة بنجاح.');
  };

  const handleSubmitImportedPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importDraft) return;
    if (!importDraft.name.trim()) {
      onNotify('يرجى إدخال اسم الاختبار المستورد.');
      return;
    }

    // Rule 17: Duplicate check before saving imported test
    const dupCheck = checkImportedTestDuplicate(importDraft.name, tests);
    if (dupCheck.isDuplicate) {
      const matched = tests.find(
        (t) => normalizeArabic(t.name) === normalizeArabic(importDraft.name)
      );
      if (matched) {
        setDuplicateAlertTest({ draft: importDraft, existingMatch: matched });
        return;
      }
    }

    await finalizeSaveImportedTest(importDraft, 'new_copy');
  };

  // --- Activity Bank CRUD Handlers ---
  const openNewActivityForm = () => {
    setEditingActivityId(null);
    setActName('');
    setActGoalId(goalsIndex[0]?.id ?? '');
    setActCustomGoalTitle('');
    setActCat('تخاطب');
    setActTools('');
    setActDuration('');
    setActMethod('');
    setActNotes('');
    setActivityFormOpen(true);
  };

  const openEditActivityForm = (act: ActivityBankRecord) => {
    setEditingActivityId(act.id);
    setActName(act.name);
    setActGoalId(act.goalId);
    setActCustomGoalTitle(act.goalId ? '' : act.goalTitle);
    setActCat(act.category);
    setActTools(act.tools);
    setActDuration(act.duration);
    setActMethod(act.executionMethod);
    setActNotes(act.notes);
    setActivityFormOpen(true);
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = actName.trim();
    if (!trimmedName) {
      onNotify('يرجى إدخال اسم النشاط كاملاً.');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingActivityId
      ? activities.find((a) => a.id === editingActivityId)
      : undefined;

    let resolvedGoalId = actGoalId;
    let resolvedGoalTitle = '';
    let resolvedProgramId: string | undefined;
    let resolvedProgramName: string | undefined;

    const matchedGoal = goalsIndex.find((g) => g.id === actGoalId);
    if (matchedGoal) {
      resolvedGoalTitle = matchedGoal.title;
      resolvedProgramId = matchedGoal.programId;
      resolvedProgramName = matchedGoal.programName;
    } else if (actCustomGoalTitle.trim()) {
      // Create a real goal entry in the `goals` table if none existed yet
      resolvedGoalId = uid('goal');
      resolvedGoalTitle = actCustomGoalTitle.trim();
      await putTableRecord('goals', {
        id: resolvedGoalId,
        title: resolvedGoalTitle,
        activities: [],
        createdAt: now,
        updatedAt: now,
      });
    }

    const record: ActivityBankRecord = {
      id: existing?.id ?? uid('actb'),
      name: trimmedName,
      goalId: resolvedGoalId,
      goalTitle: resolvedGoalTitle,
      programId: resolvedProgramId,
      programName: resolvedProgramName,
      category: actCat,
      tools: actTools.trim(),
      duration: actDuration.trim(),
      executionMethod: actMethod.trim(),
      notes: actNotes.trim(),
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('activity_bank', record);
    recordAutofillValue('lib_activity_name', trimmedName);
    if (actTools.trim()) recordAutofillValue('lib_activity_tools', actTools.trim());

    setActivityFormOpen(false);
    await loadLibraryData();
    await onRefreshDatabaseSummary();
    onNotify(editingActivityId ? 'تم تحديث النشاط بنجاح.' : 'تمت إضافة النشاط إلى بنك الأنشطة.');
  };

  // --- Archive / Restore Handlers ---
  const handleArchiveItem = async (
    table: 'program_library' | 'test_library' | 'activity_bank',
    id: string
  ) => {
    await archiveLibraryItem(table, id);
    await loadLibraryData();
    await onRefreshDatabaseSummary();
    onNotify('تم نقل العنصر إلى الأرشيف (بدون حذف نهائي).');
  };

  const handleRestoreItem = async (
    table: 'program_library' | 'test_library' | 'activity_bank',
    id: string
  ) => {
    await restoreLibraryItem(table, id);
    await loadLibraryData();
    await onRefreshDatabaseSummary();
    onNotify('تمت استعادة العنصر إلى المكتبة النشطة.');
  };

  // --- Copy Handlers ---
  const handleConfirmCopyToChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copyToChildTarget || !selectedChildIdForCopy) return;

    const res =
      copyToChildTarget.kind === 'program'
        ? await copyProgramToChild(copyToChildTarget.id, selectedChildIdForCopy)
        : await copyTestToChild(copyToChildTarget.id, selectedChildIdForCopy);

    onNotify(res.message);
    if (res.success) {
      setCopyToChildTarget(null);
      setSelectedChildIdForCopy('');
      await onRefreshDatabaseSummary();
    }
  };

  const handleConfirmCopyActivityToGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copyActivityTarget || !selectedGoalIdForCopy) return;
    const res = await copyActivityToGoal(copyActivityTarget.id, selectedGoalIdForCopy);
    onNotify(res.message);
    if (res.success) {
      setCopyActivityTarget(null);
      setSelectedGoalIdForCopy('');
      await loadLibraryData();
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Screen Header & Multi-Tab Bar */}
      <div className="flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات المكتبة العامة"
        >
          {screen.tabs.map((tab) => {
            const isTabActive = tab.id === currentTab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isTabActive}
                onClick={() => onSelectTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isTabActive
                    ? 'text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900'
                }`}
                style={
                  isTabActive ? { backgroundColor: 'var(--color-primary)' } : undefined
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Search Bar across All Library (Programs + Tests + Activities) */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col gap-2">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={unifiedSearchQuery}
            onChange={(e) => setUnifiedSearchQuery(e.target.value)}
            placeholder="بحث موحد في كل المكتبة (البرامج + الاختبارات + بنك الأنشطة معاً)..."
            className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
          />
        </div>
        {unifiedResults !== null && (
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>نتائج البحث الموحد ({unifiedResults.length})</span>
              <button
                type="button"
                onClick={() => setUnifiedSearchQuery('')}
                className="text-slate-500 hover:text-slate-800"
              >
                مسح البحث
              </button>
            </div>
            {unifiedResults.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد نتائج مطابقة في المكتبة</p>
            ) : (
              <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                {unifiedResults.slice(0, 20).map((hit) => (
                  <div
                    key={`${hit.kind}_${hit.item.id}`}
                    className="border border-slate-200 rounded p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-bold text-slate-900 full-name-display">
                        {hit.item.name}
                      </span>
                      <span className="text-slate-500">
                        {hit.kind === 'program'
                          ? 'برنامج تأهيلي'
                          : hit.kind === 'test'
                            ? 'اختبار / مقياس'
                            : 'نشاط'}{' '}
                        · {hit.item.category}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (hit.kind === 'program') setViewingProgram(hit.item);
                        else if (hit.kind === 'test') setViewingTest(hit.item);
                        else setViewingActivity(hit.item);
                      }}
                      className="h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700 shrink-0"
                    >
                      عرض
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Tab 1: برامج التأهيل */}
      {currentTab.id === 'programs' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث ذكي في البرامج (يتحمل الأخطاء الإملائية)..."
                className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
              />
            </div>

            <select
              value={programSortMode}
              onChange={(e) =>
                setProgramSortMode(e.target.value as 'default' | 'most_used' | 'top_rated')
              }
              aria-label="ترتيب البرامج"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
            >
              <option value="default">الترتيب الافتراضي</option>
              <option value="most_used">الأكثر استخداماً</option>
              <option value="top_rated">الأعلى تقييماً</option>
            </select>

            <button
              type="button"
              onClick={openNewProgramForm}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ إضافة برنامج جديد</span>
            </button>
          </div>

          {programFormOpen && (
            <form
              onSubmit={handleSaveProgram}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingProgramId ? 'تعديل برنامج تأهيلي' : 'إضافة برنامج تأهيلي جديد'}
                </h2>
                <button
                  type="button"
                  onClick={() => setProgramFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                  aria-label="إغلاق نموذج البرنامج"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    اسم البرنامج كاملاً (مثال: بورتاج، لوفاس، نمائي، تكامل حسي، صعوبات تعلم، برامج تخاطب)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const res = smartAutofill(
                        'lib_program_name',
                        'اسم البرنامج',
                        progName,
                        onRequestAutofillConfirm,
                        (val) => setProgName(val)
                      );
                      if (res.status === 'no_history') {
                        onNotify('لا توجد بيانات محفوظة للملء التلقائي لهذا الحقل بعد.');
                      }
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>ملء تلقائي</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={progName}
                  onChange={(e) => setProgName(e.target.value)}
                  placeholder="أدخل الاسم الكامل للبرنامج"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الفئة</label>
                <select
                  value={progCat}
                  onChange={(e) => setProgCat(e.target.value as ProgramCategory)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                >
                  {PROGRAM_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">الوصف</label>
                  <button
                    type="button"
                    onClick={() => {
                      const res = smartAutofill(
                        'lib_program_desc',
                        'وصف البرنامج',
                        progDesc,
                        onRequestAutofillConfirm,
                        (val) => setProgDesc(val)
                      );
                      if (res.status === 'no_history') {
                        onNotify('لا توجد بيانات محفوظة للملء التلقائي لهذا الحقل بعد.');
                      }
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>ملء تلقائي</span>
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={progDesc}
                  onChange={(e) => setProgDesc(e.target.value)}
                  placeholder="وصف مختصر لأهداف ونطاق البرنامج"
                  className="p-2.5 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              {/* Stages -> Goals -> 3 Activities Hierarchy */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    المراحل والأهداف والأنشطة
                  </span>
                  <button
                    type="button"
                    onClick={handleAddStage}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>إضافة مرحلة</span>
                  </button>
                </div>

                {progStages.map((stage, sIdx) => (
                  <div
                    key={stage.id}
                    className="border border-slate-200 rounded-md p-3 flex flex-col gap-2.5 bg-slate-50/50"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={stage.title}
                        onChange={(e) =>
                          setProgStages((prev) =>
                            prev.map((st) =>
                              st.id === stage.id ? { ...st, title: e.target.value } : st
                            )
                          )
                        }
                        placeholder={`اسم المرحلة ${sIdx + 1}`}
                        className="flex-1 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddGoalToStage(stage.id)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>إضافة هدف</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setProgStages((prev) => prev.filter((st) => st.id !== stage.id))
                        }
                        className="h-8 px-2 rounded border border-slate-200 text-red-600 hover:bg-red-50"
                        aria-label="حذف المرحلة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {stage.goals.map((goal, gIdx) => (
                      <div
                        key={goal.id}
                        className="border border-slate-200 rounded p-2.5 bg-white flex flex-col gap-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={goal.title}
                            onChange={(e) =>
                              setProgStages((prev) =>
                                prev.map((st) =>
                                  st.id !== stage.id
                                    ? st
                                    : {
                                        ...st,
                                        goals: st.goals.map((gl) =>
                                          gl.id === goal.id
                                            ? { ...gl, title: e.target.value }
                                            : gl
                                        ),
                                      }
                                )
                              )
                            }
                            placeholder={`عنوان الهدف ${gIdx + 1}`}
                            className="flex-1 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleAddActivityToProgramGoal(stage.id, goal.id)
                            }
                            className="inline-flex items-center gap-1 h-8 px-2 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-700 shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            <span>إضافة نشاط</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setProgStages((prev) =>
                                prev.map((st) =>
                                  st.id !== stage.id
                                    ? st
                                    : {
                                        ...st,
                                        goals: st.goals.filter((gl) => gl.id !== goal.id),
                                      }
                                )
                              )
                            }
                            className="h-8 px-2 rounded border border-slate-200 text-red-600 hover:bg-red-50"
                            aria-label="حذف الهدف"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="flex flex-col gap-1.5 pr-2">
                          {goal.activities.map((act, aIdx) => (
                            <div key={act.id} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={act.name}
                                onChange={(e) =>
                                  setProgStages((prev) =>
                                    prev.map((st) =>
                                      st.id !== stage.id
                                        ? st
                                        : {
                                            ...st,
                                            goals: st.goals.map((gl) =>
                                              gl.id !== goal.id
                                                ? gl
                                                : {
                                                    ...gl,
                                                    activities: gl.activities.map((ac) =>
                                                      ac.id === act.id
                                                        ? { ...ac, name: e.target.value }
                                                        : ac
                                                    ),
                                                  }
                                            ),
                                          }
                                    )
                                  )
                                }
                                placeholder={`نشاط ${aIdx + 1}`}
                                className="flex-1 h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveActivityFromProgramGoal(
                                    stage.id,
                                    goal.id,
                                    act.id
                                  )
                                }
                                className="h-8 px-2 rounded border border-slate-200 text-red-600 hover:bg-red-50"
                                aria-label="حذف النشاط"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Program-level Custom Fields (+ إضافة حقل) */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">حقول إضافية للبرنامج</span>
                  <button
                    type="button"
                    onClick={() => setAddingProgFieldOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ إضافة حقل</span>
                  </button>
                </div>

                {addingProgFieldOpen && (
                  <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-2">
                    <input
                      type="text"
                      value={newProgFieldLabel}
                      onChange={(e) => setNewProgFieldLabel(e.target.value)}
                      placeholder="اسم الحقل الجديد"
                      className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                    />
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={newProgFieldType}
                        onChange={(e) =>
                          setNewProgFieldType(e.target.value as CustomFieldType)
                        }
                        className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                      >
                        <option value="text">نص</option>
                        <option value="number">رقم</option>
                        <option value="date">تاريخ</option>
                        <option value="select">قائمة منسدلة</option>
                        <option value="image">صورة</option>
                      </select>
                      <select
                        value={newProgFieldScope}
                        onChange={(e) =>
                          setNewProgFieldScope(
                            e.target.value as 'single_program' | 'all_programs'
                          )
                        }
                        className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                      >
                        <option value="single_program">لهذا البرنامج فقط</option>
                        <option value="all_programs">لكل البرامج</option>
                      </select>
                    </div>
                    {newProgFieldType === 'select' && (
                      <input
                        type="text"
                        value={newProgFieldOptions}
                        onChange={(e) => setNewProgFieldOptions(e.target.value)}
                        placeholder="خيارات القائمة مفصولة بفاصلة"
                        className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                      />
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAddingProgFieldOpen(false)}
                        className="h-7 px-2.5 rounded border border-slate-200 bg-white text-xs text-slate-600"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        onClick={handleAddProgramCustomField}
                        className="h-7 px-3 rounded text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        إدراج الحقل
                      </button>
                    </div>
                  </div>
                )}

                {progCustomFields.map((cf) => (
                  <div
                    key={cf.id}
                    className="border border-slate-200 rounded p-2.5 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{cf.label}</span>
                      <span className="text-slate-500">
                        {cf.scope === 'all_programs' ? 'لكل البرامج' : 'لهذا البرنامج'}
                      </span>
                    </div>
                    {cf.type === 'select' ? (
                      <select
                        value={cf.value}
                        onChange={(e) =>
                          setProgCustomFields((prev) =>
                            prev.map((item) =>
                              item.id === cf.id ? { ...item, value: e.target.value } : item
                            )
                          )
                        }
                        className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                      >
                        <option value="">اختر...</option>
                        {(cf.options ?? []).map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : cf.type === 'image' ? (
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === 'string') {
                              const imgVal = reader.result;
                              setProgCustomFields((prev) =>
                                prev.map((item) =>
                                  item.id === cf.id ? { ...item, value: imgVal } : item
                                )
                              );
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                        className="text-xs text-slate-600"
                      />
                    ) : (
                      <input
                        type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                        value={cf.value}
                        onChange={(e) =>
                          setProgCustomFields((prev) =>
                            prev.map((item) =>
                              item.id === cf.id ? { ...item, value: e.target.value } : item
                            )
                          )
                        }
                        className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProgramFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {editingProgramId ? 'حفظ التعديلات' : 'حفظ البرنامج'}
                </button>
              </div>
            </form>
          )}

          {/* Vertical Program Cards */}
          {activePrograms.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activePrograms.slice(0, visibleLimit).map((prog) => {
                const usageCount = programUsageMap.get(prog.id) ?? 0;
                const ratingInfo = programRatingSummaryMap.get(prog.id);
                return (
                  <article
                    key={prog.id}
                    className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    {/* Line 1: Small icon + Full program name */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <BookOpen
                          className="w-4 h-4 mt-0.5 shrink-0"
                          style={{ color: 'var(--color-primary)' }}
                        />
                        <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                          {prog.name}
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] tabular-nums">
                        {usageCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                            <TrendingUp className="w-3 h-3" />
                            مستخدم {usageCount} مرة
                          </span>
                        )}
                        {ratingInfo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                            {ratingInfo.avg}/5 ({ratingInfo.count})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Line 2: Category & Description */}
                    <p className="text-xs text-slate-600 full-name-display">
                      {prog.category}
                      {prog.description ? ` · ${prog.description}` : ''}
                    </p>

                    {/* Line 3: Compact action buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewingProgram(prog)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Eye className="w-3 h-3" />
                        <span>عرض</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditProgramForm(prog)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRateSpecialistName('');
                          setRateStars(5);
                          setRateComment('');
                          setRatingTargetProgram(prog);
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Star className="w-3 h-3" />
                        <span>تقييم</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchiveItem('program_library', prog.id)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Archive className="w-3 h-3" />
                        <span>أرشفة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCopyToChildTarget({ kind: 'program', id: prog.id, name: prog.name });
                          setSelectedChildIdForCopy(childrenRecords[0]?.id ?? '');
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <Copy className="w-3 h-3" />
                        <span>نسخ لطفل</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: اختبارات ومقاييس */}
      {currentTab.id === 'tests' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث ذكي في الاختبارات والمقاييس..."
                className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => importFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد اختبار</span>
              </button>
              <input
                ref={importFileInputRef}
                type="file"
                accept=".doc,.docx,.xls,.xlsx,.csv,.tsv,.pdf,.json,.txt,image/*"
                onChange={(e) => {
                  handleImportTestFileSelect(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
                className="hidden"
              />

              <button
                type="button"
                onClick={openNewTestForm}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ إضافة اختبار جديد</span>
              </button>
            </div>
          </div>

          {/* Import Preview & Editor before saving */}
          {importDraft && (
            <form
              onSubmit={handleSubmitImportedPreview}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-sm font-bold text-slate-900">
                    معاينة وتعديل الاختبار المستورد قبل الحفظ
                  </h2>
                  <span className="text-xs text-slate-500">
                    الملف المصدر: {importDraft.sourceFileName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setImportDraft(null)}
                  className="text-slate-400 hover:text-slate-700"
                  aria-label="إلغاء الاستيراد"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {importDraft.imagePreviewDataUrl && (
                <div className="border border-slate-200 rounded p-2 bg-slate-50">
                  <img
                    src={importDraft.imagePreviewDataUrl}
                    alt={importDraft.sourceFileName}
                    className="max-h-64 object-contain mx-auto rounded"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">اسم الاختبار كاملاً</label>
                <input
                  type="text"
                  value={importDraft.name}
                  onChange={(e) =>
                    setImportDraft({ ...importDraft, name: e.target.value })
                  }
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الفئة</label>
                <select
                  value={importDraft.category}
                  onChange={(e) =>
                    setImportDraft({
                      ...importDraft,
                      category: e.target.value as TestCategory,
                    })
                  }
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {TEST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الوصف وطريقة التصحيح</label>
                <input
                  type="text"
                  value={importDraft.scoringMethod}
                  onChange={(e) =>
                    setImportDraft({ ...importDraft, scoringMethod: e.target.value })
                  }
                  placeholder="طريقة التصحيح"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    الأسئلة المستخرجة ({importDraft.questions.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('import')}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>إضافة سؤال</span>
                  </button>
                </div>

                {importDraft.questions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="border border-slate-200 rounded p-3 flex flex-col gap-2 bg-slate-50/40"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={q.text}
                        onChange={(e) =>
                          setImportDraft({
                            ...importDraft,
                            questions: importDraft.questions.map((item) =>
                              item.id === q.id ? { ...item, text: e.target.value } : item
                            ),
                          })
                        }
                        placeholder={`نص السؤال ${qIdx + 1}`}
                        className="flex-1 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddOption(q.id, 'import')}
                        className="h-8 px-2 rounded border border-slate-200 bg-white text-[11px] text-slate-700 shrink-0"
                      >
                        + خيار
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setImportDraft({
                            ...importDraft,
                            questions: importDraft.questions.filter((item) => item.id !== q.id),
                          })
                        }
                        className="h-8 px-2 rounded border border-slate-200 text-red-600 hover:bg-red-50"
                        aria-label="حذف السؤال"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {q.options.map((opt) => (
                      <div
                        key={opt.id}
                        className="border border-slate-200 rounded p-2 bg-white flex flex-col gap-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) =>
                              setImportDraft({
                                ...importDraft,
                                questions: importDraft.questions.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id ? { ...o, label: e.target.value } : o
                                        ),
                                      }
                                ),
                              })
                            }
                            placeholder="نص الخيار"
                            className="flex-1 min-w-[140px] h-8 px-2 text-xs border border-slate-200 rounded"
                          />
                          <input
                            type="number"
                            value={opt.score}
                            onChange={(e) =>
                              setImportDraft({
                                ...importDraft,
                                questions: importDraft.questions.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, score: Number(e.target.value) }
                                            : o
                                        ),
                                      }
                                ),
                              })
                            }
                            placeholder="الدرجة"
                            className="w-20 h-8 px-2 text-xs font-mono-tabular border border-slate-200 rounded"
                          />
                          <input
                            type="text"
                            value={opt.mentalAgeEquivalent}
                            onChange={(e) =>
                              setImportDraft({
                                ...importDraft,
                                questions: importDraft.questions.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, mentalAgeEquivalent: e.target.value }
                                            : o
                                        ),
                                      }
                                ),
                              })
                            }
                            placeholder="العمر العقلي المكافئ"
                            className="w-36 h-8 px-2 text-xs border border-slate-200 rounded"
                          />
                          <input
                            type="text"
                            value={opt.interpretation}
                            onChange={(e) =>
                              setImportDraft({
                                ...importDraft,
                                questions: importDraft.questions.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, interpretation: e.target.value }
                                            : o
                                        ),
                                      }
                                ),
                              })
                            }
                            placeholder="التفسير"
                            className="flex-1 min-w-[140px] h-8 px-2 text-xs border border-slate-200 rounded"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportDraft(null)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs font-medium text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  اعتماد وحفظ في المكتبة العامة
                </button>
              </div>
            </form>
          )}

          {/* Add / Edit Manual Test Form */}
          {testFormOpen && (
            <form
              onSubmit={handleSaveTest}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingTestId ? 'تعديل اختبار / مقياس' : 'إضافة اختبار أو مقياس جديد'}
                </h2>
                <button
                  type="button"
                  onClick={() => setTestFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">اسم الاختبار كاملاً</label>
                  <button
                    type="button"
                    onClick={() => {
                      const res = smartAutofill(
                        'lib_test_name',
                        'اسم الاختبار',
                        testName,
                        onRequestAutofillConfirm,
                        (val) => setTestName(val)
                      );
                      if (res.status === 'no_history') {
                        onNotify('لا توجد بيانات محفوظة للملء التلقائي لهذا الحقل بعد.');
                      }
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>ملء تلقائي</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={testName}
                  onChange={(e) => setTestName(e.target.value)}
                  placeholder="أدخل اسم الاختبار كاملاً"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الفئة</label>
                <select
                  value={testCat}
                  onChange={(e) => setTestCat(e.target.value as TestCategory)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {TEST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الوصف</label>
                <textarea
                  rows={2}
                  value={testDesc}
                  onChange={(e) => setTestDesc(e.target.value)}
                  placeholder="وصف الاختبار والفئة العمرية المستهدفة"
                  className="p-2.5 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">طريقة التصحيح</label>
                <input
                  type="text"
                  value={testScoringMethod}
                  onChange={(e) => setTestScoringMethod(e.target.value)}
                  placeholder="مثال: جمع الدرجات الخام وتحويلها لعمر عقلي"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    أسئلة الاختبار (العدد الفعلي: {testQuestions.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddQuestion('form')}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>إضافة سؤال</span>
                  </button>
                </div>

                {testQuestions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="border border-slate-200 rounded p-3 flex flex-col gap-2 bg-slate-50/40"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={q.text}
                        onChange={(e) =>
                          setTestQuestions((prev) =>
                            prev.map((item) =>
                              item.id === q.id ? { ...item, text: e.target.value } : item
                            )
                          )
                        }
                        placeholder={`نص السؤال ${qIdx + 1}`}
                        className="flex-1 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddOption(q.id, 'form')}
                        className="h-8 px-2.5 rounded border border-slate-200 bg-white text-xs text-slate-700 shrink-0"
                      >
                        + خيار إجابة
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTestQuestions((prev) => prev.filter((item) => item.id !== q.id))
                        }
                        className="h-8 px-2 rounded border border-slate-200 text-red-600 hover:bg-red-50"
                        aria-label="حذف السؤال"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {q.options.map((opt, oIdx) => (
                      <div
                        key={opt.id}
                        className="border border-slate-200 rounded p-2 bg-white flex flex-col gap-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) =>
                              setTestQuestions((prev) =>
                                prev.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id ? { ...o, label: e.target.value } : o
                                        ),
                                      }
                                )
                              )
                            }
                            placeholder={`خيار ${oIdx + 1}`}
                            className="flex-1 min-w-[140px] h-8 px-2 text-xs border border-slate-200 rounded"
                          />
                          <input
                            type="number"
                            value={opt.score}
                            onChange={(e) =>
                              setTestQuestions((prev) =>
                                prev.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, score: Number(e.target.value) }
                                            : o
                                        ),
                                      }
                                )
                              )
                            }
                            placeholder="الدرجة"
                            className="w-20 h-8 px-2 text-xs font-mono-tabular border border-slate-200 rounded"
                          />
                          <input
                            type="text"
                            value={opt.mentalAgeEquivalent}
                            onChange={(e) =>
                              setTestQuestions((prev) =>
                                prev.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, mentalAgeEquivalent: e.target.value }
                                            : o
                                        ),
                                      }
                                )
                              )
                            }
                            placeholder="العمر العقلي المكافئ"
                            className="w-36 h-8 px-2 text-xs border border-slate-200 rounded"
                          />
                          <input
                            type="text"
                            value={opt.interpretation}
                            onChange={(e) =>
                              setTestQuestions((prev) =>
                                prev.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, interpretation: e.target.value }
                                            : o
                                        ),
                                      }
                                )
                              )
                            }
                            placeholder="التفسير"
                            className="flex-1 min-w-[140px] h-8 px-2 text-xs border border-slate-200 rounded"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setTestQuestions((prev) =>
                                prev.map((item) =>
                                  item.id !== q.id
                                    ? item
                                    : {
                                        ...item,
                                        options: item.options.filter((o) => o.id !== opt.id),
                                      }
                                )
                              )
                            }
                            className="h-8 px-2 rounded border border-slate-200 text-red-600 hover:bg-red-50"
                            aria-label="حذف الخيار"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTestFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs font-medium text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {editingTestId ? 'حفظ التعديلات' : 'حفظ الاختبار'}
                </button>
              </div>
            </form>
          )}

          {/* Vertical Test Cards */}
          {activeTests.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activeTests.slice(0, visibleLimit).map((tst) => (
                <article
                  key={tst.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <ClipboardCheck
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {tst.name}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 tabular-nums">
                    {tst.category} ·{' '}
                    {tst.questions.length > 0
                      ? `${tst.questions.length} سؤال`
                      : 'بدون أسئلة مضافة بعد'}
                    {tst.description ? ` · ${tst.description}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingTest(tst)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTestForm(tst)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchiveItem('test_library', tst.id)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Archive className="w-3 h-3" />
                      <span>أرشفة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCopyToChildTarget({ kind: 'test', id: tst.id, name: tst.name });
                        setSelectedChildIdForCopy(childrenRecords[0]?.id ?? '');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <Copy className="w-3 h-3" />
                      <span>نسخ لطفل</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: بنك الأنشطة */}
      {currentTab.id === 'activities' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث ذكي في بنك الأنشطة..."
                  className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
                />
              </div>

              <button
                type="button"
                onClick={openNewActivityForm}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ إضافة نشاط جديد</span>
              </button>
            </div>

            {/* Filters: الفئة - الهدف - البرنامج */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activityFilterCategory}
                onChange={(e) => setActivityFilterCategory(e.target.value)}
                aria-label="تصفية حسب الفئة"
                className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="all">كل الفئات</option>
                {PROGRAM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={activityFilterGoal}
                onChange={(e) => setActivityFilterGoal(e.target.value)}
                aria-label="تصفية حسب الهدف"
                className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="all">كل الأهداف</option>
                {goalsIndex.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>

              <select
                value={activityFilterProgram}
                onChange={(e) => setActivityFilterProgram(e.target.value)}
                aria-label="تصفية حسب البرنامج"
                className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="all">كل البرامج</option>
                {programs
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {activityFormOpen && (
            <form
              onSubmit={handleSaveActivity}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingActivityId ? 'تعديل نشاط' : 'إضافة نشاط جديد لبنك الأنشطة'}
                </h2>
                <button
                  type="button"
                  onClick={() => setActivityFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">اسم النشاط كاملاً</label>
                  <button
                    type="button"
                    onClick={() => {
                      const res = smartAutofill(
                        'lib_activity_name',
                        'اسم النشاط',
                        actName,
                        onRequestAutofillConfirm,
                        (val) => setActName(val)
                      );
                      if (res.status === 'no_history') {
                        onNotify('لا توجد بيانات محفوظة للملء التلقائي لهذا الحقل بعد.');
                      }
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>ملء تلقائي</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={actName}
                  onChange={(e) => setActName(e.target.value)}
                  placeholder="أدخل اسم النشاط كاملاً"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الهدف المرتبط به</label>
                <select
                  value={actGoalId}
                  onChange={(e) => setActGoalId(e.target.value)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="">-- اختر هدفاً أو أضف عنوان هدف جديد بالأسفل --</option>
                  {goalsIndex.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                      {g.programName ? ` (${g.programName})` : ''}
                    </option>
                  ))}
                </select>
                {!actGoalId && (
                  <input
                    type="text"
                    value={actCustomGoalTitle}
                    onChange={(e) => setActCustomGoalTitle(e.target.value)}
                    placeholder="أو اكتب عنوان هدف جديد لحفظه في جدول الأهداف"
                    className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
                  />
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الفئة</label>
                <select
                  value={actCat}
                  onChange={(e) => setActCat(e.target.value as ProgramCategory)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {PROGRAM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الأدوات المطلوبة</label>
                <input
                  type="text"
                  value={actTools}
                  onChange={(e) => setActTools(e.target.value)}
                  placeholder="الأدوات والوسائل المستخدمة في النشاط"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">مدة النشاط</label>
                <input
                  type="text"
                  value={actDuration}
                  onChange={(e) => setActDuration(e.target.value)}
                  placeholder="مثال: 15 دقيقة"
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">طريقة التنفيذ</label>
                <textarea
                  rows={2}
                  value={actMethod}
                  onChange={(e) => setActMethod(e.target.value)}
                  placeholder="خطوات تنفيذ النشاط مع الطفل"
                  className="p-2.5 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">ملاحظات</label>
                <textarea
                  rows={2}
                  value={actNotes}
                  onChange={(e) => setActNotes(e.target.value)}
                  placeholder="أي ملاحظات أو بدائل مقترحة"
                  className="p-2.5 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActivityFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs font-medium text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {editingActivityId ? 'حفظ التعديلات' : 'حفظ النشاط'}
                </button>
              </div>
            </form>
          )}

          {/* Vertical Activity Cards */}
          {activeActivities.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activeActivities.slice(0, visibleLimit).map((act) => (
                <article
                  key={act.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <Layers
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {act.name}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 full-name-display">
                    {act.goalTitle || 'بدون هدف مرتبط'} · {act.category}
                    {act.duration ? ` · ${act.duration}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingActivity(act)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditActivityForm(act)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchiveItem('activity_bank', act.id)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Archive className="w-3 h-3" />
                      <span>أرشفة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCopyActivityTarget(act);
                        setSelectedGoalIdForCopy(goalsIndex[0]?.id ?? '');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <Copy className="w-3 h-3" />
                      <span>نسخ لهدف</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: الأرشيف */}
      {currentTab.id === 'archive' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث ذكي في الأرشيف..."
                className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
              />
            </div>

            <select
              value={archiveFilterType}
              onChange={(e) =>
                setArchiveFilterType(
                  e.target.value as 'all' | 'programs' | 'tests' | 'activities'
                )
              }
              className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
            >
              <option value="all">كل المؤرشفات</option>
              <option value="programs">البرامج المؤرشفة</option>
              <option value="tests">الاختبارات المؤرشفة</option>
              <option value="activities">الأنشطة المؤرشفة</option>
            </select>
          </div>

          {archivedEntries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {archivedEntries.slice(0, visibleLimit).map((entry) => {
                const tableName =
                  entry.kind === 'program'
                    ? 'program_library'
                    : entry.kind === 'test'
                      ? 'test_library'
                      : 'activity_bank';
                const kindLabel =
                  entry.kind === 'program'
                    ? 'برنامج تأهيلي'
                    : entry.kind === 'test'
                      ? 'اختبار / مقياس'
                      : 'نشاط';
                return (
                  <article
                    key={`${entry.kind}_${entry.item.id}`}
                    className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    <h3 className="text-sm font-bold text-slate-900 full-name-display">
                      {entry.item.name}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {kindLabel} · {entry.item.category}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.kind === 'program') setViewingProgram(entry.item);
                          else if (entry.kind === 'test') setViewingTest(entry.item);
                          else setViewingActivity(entry.item);
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Eye className="w-3 h-3" />
                        <span>عرض</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRestoreItem(tableName, entry.item.id)}
                        className="inline-flex items-center gap-1 h-7 px-3 rounded text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>استعادة</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 20-Item Incremental Scroll Sentinel */}
      {currentListLength > visibleLimit && (
        <div ref={loadMoreTriggerRef} className="py-3 text-center">
          <button
            type="button"
            onClick={() =>
              setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentListLength))
            }
            className="h-8 px-4 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            عرض المزيد
          </button>
        </div>
      )}

      {/* Phase 0 Custom Fields Engine preserved per tab */}
      <CustomFieldsSection
        screenId={screen.id}
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />

      {/* --- Modals: View Details, Copy to Child, Copy to Goal, Duplicate Test Alert --- */}
      {viewingProgram && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingProgram(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-bold text-slate-900 full-name-display">
                  {viewingProgram.name}
                </h2>
                <span className="text-xs text-slate-500">{viewingProgram.category}</span>
              </div>
              <button
                type="button"
                onClick={() => setViewingProgram(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {viewingProgram.description && (
              <p className="text-xs text-slate-700 leading-relaxed">
                {viewingProgram.description}
              </p>
            )}
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-bold text-slate-800">المراحل والأهداف والأنشطة</h3>
              {(viewingProgram.stages ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد بيانات مسجلة بعد</p>
              ) : (
                viewingProgram.stages.map((stg) => (
                  <div key={stg.id} className="border border-slate-200 rounded p-3 flex flex-col gap-2">
                    <span className="text-xs font-bold text-slate-900">{stg.title}</span>
                    {stg.goals.map((gl) => (
                      <div key={gl.id} className="pr-3 border-r border-slate-200 flex flex-col gap-1">
                        <span className="text-xs font-semibold text-slate-800">{gl.title}</span>
                        <ul className="list-disc pr-4 text-xs text-slate-600">
                          {gl.activities.map((ac) => (
                            <li key={ac.id}>{ac.name}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {viewingTest && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingTest(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-bold text-slate-900 full-name-display">
                  {viewingTest.name}
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {viewingTest.category} · {viewingTest.questions.length} سؤال
                </span>
              </div>
              <button
                type="button"
                onClick={() => setViewingTest(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {viewingTest.description && (
              <p className="text-xs text-slate-700">{viewingTest.description}</p>
            )}
            {viewingTest.scoringMethod && (
              <p className="text-xs text-slate-600">طريقة التصحيح: {viewingTest.scoringMethod}</p>
            )}
            <div className="flex flex-col gap-2">
              {viewingTest.questions.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد بيانات مسجلة بعد</p>
              ) : (
                viewingTest.questions.map((q, idx) => (
                  <div key={q.id} className="border border-slate-200 rounded p-3 flex flex-col gap-1.5">
                    <span className="text-xs font-bold text-slate-900">
                      {idx + 1}. {q.text}
                    </span>
                    <div className="flex flex-col gap-1 pr-2">
                      {q.options.map((o) => (
                        <div key={o.id} className="text-xs text-slate-700 tabular-nums">
                          {o.label} — الدرجة: {o.score}
                          {o.mentalAgeEquivalent ? ` · العمر العقلي: ${o.mentalAgeEquivalent}` : ''}
                          {o.interpretation ? ` · التفسير: ${o.interpretation}` : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {viewingActivity && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingActivity(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 flex flex-col gap-2.5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                {viewingActivity.name}
              </h2>
              <button
                type="button"
                onClick={() => setViewingActivity(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-700">الفئة: {viewingActivity.category}</p>
            <p className="text-xs text-slate-700">
              الهدف المرتبط: {viewingActivity.goalTitle || 'لا يوجد'}
            </p>
            {viewingActivity.tools && (
              <p className="text-xs text-slate-700">الأدوات المطلوبة: {viewingActivity.tools}</p>
            )}
            {viewingActivity.duration && (
              <p className="text-xs text-slate-700">المدة: {viewingActivity.duration}</p>
            )}
            {viewingActivity.executionMethod && (
              <p className="text-xs text-slate-700">
                طريقة التنفيذ: {viewingActivity.executionMethod}
              </p>
            )}
            {viewingActivity.notes && (
              <p className="text-xs text-slate-700">ملاحظات: {viewingActivity.notes}</p>
            )}
          </div>
        </div>
      )}

      {/* Copy Program or Test to Child Modal */}
      {copyToChildTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setCopyToChildTarget(null); }}
        >
          <form
            onSubmit={handleConfirmCopyToChild}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900">
                نسخ {copyToChildTarget.kind === 'program' ? 'البرنامج' : 'الاختبار'} لطفل (نسخة مستقلة)
              </h2>
              <button
                type="button"
                onClick={() => setCopyToChildTarget(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 full-name-display">
              العنصر المحدد: <strong>{copyToChildTarget.name}</strong>
            </p>

            {childrenRecords.length === 0 ? (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
                لا توجد بيانات مسجلة بعد في ملفات الأطفال. سيتم تفعيل إضافة ملفات الأطفال في المرحلة القادمة (Phase 2).
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">اختر الطفل المستهدف</label>
                <select
                  value={selectedChildIdForCopy}
                  onChange={(e) => setSelectedChildIdForCopy(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                >
                  {childrenRecords.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCopyToChildTarget(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إغلاق
              </button>
              {childrenRecords.length > 0 && (
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  تأكيد النسخ المستقل
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Copy Activity to Goal Modal */}
      {copyActivityTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setCopyActivityTarget(null); }}
        >
          <form
            onSubmit={handleConfirmCopyActivityToGoal}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900">نسخ النشاط لهدف</h2>
              <button
                type="button"
                onClick={() => setCopyActivityTarget(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 full-name-display">
              النشاط: <strong>{copyActivityTarget.name}</strong>
            </p>

            {goalsIndex.length === 0 ? (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
                لا توجد بيانات مسجلة بعد في قائمة الأهداف. أضف هدفاً داخل أحد البرامج أولاً.
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">اختر الهدف المستهدف</label>
                <select
                  value={selectedGoalIdForCopy}
                  onChange={(e) => setSelectedGoalIdForCopy(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                >
                  {goalsIndex.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                      {g.programName ? ` — ${g.programName}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCopyActivityTarget(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إغلاق
              </button>
              {goalsIndex.length > 0 && (
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  تأكيد النسخ للهدف
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Rule 17: Duplicate Imported Test Name Confirmation Dialog */}
      {duplicateAlertTest && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setDuplicateAlertTest(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900">تنبيه تكرار اسم الاختبار</h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              هذا الاختبار موجود بالفعل ({duplicateAlertTest.existingMatch.name}) - هل تريد إضافة نسخة جديدة أم تعديل الموجود؟
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDuplicateAlertTest(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() =>
                  finalizeSaveImportedTest(
                    duplicateAlertTest.draft,
                    'overwrite_existing',
                    duplicateAlertTest.existingMatch.id
                  )
                }
                className="h-8 px-3 rounded border border-slate-200 bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800"
              >
                تعديل الموجود
              </button>
              <button
                type="button"
                onClick={() => finalizeSaveImportedTest(duplicateAlertTest.draft, 'new_copy')}
                className="h-8 px-3 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                إضافة نسخة جديدة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Program Rating Modal */}
      {ratingTargetProgram && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setRatingTargetProgram(null); }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!rateSpecialistName.trim()) {
                onNotify('يرجى كتابة اسم الأخصائي المقيّم.');
                return;
              }
              const now = new Date().toISOString();
              const ratingRec: ProgramRatingRecord = {
                id: uid('prat'),
                recordType: 'program_rating',
                programId: ratingTargetProgram.id,
                programName: ratingTargetProgram.name,
                specialistId: rateSpecialistName.trim(),
                specialistName: rateSpecialistName.trim(),
                rating: rateStars,
                comment: rateComment.trim(),
                ratingDate: now.slice(0, 10),
                createdAt: now,
                updatedAt: now,
              };
              await putTableRecord('entities', ratingRec as unknown as BaseEntityRecord);
              setRatingTargetProgram(null);
              await loadLibraryData();
              onNotify('تم حفظ تقييم البرنامج في المكتبة العامة.');
            }}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900">
                تقييم البرنامج: {ratingTargetProgram.name}
              </h2>
              <button
                type="button"
                onClick={() => setRatingTargetProgram(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={rateSpecialistName}
              onChange={(e) => setRateSpecialistName(e.target.value)}
              placeholder="اسم الأخصائي المقيّم *"
              className="h-9 px-3 border border-slate-200 rounded"
              required
            />
            <div className="flex items-center gap-2">
              <span>التقييم:</span>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRateStars(star)}
                  className={`h-8 px-2.5 rounded border ${
                    rateStars >= star
                      ? 'bg-amber-50 border-amber-300 text-amber-700 font-bold'
                      : 'bg-white border-slate-200 text-slate-500'
                  }`}
                >
                  ★ {star}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              value={rateComment}
              onChange={(e) => setRateComment(e.target.value)}
              placeholder="تعليق عن فعالية البرنامج..."
              className="p-2 border border-slate-200 rounded"
            />
            {programRatings.filter((r) => r.programId === ratingTargetProgram.id).length > 0 && (
              <div className="flex flex-col gap-1 max-h-32 overflow-y-auto border-t border-slate-100 pt-2">
                <span className="font-bold text-slate-700">تقييمات سابقة:</span>
                {programRatings
                  .filter((r) => r.programId === ratingTargetProgram.id)
                  .map((r) => (
                    <div key={r.id} className="text-[11px] text-slate-600">
                      ★ {r.rating}/5 · {r.specialistName}
                      {r.comment ? ` — ${r.comment}` : ''}
                    </div>
                  ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRatingTargetProgram(null)}
                className="h-8 px-3 rounded border border-slate-200 text-slate-600"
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
