import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCheck,
  Edit3,
  Eye,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateChronologicalAge,
  formatGregorianDate,
  formatHijriDate,
  getLocalDateKey,
  smartSearch,
} from '../core/arabicUtils';
import {
  BLAF_DOMAINS,
  computeBlafSummary,
  createEmptyBlafDomains,
  evaluateBlafDomain,
  formatMonthsAsYearsAndMonths,
  getChildAgeInMonths,
} from '../core/blafEngine';
import {
  getTableRecords,
  openRehabDatabase,
  putTableRecord,
  removeTestFromChildFile,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import type {
  AssessmentRecord,
  AutofillConfirmationRequest,
  BlafDomainScore,
  ChildIndependentTestCopy,
  ChildProfileRecord,
  ConfidenceLevel,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  GenericTestAnswerRecord,
  GuidedDiagnosisOption,
  ProgramCustomField,
  RehabTestRecord,
  ScreenDefinition,
  SpecialistRecord,
  SystemSettings,
  TestQuestion,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface AssessmentsScreenProps {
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

const GUIDED_DIAGNOSIS_OPTIONS: GuidedDiagnosisOption[] = [
  'اضطراب طيف التوحد',
  'فرط حركة وتشتت انتباه',
  'تأخر لغوي',
  'تأخر عقلي',
  'صعوبات تعلم',
  'اضطراب تواصل',
  'أخرى',
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function deleteAssessmentRecord(id: string): Promise<void> {
  const db = await openRehabDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('assessments', 'readwrite');
      tx.objectStore('assessments').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export const AssessmentsScreen: React.FC<AssessmentsScreenProps> = ({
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

  const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [libraryTests, setLibraryTests] = useState<RehabTestRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Form State
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedChildId, setSelectedChildId] = useState('');
  const [selectedSpecialistId, setSelectedSpecialistId] = useState('');
  const [assessmentDate, setAssessmentDate] = useState(getLocalDateKey());
  const [selectedTestKey, setSelectedTestKey] = useState<'blaf' | string>('blaf');

  // BLAF Form State
  const [blafDomains, setBlafDomains] = useState<BlafDomainScore[]>(() =>
    createEmptyBlafDomains()
  );
  const [guidedDiagnoses, setGuidedDiagnoses] = useState<GuidedDiagnosisOption[]>([]);
  const [otherDiagnosisText, setOtherDiagnosisText] = useState('');
  const [confidenceLevel, setConfidenceLevel] = useState<ConfidenceLevel | ''>('');
  const [suggestedExams, setSuggestedExams] = useState('');

  // Library Test Form State
  const [questionsSnapshot, setQuestionsSnapshot] = useState<TestQuestion[]>([]);
  const [genericAnswers, setGenericAnswers] = useState<Record<string, string>>({});

  // Custom Fields inside Assessment
  const [assessCustomFields, setAssessCustomFields] = useState<ProgramCustomField[]>([]);
  const [addingFieldOpen, setAddingFieldOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [assessNotes, setAssessNotes] = useState('');

  // View / Print Modals
  const [viewingAssessment, setViewingAssessment] = useState<AssessmentRecord | null>(null);
  const [printingAssessment, setPrintingAssessment] = useState<AssessmentRecord | null>(null);

  useForceCloseModals(() => {
    setViewingAssessment(null);
    setPrintingAssessment(null);
  });

  const loadData = useCallback(async () => {
    const [assList, kids, specs, tests] = await Promise.all([
      getTableRecords<AssessmentRecord>('assessments'),
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<RehabTestRecord>('test_library'),
    ]);
    setAssessments(assList);
    setChildrenList(kids.filter((k) => !k.archived));
    setSpecialists(specs.filter((s) => !s.archived));
    setLibraryTests(tests.filter((t) => !t.archived));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [currentTab.id, searchQuery]);

  const filteredAssessments = useMemo(() => {
    if (!searchQuery.trim()) return assessments;
    return smartSearch(assessments, searchQuery, (a) => [
      a.childName ?? '',
      a.childCode ?? '',
      a.testName ?? '',
      a.specialistName ?? '',
    ]).map((m) => m.item);
  }, [assessments, searchQuery]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || filteredAssessments.length <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) =>
            Math.min(prev + PAGE_SIZE, filteredAssessments.length)
          );
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [filteredAssessments.length, visibleLimit]);

  const selectedChild = useMemo(
    () => childrenList.find((c) => c.id === selectedChildId) ?? null,
    [childrenList, selectedChildId]
  );

  const selectedChildAge = useMemo(
    () =>
      selectedChild
        ? calculateChronologicalAge(selectedChild.birthDate, assessmentDate || undefined)
        : null,
    [selectedChild, assessmentDate]
  );

  const selectedChildAgeMonths = useMemo(
    () =>
      selectedChild
        ? getChildAgeInMonths(selectedChild.birthDate, assessmentDate || undefined)
        : null,
    [selectedChild, assessmentDate]
  );

  const blafSummary = useMemo(() => computeBlafSummary(blafDomains), [blafDomains]);

  // Autofill child's birthDate, chronologicalAge, latest specialist, and assessmentDate when child changes
  const handleSelectChild = (childId: string) => {
    setSelectedChildId(childId);
    const child = childrenList.find((c) => c.id === childId);
    if (!child) return;

    const ageMonths = getChildAgeInMonths(child.birthDate, assessmentDate || undefined);
    // Re-evaluate existing BLAF domain development ratios with new child's chronological age
    setBlafDomains((prev) =>
      prev.map((d) =>
        d.score !== null
          ? evaluateBlafDomain(
              d.domainId,
              d.score as 1 | 2 | 3 | 4 | 5,
              ageMonths,
              d.interpretationText
            )
          : d
      )
    );

    // Autofill date if blank
    if (!assessmentDate) {
      setAssessmentDate(getLocalDateKey());
    }

    // Autofill specialist from child's previous assessment if specialist not manually picked
    const prevAss = assessments.find(
      (a) => a.childId === childId && a.specialistId
    );
    if (prevAss && !selectedSpecialistId) {
      setSelectedSpecialistId(prevAss.specialistId);
    } else if (specialists.length === 1 && !selectedSpecialistId) {
      setSelectedSpecialistId(specialists[0].id);
    }
  };

  const handleSelectTestKey = (key: string) => {
    setSelectedTestKey(key);
    if (key === 'blaf') {
      setQuestionsSnapshot([]);
      setGenericAnswers({});
      return;
    }
    const foundTest = libraryTests.find((t) => t.id === key);
    if (foundTest) {
      setQuestionsSnapshot(JSON.parse(JSON.stringify(foundTest.questions ?? [])));
      setGenericAnswers({});
    }
  };

  const openNewAssessmentForm = () => {
    setEditingId(null);
    setSelectedChildId(childrenList[0]?.id ?? '');
    const firstChild = childrenList[0];
    const prevAss = firstChild
      ? assessments.find((a) => a.childId === firstChild.id && a.specialistId)
      : undefined;
    setSelectedSpecialistId(prevAss?.specialistId ?? specialists[0]?.id ?? '');
    setAssessmentDate(getLocalDateKey());
    setSelectedTestKey('blaf');
    setBlafDomains(createEmptyBlafDomains());
    setGuidedDiagnoses([]);
    setOtherDiagnosisText('');
    setConfidenceLevel('');
    setSuggestedExams('');
    setQuestionsSnapshot([]);
    setGenericAnswers({});
    setAssessCustomFields([]);
    setAssessNotes('');
    setAddingFieldOpen(false);
    setFormOpen(true);
    onSelectTab('scales');
  };

  const openEditAssessment = (rec: AssessmentRecord) => {
    setEditingId(rec.id);
    setSelectedChildId(rec.childId);
    setSelectedSpecialistId(rec.specialistId);
    setAssessmentDate(rec.assessmentDate || getLocalDateKey());
    setSelectedTestKey(rec.testType === 'blaf' ? 'blaf' : rec.sourceTestId);
    setBlafDomains(
      rec.blafDomains
        ? JSON.parse(JSON.stringify(rec.blafDomains))
        : createEmptyBlafDomains()
    );
    setGuidedDiagnoses(rec.guidedDiagnoses ?? []);
    setOtherDiagnosisText(rec.otherDiagnosisText ?? '');
    setConfidenceLevel(rec.confidenceLevel ?? '');
    setSuggestedExams(rec.suggestedExams ?? '');
    setQuestionsSnapshot(
      rec.questionsSnapshot ? JSON.parse(JSON.stringify(rec.questionsSnapshot)) : []
    );
    const ansMap: Record<string, string> = {};
    for (const ga of rec.genericAnswers ?? []) {
      ansMap[ga.questionId] = ga.selectedOptionId;
    }
    setGenericAnswers(ansMap);
    setAssessCustomFields(
      rec.customFields ? JSON.parse(JSON.stringify(rec.customFields)) : []
    );
    setAssessNotes(rec.notes ?? '');
    setAddingFieldOpen(false);
    setFormOpen(true);
    onSelectTab('scales');
  };

  const handleScoreBlafDomain = (domainId: BlafDomainScore['domainId'], score: 1 | 2 | 3 | 4 | 5) => {
    setBlafDomains((prev) =>
      prev.map((d) =>
        d.domainId === domainId
          ? evaluateBlafDomain(domainId, score, selectedChildAgeMonths)
          : d
      )
    );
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
    setAssessCustomFields((prev) => [
      ...prev,
      {
        id: uid('acf'),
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
    onNotify('تمت إضافة الحقل المخصص للتقييم.');
  };

  // Compute generic library test score live
  const genericScoreInfo = useMemo(() => {
    if (selectedTestKey === 'blaf' || questionsSnapshot.length === 0) {
      return { totalScore: null as number | null, answers: [] as GenericTestAnswerRecord[], summary: '' };
    }
    let total = 0;
    let answeredCount = 0;
    const answerList: GenericTestAnswerRecord[] = [];
    const interps: string[] = [];

    for (const q of questionsSnapshot) {
      const optId = genericAnswers[q.id];
      const opt = q.options.find((o) => o.id === optId);
      if (opt) {
        answeredCount++;
        total += Number(opt.score) || 0;
        if (opt.interpretation) interps.push(opt.interpretation);
        answerList.push({
          questionId: q.id,
          questionText: q.text,
          selectedOptionId: opt.id,
          selectedOptionLabel: opt.label,
          score: Number(opt.score) || 0,
          mentalAgeEquivalent: opt.mentalAgeEquivalent,
          interpretation: opt.interpretation,
        });
      }
    }

    return {
      totalScore: answeredCount > 0 ? total : null,
      answers: answerList,
      summary:
        answeredCount > 0
          ? `تمت الإجابة على ${answeredCount} من ${questionsSnapshot.length} سؤال · المجموع: ${total}${
              interps.length > 0 ? ` · ${interps[interps.length - 1]}` : ''
            }`
          : '',
    };
  }, [selectedTestKey, questionsSnapshot, genericAnswers]);

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChild) {
      onNotify('يرجى اختيار الطفل أولاً.');
      return;
    }

    const specialist = specialists.find((s) => s.id === selectedSpecialistId);
    if (!specialist) {
      onNotify('يرجى اختيار الأخصائي الذي أجرى التقييم.');
      return;
    }

    if (selectedTestKey === 'blaf' && !blafSummary.allCompleted) {
      onNotify('أكمل درجات كل المجالات الـ 12 قبل الحفظ');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingId
      ? assessments.find((a) => a.id === editingId)
      : undefined;

    const isBlaf = selectedTestKey === 'blaf';
    const libTest = !isBlaf
      ? libraryTests.find((t) => t.id === selectedTestKey)
      : undefined;

    const recordId = existing?.id ?? uid('ass');
    const testName = isBlaf
      ? 'اختبار BLAF المبرمج (12 مجال)'
      : libTest?.name ?? existing?.testName ?? 'اختبار من المكتبة';

    const record: AssessmentRecord = {
      id: recordId,
      childId: selectedChild.id,
      childCode: selectedChild.code,
      childName: selectedChild.fullName,
      childBirthDate: selectedChild.birthDate,
      childAgeLabel: selectedChildAge?.formattedDetailed ?? '-',
      childAgeMonths: selectedChildAgeMonths,
      specialistId: specialist.id,
      specialistName: specialist.fullName,
      assessmentDate: assessmentDate || getLocalDateKey(),
      testType: isBlaf ? 'blaf' : 'library_test',
      sourceTestId: isBlaf ? 'blaf_builtin' : libTest?.id ?? existing?.sourceTestId ?? '',
      testName,
      blafDomains: isBlaf ? blafDomains : undefined,
      blafTotalScore: isBlaf ? blafSummary.totalScore : undefined,
      blafGeneralMentalAgeMonths: isBlaf
        ? blafSummary.generalMentalAgeMonths
        : undefined,
      strengths: isBlaf ? blafSummary.strengths : undefined,
      weaknesses: isBlaf ? blafSummary.weaknesses : undefined,
      guidedDiagnoses: isBlaf ? guidedDiagnoses : undefined,
      otherDiagnosisText: isBlaf ? otherDiagnosisText.trim() : undefined,
      confidenceLevel: isBlaf ? confidenceLevel : undefined,
      suggestedExams: isBlaf ? suggestedExams.trim() : undefined,
      questionsSnapshot: !isBlaf ? questionsSnapshot : undefined,
      genericAnswers: !isBlaf ? genericScoreInfo.answers : undefined,
      genericTotalScore: !isBlaf ? genericScoreInfo.totalScore : undefined,
      genericSummary: !isBlaf ? genericScoreInfo.summary : undefined,
      customFields: assessCustomFields,
      notes: assessNotes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('assessments', record);

    // Sync independent assessment entry into child's file (تبويب الاختبارات) without touching test_library
    const existingChildTests = Array.isArray(selectedChild.independentTests)
      ? selectedChild.independentTests
      : [];
    const childTestCopy: ChildIndependentTestCopy = {
      copyId: recordId,
      sourceTestId: record.sourceTestId,
      childId: selectedChild.id,
      childCode: selectedChild.code,
      name: testName,
      description: isBlaf
        ? `مجموع BLAF: ${blafSummary.totalScore ?? '-'} / 60 · العمر العقلي: ${formatMonthsAsYearsAndMonths(
            blafSummary.generalMentalAgeMonths
          )}`
        : genericScoreInfo.summary,
      category: libTest?.category ?? 'تنمية مهارات',
      questionCount: isBlaf ? BLAF_DOMAINS.length : questionsSnapshot.length,
      scoringMethod: isBlaf
        ? 'جدول BLAF المبرمج (12 مجال)'
        : libTest?.scoringMethod ?? '',
      questions: !isBlaf ? questionsSnapshot : [],
      copiedAt: now,
      isIndependentCopy: true,
    };

    const updatedChildTests = existingChildTests.some((t) => t.copyId === recordId)
      ? existingChildTests.map((t) => (t.copyId === recordId ? childTestCopy : t))
      : [...existingChildTests, childTestCopy];

    await putTableRecord('children', {
      ...selectedChild,
      independentTests: updatedChildTests,
      updatedAt: now,
    });

    setFormOpen(false);
    setEditingId(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onSelectTab('list');
    onNotify('تم حفظ التقييم داخل ملف الطفل وشاشة التقييمات بنجاح.');
  };

  const handleDeleteFromChildAndList = async (rec: AssessmentRecord) => {
    await removeTestFromChildFile(rec.childId, rec.id);
    await deleteAssessmentRecord(rec.id);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حذف التقييم من ملف الطفل فقط (المكتبة العامة لم تتأثر).');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات التقييمات والمقاييس"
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

      {/* Top Search & "+ تقييم جديد" */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث ذكي في التقييمات بالاسم أو الكود..."
            className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
          />
        </div>

        <button
          type="button"
          onClick={openNewAssessmentForm}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>+ تقييم جديد</span>
        </button>
      </div>

      {/* Assessment Form (BLAF 12 Domains or Any Library Test) */}
      {(formOpen || currentTab.id === 'scales') && (
        <form
          onSubmit={handleSaveAssessment}
          className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">
              {editingId ? 'تعديل تقييم' : 'تطبيق تقييم / مقياس جديد'}
            </h2>
            {formOpen && (
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  onSelectTab('list');
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {childrenList.length === 0 ? (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
              لا توجد بيانات مسجلة بعد في شاشة الأطفال. أضف طفلاً أولاً لتطبيق التقييم.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  اختر الطفل (يمتلئ تاريخ الميلاد والعمر الزمني تلقائياً) *
                </label>
                <select
                  value={selectedChildId}
                  onChange={(e) => handleSelectChild(e.target.value)}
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

              {selectedChild && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-col gap-1 text-xs text-slate-700 tabular-nums">
                  <span>
                    <strong>تاريخ الميلاد:</strong> {selectedChild.birthDate}
                  </span>
                  <span>
                    <strong>العمر الزمني:</strong>{' '}
                    {selectedChildAge ? selectedChildAge.formattedDetailed : '-'}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">تاريخ التقييم</label>
                <input
                  type="date"
                  value={assessmentDate}
                  onChange={(e) => setAssessmentDate(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-52"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">الأخصائي *</label>
                {specialists.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    لا توجد بيانات مسجلة بعد في الأخصائيين. أضف أخصائياً من شاشة الأخصائيين والموظفين.
                  </p>
                ) : (
                  <select
                    value={selectedSpecialistId}
                    onChange={(e) => setSelectedSpecialistId(e.target.value)}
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
                <label className="text-xs font-medium text-slate-700">الاختبار / المقياس</label>
                <select
                  value={selectedTestKey}
                  onChange={(e) => handleSelectTestKey(e.target.value)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="blaf">اختبار BLAF المبرمج (12 مجال)</option>
                  {libraryTests.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category})
                    </option>
                  ))}
                </select>
              </div>

              {/* BLAF 12-Domain Interactive Scoring */}
              {selectedTestKey === 'blaf' ? (
                <div className="flex flex-col gap-3 pt-2 border-t border-slate-100">
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-col gap-1 text-xs text-slate-800 tabular-nums">
                    <span>
                      <strong>مجموع الدرجات (12 - 60):</strong>{' '}
                      {blafSummary.totalScore !== null ? blafSummary.totalScore : '-'}
                    </span>
                    <span>
                      <strong>العمر العقلي العام:</strong>{' '}
                      {formatMonthsAsYearsAndMonths(blafSummary.generalMentalAgeMonths)}
                    </span>
                    <span>
                      <strong>نقاط القوة:</strong>{' '}
                      {blafSummary.strengths.length > 0
                        ? blafSummary.strengths.join(' · ')
                        : '-'}
                    </span>
                    <span>
                      <strong>نقاط الضعف:</strong>{' '}
                      {blafSummary.weaknesses.length > 0
                        ? blafSummary.weaknesses.join(' · ')
                        : '-'}
                    </span>
                  </div>

                  {blafDomains.map((dom, idx) => (
                    <div
                      key={dom.domainId}
                      className="border border-slate-200 rounded-md p-3 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {idx + 1}. {dom.domainName}
                        </span>
                        <div className="flex items-center gap-1">
                          {([1, 2, 3, 4, 5] as const).map((val) => {
                            const active = dom.score === val;
                            return (
                              <button
                                key={val}
                                type="button"
                                onClick={() => handleScoreBlafDomain(dom.domainId, val)}
                                className={`w-8 h-8 rounded text-xs font-mono-tabular font-semibold border transition-colors ${
                                  active
                                    ? 'text-white border-transparent'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                                style={
                                  active ? { backgroundColor: 'var(--color-primary)' } : undefined
                                }
                              >
                                {val}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 tabular-nums">
                        الدرجة: {dom.score !== null ? dom.score : '-'} · العمر العقلي المكافئ:{' '}
                        {formatMonthsAsYearsAndMonths(dom.mentalAgeMonths)} · نسبة التطور:{' '}
                        {dom.developmentRatio !== null ? `${dom.developmentRatio}%` : '-'} · المستوى:{' '}
                        {dom.level ?? '-'}
                      </div>

                      <input
                        type="text"
                        value={dom.interpretationText}
                        onChange={(e) =>
                          setBlafDomains((prev) =>
                            prev.map((item) =>
                              item.domainId === dom.domainId
                                ? { ...item, interpretationText: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="التفسير التلقائي (قابل للتعديل)"
                        className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
                      />
                    </div>
                  ))}

                  {/* Preliminary Guided Diagnosis with Red Fixed Warning */}
                  <div className="border border-slate-200 rounded-md p-3 flex flex-col gap-2.5">
                    <p
                      role="alert"
                      className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded p-2.5"
                    >
                      تشخيص مبدئي إرشادي فقط - لا يغني عن رأي الطبيب المختص
                    </p>

                    <span className="text-xs font-bold text-slate-800">
                      التشخيص المبدئي المقترح
                    </span>
                    <div className="flex flex-wrap gap-3">
                      {GUIDED_DIAGNOSIS_OPTIONS.map((opt) => {
                        const checked = guidedDiagnoses.includes(opt);
                        return (
                          <label
                            key={opt}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setGuidedDiagnoses((prev) =>
                                  checked
                                    ? prev.filter((item) => item !== opt)
                                    : [...prev, opt]
                                )
                              }
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>

                    {guidedDiagnoses.includes('أخرى') && (
                      <input
                        type="text"
                        value={otherDiagnosisText}
                        onChange={(e) => setOtherDiagnosisText(e.target.value)}
                        placeholder="اكتب التشخيص المقترح الآخر"
                        className="h-8 px-2.5 text-xs border border-slate-200 rounded"
                      />
                    )}

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">درجة الثقة</label>
                      <select
                        value={confidenceLevel}
                        onChange={(e) =>
                          setConfidenceLevel(e.target.value as ConfidenceLevel | '')
                        }
                        className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md w-48"
                      >
                        <option value="">-- اختر --</option>
                        <option value="مرتفع">مرتفع</option>
                        <option value="متوسط">متوسط</option>
                        <option value="منخفض">منخفض</option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">فحوصات مقترحة</label>
                      <textarea
                        rows={2}
                        value={suggestedExams}
                        onChange={(e) => setSuggestedExams(e.target.value)}
                        placeholder="مثال: فحص سمع، فحص قاع عين، استشارة مخ وأعصاب..."
                        className="p-2.5 text-sm border border-slate-200 rounded-md"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* Library Test Interactive Runner */
                <div className="flex flex-col gap-3 pt-2 border-t border-slate-100">
                  {questionsSnapshot.length === 0 ? (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
                      لا توجد أسئلة مسجلة في هذا الاختبار بعد.
                    </p>
                  ) : (
                    <>
                      {questionsSnapshot.map((q, qIdx) => (
                        <div
                          key={q.id}
                          className="border border-slate-200 rounded p-3 flex flex-col gap-2"
                        >
                          <span className="text-xs font-bold text-slate-900">
                            {qIdx + 1}. {q.text}
                          </span>
                          <div className="flex flex-col gap-1.5">
                            {q.options.map((opt) => (
                              <label
                                key={opt.id}
                                className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="radio"
                                  name={`q_${q.id}`}
                                  checked={genericAnswers[q.id] === opt.id}
                                  onChange={() =>
                                    setGenericAnswers((prev) => ({
                                      ...prev,
                                      [q.id]: opt.id,
                                    }))
                                  }
                                />
                                <span>
                                  {opt.label} (الدرجة: {opt.score}
                                  {opt.mentalAgeEquivalent
                                    ? ` · العمر العقلي: ${opt.mentalAgeEquivalent}`
                                    : ''}
                                  )
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                      {genericScoreInfo.summary && (
                        <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-800 tabular-nums">
                          {genericScoreInfo.summary}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Inline Custom Fields for This Assessment */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">حقول إضافية للتقييم</span>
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
                      onChange={(e) =>
                        setNewFieldType(e.target.value as CustomFieldType)
                      }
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

                {assessCustomFields.map((cf) => (
                  <div
                    key={cf.id}
                    className="border border-slate-200 rounded p-2.5 flex flex-col gap-1"
                  >
                    <label className="text-xs font-medium text-slate-800">{cf.label}</label>
                    {cf.type === 'select' ? (
                      <select
                        value={cf.value}
                        onChange={(e) =>
                          setAssessCustomFields((prev) =>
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
                        type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                        value={cf.value}
                        onChange={(e) =>
                          setAssessCustomFields((prev) =>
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

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">ملاحظات الأخصائي</label>
                <textarea
                  rows={2}
                  value={assessNotes}
                  onChange={(e) => setAssessNotes(e.target.value)}
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {formOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormOpen(false);
                      onSelectTab('list');
                    }}
                    className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                  >
                    إلغاء
                  </button>
                )}
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  حفظ التقييم
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* List & Results Tabs */}
      {!formOpen && currentTab.id !== 'scales' && (
        <div className="no-print flex flex-col gap-3">
          {filteredAssessments.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredAssessments.slice(0, visibleLimit).map((ass) => (
                <article
                  key={ass.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <ClipboardCheck
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <span className="text-xs font-mono-tabular font-semibold text-slate-600 mt-0.5 shrink-0">
                      {ass.childCode}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {ass.childName}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 tabular-nums">
                    {ass.testName} · التاريخ: {ass.assessmentDate || '-'} · الأخصائي:{' '}
                    {ass.specialistName || '-'}
                    {ass.testType === 'blaf'
                      ? ` · المجموع: ${ass.blafTotalScore ?? '-'}/60`
                      : ass.genericTotalScore !== undefined && ass.genericTotalScore !== null
                        ? ` · الدرجة: ${ass.genericTotalScore}`
                        : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingAssessment(ass)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditAssessment(ass)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFromChildAndList(ass)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-xs text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>حذف من ملف الطفل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintingAssessment(ass)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <Printer className="w-3 h-3" />
                      <span>طباعة</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {filteredAssessments.length > visibleLimit && (
            <div ref={loadMoreRef} className="py-3 text-center">
              <button
                type="button"
                onClick={() =>
                  setVisibleLimit((prev) =>
                    Math.min(prev + PAGE_SIZE, filteredAssessments.length)
                  )
                }
                className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
              >
                عرض المزيد
              </button>
            </div>
          )}
        </div>
      )}

      <div className="no-print">
        <CustomFieldsSection
          screenId="assessments"
          tabId={currentTab.id}
          customFields={customFields}
          customFieldValues={customFieldValues}
          onAddCustomField={onAddCustomField}
          onUpdateCustomFieldValue={onUpdateCustomFieldValue}
          onRequestAutofillConfirm={onRequestAutofillConfirm}
          onNotify={onNotify}
        />
      </div>

      {/* View Details Modal */}
      {viewingAssessment && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingAssessment(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-3 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 full-name-display">
                  {viewingAssessment.childName} ({viewingAssessment.childCode})
                </h2>
                <span className="text-slate-500">{viewingAssessment.testName}</span>
              </div>
              <button
                type="button"
                onClick={() => setViewingAssessment(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>العمر الزمني وقت التقييم:</strong> {viewingAssessment.childAgeLabel} ·{' '}
              <strong>الأخصائي:</strong> {viewingAssessment.specialistName} ·{' '}
              <strong>التاريخ:</strong> {viewingAssessment.assessmentDate}
            </p>
            {viewingAssessment.testType === 'blaf' && viewingAssessment.blafDomains && (
              <>
                <p className="tabular-nums">
                  <strong>المجموع:</strong> {viewingAssessment.blafTotalScore ?? '-'} / 60 ·{' '}
                  <strong>العمر العقلي العام:</strong>{' '}
                  {formatMonthsAsYearsAndMonths(
                    viewingAssessment.blafGeneralMentalAgeMonths ?? null
                  )}
                </p>
                <p>
                  <strong>نقاط القوة:</strong>{' '}
                  {(viewingAssessment.strengths ?? []).join(' · ') || '-'}
                </p>
                <p>
                  <strong>نقاط الضعف:</strong>{' '}
                  {(viewingAssessment.weaknesses ?? []).join(' · ') || '-'}
                </p>
                {(viewingAssessment.guidedDiagnoses ?? []).length > 0 && (
                  <p className="text-red-700 font-semibold">
                    تشخيص مبدئي إرشادي فقط: {viewingAssessment.guidedDiagnoses!.join(' · ')}
                    {viewingAssessment.confidenceLevel
                      ? ` (الثقة: ${viewingAssessment.confidenceLevel})`
                      : ''}
                  </p>
                )}
                <div className="flex flex-col gap-1.5">
                  {viewingAssessment.blafDomains.map((d) => (
                    <div key={d.domainId} className="border border-slate-200 rounded p-2 tabular-nums">
                      <strong>{d.domainName}:</strong> {d.score ?? '-'} / 5 · العمر العقلي:{' '}
                      {formatMonthsAsYearsAndMonths(d.mentalAgeMonths)} · نسبة التطور:{' '}
                      {d.developmentRatio !== null ? `${d.developmentRatio}%` : '-'} ({d.level ?? '-'})
                    </div>
                  ))}
                </div>
              </>
            )}
            {viewingAssessment.testType === 'library_test' && (
              <div className="flex flex-col gap-1.5">
                <p>{viewingAssessment.genericSummary || '-'}</p>
                {(viewingAssessment.genericAnswers ?? []).map((ans) => (
                  <div key={ans.questionId} className="border border-slate-200 rounded p-2">
                    <strong>{ans.questionText}:</strong> {ans.selectedOptionLabel} (الدرجة:{' '}
                    {ans.score})
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Printable Assessment Report (Displayed == Exported 100%) */}
      {printingAssessment && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setPrintingAssessment(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة تقرير التقييم (المعاينة مطابقة للتصدير 100%)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingAssessment(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <article className="print-only-full flex flex-col gap-4 text-xs text-slate-800">
              <div
                className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2"
                style={{ borderColor: settings.primaryColor }}
              >
                <div className="flex items-center gap-2.5">
                  {settings.logoDataUrl && (
                    <img
                      src={settings.logoDataUrl}
                      alt={settings.centerName}
                      className="w-11 h-11 rounded object-cover border border-slate-200"
                    />
                  )}
                  <div>
                    <h2
                      className="text-sm font-bold"
                      style={{ color: settings.secondaryColor }}
                    >
                      {settings.centerName}
                    </h2>
                    <p className="text-xs text-slate-600">{printingAssessment.testName}</p>
                  </div>
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  <div>{formatGregorianDate(new Date(), 'ar')}</div>
                  {settings.reportIncludeHijri && (
                    <div>{formatHijriDate(new Date(), 'ar')}</div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <p className="full-name-display">
                  <strong>اسم الطفل:</strong> {printingAssessment.childName} (
                  {printingAssessment.childCode})
                </p>
                <p>
                  <strong>العمر الزمني:</strong> {printingAssessment.childAgeLabel} ·{' '}
                  <strong>الأخصائي:</strong> {printingAssessment.specialistName} ·{' '}
                  <strong>تاريخ التقييم:</strong> {printingAssessment.assessmentDate}
                </p>
              </div>

              {printingAssessment.testType === 'blaf' && printingAssessment.blafDomains && (
                <div className="flex flex-col gap-2">
                  <p className="tabular-nums">
                    <strong>المجموع الكلي:</strong> {printingAssessment.blafTotalScore ?? '-'} / 60 ·{' '}
                    <strong>العمر العقلي العام:</strong>{' '}
                    {formatMonthsAsYearsAndMonths(
                      printingAssessment.blafGeneralMentalAgeMonths ?? null
                    )}
                  </p>
                  <p>
                    <strong>نقاط القوة:</strong>{' '}
                    {(printingAssessment.strengths ?? []).join(' · ') || '-'}
                  </p>
                  <p>
                    <strong>نقاط الضعف:</strong>{' '}
                    {(printingAssessment.weaknesses ?? []).join(' · ') || '-'}
                  </p>
                  {(printingAssessment.guidedDiagnoses ?? []).length > 0 && (
                    <p className="text-red-700 font-bold border border-red-200 bg-red-50 rounded p-2">
                      تشخيص مبدئي إرشادي فقط - لا يغني عن رأي الطبيب المختص:{' '}
                      {printingAssessment.guidedDiagnoses!.join(' · ')}
                    </p>
                  )}
                  {printingAssessment.blafDomains.map((d) => (
                    <div
                      key={d.domainId}
                      className="border border-slate-200 rounded p-2 tabular-nums"
                    >
                      <strong>{d.domainName}:</strong> الدرجة {d.score ?? '-'}/5 · العمر العقلي{' '}
                      {formatMonthsAsYearsAndMonths(d.mentalAgeMonths)} · نسبة التطور{' '}
                      {d.developmentRatio !== null ? `${d.developmentRatio}%` : '-'} · {d.level ?? '-'}
                      {d.interpretationText ? ` — ${d.interpretationText}` : ''}
                    </div>
                  ))}
                </div>
              )}

              {printingAssessment.testType === 'library_test' && (
                <div className="flex flex-col gap-2">
                  <p>{printingAssessment.genericSummary || '-'}</p>
                  {(printingAssessment.genericAnswers ?? []).map((ans) => (
                    <div key={ans.questionId} className="border border-slate-200 rounded p-2">
                      <strong>{ans.questionText}:</strong> {ans.selectedOptionLabel} (الدرجة:{' '}
                      {ans.score})
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>
        </div>
      )}
    </div>
  );
};
