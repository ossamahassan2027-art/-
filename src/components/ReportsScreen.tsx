import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Award,
  Building2,
  CalendarRange,
  Edit3,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Languages,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Scale,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  calculateChronologicalAge,
  formatGregorianDate,
  formatHijriDate,
  formatReferralDisplay,
  getLocalDateKey,
  matchesSubscriptionFilter,
  normalizeSubscriptionLabel,
  PAYMENT_METHOD_ORDERED_OPTIONS,
  smartSearch,
  SUBSCRIPTION_PLAN_OPTIONS,
} from '../core/arabicUtils';
import { formatMonthsAsYearsAndMonths } from '../core/blafEngine';
import {
  archiveRecord,
  getTableRecords,
  putTableRecord,
  restoreRecord,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { buildWhatsAppLinks, openWhatsApp } from '../core/whatsappLauncher';
import {
  buildReportExportBaseName,
  exportPreviewToExcel,
  exportPreviewToJson,
  exportPreviewToPng,
  exportPreviewToWord,
} from '../core/reportExporter';
import {
  buildAnnualCenterReportData,
  buildCaseReportData,
  buildChildrenComparisonData,
  buildDoctorReportData,
  buildManagerFinanceReportData,
  buildSpecialistReportData,
  buildTraineeReportData,
  type CaseReportComputedData,
  createDefaultSectionToggles,
  type DoctorReportComputedData,
  generateWeeklyAutoCaseReports,
  type ManagerFinanceReportComputedData,
  REPORT_SECTION_KEYS,
  resolveReportPeriodBounds,
  type SpecialistReportComputedData,
  type TraineeReportComputedData,
  type WeeklyAutoReportItem,
} from '../core/reportsEngine';
import { formatTimeArabic } from '../core/sessionEngine';
import type {
  AssessmentRecord,
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CenterExpenseRecord,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  PackageRecord,
  PaymentRecord,
  ProgramCustomField,
  ReferralCaseRecord,
  ReferralDoctorRecord,
  ReportKind,
  ReportLanguage,
  ReportPeriodType,
  ReportSectionKey,
  ScreenDefinition,
  SessionRecord,
  SmartReportRecord,
  SpecialistMonthlyAdjustmentRecord,
  SpecialistRecord,
  SystemSettings,
  TraineeFinanceRecord,
  TreatmentPlanRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface ReportsScreenProps {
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

const MONTHS_AR = [
  { val: '01', label: 'يناير (1)' },
  { val: '02', label: 'فبراير (2)' },
  { val: '03', label: 'مارس (3)' },
  { val: '04', label: 'أبريل (4)' },
  { val: '05', label: 'مايو (5)' },
  { val: '06', label: 'يونيو (6)' },
  { val: '07', label: 'يوليو (7)' },
  { val: '08', label: 'أغسطس (8)' },
  { val: '09', label: 'سبتمبر (9)' },
  { val: '10', label: 'أكتوبر (10)' },
  { val: '11', label: 'نوفمبر (11)' },
  { val: '12', label: 'ديسمبر (12)' },
];

const PERIOD_OPTIONS: { value: ReportPeriodType; label: string }[] = [
  { value: 'daily', label: 'يومي' },
  { value: 'weekly', label: 'أسبوعي' },
  { value: 'monthly', label: 'شهري' },
  { value: 'yearly', label: 'سنوي' },
  { value: 'custom', label: 'تاريخ محدد' },
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildWhatsappHref(phone: string, text: string): string {
  const links = buildWhatsAppLinks(phone, text);
  if (links) return links.deepLink;
  return `https://web.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

// --- Bilingual UI Dictionary (Translates Headings & Fixed Labels Only, Never Raw Data) ---
const LABELS = {
  ar: {
    case_report: 'تقرير حالة تأهيلية شامل',
    specialist_report: 'تقرير أداء وحساب الأخصائي',
    doctor_report: 'تقرير حالات وعمولة الطبيب المحول',
    trainee_report: 'تقرير متابعة وحساب المتدرب',
    manager_finance_report: 'التقرير المالي الشامل للإدارة',
    reportDate: 'تاريخ التقرير',
    hijriDate: 'التاريخ الهجري',
    period: 'الفترة',
    fullName: 'الاسم الكامل',
    code: 'الكود',
    birthDate: 'تاريخ الميلاد',
    chronologicalAge: 'العمر الزمني',
    motherName: 'اسم الأم',
    guardian: 'ولي الأمر',
    phone: 'التليفون',
    nationalId: 'الرقم القومي',
    referralSource: 'محول من',
    subscriptionType: 'الاشتراك',
    age: 'السن',
    specialty: 'التخصص',
    payMethod: 'طريقة الحساب',
    clinic: 'العيادة / الجهة',
    trainingType: 'نوع التدريب',
    executiveSummary: 'ملخص تنفيذي',
    domainDetails: 'تفصيلي لكل مجال (مقياس BLAF)',
    mentalAge: 'العمر العقلي ونقاط القوة والضعف',
    suggestedDiagnosis: 'التشخيص المقترح المبدئي',
    treatmentPlan: 'الخطة العلاجية',
    goalsAndActivities: 'الأهداف والأنشطة',
    sessions: 'الجلسات في الفترة',
    finance: 'المالية في الفترة',
    parentGuidance: 'إرشادات للوالدين',
    chart: 'الرسم البياني',
    customFields: 'حقول إضافية',
    domain: 'المجال',
    score: 'الدرجة (من 5)',
    domainMentalAge: 'العمر العقلي للمجال',
    interpretation: 'التفسير',
    totalScore: 'المجموع الكلي',
    overallMentalAge: 'العمر العقلي العام',
    devRatio: 'نسبة التطور',
    strengths: 'نقاط القوة',
    weaknesses: 'نقاط الضعف',
    indicativeWarning: 'تشخيص مبدئي إرشادي فقط',
    confidence: 'درجة الثقة',
    screenings: 'الفحوصات المقترحة',
    planName: 'اسم الخطة',
    goalTitle: 'الهدف',
    activities: 'الأنشطة (3 أنشطة)',
    status: 'الحالة',
    sessionDate: 'التاريخ',
    sessionTime: 'الوقت',
    sessionNotes: 'الملاحظات / ما تم',
    totalSessions: 'إجمالي الجلسات',
    completed: 'تمت',
    absent: 'غياب',
    postponed: 'تأجيل',
    paidInPeriod: 'المدفوع في الفترة',
    remainingBalance: 'المتبقي',
    paymentMethods: 'طرق الدفع',
    childrenWorkedWith: 'الأطفال المشار إليهم',
    totalRevenue: 'إجمالي الإيراد',
    specialistDue: 'المستحق للأخصائي',
    incomingCases: 'الحالات المحولة للمركز',
    outgoingCases: 'الحالات المحولة من المركز',
    referredSessions: 'جلسات الحالات المحولة',
    doctorCommission: 'العمولة المستحقة',
    attendanceUnits: 'وحدات الحضور في الفترة',
    totalPaidOverall: 'إجمالي ما دفعه',
    points: 'النقاط',
    parentsRevenue: 'إيراد مدفوعات أولياء الأمور',
    traineesCollected: 'المحصل من المتدربين',
    specialistsPayable: 'المستحق للأخصائيين',
    doctorsPayable: 'المستحق للأطباء المحولين',
    centerExpenses: 'مصاريف المركز',
    traineesRemaining: 'المتبقي المستحق على المتدربين',
    netProfit: 'صافي الربح (الإيراد - المستحقات - المصاريف)',
    noData: 'لا توجد بيانات مسجلة بعد',
  },
  en: {
    case_report: 'Comprehensive Rehabilitation Case Report',
    specialist_report: 'Specialist Performance & Account Report',
    doctor_report: 'Referring Doctor Cases & Commission Report',
    trainee_report: 'Trainee Attendance & Financial Report',
    manager_finance_report: 'Executive Financial Summary Report',
    reportDate: 'Report Date',
    hijriDate: 'Hijri Date',
    period: 'Period',
    fullName: 'Full Name',
    code: 'Code',
    birthDate: 'Birth Date',
    chronologicalAge: 'Chronological Age',
    motherName: 'Mother Name',
    guardian: 'Guardian',
    phone: 'Phone',
    nationalId: 'National ID',
    referralSource: 'Referred By',
    subscriptionType: 'Subscription',
    age: 'Age',
    specialty: 'Specialty',
    payMethod: 'Calculation Method',
    clinic: 'Clinic / Entity',
    trainingType: 'Training Type',
    executiveSummary: 'Executive Summary',
    domainDetails: 'Domain Breakdown (BLAF Scale)',
    mentalAge: 'Mental Age, Strengths & Weaknesses',
    suggestedDiagnosis: 'Preliminary Indicative Diagnosis',
    treatmentPlan: 'Treatment Plan',
    goalsAndActivities: 'Goals & Activities',
    sessions: 'Sessions in Period',
    finance: 'Financial Summary in Period',
    parentGuidance: 'Parent Guidance',
    chart: 'Performance Chart',
    customFields: 'Additional Fields',
    domain: 'Domain',
    score: 'Score (out of 5)',
    domainMentalAge: 'Domain Mental Age',
    interpretation: 'Interpretation',
    totalScore: 'Total Score',
    overallMentalAge: 'Overall Mental Age',
    devRatio: 'Developmental Ratio',
    strengths: 'Strengths',
    weaknesses: 'Areas for Support',
    indicativeWarning: 'Preliminary Indicative Diagnosis Only',
    confidence: 'Confidence Level',
    screenings: 'Recommended Screenings',
    planName: 'Plan Name',
    goalTitle: 'Goal',
    activities: 'Activities (3 per Goal)',
    status: 'Status',
    sessionDate: 'Date',
    sessionTime: 'Time',
    sessionNotes: 'Notes / Summary',
    totalSessions: 'Total Sessions',
    completed: 'Completed',
    absent: 'Absent',
    postponed: 'Postponed',
    paidInPeriod: 'Paid in Period',
    remainingBalance: 'Remaining Balance',
    paymentMethods: 'Payment Methods',
    childrenWorkedWith: 'Children Worked With',
    totalRevenue: 'Total Revenue',
    specialistDue: 'Specialist Due Amount',
    incomingCases: 'Incoming Referred Cases',
    outgoingCases: 'Outgoing Referred Cases',
    referredSessions: 'Referred Children Sessions',
    doctorCommission: 'Commission Due',
    attendanceUnits: 'Attendance Units in Period',
    totalPaidOverall: 'Total Paid',
    points: 'Points',
    parentsRevenue: 'Parents Payments Revenue',
    traineesCollected: 'Trainees Collected Fees',
    specialistsPayable: 'Total Specialists Payable',
    doctorsPayable: 'Total Doctors Commission Payable',
    centerExpenses: 'Center Expenses',
    traineesRemaining: 'Trainees Remaining Balance',
    netProfit: 'Net Profit (Revenue - Payables - Expenses)',
    noData: 'No recorded data yet',
  },
} as const;

interface EditableTextProps {
  editKey: string;
  defaultValue: string;
  editedTexts: Record<string, string>;
  onCommit: (key: string, nextValue: string) => void;
  multiline?: boolean;
  className?: string;
}

const EditableText: React.FC<EditableTextProps> = ({
  editKey,
  defaultValue,
  editedTexts,
  onCommit,
  multiline = false,
  className = '',
}) => {
  const resolvedValue =
    editedTexts[editKey] !== undefined ? editedTexts[editKey] : defaultValue;
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(resolvedValue);

  useEffect(() => {
    setDraft(resolvedValue);
  }, [resolvedValue]);

  const finishEdit = () => {
    setIsEditing(false);
    const trimmed = draft;
    if (trimmed !== defaultValue || editedTexts[editKey] !== undefined) {
      onCommit(editKey, trimmed);
    }
  };

  if (isEditing) {
    if (multiline) {
      return (
        <textarea
          autoFocus
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={finishEdit}
          className="w-full p-1.5 text-xs bg-amber-50 border border-teal-600 rounded text-slate-900 focus:outline-none"
        />
      );
    }
    return (
      <input
        autoFocus
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={finishEdit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            finishEdit();
          }
        }}
        className="w-full min-w-[80px] px-1.5 py-0.5 text-xs bg-amber-50 border border-teal-600 rounded text-slate-900 focus:outline-none"
      />
    );
  }

  return (
    <span
      role="button"
      tabIndex={0}
      onClick={() => setIsEditing(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') setIsEditing(true);
      }}
      title="اضغط للتعديل المباشر"
      className={`cursor-text rounded px-0.5 hover:bg-amber-50 transition-colors ${className}`}
    >
      {resolvedValue}
    </span>
  );
};

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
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
  const reportKind = (currentTab.id as ReportKind) || 'case_report';
  const currencyLabel = settings.currency || 'ج.م';
  const todayKey = getLocalDateKey();

  // Real data stores
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [specialistsList, setSpecialistsList] = useState<SpecialistRecord[]>([]);
  const [doctorsList, setDoctorsList] = useState<ReferralDoctorRecord[]>([]);
  const [traineesList, setTraineesList] = useState<TraineeFinanceRecord[]>([]);
  const [assessmentsList, setAssessmentsList] = useState<AssessmentRecord[]>([]);
  const [plansList, setPlansList] = useState<TreatmentPlanRecord[]>([]);
  const [sessionsList, setSessionsList] = useState<SessionRecord[]>([]);
  const [paymentsList, setPaymentsList] = useState<PaymentRecord[]>([]);
  const [packagesList, setPackagesList] = useState<PackageRecord[]>([]);
  const [referralCasesList, setReferralCasesList] = useState<ReferralCaseRecord[]>([]);
  const [expensesList, setExpensesList] = useState<CenterExpenseRecord[]>([]);
  const [adjustmentsList, setAdjustmentsList] = useState<SpecialistMonthlyAdjustmentRecord[]>([]);
  const [savedReports, setSavedReports] = useState<SmartReportRecord[]>([]);

  // Search, Filters & Pagination (max 20 cards + IntersectionObserver)
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSubscription, setFilterSubscription] = useState<string>('all');
  const [filterPaymentMethod, setFilterPaymentMethod] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Builder Selectors
  const [selectedChildId, setSelectedChildId] = useState('');
  const [selectedSpecialistId, setSelectedSpecialistId] = useState('');
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [selectedTraineeId, setSelectedTraineeId] = useState('');

  // Period Selectors (5 modes)
  const [periodType, setPeriodType] = useState<ReportPeriodType>('monthly');
  const [dailyDate, setDailyDate] = useState(todayKey);
  const [weeklyStartDate, setWeeklyStartDate] = useState(todayKey);
  const [monthlyYearMonth, setMonthlyYearMonth] = useState(todayKey.slice(0, 7));
  const [yearlyYear, setYearlyYear] = useState(todayKey.slice(0, 4));
  const [customFrom, setCustomFrom] = useState(todayKey);
  const [customTo, setCustomTo] = useState(todayKey);

  // Live Preview Modal State (can represent either live builder draft or an existing saved report)
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewSavedReportId, setPreviewSavedReportId] = useState<string | null>(null);
  const [previewSectionToggles, setPreviewSectionToggles] = useState<
    Record<ReportSectionKey, boolean>
  >(() => createDefaultSectionToggles());
  const [previewLanguage, setPreviewLanguage] = useState<ReportLanguage>('ar');
  const [showNationalIdInReport, setShowNationalIdInReport] = useState(false);
  const [previewEditedTexts, setPreviewEditedTexts] = useState<Record<string, string>>({});
  const [previewCustomFields, setPreviewCustomFields] = useState<ProgramCustomField[]>([]);
  const [editHighlightHint, setEditHighlightHint] = useState(false);

  // Add Custom Field inside Preview
  const [addingPreviewField, setAddingPreviewField] = useState(false);
  const [newPreviewFieldLabel, setNewPreviewFieldLabel] = useState('');
  const [newPreviewFieldValue, setNewPreviewFieldValue] = useState('');
  const [newPreviewFieldType, setNewPreviewFieldType] = useState<CustomFieldType>('text');

  // Weekly Auto-Reports Panel
  const [weeklyAutoItems, setWeeklyAutoItems] = useState<WeeklyAutoReportItem[] | null>(null);

  // Advisory Children Comparison & Annual Center Report Modals
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [compChildAId, setCompChildAId] = useState('');
  const [compChildBId, setCompChildBId] = useState('');
  const comparisonRef = useRef<HTMLDivElement | null>(null);

  const [annualOpen, setAnnualOpen] = useState(false);
  const [annualYear, setAnnualYear] = useState(todayKey.slice(0, 4));
  const annualRef = useRef<HTMLDivElement | null>(null);

  // Trainee Completion Certificate Printable Modal
  const [certificateTraineeReport, setCertificateTraineeReport] =
    useState<TraineeReportComputedData | null>(null);
  const [certShowNationalId, setCertShowNationalId] = useState(false);
  const [certShowAge, setCertShowAge] = useState(false);
  const [certShowReferral, setCertShowReferral] = useState(false);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);

  useForceCloseModals(() => {
    setPreviewOpen(false);
    setComparisonOpen(false);
    setAnnualOpen(false);
    setCertificateTraineeReport(null);
  });

  const loadData = useCallback(async () => {
    const [
      kids,
      specs,
      docs,
      coursesRows,
      assRows,
      planRows,
      sessRows,
      payRows,
      pkgRows,
      entityRows,
      subRows,
      reportRows,
    ] = await Promise.all([
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<ReferralDoctorRecord>('referring_doctors'),
      getTableRecords<BaseEntityRecord>('courses_trainees'),
      getTableRecords<AssessmentRecord>('assessments'),
      getTableRecords<TreatmentPlanRecord>('plans'),
      getTableRecords<SessionRecord>('sessions'),
      getTableRecords<PaymentRecord>('payments'),
      getTableRecords<PackageRecord>('packages'),
      getTableRecords<BaseEntityRecord>('entities'),
      getTableRecords<BaseEntityRecord>('subscriptions'),
      getTableRecords<BaseEntityRecord>('reports'),
    ]);

    setChildrenList(kids.filter((k) => !k.archived));
    setSpecialistsList(specs.filter((s) => !s.archived));
    setDoctorsList(docs.filter((d) => !d.archived));
    setTraineesList(
      (coursesRows as unknown as TraineeFinanceRecord[]).filter(
        (t) => t.recordType === 'trainee' && !t.archived
      )
    );
    setAssessmentsList(assRows);
    setPlansList(planRows);
    setSessionsList(sessRows);
    setPaymentsList(payRows);
    setPackagesList(pkgRows);
    setReferralCasesList(
      (entityRows as unknown as ReferralCaseRecord[]).filter(
        (e) => e.recordType === 'referral_case'
      )
    );
    setExpensesList(
      (entityRows as unknown as CenterExpenseRecord[]).filter(
        (e) => e.recordType === 'center_expense' && !e.archived
      )
    );
    setAdjustmentsList(
      (subRows as unknown as SpecialistMonthlyAdjustmentRecord[]).filter(
        (s) => s.recordType === 'specialist_monthly_adjustment'
      )
    );
    setSavedReports(
      (reportRows as unknown as SmartReportRecord[]).filter(
        (r) => r.recordType === 'smart_report'
      )
    );
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setWeeklyAutoItems(null);
  }, [reportKind, searchQuery, showArchived]);

  // Period resolved for current builder selectors (or active saved report if opened)
  const resolvedPeriod = useMemo(
    () =>
      resolveReportPeriodBounds({
        periodType,
        dailyDate,
        weeklyStartDate,
        monthlyYearMonth,
        yearlyYear,
        customFrom,
        customTo,
      }),
    [periodType, dailyDate, weeklyStartDate, monthlyYearMonth, yearlyYear, customFrom, customTo]
  );

  // Active Preview context (either synced from a clicked saved report OR live builder selectors)
  const activeSavedReport = useMemo(
    () =>
      previewSavedReportId
        ? savedReports.find((r) => r.id === previewSavedReportId) ?? null
        : null,
    [previewSavedReportId, savedReports]
  );

  const effectivePeriod = useMemo(() => {
    if (previewOpen && activeSavedReport) {
      return {
        periodType: activeSavedReport.periodType,
        from: activeSavedReport.periodFrom,
        to: activeSavedReport.periodTo,
        label: activeSavedReport.periodLabel,
        isValid: true,
      };
    }
    return resolvedPeriod;
  }, [previewOpen, activeSavedReport, resolvedPeriod]);

  const effectiveKind: ReportKind =
    previewOpen && activeSavedReport ? activeSavedReport.reportKind : reportKind;

  const effectiveEntityId = useMemo(() => {
    if (previewOpen && activeSavedReport) return activeSavedReport.entityId;
    if (reportKind === 'case_report') return selectedChildId;
    if (reportKind === 'specialist_report') return selectedSpecialistId;
    if (reportKind === 'doctor_report') return selectedDoctorId;
    if (reportKind === 'trainee_report') return selectedTraineeId;
    return 'manager';
  }, [
    previewOpen,
    activeSavedReport,
    reportKind,
    selectedChildId,
    selectedSpecialistId,
    selectedDoctorId,
    selectedTraineeId,
  ]);

  // Live computed report data from REAL IndexedDB records only
  const computedCaseData: CaseReportComputedData = useMemo(() => {
    const child = childrenList.find((c) => c.id === effectiveEntityId) ?? null;
    return buildCaseReportData({
      child,
      period: effectivePeriod,
      assessments: assessmentsList,
      plans: plansList,
      sessions: sessionsList,
      payments: paymentsList,
      packagesList,
    });
  }, [
    childrenList,
    effectiveEntityId,
    effectivePeriod,
    assessmentsList,
    plansList,
    sessionsList,
    paymentsList,
    packagesList,
  ]);

  const computedSpecialistData: SpecialistReportComputedData = useMemo(() => {
    const spec = specialistsList.find((s) => s.id === effectiveEntityId) ?? null;
    return buildSpecialistReportData({
      specialist: spec,
      period: effectivePeriod,
      sessions: sessionsList,
      adjustments: adjustmentsList,
    });
  }, [specialistsList, effectiveEntityId, effectivePeriod, sessionsList, adjustmentsList]);

  const computedDoctorData: DoctorReportComputedData = useMemo(() => {
    const doc = doctorsList.find((d) => d.id === effectiveEntityId) ?? null;
    return buildDoctorReportData({
      doctor: doc,
      period: effectivePeriod,
      referralCases: referralCasesList,
      sessions: sessionsList,
    });
  }, [doctorsList, effectiveEntityId, effectivePeriod, referralCasesList, sessionsList]);

  const computedTraineeData: TraineeReportComputedData = useMemo(() => {
    const trainee = traineesList.find((t) => t.id === effectiveEntityId) ?? null;
    return buildTraineeReportData({
      trainee,
      period: effectivePeriod,
    });
  }, [traineesList, effectiveEntityId, effectivePeriod]);

  const computedManagerData: ManagerFinanceReportComputedData = useMemo(
    () =>
      buildManagerFinanceReportData({
        period: effectivePeriod,
        payments: paymentsList,
        sessions: sessionsList,
        specialists: specialistsList,
        adjustments: adjustmentsList,
        doctors: doctorsList,
        referralCases: referralCasesList,
        trainees: traineesList,
        expenses: expensesList,
      }),
    [
      effectivePeriod,
      paymentsList,
      sessionsList,
      specialistsList,
      adjustmentsList,
      doctorsList,
      referralCasesList,
      traineesList,
      expensesList,
    ]
  );

  const comparisonData = useMemo(() => {
    if (!compChildAId || !compChildBId || compChildAId === compChildBId) return null;
    const childA = childrenList.find((c) => c.id === compChildAId);
    const childB = childrenList.find((c) => c.id === compChildBId);
    if (!childA || !childB) return null;
    return buildChildrenComparisonData({
      childA,
      childB,
      assessments: assessmentsList,
      plans: plansList,
      sessions: sessionsList,
    });
  }, [compChildAId, compChildBId, childrenList, assessmentsList, plansList, sessionsList]);

  const annualCenterData = useMemo(
    () =>
      buildAnnualCenterReportData({
        year: annualYear || todayKey.slice(0, 4),
        children: childrenList,
        plans: plansList,
        sessions: sessionsList,
        payments: paymentsList,
        expenses: expensesList,
      }),
    [annualYear, todayKey, childrenList, plansList, sessionsList, paymentsList, expensesList]
  );

  const monthlyAutoItems = useMemo(() => {
    if (!settings.monthlyAutoReportEnabled) return [];
    const ym = todayKey.slice(0, 7);
    const lastDay = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
    const period = {
      periodType: 'monthly' as const,
      from: `${ym}-01`,
      to: `${ym}-${String(lastDay).padStart(2, '0')}`,
      label: `تقرير شهري تلقائي (${ym})`,
      isValid: true,
    };
    return childrenList
      .filter((c) => !c.archived && c.status === 'نشط')
      .map((child) => ({
        child,
        data: buildCaseReportData({
          child,
          period,
          assessments: assessmentsList,
          plans: plansList,
          sessions: sessionsList,
          payments: paymentsList,
          packagesList,
        }),
      }));
  }, [
    settings.monthlyAutoReportEnabled,
    todayKey,
    childrenList,
    assessmentsList,
    plansList,
    sessionsList,
    paymentsList,
    packagesList,
  ]);

  const currentComputedMeta = useMemo(() => {
    if (effectiveKind === 'case_report') {
      return {
        hasRealData: computedCaseData.hasRealData,
        emptyMessage: computedCaseData.emptyMessage,
        entityName: computedCaseData.child?.fullName ?? '',
        entityCode: computedCaseData.child?.code ?? '',
        whatsappPhone:
          computedCaseData.child?.guardianWhatsapp ||
          computedCaseData.child?.guardianPhone ||
          '',
        realPayload: computedCaseData,
      };
    }
    if (effectiveKind === 'specialist_report') {
      return {
        hasRealData: computedSpecialistData.hasRealData,
        emptyMessage: computedSpecialistData.emptyMessage,
        entityName: computedSpecialistData.specialist?.fullName ?? '',
        entityCode: '',
        whatsappPhone:
          computedSpecialistData.specialist?.whatsapp ||
          computedSpecialistData.specialist?.phone ||
          '',
        realPayload: computedSpecialistData,
      };
    }
    if (effectiveKind === 'doctor_report') {
      return {
        hasRealData: computedDoctorData.hasRealData,
        emptyMessage: computedDoctorData.emptyMessage,
        entityName: computedDoctorData.doctor?.fullName ?? '',
        entityCode: '',
        whatsappPhone:
          computedDoctorData.doctor?.whatsapp || computedDoctorData.doctor?.phone || '',
        realPayload: computedDoctorData,
      };
    }
    if (effectiveKind === 'trainee_report') {
      return {
        hasRealData: computedTraineeData.hasRealData,
        emptyMessage: computedTraineeData.emptyMessage,
        entityName: computedTraineeData.trainee?.fullName ?? '',
        entityCode: '',
        whatsappPhone: computedTraineeData.trainee?.phone || '',
        realPayload: computedTraineeData,
      };
    }
    return {
      hasRealData: computedManagerData.hasRealData,
      emptyMessage: computedManagerData.emptyMessage,
      entityName: `المدير (${settings.centerName})`,
      entityCode: '',
      whatsappPhone: settings.whatsapp || settings.phone || '',
      realPayload: computedManagerData,
    };
  }, [
    effectiveKind,
    computedCaseData,
    computedSpecialistData,
    computedDoctorData,
    computedTraineeData,
    computedManagerData,
    settings.centerName,
    settings.whatsapp,
    settings.phone,
  ]);

  const filteredBuilderChildren = useMemo(() => {
    let base = childrenList;
    if (filterSubscription !== 'all') {
      base = base.filter((c) => matchesSubscriptionFilter(c.subscriptionType, filterSubscription));
    }
    if (filterPaymentMethod !== 'all') {
      const childIdsWithMethod = new Set(
        paymentsList
          .filter((p) => p.paymentMethod === filterPaymentMethod)
          .map((p) => p.childId)
      );
      base = base.filter((c) => childIdsWithMethod.has(c.id));
    }
    return base;
  }, [childrenList, filterSubscription, filterPaymentMethod, paymentsList]);

  // Saved Reports filtered by tab, subscription, payment method & smartSearch
  const filteredSavedReports = useMemo(() => {
    let byTab = savedReports.filter(
      (r) =>
        r.reportKind === reportKind &&
        (showArchived ? r.archived : !r.archived)
    );
    if (reportKind === 'case_report') {
      if (filterSubscription !== 'all') {
        byTab = byTab.filter((r) => {
          const kid = childrenList.find((c) => c.id === r.entityId);
          return kid ? matchesSubscriptionFilter(kid.subscriptionType, filterSubscription) : false;
        });
      }
      if (filterPaymentMethod !== 'all') {
        byTab = byTab.filter((r) =>
          paymentsList.some(
            (p) => p.childId === r.entityId && p.paymentMethod === filterPaymentMethod
          )
        );
      }
    }
    const sorted = [...byTab].sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
    );
    if (!searchQuery.trim()) return sorted;
    return smartSearch(sorted, searchQuery, (r) => {
      const fields: string[] = [r.entityName, r.entityCode ?? '', r.periodLabel];
      if (r.reportKind === 'case_report') {
        const kid = childrenList.find((c) => c.id === r.entityId);
        if (kid) {
          fields.push(
            kid.nationalId ?? '',
            kid.birthDate ? calculateChronologicalAge(kid.birthDate)?.formattedDetailed ?? '' : '',
            formatReferralDisplay(kid),
            normalizeSubscriptionLabel(kid.subscriptionType)
          );
        }
      } else if (r.reportKind === 'specialist_report') {
        const sp = specialistsList.find((s) => s.id === r.entityId);
        if (sp) {
          fields.push(
            sp.nationalId ?? '',
            sp.birthDate ? calculateChronologicalAge(sp.birthDate)?.formattedDetailed ?? '' : '',
            formatReferralDisplay(sp)
          );
        }
      } else if (r.reportKind === 'trainee_report') {
        const tr = traineesList.find((t) => t.id === r.entityId);
        if (tr) {
          fields.push(
            tr.nationalId ?? '',
            tr.birthDate ? calculateChronologicalAge(tr.birthDate)?.formattedDetailed ?? '' : '',
            formatReferralDisplay(tr)
          );
        }
      }
      return fields;
    }).map((m) => m.item);
  }, [
    savedReports,
    reportKind,
    showArchived,
    filterSubscription,
    filterPaymentMethod,
    searchQuery,
    childrenList,
    specialistsList,
    traineesList,
    paymentsList,
  ]);

  // IntersectionObserver for max 20 cards
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || filteredSavedReports.length <= visibleLimit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, filteredSavedReports.length));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [filteredSavedReports.length, visibleLimit]);

  // --- Handlers ---

  const openDraftPreview = (highlightEdit = false) => {
    if (!resolvedPeriod.isValid) {
      onNotify('يرجى تحديد الفترة بشكل صحيح (من تاريخ إلى تاريخ).');
      return;
    }
    if (!currentComputedMeta.hasRealData) {
      onNotify(currentComputedMeta.emptyMessage || 'لا توجد بيانات مسجلة بعد');
      return;
    }
    setPreviewSavedReportId(null);
    setPreviewSectionToggles(createDefaultSectionToggles());
    setPreviewLanguage('ar');
    setShowNationalIdInReport(false);
    setPreviewEditedTexts({});
    setPreviewCustomFields([]);
    setEditHighlightHint(highlightEdit);
    setAddingPreviewField(false);
    setComparisonOpen(false);
    setAnnualOpen(false);
    setCertificateTraineeReport(null);
    setPreviewOpen(true);
  };

  const openSavedReportPreview = (report: SmartReportRecord, highlightEdit = false) => {
    setPreviewSavedReportId(report.id);
    setPreviewSectionToggles({
      ...createDefaultSectionToggles(),
      ...(report.sectionToggles ?? {}),
    });
    setPreviewLanguage(report.previewLanguage === 'en' ? 'en' : 'ar');
    setShowNationalIdInReport(Boolean(report.showNationalIdInReport));
    setPreviewEditedTexts({ ...(report.editedTexts ?? {}) });
    setPreviewCustomFields([...(report.customFields ?? [])]);
    setEditHighlightHint(highlightEdit);
    setAddingPreviewField(false);
    setComparisonOpen(false);
    setAnnualOpen(false);
    setCertificateTraineeReport(null);
    setPreviewOpen(true);
  };

  const handleSaveCurrentReport = async (silent = false) => {
    if (!effectivePeriod.isValid || !currentComputedMeta.hasRealData) {
      if (!silent) {
        onNotify(currentComputedMeta.emptyMessage || 'لا توجد بيانات مسجلة بعد');
      }
      return null;
    }

    const now = new Date().toISOString();
    const existing = previewSavedReportId
      ? savedReports.find((r) => r.id === previewSavedReportId)
      : undefined;

    const record: SmartReportRecord = {
      id: existing?.id ?? uid('rep'),
      title: `تقرير - ${currentComputedMeta.entityName} - ${effectivePeriod.label}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      recordType: 'smart_report',
      reportKind: effectiveKind,
      entityId: effectiveEntityId,
      entityCode: currentComputedMeta.entityCode || undefined,
      entityName: currentComputedMeta.entityName,
      childId: effectiveKind === 'case_report' ? effectiveEntityId : undefined,
      periodType: effectivePeriod.periodType,
      periodFrom: effectivePeriod.from,
      periodTo: effectivePeriod.to,
      periodLabel: effectivePeriod.label,
      sectionToggles: previewOpen ? previewSectionToggles : createDefaultSectionToggles(),
      previewLanguage: previewOpen ? previewLanguage : 'ar',
      showNationalIdInReport: previewOpen ? showNationalIdInReport : false,
      editedTexts: previewOpen ? previewEditedTexts : {},
      customFields: previewOpen ? previewCustomFields : [],
      isWeeklyAuto: existing?.isWeeklyAuto ?? false,
      archived: existing?.archived ?? false,
    };

    await putTableRecord('reports', record);
    await loadData();
    await onRefreshDatabaseSummary();
    setPreviewSavedReportId(record.id);
    if (!silent) onNotify('تم حفظ التقرير في سجل التقارير وملف الحالة.');
    return record;
  };

  const handleCommitInlineText = async (key: string, nextValue: string) => {
    const nextMap = { ...previewEditedTexts, [key]: nextValue };
    setPreviewEditedTexts(nextMap);

    // Persist immediately if editing a saved report
    if (previewSavedReportId) {
      const existing = savedReports.find((r) => r.id === previewSavedReportId);
      if (existing) {
        const updated: SmartReportRecord = {
          ...existing,
          editedTexts: nextMap,
          sectionToggles: previewSectionToggles,
          previewLanguage,
          showNationalIdInReport,
          customFields: previewCustomFields,
          updatedAt: new Date().toISOString(),
        };
        await putTableRecord('reports', updated);
        setSavedReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      }
    }
    onNotify('تم حفظ التعديل المباشر في المعاينة.');
  };

  const handleToggleSection = async (key: ReportSectionKey) => {
    const nextToggles = {
      ...previewSectionToggles,
      [key]: !previewSectionToggles[key],
    };
    setPreviewSectionToggles(nextToggles);
    if (previewSavedReportId) {
      const existing = savedReports.find((r) => r.id === previewSavedReportId);
      if (existing) {
        const updated: SmartReportRecord = {
          ...existing,
          sectionToggles: nextToggles,
          updatedAt: new Date().toISOString(),
        };
        await putTableRecord('reports', updated);
        setSavedReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      }
    }
  };

  const handleToggleNationalIdInReport = async () => {
    const nextVal = !showNationalIdInReport;
    setShowNationalIdInReport(nextVal);
    if (previewSavedReportId) {
      const existing = savedReports.find((r) => r.id === previewSavedReportId);
      if (existing) {
        const updated: SmartReportRecord = {
          ...existing,
          showNationalIdInReport: nextVal,
          updatedAt: new Date().toISOString(),
        };
        await putTableRecord('reports', updated);
        setSavedReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      }
    }
  };

  const handleAddFieldInsidePreview = async () => {
    if (!newPreviewFieldLabel.trim()) {
      onNotify('يرجى إدخال اسم الحقل.');
      return;
    }
    const item: ProgramCustomField = {
      id: uid('rfld'),
      label: newPreviewFieldLabel.trim(),
      type: newPreviewFieldType,
      options: [],
      value: newPreviewFieldValue.trim(),
      scope: 'single_program',
    };
    const nextFields = [...previewCustomFields, item];
    setPreviewCustomFields(nextFields);
    setNewPreviewFieldLabel('');
    setNewPreviewFieldValue('');
    setAddingPreviewField(false);

    if (previewSavedReportId) {
      const existing = savedReports.find((r) => r.id === previewSavedReportId);
      if (existing) {
        const updated: SmartReportRecord = {
          ...existing,
          customFields: nextFields,
          updatedAt: new Date().toISOString(),
        };
        await putTableRecord('reports', updated);
        setSavedReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      }
    }
    onNotify('تمت إضافة الحقل الجديد للتقرير بنجاح.');
  };

  const handleExport = async (format: 'word' | 'excel' | 'pdf' | 'json' | 'png') => {
    if (!currentComputedMeta.hasRealData || !previewRef.current) {
      onNotify(currentComputedMeta.emptyMessage || 'لا توجد بيانات مسجلة بعد');
      return;
    }

    const baseFileName = buildReportExportBaseName(
      currentComputedMeta.entityName,
      effectivePeriod.label
    );
    setExportingFormat(format);

    try {
      if (format === 'pdf') {
        window.print();
      } else if (format === 'word') {
        await exportPreviewToWord({
          previewEl: previewRef.current,
          baseFileName,
          primaryColor: settings.primaryColor,
          language: previewLanguage,
        });
      } else if (format === 'excel') {
        await exportPreviewToExcel({
          previewEl: previewRef.current,
          baseFileName,
          language: previewLanguage,
        });
      } else if (format === 'json') {
        await exportPreviewToJson({
          previewEl: previewRef.current,
          baseFileName,
          language: previewLanguage,
          periodLabel: effectivePeriod.label,
          periodFrom: effectivePeriod.from,
          periodTo: effectivePeriod.to,
          entityName: currentComputedMeta.entityName,
          sectionToggles: previewSectionToggles,
          editedTexts: previewEditedTexts,
          customFields: previewCustomFields,
          realPayload: currentComputedMeta.realPayload,
        });
      } else if (format === 'png') {
        await exportPreviewToPng({
          previewEl: previewRef.current,
          baseFileName,
          primaryColor: settings.primaryColor,
          language: previewLanguage,
        });
      }
      onNotify(`تم تجهيز ملف ${format.toUpperCase()} مطابقاً للمعاينة: ${baseFileName}`);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `تعذر التصدير (${format.toUpperCase()}): ${err.message}`
          : `تعذر تصدير ملف ${format.toUpperCase()}`
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const handlePrepareWeeklyReports = async () => {
    const items = generateWeeklyAutoCaseReports({
      children: childrenList,
      assessments: assessmentsList,
      plans: plansList,
      sessions: sessionsList,
      payments: paymentsList,
      packagesList,
    });
    setWeeklyAutoItems(items);
    if (items.length === 0) {
      onNotify('لا توجد بيانات مسجلة بعد');
    } else {
      onNotify(`تم تجهيز ${items.length} تقرير أسبوعي من البيانات الحقيقية.`);
    }
  };

  const handleSaveAllWeeklyPrepared = async () => {
    if (!weeklyAutoItems || weeklyAutoItems.length === 0) return;
    for (const item of weeklyAutoItems) {
      await putTableRecord('reports', item.draftRecord);
    }
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(`تم حفظ ${weeklyAutoItems.length} تقرير أسبوعي في السجل بنجاح.`);
  };

  const buildQuickWhatsappTextForSaved = (rep: SmartReportRecord): string => {
    const parts = [
      `${settings.centerName}`,
      `تقرير: ${rep.entityName}${rep.entityCode ? ` (${rep.entityCode})` : ''}`,
      `الفترة: ${rep.periodLabel}`,
    ];
    if (rep.reportKind === 'case_report') {
      const child = childrenList.find((c) => c.id === rep.entityId) ?? null;
      const data = buildCaseReportData({
        child,
        period: {
          periodType: rep.periodType,
          from: rep.periodFrom,
          to: rep.periodTo,
          label: rep.periodLabel,
          isValid: true,
        },
        assessments: assessmentsList,
        plans: plansList,
        sessions: sessionsList,
        payments: paymentsList,
        packagesList,
      });
      if (data.latestAssessment) {
        parts.push(
          `تقييم BLAF: ${data.latestAssessment.blafTotalScore ?? '-'} من 60`
        );
      }
      parts.push(
        `الجلسات: ${data.sessionsStats.total} (تمت: ${data.sessionsStats.completed} / غياب: ${data.sessionsStats.absent})`
      );
      if (data.totalPaidInPeriod !== null) {
        parts.push(`المدفوع في الفترة: ${data.totalPaidInPeriod} ${currencyLabel}`);
      }
    }
    return parts.join('\n');
  };

  const L = LABELS[previewLanguage];
  const previewDir: 'rtl' | 'ltr' = previewLanguage === 'en' ? 'ltr' : 'rtl';
  const visibleSaved = filteredSavedReports.slice(0, visibleLimit);

  return (
    <div className="flex flex-col gap-4">
      {/* Header + 5 Tabs */}
      <div className="no-print flex flex-col gap-1 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">{screen.label}</h1>
            <p className="text-xs text-slate-500">
              توليد تقارير من البيانات الحقيقية فقط · معاينة قابلة للتعديل المباشر · تصدير مطابق 100%
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {reportKind === 'case_report' && (
              <>
                <button
                  type="button"
                  onClick={handlePrepareWeeklyReports}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تجهيز التقرير الأسبوعي التلقائي</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!compChildAId && childrenList[0]) setCompChildAId(childrenList[0].id);
                    if (!compChildBId && childrenList[1]) setCompChildBId(childrenList[1].id);
                    setPreviewOpen(false);
                    setAnnualOpen(false);
                    setCertificateTraineeReport(null);
                    setComparisonOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shrink-0"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>تقرير مقارنة بين أطفال</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setPreviewOpen(false);
                setComparisonOpen(false);
                setCertificateTraineeReport(null);
                setAnnualOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shrink-0"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>تقرير سنوي للمركز كله</span>
            </button>
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات التقارير الذكية"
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

      {/* Builder Controls Card (Entity + 5 Period Modes + Real-Time Summary + Preview/Save) */}
      <section className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
          <CalendarRange className="w-4 h-4 text-teal-700" />
          <span>إعداد وتوليد {currentTab.label} (بيانات حقيقية تلقائية)</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {/* Entity Dropdown by Tab */}
          {reportKind === 'case_report' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اختيار الطفل (الاسم الكامل + الكود)</span>
              <select
                value={selectedChildId}
                onChange={(e) => setSelectedChildId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
              >
                <option value="">-- اختر الطفل --</option>
                {filteredBuilderChildren.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.code})
                  </option>
                ))}
              </select>
            </label>
          )}

          {reportKind === 'specialist_report' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اختيار الأخصائي</span>
              <select
                value={selectedSpecialistId}
                onChange={(e) => setSelectedSpecialistId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
              >
                <option value="">-- اختر الأخصائي --</option>
                {specialistsList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} — {s.specialty}
                  </option>
                ))}
              </select>
            </label>
          )}

          {reportKind === 'doctor_report' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اختيار الطبيب / الجهة المحولة</span>
              <select
                value={selectedDoctorId}
                onChange={(e) => setSelectedDoctorId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
              >
                <option value="">-- اختر الطبيب --</option>
                {doctorsList.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} {d.specialty ? `— ${d.specialty}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          {reportKind === 'trainee_report' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اختيار المتدرب</span>
              <select
                value={selectedTraineeId}
                onChange={(e) => setSelectedTraineeId(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
              >
                <option value="">-- اختر المتدرب --</option>
                {traineesList.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} — {t.trainingType}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Period Type */}
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-700">نوع الفترة</span>
            <select
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as ReportPeriodType)}
              className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Dynamic Period Controls */}
          {periodType === 'daily' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اختر اليوم</span>
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => setDailyDate(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
              />
            </label>
          )}

          {periodType === 'weekly' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">بداية الأسبوع (7 أيام)</span>
              <input
                type="date"
                value={weeklyStartDate}
                onChange={(e) => setWeeklyStartDate(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900"
              />
            </label>
          )}

          {periodType === 'monthly' && (
            <div className="flex items-end gap-2">
              <label className="flex-1 flex flex-col gap-1">
                <span className="font-medium text-slate-700">الشهر</span>
                <select
                  value={monthlyYearMonth.slice(5, 7)}
                  onChange={(e) =>
                    setMonthlyYearMonth(`${monthlyYearMonth.slice(0, 4)}-${e.target.value}`)
                  }
                  className="h-9 px-2 rounded border border-slate-200 bg-white text-slate-900"
                >
                  {MONTHS_AR.map((m) => (
                    <option key={m.val} value={m.val}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="w-24 flex flex-col gap-1">
                <span className="font-medium text-slate-700">السنة</span>
                <input
                  type="number"
                  min={2020}
                  max={2100}
                  value={monthlyYearMonth.slice(0, 4)}
                  onChange={(e) =>
                    setMonthlyYearMonth(`${e.target.value}-${monthlyYearMonth.slice(5, 7)}`)
                  }
                  className="h-9 px-2 rounded border border-slate-200 bg-white text-slate-900 tabular-nums"
                />
              </label>
            </div>
          )}

          {periodType === 'yearly' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-700">اختر السنة</span>
              <input
                type="number"
                min={2020}
                max={2100}
                value={yearlyYear}
                onChange={(e) => setYearlyYear(e.target.value)}
                className="h-9 px-2.5 rounded border border-slate-200 bg-white text-slate-900 tabular-nums"
              />
            </label>
          )}

          {periodType === 'custom' && (
            <div className="flex items-end gap-2 md:col-span-2 lg:col-span-1">
              <label className="flex-1 flex flex-col gap-1">
                <span className="font-medium text-slate-700">من تاريخ</span>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 px-2 rounded border border-slate-200 bg-white text-slate-900"
                />
              </label>
              <label className="flex-1 flex flex-col gap-1">
                <span className="font-medium text-slate-700">إلى تاريخ</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 px-2 rounded border border-slate-200 bg-white text-slate-900"
                />
              </label>
            </div>
          )}
        </div>

        {/* Real-Time Status + Action Bar */}
        <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-700">
            {!resolvedPeriod.isValid ? (
              <span className="text-red-700 font-medium">
                يرجى تحديد تاريخ البداية والنهاية بشكل صحيح.
              </span>
            ) : !currentComputedMeta.hasRealData ? (
              <span className="text-slate-600 font-medium">
                {currentComputedMeta.emptyMessage || 'لا توجد بيانات مسجلة بعد'}
              </span>
            ) : (
              <span className="text-teal-800 font-medium full-name-display">
                جاهز للمعاينة: {currentComputedMeta.entityName} — {resolvedPeriod.label}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {reportKind === 'trainee_report' &&
              computedTraineeData.hasRealData &&
              computedTraineeData.hasCompletedCertificate && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewOpen(false);
                    setComparisonOpen(false);
                    setAnnualOpen(false);
                    setCertificateTraineeReport(computedTraineeData);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-medium text-amber-900"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>طباعة شهادة إتمام</span>
                </button>
              )}

            <button
              type="button"
              disabled={!currentComputedMeta.hasRealData}
              onClick={() => openDraftPreview(false)}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded text-xs font-medium text-white disabled:opacity-40"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>عرض المعاينة</span>
            </button>

            <button
              type="button"
              disabled={!currentComputedMeta.hasRealData}
              onClick={() => handleSaveCurrentReport(false)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-medium text-slate-700"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ التقرير</span>
            </button>
          </div>
        </div>
      </section>

      {/* Weekly Auto-Reports Prepared List (when triggered) */}
      {weeklyAutoItems && reportKind === 'case_report' && (
        <section className="no-print bg-white border border-teal-200 rounded-lg p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                التقارير الأسبوعية الجاهزة (تجهيز تلقائي - الإرسال الآلي في المرحلة السابعة)
              </h2>
              <p className="text-xs text-slate-500">
                تغطي آخر 7 أيام من البيانات الحقيقية المسجلة للأطفال النشطين فقط
              </p>
            </div>
            <div className="flex items-center gap-2">
              {weeklyAutoItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleSaveAllWeeklyPrepared}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ كل التقارير الأسبوعية</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setWeeklyAutoItems(null)}
                className="h-8 px-2.5 rounded border border-slate-200 text-xs text-slate-600"
              >
                إغلاق
              </button>
            </div>
          </div>

          {weeklyAutoItems.length === 0 ? (
            <p className="text-xs text-slate-600 text-center py-4">لا توجد بيانات مسجلة بعد</p>
          ) : (
            <div className="flex flex-col gap-2">
              {weeklyAutoItems.slice(0, PAGE_SIZE).map((w) => (
                <div
                  key={w.childId}
                  className="w-full border border-slate-200 rounded p-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50"
                >
                  <div>
                    <p className="font-bold text-slate-900 full-name-display">
                      {w.childName} ({w.childCode})
                    </p>
                    <p className="text-slate-600">
                      {w.periodLabel} · جلسات الأسبوع: {w.reportData.sessionsStats.total} ·{' '}
                      {w.hasPeriodActivity ? 'يوجد نشاط مسجل' : 'بدون جلسات في هذا الأسبوع'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChildId(w.childId);
                      setPeriodType('weekly');
                      setWeeklyStartDate(w.periodFrom);
                      openSavedReportPreview(w.draftRecord, false);
                    }}
                    className="h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs text-slate-700"
                  >
                    عرض المعاينة
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Monthly Auto-Reports Section when enabled in Settings */}
      {settings.monthlyAutoReportEnabled && reportKind === 'case_report' && monthlyAutoItems.length > 0 && (
        <section className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                التقارير الشهرية التلقائية الجاهزة (يوم {settings.monthlyAutoReportDay || 1} من كل شهر)
              </h2>
              <p className="text-slate-500">
                ملخص الشهر الحالي ({todayKey.slice(0, 7)}) مبني من الجلسات والأهداف المسجلة لكل طفل نشط.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {monthlyAutoItems.slice(0, 10).map(({ child, data }) => {
              const phone = child.guardianWhatsapp || child.guardianPhone || '';
              const waMsg = [
                `${settings.centerName} — التقرير الشهري (${todayKey.slice(0, 7)})`,
                `الطفل: ${child.fullName} (${child.code})`,
                `الجلسات في الشهر: ${data.sessionsStats.total} (تمت: ${data.sessionsStats.completed} / غياب: ${data.sessionsStats.absent})`,
                data.goalsList.length > 0 ? `الأهداف النشطة: ${data.goalsList.length}` : '',
              ]
                .filter(Boolean)
                .join('\n');
              return (
                <div
                  key={child.id}
                  className="border border-slate-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2 bg-slate-50"
                >
                  <div>
                    <p className="font-bold text-slate-900 full-name-display">
                      {child.fullName} ({child.code})
                    </p>
                    <p className="text-slate-600">
                      جلسات الشهر: {data.sessionsStats.total} (تمت {data.sessionsStats.completed}) · الأهداف: {data.goalsList.length}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChildId(child.id);
                        setPeriodType('monthly');
                        setMonthlyYearMonth(todayKey.slice(0, 7));
                        setPreviewSavedReportId(null);
                        setComparisonOpen(false);
                        setAnnualOpen(false);
                        setCertificateTraineeReport(null);
                        setPreviewOpen(true);
                      }}
                      className="h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                    >
                      عرض المعاينة
                    </button>
                    {phone ? (
                      <a
                        href={buildWhatsappHref(phone, waMsg)}
                        onClick={(e) => {
                          e.preventDefault();
                          openWhatsApp(phone, waMsg, { onNotify });
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>إرسال شهري واتساب</span>
                      </a>
                    ) : (
                      <span className="text-[11px] text-slate-500">بدون رقم واتساب</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search + Subscription/Payment Filters + Archive Filter for Saved Reports List */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث في التقارير بالاسم أو الكود أو الرقم القومي أو السن أو المحول من..."
            className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
          />
        </div>

        {reportKind === 'case_report' && (
          <>
            <select
              value={filterSubscription}
              onChange={(e) => setFilterSubscription(e.target.value)}
              aria-label="فلتر الاشتراك في التقارير"
              className="h-9 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
            >
              <option value="all">كل الاشتراكات</option>
              {SUBSCRIPTION_PLAN_OPTIONS.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
            <select
              value={filterPaymentMethod}
              onChange={(e) => setFilterPaymentMethod(e.target.value)}
              aria-label="فلتر طريقة الدفع في التقارير"
              className="h-9 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
            >
              <option value="all">كل طرق الدفع</option>
              {PAYMENT_METHOD_ORDERED_OPTIONS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          </>
        )}

        <button
          type="button"
          onClick={() => setShowArchived((prev) => !prev)}
          className={`h-8 px-3 rounded border text-xs font-medium ${
            showArchived
              ? 'border-teal-600 bg-teal-50 text-teal-800'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          {showArchived ? 'عرض التقارير النشطة' : 'عرض الأرشيف'}
        </button>
      </div>

      {/* Vertical Saved Report Cards (Strict 1-column stack, max 20 + IntersectionObserver) */}
      {filteredSavedReports.length === 0 ? (
        <div className="no-print bg-white border border-slate-200 rounded-lg p-8 text-center">
          <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
        </div>
      ) : (
        <div className="no-print flex flex-col gap-3">
          {visibleSaved.map((rep) => (
            <article
              key={rep.id}
              className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs text-slate-700"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {rep.entityName}
                    {rep.entityCode ? ` (${rep.entityCode})` : ''}
                  </h3>
                  <p className="text-slate-600">
                    الفترة: {rep.periodLabel} · تم التحديث: {rep.updatedAt.slice(0, 10)}
                    {rep.isWeeklyAuto ? ' · تقرير أسبوعي تلقائي' : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openSavedReportPreview(rep, false)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>عرض المعاينة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSavedReportPreview(rep, true)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSavedReportPreview(rep, false)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>تصدير</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetPhone = (() => {
                        if (rep.reportKind === 'case_report') {
                          const c = childrenList.find((k) => k.id === rep.entityId);
                          return c?.guardianWhatsapp || c?.guardianPhone || '';
                        }
                        if (rep.reportKind === 'specialist_report') {
                          const s = specialistsList.find((sp) => sp.id === rep.entityId);
                          return s?.whatsapp || s?.phone || '';
                        }
                        if (rep.reportKind === 'doctor_report') {
                          const d = doctorsList.find((dc) => dc.id === rep.entityId);
                          return d?.whatsapp || d?.phone || '';
                        }
                        if (rep.reportKind === 'trainee_report') {
                          const t = traineesList.find((tr) => tr.id === rep.entityId);
                          return t?.phone || '';
                        }
                        return settings.whatsapp || settings.phone || '';
                      })();
                      openWhatsApp(targetPhone, buildQuickWhatsappTextForSaved(rep), { onNotify });
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>إرسال واتساب</span>
                  </button>
                  {!rep.archived ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await archiveRecord('reports', rep.id);
                        await loadData();
                        onNotify('تم نقل التقرير للأرشيف.');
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
                        await restoreRecord('reports', rep.id);
                        await loadData();
                        onNotify('تمت استعادة التقرير من الأرشيف.');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-teal-700 hover:bg-teal-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>استعادة</span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}

          {filteredSavedReports.length > visibleLimit && (
            <div ref={loadMoreRef} className="py-3 text-center">
              <button
                type="button"
                onClick={() =>
                  setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, filteredSavedReports.length))
                }
                className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700 hover:bg-slate-50"
              >
                عرض المزيد ({filteredSavedReports.length - visibleLimit} متبقي)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Global Screen Custom Fields Section */}
      <div className="no-print">
        <CustomFieldsSection
          screenId={screen.id}
          tabId={currentTab.id}
          activeChildCode={`reports:${currentTab.id}`}
          customFields={customFields}
          customFieldValues={customFieldValues}
          onAddCustomField={onAddCustomField}
          onUpdateCustomFieldValue={onUpdateCustomFieldValue}
          onRequestAutofillConfirm={onRequestAutofillConfirm}
          onNotify={onNotify}
        />
      </div>

      {/* --- FULL INTERACTIVE PREVIEW & 100% IDENTICAL EXPORT MODAL --- */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex flex-col overflow-y-auto p-2 sm:p-4 print-only-full"
          role="dialog"
          aria-modal="true"
          aria-label="معاينة وتصدير التقرير"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="max-w-4xl w-full mx-auto bg-white border border-slate-200 rounded-lg shadow-lg flex flex-col print-only-full"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Controls & Export Toolbar (Hidden in Print / Exports) */}
            <div className="no-print border-b border-slate-200 p-3 flex flex-col gap-3 bg-slate-50 rounded-t-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(exportingFormat) || !currentComputedMeta.hasRealData}
                    onClick={() => handleExport('word')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-medium text-blue-900 disabled:opacity-40"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Word</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(exportingFormat) || !currentComputedMeta.hasRealData}
                    onClick={() => handleExport('excel')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-medium text-emerald-900 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(exportingFormat) || !currentComputedMeta.hasRealData}
                    onClick={() => handleExport('pdf')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-medium text-rose-900 disabled:opacity-40"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(exportingFormat) || !currentComputedMeta.hasRealData}
                    onClick={() => handleExport('json')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-800 disabled:opacity-40"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(exportingFormat) || !currentComputedMeta.hasRealData}
                    onClick={() => handleExport('png')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-purple-200 bg-purple-50 hover:bg-purple-100 text-xs font-medium text-purple-900 disabled:opacity-40"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>صورة</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewLanguage((prev) => (prev === 'ar' ? 'en' : 'ar'))
                    }
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>{previewLanguage === 'ar' ? 'تحويل لإنجليزي' : 'Switch to Arabic'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAddingPreviewField((prev) => !prev)}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ إضافة حقل</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSaveCurrentReport(false)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewOpen(false)}
                    className="inline-flex items-center justify-center w-8 h-8 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    aria-label="إغلاق المعاينة"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 10 Section Checkboxes + National ID Privacy Toggle */}
              <div className="bg-white border border-slate-200 rounded p-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                <span className="font-bold text-slate-700">بنود التقرير:</span>
                {REPORT_SECTION_KEYS.map((sec) => (
                  <label
                    key={sec.key}
                    className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(previewSectionToggles[sec.key])}
                      onChange={() => handleToggleSection(sec.key)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>{previewLanguage === 'ar' ? sec.ar : sec.en}</span>
                  </label>
                ))}
                {(effectiveKind === 'case_report' ||
                  effectiveKind === 'specialist_report' ||
                  effectiveKind === 'trainee_report') && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-amber-800 font-semibold border-r border-slate-200 pr-3">
                    <input
                      type="checkbox"
                      checked={showNationalIdInReport}
                      onChange={handleToggleNationalIdInReport}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>إظهار الرقم القومي</span>
                  </label>
                )}
              </div>

              {/* Inline Add Custom Field to this Report */}
              {addingPreviewField && (
                <div className="bg-white border border-teal-200 rounded p-2.5 flex flex-wrap items-end gap-2 text-xs">
                  <label className="flex flex-col gap-1 min-w-[160px] flex-1">
                    <span className="font-medium text-slate-700">اسم الحقل الجديد</span>
                    <input
                      type="text"
                      value={newPreviewFieldLabel}
                      onChange={(e) => setNewPreviewFieldLabel(e.target.value)}
                      placeholder="مثال: توصية التغذية / ملاحظة الطبيب"
                      className="h-8 px-2 rounded border border-slate-200"
                    />
                  </label>
                  <label className="flex flex-col gap-1 w-28">
                    <span className="font-medium text-slate-700">النوع</span>
                    <select
                      value={newPreviewFieldType}
                      onChange={(e) => setNewPreviewFieldType(e.target.value as CustomFieldType)}
                      className="h-8 px-2 rounded border border-slate-200 bg-white"
                    >
                      <option value="text">نص</option>
                      <option value="number">رقم</option>
                      <option value="date">تاريخ</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 min-w-[180px] flex-1">
                    <span className="font-medium text-slate-700">القيمة</span>
                    <input
                      type={newPreviewFieldType === 'number' ? 'number' : newPreviewFieldType === 'date' ? 'date' : 'text'}
                      value={newPreviewFieldValue}
                      onChange={(e) => setNewPreviewFieldValue(e.target.value)}
                      placeholder="القيمة الحالية..."
                      className="h-8 px-2 rounded border border-slate-200"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddFieldInsidePreview}
                    className="h-8 px-3 rounded text-white font-medium"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    إضافة للتقرير
                  </button>
                </div>
              )}

              <p
                className={`text-[11px] ${
                  editHighlightHint ? 'text-amber-800 font-bold' : 'text-slate-500'
                }`}
              >
                اضغط على أي فقرة أو رقم أو قيمة داخل المعاينة لتعديلها فوراً — جميع التعديلات تظهر كما هي في Word و Excel و PDF و JSON والصورة.
              </p>
            </div>

            {/* --- EXACT LIVE REPORT DOCUMENT (100% Source of Truth for All Exports) --- */}
            <div
              ref={previewRef}
              dir={previewDir}
              className="rep-doc print-only-full p-5 sm:p-7 bg-white text-slate-900 flex flex-col gap-4"
            >
              {!currentComputedMeta.hasRealData ? (
                <div className="py-12 text-center text-sm font-medium text-slate-600">
                  {currentComputedMeta.emptyMessage || L.noData}
                </div>
              ) : (
                <>
                  {/* Report Letterhead Header */}
                  <div
                    data-report-block="header"
                    className="rep-header border-b-2 pb-3 flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: settings.primaryColor || '#0f766e' }}
                  >
                    <div className="rep-brand flex items-center gap-3">
                      {settings.logoDataUrl && (
                        <img
                          src={settings.logoDataUrl}
                          alt={settings.centerName}
                          className="rep-logo w-12 h-12 rounded object-cover border border-slate-200"
                        />
                      )}
                      <div>
                        <h2 className="rep-title text-base font-bold text-slate-900">
                          <EditableText
                            editKey="header.centerName"
                            defaultValue={settings.centerName}
                            editedTexts={previewEditedTexts}
                            onCommit={handleCommitInlineText}
                          />
                        </h2>
                        <p className="rep-subtitle text-xs text-slate-600">
                          <EditableText
                            editKey="header.reportTitle"
                            defaultValue={L[effectiveKind]}
                            editedTexts={previewEditedTexts}
                            onCommit={handleCommitInlineText}
                          />
                        </p>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 flex flex-col gap-0.5 tabular-nums">
                      <p>
                        <strong>{L.reportDate}:</strong>{' '}
                        {formatGregorianDate(new Date(), previewLanguage)}
                      </p>
                      {settings.reportIncludeHijri && (
                        <p>
                          <strong>{L.hijriDate}:</strong>{' '}
                          {formatHijriDate(new Date(), previewLanguage)}
                        </p>
                      )}
                      <p>
                        <strong>{L.period}:</strong>{' '}
                        <EditableText
                          editKey="header.periodLabel"
                          defaultValue={effectivePeriod.label}
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                    </div>
                  </div>

                  {/* Entity Header Info */}
                  {effectiveKind === 'case_report' && computedCaseData.child && (
                    <div
                      data-report-block="entity_info"
                      className="rep-meta-box bg-slate-50 border border-slate-200 rounded-md p-3 text-xs grid grid-cols-1 sm:grid-cols-2 gap-1.5"
                    >
                      <p className="full-name-display">
                        <strong>{L.fullName}:</strong>{' '}
                        <EditableText
                          editKey="case.childName"
                          defaultValue={computedCaseData.child.fullName}
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                      <p className="tabular-nums">
                        <strong>{L.code}:</strong> {computedCaseData.child.code}
                      </p>
                      <p className="tabular-nums">
                        <strong>{L.birthDate}:</strong> {computedCaseData.child.birthDate || '-'}
                      </p>
                      <p>
                        <strong>{L.chronologicalAge}:</strong>{' '}
                        <EditableText
                          editKey="case.age"
                          defaultValue={computedCaseData.chronologicalAgeFormatted}
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                      <p className="full-name-display">
                        <strong>{L.motherName}:</strong>{' '}
                        <EditableText
                          editKey="case.motherName"
                          defaultValue={computedCaseData.child.motherName || '-'}
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                      <p className="full-name-display">
                        <strong>{L.guardian}:</strong>{' '}
                        <EditableText
                          editKey="case.guardian"
                          defaultValue={computedCaseData.child.guardianName || '-'}
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                      <p className="tabular-nums">
                        <strong>{L.phone}:</strong>{' '}
                        <EditableText
                          editKey="case.phone"
                          defaultValue={
                            computedCaseData.child.guardianPhone ||
                            computedCaseData.child.guardianWhatsapp ||
                            '-'
                          }
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                      <p>
                        <strong>{L.subscriptionType}:</strong>{' '}
                        {computedCaseData.subscriptionDisplay}
                      </p>
                      <p>
                        <strong>{L.referralSource}:</strong> {computedCaseData.referralDisplay}
                      </p>
                      {showNationalIdInReport && (
                        <p className="tabular-nums">
                          <strong>{L.nationalId}:</strong>{' '}
                          {computedCaseData.child.nationalId || '-'}
                        </p>
                      )}
                    </div>
                  )}

                  {effectiveKind === 'specialist_report' && computedSpecialistData.specialist && (
                    <div
                      data-report-block="entity_info"
                      className="rep-meta-box bg-slate-50 border border-slate-200 rounded-md p-3 text-xs grid grid-cols-1 sm:grid-cols-2 gap-1.5"
                    >
                      <p className="full-name-display">
                        <strong>{L.fullName}:</strong> {computedSpecialistData.specialist.fullName}
                      </p>
                      <p>
                        <strong>{L.specialty}:</strong> {computedSpecialistData.specialist.specialty}
                      </p>
                      <p>
                        <strong>{L.age}:</strong> {computedSpecialistData.ageFormatted}
                      </p>
                      <p>
                        <strong>{L.referralSource}:</strong> {computedSpecialistData.referralDisplay}
                      </p>
                      <p>
                        <strong>{L.payMethod}:</strong> {computedSpecialistData.specialist.payMethod}
                      </p>
                      <p className="tabular-nums">
                        <strong>{L.phone}:</strong> {computedSpecialistData.specialist.phone || '-'}
                      </p>
                      {showNationalIdInReport && (
                        <p className="tabular-nums">
                          <strong>{L.nationalId}:</strong>{' '}
                          {computedSpecialistData.specialist.nationalId || '-'}
                        </p>
                      )}
                    </div>
                  )}

                  {effectiveKind === 'doctor_report' && computedDoctorData.doctor && (
                    <div
                      data-report-block="entity_info"
                      className="rep-meta-box bg-slate-50 border border-slate-200 rounded-md p-3 text-xs grid grid-cols-1 sm:grid-cols-2 gap-1.5"
                    >
                      <p className="full-name-display">
                        <strong>{L.fullName}:</strong> {computedDoctorData.doctor.fullName}
                      </p>
                      <p>
                        <strong>{L.clinic}:</strong>{' '}
                        {computedDoctorData.doctor.specialty ||
                          computedDoctorData.doctor.address ||
                          '-'}
                      </p>
                      <p>
                        <strong>{L.payMethod}:</strong> {computedDoctorData.doctor.calcMethod}
                      </p>
                      <p className="tabular-nums">
                        <strong>{L.phone}:</strong> {computedDoctorData.doctor.phone || '-'}
                      </p>
                    </div>
                  )}

                  {effectiveKind === 'trainee_report' && computedTraineeData.trainee && (
                    <div
                      data-report-block="entity_info"
                      className="rep-meta-box bg-slate-50 border border-slate-200 rounded-md p-3 text-xs grid grid-cols-1 sm:grid-cols-2 gap-1.5"
                    >
                      <p className="full-name-display">
                        <strong>{L.fullName}:</strong> {computedTraineeData.trainee.fullName}
                      </p>
                      <p>
                        <strong>{L.trainingType}:</strong>{' '}
                        {computedTraineeData.trainee.trainingType}
                      </p>
                      <p>
                        <strong>{L.age}:</strong> {computedTraineeData.ageFormatted}
                      </p>
                      <p>
                        <strong>{L.referralSource}:</strong> {computedTraineeData.referralDisplay}
                      </p>
                      <p>
                        <strong>{L.payMethod}:</strong> {computedTraineeData.trainee.calcMethod}
                      </p>
                      <p className="tabular-nums">
                        <strong>{L.phone}:</strong> {computedTraineeData.trainee.phone || '-'}
                      </p>
                      {showNationalIdInReport && (
                        <p className="tabular-nums">
                          <strong>{L.nationalId}:</strong>{' '}
                          {computedTraineeData.trainee.nationalId || '-'}
                        </p>
                      )}
                    </div>
                  )}

                  {/* 1. Executive Summary */}
                  {previewSectionToggles.executiveSummary && (
                    <section
                      data-report-block="executiveSummary"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1 mb-2"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.executiveSummary}
                      </h3>
                      <p className="leading-relaxed text-slate-800">
                        <EditableText
                          editKey={`${effectiveKind}.execSummary`}
                          multiline
                          defaultValue={
                            effectiveKind === 'case_report'
                              ? computedCaseData.executiveSummaryText
                              : effectiveKind === 'specialist_report'
                                ? computedSpecialistData.executiveSummaryText
                                : effectiveKind === 'doctor_report'
                                  ? computedDoctorData.executiveSummaryText
                                  : effectiveKind === 'trainee_report'
                                    ? computedTraineeData.executiveSummaryText
                                    : computedManagerData.executiveSummaryText
                          }
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                    </section>
                  )}

                  {/* 2. Domain Details (Case BLAF 12 Domains, OR Breakdown for Specialist/Doctor/Trainee/Manager) */}
                  {previewSectionToggles.domainDetails && (
                    <section
                      data-report-block="domainDetails"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1 mb-2"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {effectiveKind === 'case_report'
                          ? L.domainDetails
                          : effectiveKind === 'specialist_report'
                            ? L.childrenWorkedWith
                            : effectiveKind === 'doctor_report'
                              ? L.incomingCases
                              : effectiveKind === 'trainee_report'
                                ? L.attendanceUnits
                                : L.specialistsPayable}
                      </h3>

                      {effectiveKind === 'case_report' && (
                        <>
                          {computedCaseData.domainRows.length === 0 ? (
                            <p className="text-slate-500">{L.noData}</p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="rep-table w-full border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-100">
                                    <th className="border border-slate-300 p-1.5 text-right">
                                      {L.domain}
                                    </th>
                                    <th className="border border-slate-300 p-1.5 text-center">
                                      {L.score}
                                    </th>
                                    <th className="border border-slate-300 p-1.5 text-right">
                                      {L.domainMentalAge}
                                    </th>
                                    <th className="border border-slate-300 p-1.5 text-right">
                                      {L.interpretation}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {computedCaseData.domainRows.map((d) => (
                                    <tr key={d.domainId}>
                                      <td className="border border-slate-300 p-1.5 font-medium">
                                        {d.domainName}
                                      </td>
                                      <td className="border border-slate-300 p-1.5 text-center tabular-nums font-bold">
                                        <EditableText
                                          editKey={`blaf.score.${d.domainId}`}
                                          defaultValue={`${d.score}`}
                                          editedTexts={previewEditedTexts}
                                          onCommit={handleCommitInlineText}
                                        />
                                      </td>
                                      <td className="border border-slate-300 p-1.5">
                                        {formatMonthsAsYearsAndMonths(d.mentalAgeMonths)}
                                      </td>
                                      <td className="border border-slate-300 p-1.5">
                                        <EditableText
                                          editKey={`blaf.interp.${d.domainId}`}
                                          defaultValue={d.interpretationText}
                                          editedTexts={previewEditedTexts}
                                          onCommit={handleCommitInlineText}
                                        />
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </>
                      )}

                      {effectiveKind === 'specialist_report' && (
                        <p className="full-name-display text-slate-800">
                          <EditableText
                            editKey="spec.childrenList"
                            multiline
                            defaultValue={
                              computedSpecialistData.childrenNames.length > 0
                                ? computedSpecialistData.childrenNames.join(' · ')
                                : L.noData
                            }
                            editedTexts={previewEditedTexts}
                            onCommit={handleCommitInlineText}
                          />
                        </p>
                      )}

                      {effectiveKind === 'doctor_report' && (
                        <>
                          {computedDoctorData.casesInPeriod.length === 0 ? (
                            <p className="text-slate-500">{L.noData}</p>
                          ) : (
                            <table className="rep-table w-full border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-100">
                                  <th className="border border-slate-300 p-1.5">{L.fullName}</th>
                                  <th className="border border-slate-300 p-1.5">{L.sessionDate}</th>
                                  <th className="border border-slate-300 p-1.5">{L.status}</th>
                                  <th className="border border-slate-300 p-1.5">{L.sessionNotes}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {computedDoctorData.casesInPeriod.map((c) => (
                                  <tr key={c.id}>
                                    <td className="border border-slate-300 p-1.5 full-name-display">
                                      {c.childName} ({c.childCode})
                                    </td>
                                    <td className="border border-slate-300 p-1.5 tabular-nums">
                                      {c.referralDate}
                                    </td>
                                    <td className="border border-slate-300 p-1.5">
                                      {c.direction === 'incoming' ? 'واردة للمركز' : 'صادرة من المركز'}
                                    </td>
                                    <td className="border border-slate-300 p-1.5">
                                      {c.notes || '-'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </>
                      )}

                      {effectiveKind === 'trainee_report' && (
                        <>
                          {computedTraineeData.attendanceInPeriod.length === 0 ? (
                            <p className="text-slate-500">{L.noData}</p>
                          ) : (
                            <table className="rep-table w-full border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-100">
                                  <th className="border border-slate-300 p-1.5">{L.sessionDate}</th>
                                  <th className="border border-slate-300 p-1.5">الوحدات</th>
                                  <th className="border border-slate-300 p-1.5">{L.sessionNotes}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {computedTraineeData.attendanceInPeriod.map((att) => (
                                  <tr key={att.id}>
                                    <td className="border border-slate-300 p-1.5 tabular-nums">
                                      {att.date}
                                    </td>
                                    <td className="border border-slate-300 p-1.5 tabular-nums">
                                      {att.unitsCount}
                                    </td>
                                    <td className="border border-slate-300 p-1.5">
                                      {att.notes || '-'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </>
                      )}

                      {effectiveKind === 'manager_finance_report' && (
                        <>
                          {computedManagerData.activeSpecialistsRows.length === 0 &&
                          computedManagerData.activeDoctorsRows.length === 0 ? (
                            <p className="text-slate-500">{L.noData}</p>
                          ) : (
                            <table className="rep-table w-full border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-100">
                                  <th className="border border-slate-300 p-1.5">{L.fullName}</th>
                                  <th className="border border-slate-300 p-1.5">الفئة</th>
                                  <th className="border border-slate-300 p-1.5">الجلسات/الحالات</th>
                                  <th className="border border-slate-300 p-1.5">المستحق</th>
                                </tr>
                              </thead>
                              <tbody>
                                {computedManagerData.activeSpecialistsRows.map((row) => (
                                  <tr key={`sp_${row.name}`}>
                                    <td className="border border-slate-300 p-1.5 full-name-display">
                                      {row.name}
                                    </td>
                                    <td className="border border-slate-300 p-1.5">أخصائي</td>
                                    <td className="border border-slate-300 p-1.5 tabular-nums">
                                      {row.sessionsCount} جلسة
                                    </td>
                                    <td className="border border-slate-300 p-1.5 tabular-nums font-bold">
                                      {row.due} {currencyLabel}
                                    </td>
                                  </tr>
                                ))}
                                {computedManagerData.activeDoctorsRows.map((row) => (
                                  <tr key={`doc_${row.name}`}>
                                    <td className="border border-slate-300 p-1.5 full-name-display">
                                      {row.name}
                                    </td>
                                    <td className="border border-slate-300 p-1.5">طبيب محول</td>
                                    <td className="border border-slate-300 p-1.5 tabular-nums">
                                      {row.casesCount} حالة / {row.sessionsCount} جلسة
                                    </td>
                                    <td className="border border-slate-300 p-1.5 tabular-nums font-bold">
                                      {row.due} {currencyLabel}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </>
                      )}
                    </section>
                  )}

                  {/* 3. Mental Age + Strengths & Weaknesses (Case Report) */}
                  {previewSectionToggles.mentalAge && effectiveKind === 'case_report' && (
                    <section
                      data-report-block="mentalAge"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-1.5"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.mentalAge}
                      </h3>
                      {!computedCaseData.latestAssessment ? (
                        <p className="text-slate-500">{L.noData}</p>
                      ) : (
                        <>
                          <div className="rep-grid-stats flex flex-wrap gap-2">
                            <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                              <strong>{L.totalScore}:</strong>{' '}
                              {computedCaseData.latestAssessment.blafTotalScore ?? '-'} / 60
                            </span>
                            <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                              <strong>{L.overallMentalAge}:</strong>{' '}
                              {formatMonthsAsYearsAndMonths(
                                computedCaseData.latestAssessment.blafGeneralMentalAgeMonths ?? null
                              )}
                            </span>
                            <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                              <strong>{L.devRatio}:</strong>{' '}
                              {computedCaseData.developmentRatioPercent ?? '-'}%
                            </span>
                          </div>
                          <p>
                            <strong>{L.strengths}:</strong>{' '}
                            <EditableText
                              editKey="blaf.strengths"
                              defaultValue={
                                (computedCaseData.latestAssessment.strengths ?? []).length > 0
                                  ? computedCaseData.latestAssessment.strengths!.join('، ')
                                  : '-'
                              }
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                          <p>
                            <strong>{L.weaknesses}:</strong>{' '}
                            <EditableText
                              editKey="blaf.weaknesses"
                              defaultValue={
                                (computedCaseData.latestAssessment.weaknesses ?? []).length > 0
                                  ? computedCaseData.latestAssessment.weaknesses!.join('، ')
                                  : '-'
                              }
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                        </>
                      )}
                    </section>
                  )}

                  {/* 4. Suggested Preliminary Diagnosis (Case Report + Fixed Red Warning) */}
                  {previewSectionToggles.suggestedDiagnosis && effectiveKind === 'case_report' && (
                    <section
                      data-report-block="suggestedDiagnosis"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-2"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.suggestedDiagnosis}
                      </h3>
                      <div className="rep-alert-red bg-red-50 border border-red-200 text-red-700 rounded p-2 font-bold">
                        {L.indicativeWarning}
                      </div>
                      {!computedCaseData.suggestedDiagnosisText ? (
                        <p className="text-slate-500">{L.noData}</p>
                      ) : (
                        <>
                          <p>
                            <strong>{L.suggestedDiagnosis}:</strong>{' '}
                            <EditableText
                              editKey="diag.text"
                              multiline
                              defaultValue={computedCaseData.suggestedDiagnosisText}
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                          <p>
                            <strong>{L.confidence}:</strong>{' '}
                            <EditableText
                              editKey="diag.confidence"
                              defaultValue={computedCaseData.confidenceLevelText || '-'}
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                          <p>
                            <strong>{L.screenings}:</strong>{' '}
                            <EditableText
                              editKey="diag.screenings"
                              multiline
                              defaultValue={computedCaseData.suggestedExamsText || '-'}
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                        </>
                      )}
                    </section>
                  )}

                  {/* 5. Treatment Plan (Case Report) */}
                  {previewSectionToggles.treatmentPlan && effectiveKind === 'case_report' && (
                    <section
                      data-report-block="treatmentPlan"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-2"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.treatmentPlan}
                      </h3>
                      {computedCaseData.plansInScope.length === 0 ? (
                        <p className="text-slate-500">{L.noData}</p>
                      ) : (
                        <table className="rep-table w-full border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-300 p-1.5">{L.planName}</th>
                              <th className="border border-slate-300 p-1.5">{L.specialty}</th>
                              <th className="border border-slate-300 p-1.5">التاريخ</th>
                              <th className="border border-slate-300 p-1.5">نسبة الإنجاز</th>
                            </tr>
                          </thead>
                          <tbody>
                            {computedCaseData.plansInScope.map((pl) => (
                              <tr key={pl.id}>
                                <td className="border border-slate-300 p-1.5 font-medium">
                                  <EditableText
                                    editKey={`plan.name.${pl.id}`}
                                    defaultValue={pl.name || String(pl.title ?? '')}
                                    editedTexts={previewEditedTexts}
                                    onCommit={handleCommitInlineText}
                                  />
                                </td>
                                <td className="border border-slate-300 p-1.5">{pl.specialty}</td>
                                <td className="border border-slate-300 p-1.5 tabular-nums">
                                  {pl.startDate || '-'} → {pl.expectedEndDate || '-'}
                                </td>
                                <td className="border border-slate-300 p-1.5 tabular-nums font-bold">
                                  {pl.progressPercent !== null ? `${pl.progressPercent}%` : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </section>
                  )}

                  {/* 6. Goals & 3 Activities (Case Report) */}
                  {previewSectionToggles.goalsAndActivities && effectiveKind === 'case_report' && (
                    <section
                      data-report-block="goalsAndActivities"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-2"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.goalsAndActivities}
                      </h3>
                      {computedCaseData.goalsList.length === 0 ? (
                        <p className="text-slate-500">{L.noData}</p>
                      ) : (
                        <table className="rep-table w-full border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-300 p-1.5">{L.goalTitle}</th>
                              <th className="border border-slate-300 p-1.5">{L.status}</th>
                              <th className="border border-slate-300 p-1.5">{L.activities}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {computedCaseData.goalsList.map(({ goal }) => (
                              <tr key={goal.id}>
                                <td className="border border-slate-300 p-1.5 font-medium">
                                  <EditableText
                                    editKey={`goal.title.${goal.id}`}
                                    defaultValue={goal.title}
                                    editedTexts={previewEditedTexts}
                                    onCommit={handleCommitInlineText}
                                  />
                                </td>
                                <td className="border border-slate-300 p-1.5 font-semibold">
                                  <EditableText
                                    editKey={`goal.status.${goal.id}`}
                                    defaultValue={goal.status}
                                    editedTexts={previewEditedTexts}
                                    onCommit={handleCommitInlineText}
                                  />
                                </td>
                                <td className="border border-slate-300 p-1.5">
                                  <EditableText
                                    editKey={`goal.acts.${goal.id}`}
                                    multiline
                                    defaultValue={(goal.activities ?? [])
                                      .map((a, idx) => `${idx + 1}. ${a.name}`)
                                      .join(' | ')}
                                    editedTexts={previewEditedTexts}
                                    onCommit={handleCommitInlineText}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </section>
                  )}

                  {/* 7. Sessions in Period (Case, Specialist, Doctor Referred) */}
                  {previewSectionToggles.sessions &&
                    (effectiveKind === 'case_report' ||
                      effectiveKind === 'specialist_report' ||
                      effectiveKind === 'doctor_report') && (
                      <section
                        data-report-block="sessions"
                        className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-2"
                      >
                        <h3
                          className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                          style={{ color: settings.primaryColor || '#0f766e' }}
                        >
                          {L.sessions}
                        </h3>

                        {effectiveKind === 'case_report' && (
                          <>
                            <div className="rep-grid-stats flex flex-wrap gap-2">
                              <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2 py-1">
                                <strong>{L.totalSessions}:</strong>{' '}
                                {computedCaseData.sessionsStats.total}
                              </span>
                              <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2 py-1">
                                <strong>{L.completed}:</strong>{' '}
                                {computedCaseData.sessionsStats.completed}
                              </span>
                              <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2 py-1">
                                <strong>{L.absent}:</strong>{' '}
                                {computedCaseData.sessionsStats.absent}
                              </span>
                              <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2 py-1">
                                <strong>{L.postponed}:</strong>{' '}
                                {computedCaseData.sessionsStats.postponed}
                              </span>
                            </div>
                            {computedCaseData.sessionsInPeriod.length === 0 ? (
                              <p className="text-slate-500">لا توجد جلسات مسجلة في هذه الفترة.</p>
                            ) : (
                              <table className="rep-table w-full border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-100">
                                    <th className="border border-slate-300 p-1.5">
                                      {L.sessionDate}
                                    </th>
                                    <th className="border border-slate-300 p-1.5">
                                      {L.sessionTime}
                                    </th>
                                    <th className="border border-slate-300 p-1.5">{L.specialty}</th>
                                    <th className="border border-slate-300 p-1.5">{L.status}</th>
                                    <th className="border border-slate-300 p-1.5">
                                      {L.sessionNotes}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {computedCaseData.sessionsInPeriod.map((s) => (
                                    <tr key={s.id}>
                                      <td className="border border-slate-300 p-1.5 tabular-nums">
                                        {s.sessionDate}
                                      </td>
                                      <td className="border border-slate-300 p-1.5">
                                        {formatTimeArabic(s.sessionTime)}
                                      </td>
                                      <td className="border border-slate-300 p-1.5">
                                        {s.specialty} ({s.specialistName})
                                      </td>
                                      <td className="border border-slate-300 p-1.5">{s.status}</td>
                                      <td className="border border-slate-300 p-1.5">
                                        <EditableText
                                          editKey={`sess.note.${s.id}`}
                                          defaultValue={
                                            s.sessionSummary ||
                                            s.absenceReason ||
                                            s.specialistNotes ||
                                            s.notes ||
                                            '-'
                                          }
                                          editedTexts={previewEditedTexts}
                                          onCommit={handleCommitInlineText}
                                        />
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </>
                        )}

                        {effectiveKind === 'specialist_report' && (
                          <table className="rep-table w-full border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-100">
                                <th className="border border-slate-300 p-1.5">{L.sessionDate}</th>
                                <th className="border border-slate-300 p-1.5">{L.fullName}</th>
                                <th className="border border-slate-300 p-1.5">{L.status}</th>
                                <th className="border border-slate-300 p-1.5">{L.sessionNotes}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {computedSpecialistData.sessionsInPeriod.map((s) => (
                                <tr key={s.id}>
                                  <td className="border border-slate-300 p-1.5 tabular-nums">
                                    {s.sessionDate}
                                  </td>
                                  <td className="border border-slate-300 p-1.5 full-name-display">
                                    {s.childName} ({s.childCode})
                                  </td>
                                  <td className="border border-slate-300 p-1.5">{s.status}</td>
                                  <td className="border border-slate-300 p-1.5">
                                    <EditableText
                                      editKey={`spec.sess.${s.id}`}
                                      defaultValue={s.sessionSummary || s.notes || '-'}
                                      editedTexts={previewEditedTexts}
                                      onCommit={handleCommitInlineText}
                                    />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}

                        {effectiveKind === 'doctor_report' && (
                          <p className="text-slate-800">
                            <strong>{L.referredSessions}:</strong>{' '}
                            {computedDoctorData.referredSessionsInPeriod.length}
                          </p>
                        )}
                      </section>
                    )}

                  {/* 8. Finance Section (All 5 Report Types) */}
                  {previewSectionToggles.finance && (
                    <section
                      data-report-block="finance"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-1.5"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.finance}
                      </h3>

                      {effectiveKind === 'case_report' && (
                        <>
                          <div className="rep-grid-stats flex flex-wrap gap-2">
                            <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                              <strong>{L.paidInPeriod}:</strong>{' '}
                              <EditableText
                                editKey="case.paidInPeriod"
                                defaultValue={
                                  computedCaseData.totalPaidInPeriod !== null
                                    ? `${computedCaseData.totalPaidInPeriod} ${currencyLabel}`
                                    : L.noData
                                }
                                editedTexts={previewEditedTexts}
                                onCommit={handleCommitInlineText}
                              />
                            </span>
                            <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                              <strong>{L.remainingBalance}:</strong>{' '}
                              <EditableText
                                editKey="case.remaining"
                                defaultValue={
                                  computedCaseData.overallRemainingBalance !== null
                                    ? `${computedCaseData.overallRemainingBalance} ${currencyLabel}`
                                    : computedCaseData.prepaidRemainingLabel || 'مسدد'
                                }
                                editedTexts={previewEditedTexts}
                                onCommit={handleCommitInlineText}
                              />
                            </span>
                            <span className="rep-stat-chip bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                              <strong>{L.paymentMethods}:</strong>{' '}
                              {computedCaseData.paymentMethodsUsed.length > 0
                                ? computedCaseData.paymentMethodsUsed.join(' · ')
                                : '-'}
                            </span>
                          </div>
                        </>
                      )}

                      {effectiveKind === 'specialist_report' && (
                        <div className="flex flex-col gap-1">
                          <p>
                            <strong>{L.totalRevenue}:</strong>{' '}
                            {computedSpecialistData.totalRevenue !== null
                              ? `${computedSpecialistData.totalRevenue} ${currencyLabel}`
                              : '-'}
                          </p>
                          <p>
                            <strong>{L.specialistDue}:</strong>{' '}
                            <EditableText
                              editKey="spec.due"
                              defaultValue={
                                computedSpecialistData.dueAmount !== null
                                  ? `${computedSpecialistData.dueAmount} ${currencyLabel}`
                                  : L.noData
                              }
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                          <p className="text-slate-600">{computedSpecialistData.breakdownNote}</p>
                        </div>
                      )}

                      {effectiveKind === 'doctor_report' && (
                        <div className="flex flex-col gap-1">
                          <p>
                            <strong>{L.incomingCases}:</strong>{' '}
                            {computedDoctorData.incomingCases.length} ·{' '}
                            <strong>{L.outgoingCases}:</strong>{' '}
                            {computedDoctorData.outgoingCases.length}
                          </p>
                          <p>
                            <strong>{L.doctorCommission}:</strong>{' '}
                            <EditableText
                              editKey="doc.due"
                              defaultValue={
                                computedDoctorData.dueAmount !== null
                                  ? `${computedDoctorData.dueAmount} ${currencyLabel}`
                                  : 'مجاناً'
                              }
                              editedTexts={previewEditedTexts}
                              onCommit={handleCommitInlineText}
                            />
                          </p>
                          <p className="text-slate-600">{computedDoctorData.breakdownNote}</p>
                        </div>
                      )}

                      {effectiveKind === 'trainee_report' && (
                        <div className="flex flex-col gap-1">
                          <p>
                            <strong>{L.attendanceUnits}:</strong>{' '}
                            {computedTraineeData.attendanceUnitsInPeriod} ·{' '}
                            <strong>{L.points}:</strong> {computedTraineeData.pointsDisplay}
                          </p>
                          <p>
                            <strong>{L.totalPaidOverall}:</strong>{' '}
                            {computedTraineeData.totalPaidOverall !== null
                              ? `${computedTraineeData.totalPaidOverall} ${currencyLabel}`
                              : '-'}{' '}
                            · <strong>{L.remainingBalance}:</strong>{' '}
                            {computedTraineeData.remainingDueOverall !== null
                              ? `${computedTraineeData.remainingDueOverall} ${currencyLabel}`
                              : '-'}
                          </p>
                        </div>
                      )}

                      {effectiveKind === 'manager_finance_report' && (
                        <table className="rep-table w-full border-collapse text-xs">
                          <tbody>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.parentsRevenue}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums font-bold">
                                <EditableText
                                  editKey="mgr.parentsRev"
                                  defaultValue={`${computedManagerData.parentsRevenue ?? 0} ${currencyLabel}`}
                                  editedTexts={previewEditedTexts}
                                  onCommit={handleCommitInlineText}
                                />
                              </td>
                            </tr>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.traineesCollected}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums font-bold">
                                {computedManagerData.traineesCollected ?? 0} {currencyLabel}
                              </td>
                            </tr>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.totalRevenue}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums font-bold text-teal-800">
                                {computedManagerData.totalRevenue ?? 0} {currencyLabel}
                              </td>
                            </tr>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.specialistsPayable}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums">
                                {computedManagerData.specialistsPayable ?? 0} {currencyLabel}
                              </td>
                            </tr>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.doctorsPayable}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums">
                                {computedManagerData.doctorsPayable ?? 0} {currencyLabel}
                              </td>
                            </tr>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.centerExpenses}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums">
                                {computedManagerData.expensesTotal ?? 0} {currencyLabel}
                              </td>
                            </tr>
                            <tr>
                              <td className="border border-slate-300 p-1.5 font-medium">
                                {L.traineesRemaining}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums">
                                {computedManagerData.traineesRemainingDue ?? 0} {currencyLabel}
                              </td>
                            </tr>
                            <tr className="bg-slate-50">
                              <td className="border border-slate-300 p-1.5 font-bold">
                                {L.netProfit}
                              </td>
                              <td className="border border-slate-300 p-1.5 tabular-nums font-bold">
                                <EditableText
                                  editKey="mgr.netProfit"
                                  defaultValue={`${computedManagerData.netProfit ?? 0} ${currencyLabel}`}
                                  editedTexts={previewEditedTexts}
                                  onCommit={handleCommitInlineText}
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                    </section>
                  )}

                  {/* 9. Parent Guidance (Case Report) */}
                  {previewSectionToggles.parentGuidance && effectiveKind === 'case_report' && (
                    <section
                      data-report-block="parentGuidance"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-1.5"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.parentGuidance}
                      </h3>
                      <p className="leading-relaxed text-slate-800">
                        <EditableText
                          editKey="case.parentGuidance"
                          multiline
                          defaultValue={
                            computedCaseData.parentGuidanceItems.length > 0
                              ? computedCaseData.parentGuidanceItems.join('\n')
                              : L.noData
                          }
                          editedTexts={previewEditedTexts}
                          onCommit={handleCommitInlineText}
                        />
                      </p>
                    </section>
                  )}

                  {/* 10. Visual Bar Chart */}
                  {previewSectionToggles.chart && (
                    <section
                      data-report-block="chart"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-2"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.chart}
                      </h3>
                      {(() => {
                        const points =
                          effectiveKind === 'case_report'
                            ? computedCaseData.chartPoints
                            : effectiveKind === 'specialist_report'
                              ? computedSpecialistData.chartPoints
                              : effectiveKind === 'manager_finance_report'
                                ? computedManagerData.chartPoints
                                : [];

                        if (points.length === 0) {
                          return <p className="text-slate-500">{L.noData}</p>;
                        }

                        return (
                          <div className="flex flex-col gap-1.5">
                            {points.map((pt) => {
                              const pct =
                                pt.maxValue > 0
                                  ? Math.min(100, Math.round((pt.value / pt.maxValue) * 100))
                                  : 0;
                              return (
                                <div
                                  key={pt.label}
                                  className="rep-chart-row flex items-center gap-2 text-xs"
                                >
                                  <span className="rep-chart-label w-40 shrink-0 text-slate-700">
                                    {pt.label}
                                  </span>
                                  <div className="rep-chart-track flex-1 h-3 bg-slate-200 rounded overflow-hidden">
                                    <div
                                      className="rep-chart-fill h-full"
                                      style={{
                                        width: `${pct}%`,
                                        backgroundColor: settings.primaryColor || '#0f766e',
                                      }}
                                    />
                                  </div>
                                  <span className="rep-chart-val w-14 text-center font-bold tabular-nums">
                                    {pt.value}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </section>
                  )}

                  {/* Added Custom Fields inside this Report */}
                  {previewCustomFields.length > 0 && (
                    <section
                      data-report-block="customFields"
                      className="rep-section border border-slate-200 rounded-md p-3 text-xs flex flex-col gap-1.5"
                    >
                      <h3
                        className="rep-section-title font-bold text-sm border-b border-slate-200 pb-1"
                        style={{ color: settings.primaryColor || '#0f766e' }}
                      >
                        {L.customFields}
                      </h3>
                      {previewCustomFields.map((cf) => (
                        <p key={cf.id}>
                          <strong>{cf.label}:</strong>{' '}
                          <EditableText
                            editKey={`cf.${cf.id}`}
                            defaultValue={cf.value || '-'}
                            editedTexts={previewEditedTexts}
                            onCommit={handleCommitInlineText}
                          />
                        </p>
                      ))}
                    </section>
                  )}
                </>
              )}
            </div>
            <div className="no-print border-t border-slate-200 bg-slate-50 p-3 rounded-b-lg flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="inline-flex items-center gap-1.5 h-8 px-4 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- TRAINEE COMPLETION CERTIFICATE PRINT MODAL --- */}
      {certificateTraineeReport && certificateTraineeReport.trainee && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print-only-full"
          role="dialog"
          aria-modal="true"
          aria-label="شهادة إتمام تدريب"
          onClick={() => setCertificateTraineeReport(null)}
        >
          <div
            className="bg-white border-2 border-amber-500 rounded-lg max-w-2xl w-full p-6 flex flex-col gap-4 print-only-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print flex flex-col gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">شهادة إتمام التدريب</span>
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
                    onClick={() => setCertificateTraineeReport(null)}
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
              <h3 className="text-base font-bold text-teal-800">شهادة إتمام برنامج تدريبي</h3>
              <p className="text-xs text-slate-600">يشهد المركز بأن المتدرب / المتدربة:</p>
              <p className="text-base font-bold text-slate-900 full-name-display">
                {certificateTraineeReport.trainee.fullName}
              </p>
              {certShowNationalId && certificateTraineeReport.trainee.nationalId && (
                <p className="text-xs text-slate-700 tabular-nums">
                  الرقم القومي: <strong>{certificateTraineeReport.trainee.nationalId}</strong>
                </p>
              )}
              {certShowAge && certificateTraineeReport.trainee.birthDate && (
                <p className="text-xs text-slate-700">
                  السن: <strong>{certificateTraineeReport.ageFormatted}</strong>
                </p>
              )}
              {certShowReferral && formatReferralDisplay(certificateTraineeReport.trainee) && (
                <p className="text-xs text-slate-700">
                  محول من: <strong>{certificateTraineeReport.referralDisplay}</strong>
                </p>
              )}
              <p className="text-xs text-slate-700">
                قد أتم بنجاح متطلبات: <strong>{certificateTraineeReport.trainee.trainingType}</strong>
              </p>
              <p className="text-xs text-slate-600">
                بإجمالي حضور فعلي مسجل: {certificateTraineeReport.attendanceUnitsInPeriod} وحدة ·
                التاريخ: {todayKey}
              </p>
              <div className="w-full pt-6 flex items-center justify-between text-xs text-slate-600">
                <span>توقيع إدارة المركز</span>
                <span>ختم المركز</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- ADVISORY CHILDREN COMPARISON REPORT MODAL --- */}
      {comparisonOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print-only-full"
          role="dialog"
          aria-modal="true"
          aria-label="تقرير مقارنة بين أطفال"
          onClick={() => setComparisonOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-3 print-only-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900">تقرير مقارنة إرشادية بين طفلين</h2>
              <div className="flex items-center gap-1.5">
                {comparisonData && (
                  <>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!comparisonRef.current) return;
                        await exportPreviewToWord({
                          previewEl: comparisonRef.current,
                          baseFileName: `مقارنة-${comparisonData.childA.code}-${comparisonData.childB.code}`,
                          primaryColor: settings.primaryColor,
                          language: 'ar',
                        });
                        onNotify('تم تصدير تقرير المقارنة بصيغة Word.');
                      }}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>تصدير Word</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setComparisonOpen(false)}
                  className="h-8 px-2.5 rounded border border-slate-200 text-xs"
                >
                  إغلاق
                </button>
              </div>
            </div>

            <div className="no-print grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-slate-700">الطفل الأول</span>
                <select
                  value={compChildAId}
                  onChange={(e) => setCompChildAId(e.target.value)}
                  className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                >
                  <option value="">-- اختر الطفل الأول --</option>
                  {childrenList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-slate-700">الطفل الثاني</span>
                <select
                  value={compChildBId}
                  onChange={(e) => setCompChildBId(e.target.value)}
                  className="h-9 px-2.5 rounded border border-slate-200 bg-white"
                >
                  <option value="">-- اختر الطفل الثاني --</option>
                  {childrenList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {!comparisonData ? (
              <p className="text-xs text-slate-500 text-center py-6">
                {childrenList.length < 2
                  ? 'لا توجد بيانات مسجلة بعد'
                  : 'اختر طفلين مختلفين لعرض المقارنة الإرشادية.'}
              </p>
            ) : (
              <div ref={comparisonRef} dir="rtl" className="flex flex-col gap-3 text-xs">
                <div className="border-b-2 pb-2" style={{ borderColor: settings.primaryColor || '#0f766e' }}>
                  <h3 className="text-base font-bold text-slate-900">{settings.centerName}</h3>
                  <p className="text-slate-600">تقرير مقارنة بين طفلين — {todayKey}</p>
                </div>
                <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded p-2.5 font-bold text-center">
                  {comparisonData.advisoryNote}
                </div>
                <table className="w-full border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 p-2 text-right">المؤشر</th>
                      <th className="border border-slate-300 p-2 text-center full-name-display">
                        {comparisonData.childA.fullName} ({comparisonData.childA.code})
                      </th>
                      <th className="border border-slate-300 p-2 text-center full-name-display">
                        {comparisonData.childB.fullName} ({comparisonData.childB.code})
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">الجلسات المكتملة</td>
                      <td className="border border-slate-300 p-2 text-center font-bold tabular-nums">
                        {comparisonData.sessionsA}
                      </td>
                      <td className="border border-slate-300 p-2 text-center font-bold tabular-nums">
                        {comparisonData.sessionsB}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">نسبة تحقق الأهداف</td>
                      <td className="border border-slate-300 p-2 text-center font-bold tabular-nums">
                        {comparisonData.goalsAchievedPercentA !== null
                          ? `${comparisonData.goalsAchievedPercentA}%`
                          : 'لا توجد خطط'}
                      </td>
                      <td className="border border-slate-300 p-2 text-center font-bold tabular-nums">
                        {comparisonData.goalsAchievedPercentB !== null
                          ? `${comparisonData.goalsAchievedPercentB}%`
                          : 'لا توجد خطط'}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">مجموع تقييم BLAF (من 60)</td>
                      <td className="border border-slate-300 p-2 text-center font-bold tabular-nums">
                        {comparisonData.blafTotalA !== null ? comparisonData.blafTotalA : '-'}
                      </td>
                      <td className="border border-slate-300 p-2 text-center font-bold tabular-nums">
                        {comparisonData.blafTotalB !== null ? comparisonData.blafTotalB : '-'}
                      </td>
                    </tr>
                    {comparisonData.domainRows.map((dom) => (
                      <tr key={dom.domainId}>
                        <td className="border border-slate-300 p-1.5 text-slate-700">
                          مجال BLAF: {dom.domainName}
                        </td>
                        <td className="border border-slate-300 p-1.5 text-center tabular-nums">
                          {dom.scoreA !== null ? `${dom.scoreA} / 5` : '-'}
                        </td>
                        <td className="border border-slate-300 p-1.5 text-center tabular-nums">
                          {dom.scoreB !== null ? `${dom.scoreB} / 5` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- ANNUAL CENTER REPORT MODAL --- */}
      {annualOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print-only-full"
          role="dialog"
          aria-modal="true"
          aria-label="تقرير سنوي للمركز كله"
          onClick={() => setAnnualOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-3 print-only-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">التقرير السنوي الشامل للمركز</h2>
                <input
                  type="number"
                  min={2020}
                  max={2100}
                  value={annualYear}
                  onChange={(e) => setAnnualYear(e.target.value)}
                  className="h-8 w-24 px-2 text-xs rounded border border-slate-200 font-mono-tabular"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {annualCenterData.hasRealData && (
                  <>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!annualRef.current) return;
                        await exportPreviewToWord({
                          previewEl: annualRef.current,
                          baseFileName: `التقرير-السنوي-${annualCenterData.year}`,
                          primaryColor: settings.primaryColor,
                          language: 'ar',
                        });
                        onNotify('تم تصدير التقرير السنوي للمركز بصيغة Word.');
                      }}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>تصدير Word</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setAnnualOpen(false)}
                  className="h-8 px-2.5 rounded border border-slate-200 text-xs"
                >
                  إغلاق
                </button>
              </div>
            </div>

            {!annualCenterData.hasRealData ? (
              <p className="text-xs text-slate-500 text-center py-6">لا توجد بيانات مسجلة بعد</p>
            ) : (
              <div ref={annualRef} dir="rtl" className="flex flex-col gap-3 text-xs">
                <div className="border-b-2 pb-2" style={{ borderColor: settings.primaryColor || '#0f766e' }}>
                  <h3 className="text-base font-bold text-slate-900">{settings.centerName}</h3>
                  <p className="text-slate-600">
                    التقرير السنوي الشامل لعام {annualCenterData.year} · تاريخ الإصدار: {todayKey}
                  </p>
                </div>

                <table className="w-full border-collapse border border-slate-300">
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">إجمالي الأطفال النشطين بالمركز</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums">
                        {annualCenterData.totalChildrenActive}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">الأطفال المسجلين خلال سنة {annualCenterData.year}</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums">
                        {annualCenterData.childrenAddedInYear}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">إجمالي الجلسات في السنة</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums">
                        {annualCenterData.totalSessionsInYear} (مكتملة: {annualCenterData.completedSessionsInYear})
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">نسبة تحقق الأهداف العلاجية</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums">
                        {annualCenterData.overallGoalAchievementPercent !== null
                          ? `${annualCenterData.overallGoalAchievementPercent}%`
                          : 'لا توجد أهداف مسجلة'}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">إجمالي الإيرادات في السنة</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums text-emerald-800">
                        {annualCenterData.totalRevenueInYear} {currencyLabel}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-medium">إجمالي مصاريف المركز في السنة</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums text-rose-700">
                        {annualCenterData.totalExpensesInYear} {currencyLabel}
                      </td>
                    </tr>
                    <tr className="bg-slate-50">
                      <td className="border border-slate-300 p-2 font-bold">صافي النتيجة السنوية</td>
                      <td className="border border-slate-300 p-2 font-bold tabular-nums">
                        {annualCenterData.netResultInYear} {currencyLabel}
                      </td>
                    </tr>
                  </tbody>
                </table>

                {annualCenterData.topSpecialties.length > 0 && (
                  <div className="border border-slate-200 rounded p-3">
                    <h4 className="font-bold text-slate-900 mb-1.5">أكثر التخصصات جلساتاً في {annualCenterData.year}</h4>
                    <div className="flex flex-col gap-1">
                      {annualCenterData.topSpecialties.map((sp) => (
                        <div key={sp.specialty} className="flex items-center justify-between border-b border-slate-100 py-1">
                          <span>{sp.specialty}</span>
                          <span className="font-bold tabular-nums">{sp.count} جلسة</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
