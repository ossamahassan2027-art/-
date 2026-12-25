import {
  calculateChronologicalAge,
  formatReferralDisplay,
  getLocalDateKey,
  normalizeSubscriptionLabel,
} from './arabicUtils';
import { BLAF_DOMAINS, formatMonthsAsYearsAndMonths, getChildAgeInMonths } from './blafEngine';
import {
  computeTraineeAccount,
  getChildFinancialSummary,
  getChildPrepaidPackageStatus,
} from './financeEngine';
import type {
  AssessmentRecord,
  BlafDomainScore,
  CenterExpenseRecord,
  ChildProfileRecord,
  PackageRecord,
  PaymentRecord,
  PlanGoalItem,
  ReferralCaseRecord,
  ReferralDoctorRecord,
  ReportPeriodType,
  ReportSectionKey,
  SessionRecord,
  SmartReportRecord,
  SpecialistMonthlyAdjustmentRecord,
  SpecialistRecord,
  TraineeFinanceRecord,
  TreatmentPlanRecord,
} from '../types/system';

export const REPORT_SECTION_KEYS: {
  key: ReportSectionKey;
  ar: string;
  en: string;
}[] = [
  { key: 'executiveSummary', ar: 'ملخص تنفيذي', en: 'Executive Summary' },
  { key: 'domainDetails', ar: 'تفصيلي لكل مجال', en: 'Domain Breakdown' },
  { key: 'mentalAge', ar: 'العمر العقلي', en: 'Mental Age' },
  { key: 'suggestedDiagnosis', ar: 'التشخيص المقترح', en: 'Indicative Diagnosis' },
  { key: 'treatmentPlan', ar: 'الخطة العلاجية', en: 'Treatment Plan' },
  { key: 'goalsAndActivities', ar: 'الأهداف والأنشطة', en: 'Goals & Activities' },
  { key: 'sessions', ar: 'الجلسات', en: 'Sessions' },
  { key: 'finance', ar: 'المالية', en: 'Financial Summary' },
  { key: 'parentGuidance', ar: 'إرشادات للوالدين', en: 'Parent Guidance' },
  { key: 'chart', ar: 'الرسم البياني', en: 'Performance Chart' },
];

export function createDefaultSectionToggles(): Record<ReportSectionKey, boolean> {
  return {
    executiveSummary: true,
    domainDetails: true,
    mentalAge: true,
    suggestedDiagnosis: true,
    treatmentPlan: true,
    goalsAndActivities: true,
    sessions: true,
    finance: true,
    parentGuidance: true,
    chart: true,
  };
}

export interface ResolvedReportPeriod {
  periodType: ReportPeriodType;
  from: string;
  to: string;
  label: string;
  isValid: boolean;
}

export function resolveReportPeriodBounds(params: {
  periodType: ReportPeriodType;
  dailyDate: string;
  weeklyStartDate: string;
  monthlyYearMonth: string;
  yearlyYear: string;
  customFrom: string;
  customTo: string;
}): ResolvedReportPeriod {
  const {
    periodType,
    dailyDate,
    weeklyStartDate,
    monthlyYearMonth,
    yearlyYear,
    customFrom,
    customTo,
  } = params;

  if (periodType === 'daily') {
    const d = dailyDate || getLocalDateKey();
    return {
      periodType,
      from: d,
      to: d,
      label: `يومي (${d})`,
      isValid: Boolean(d),
    };
  }

  if (periodType === 'weekly') {
    const startStr = weeklyStartDate || getLocalDateKey();
    const start = new Date(`${startStr}T12:00:00`);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const toStr = getLocalDateKey(end);
    return {
      periodType,
      from: startStr,
      to: toStr,
      label: `أسبوعي (${startStr} إلى ${toStr})`,
      isValid: Boolean(startStr),
    };
  }

  if (periodType === 'monthly') {
    const ym = monthlyYearMonth || getLocalDateKey().slice(0, 7);
    return {
      periodType,
      from: `${ym}-01`,
      to: `${ym}-31`,
      label: `شهري (${ym})`,
      isValid: /^\d{4}-\d{2}$/.test(ym),
    };
  }

  if (periodType === 'yearly') {
    const y = yearlyYear || getLocalDateKey().slice(0, 4);
    return {
      periodType,
      from: `${y}-01-01`,
      to: `${y}-12-31`,
      label: `سنوي (${y})`,
      isValid: /^\d{4}$/.test(y),
    };
  }

  // custom
  if (!customFrom || !customTo || customFrom > customTo) {
    return {
      periodType,
      from: customFrom || '',
      to: customTo || '',
      label:
        customFrom && customTo
          ? `من ${customFrom} إلى ${customTo}`
          : 'فترة محددة غير مكتملة',
      isValid: false,
    };
  }

  return {
    periodType,
    from: customFrom,
    to: customTo,
    label: `من ${customFrom} إلى ${customTo}`,
    isValid: true,
  };
}

// --- 1. Case Report Real Data ---

export interface CaseReportComputedData {
  kind: 'case_report';
  hasRealData: boolean;
  emptyMessage: string;
  child: ChildProfileRecord | null;
  chronologicalAgeFormatted: string;
  chronologicalAgeMonths: number | null;
  referralDisplay: string;
  subscriptionDisplay: string;
  latestAssessment: AssessmentRecord | null;
  developmentRatioPercent: number | null;
  suggestedDiagnosisText: string;
  confidenceLevelText: string;
  suggestedExamsText: string;
  domainRows: BlafDomainScore[];
  plansInScope: TreatmentPlanRecord[];
  goalsList: { planName: string; specialty: string; goal: PlanGoalItem }[];
  sessionsInPeriod: SessionRecord[];
  sessionsStats: {
    total: number;
    completed: number;
    absent: number;
    postponed: number;
    booked: number;
    cancelled: number;
  };
  paymentsInPeriod: PaymentRecord[];
  totalPaidInPeriod: number | null;
  paymentMethodsUsed: string[];
  overallRemainingBalance: number | null;
  prepaidRemainingLabel: string;
  parentGuidanceItems: string[];
  chartPoints: { label: string; value: number; maxValue: number }[];
  executiveSummaryText: string;
}

export function buildCaseReportData(params: {
  child: ChildProfileRecord | null;
  period: ResolvedReportPeriod;
  assessments: AssessmentRecord[];
  plans: TreatmentPlanRecord[];
  sessions: SessionRecord[];
  payments: PaymentRecord[];
  packagesList: PackageRecord[];
}): CaseReportComputedData {
  const { child, period, assessments, plans, sessions, payments, packagesList } = params;

  if (!child || !period.isValid) {
    return {
      kind: 'case_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      child: null,
      chronologicalAgeFormatted: 'لا توجد بيانات مسجلة بعد',
      chronologicalAgeMonths: null,
      referralDisplay: 'لا توجد بيانات مسجلة بعد',
      subscriptionDisplay: '-',
      latestAssessment: null,
      developmentRatioPercent: null,
      suggestedDiagnosisText: '',
      confidenceLevelText: '',
      suggestedExamsText: '',
      domainRows: [],
      plansInScope: [],
      goalsList: [],
      sessionsInPeriod: [],
      sessionsStats: { total: 0, completed: 0, absent: 0, postponed: 0, booked: 0, cancelled: 0 },
      paymentsInPeriod: [],
      totalPaidInPeriod: null,
      paymentMethodsUsed: [],
      overallRemainingBalance: null,
      prepaidRemainingLabel: '',
      parentGuidanceItems: [],
      chartPoints: [],
      executiveSummaryText: '',
    };
  }

  // Real assessments for this child (BLAF preferred, newest <= period.to, or newest overall)
  const childAssessments = [...assessments]
    .filter((a) => !a.archived && a.childId === child.id)
    .sort((a, b) => (b.assessmentDate || b.createdAt).localeCompare(a.assessmentDate || a.createdAt));

  const blafAssessments = childAssessments.filter(
    (a) => a.testType === 'blaf' || a.testName === 'BLAF'
  );
  const blafInOrBeforePeriod =
    blafAssessments.find((a) => a.assessmentDate <= period.to) ?? blafAssessments[0] ?? null;

  const ageRefDate = blafInOrBeforePeriod?.assessmentDate || period.to || undefined;
  const age = calculateChronologicalAge(child.birthDate, ageRefDate);
  const ageMonths = getChildAgeInMonths(child.birthDate, ageRefDate);

  const domainRows: BlafDomainScore[] = blafInOrBeforePeriod?.blafDomains ?? [];
  const overallMentalMonths = blafInOrBeforePeriod?.blafGeneralMentalAgeMonths ?? null;
  const developmentRatioPercent =
    overallMentalMonths !== null && ageMonths && ageMonths > 0
      ? Math.round((overallMentalMonths / ageMonths) * 100)
      : null;

  const diagParts: string[] = [...(blafInOrBeforePeriod?.guidedDiagnoses ?? [])];
  if (blafInOrBeforePeriod?.otherDiagnosisText?.trim()) {
    diagParts.push(blafInOrBeforePeriod.otherDiagnosisText.trim());
  }
  const suggestedDiagnosisText = diagParts.join(' · ');
  const confidenceLevelText = blafInOrBeforePeriod?.confidenceLevel || '';
  const suggestedExamsText = blafInOrBeforePeriod?.suggestedExams || '';

  // Plans for child
  const plansInScope = plans.filter((p) => !p.archived && p.childId === child.id);
  const goalsList: { planName: string; specialty: string; goal: PlanGoalItem }[] = [];
  for (const pl of plansInScope) {
    for (const g of pl.goals ?? []) {
      goalsList.push({
        planName: pl.name || String(pl.title ?? ''),
        specialty: pl.specialty,
        goal: g,
      });
    }
  }

  // Sessions strictly inside [period.from, period.to]
  const sessionsInPeriod = [...sessions]
    .filter(
      (s) =>
        !s.archived &&
        s.childId === child.id &&
        s.sessionDate >= period.from &&
        s.sessionDate <= period.to
    )
    .sort((a, b) =>
      `${a.sessionDate} ${a.sessionTime}`.localeCompare(`${b.sessionDate} ${b.sessionTime}`)
    );

  const sessionsStats = {
    total: sessionsInPeriod.length,
    completed: sessionsInPeriod.filter((s) => s.status === 'تمت').length,
    absent: sessionsInPeriod.filter((s) => s.status === 'غياب').length,
    postponed: sessionsInPeriod.filter((s) => s.status === 'تأجيل').length,
    booked: sessionsInPeriod.filter((s) => s.status === 'محجوزة').length,
    cancelled: sessionsInPeriod.filter((s) => s.status === 'إلغاء').length,
  };

  // Payments strictly inside [period.from, period.to]
  const paymentsInPeriod = [...payments]
    .filter(
      (p) =>
        p.childId === child.id &&
        p.paymentDate >= period.from &&
        p.paymentDate <= period.to
    )
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  const totalPaidInPeriod =
    paymentsInPeriod.length > 0
      ? paymentsInPeriod.reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0)
      : null;

  const paymentMethodsUsed = Array.from(
    new Set(paymentsInPeriod.map((p) => p.paymentMethod).filter(Boolean))
  );

  const financeSummary = getChildFinancialSummary(child.id, payments, packagesList);
  const prepaidStatus = getChildPrepaidPackageStatus(child.id, payments);

  // Parent guidance strictly derived from real session parentNotes + real weakness domains
  const parentGuidanceItems: string[] = [];
  for (const s of sessionsInPeriod) {
    if (s.parentNotes && s.parentNotes.trim()) {
      parentGuidanceItems.push(`${s.sessionDate} (${s.specialty}): ${s.parentNotes.trim()}`);
    }
  }
  const weaknessesArr = blafInOrBeforePeriod?.weaknesses ?? [];
  if (weaknessesArr.length > 0) {
    parentGuidanceItems.push(
      `التركيز المنزلي على مجالات الدعم: ${weaknessesArr.join('، ')}.`
    );
  }
  if (child.notes && child.notes.trim()) {
    parentGuidanceItems.push(`ملاحظة ملف الحالة: ${child.notes.trim()}`);
  }

  // Chart data from real BLAF scores (or sessions counts if no BLAF recorded)
  const chartPoints: { label: string; value: number; maxValue: number }[] =
    domainRows.length > 0
      ? domainRows.map((d) => ({
          label: d.domainName,
          value: Number(d.score) || 0,
          maxValue: 5,
        }))
      : sessionsInPeriod.length > 0
        ? [
            { label: 'تمت', value: sessionsStats.completed, maxValue: Math.max(1, sessionsStats.total) },
            { label: 'غياب', value: sessionsStats.absent, maxValue: Math.max(1, sessionsStats.total) },
            { label: 'تأجيل', value: sessionsStats.postponed, maxValue: Math.max(1, sessionsStats.total) },
            { label: 'محجوزة', value: sessionsStats.booked, maxValue: Math.max(1, sessionsStats.total) },
          ]
        : [];

  const summaryParts: string[] = [
    `تقرير الحالة الشامل للطفل ${child.fullName} (كود ${child.code}) خلال الفترة ${period.label}.`,
  ];
  if (blafInOrBeforePeriod) {
    summaryParts.push(
      `آخر تقييم BLAF بتاريخ ${blafInOrBeforePeriod.assessmentDate}: المجموع ${blafInOrBeforePeriod.blafTotalScore ?? '-'} من 60، العمر العقلي العام ${formatMonthsAsYearsAndMonths(overallMentalMonths)}.`
    );
  }
  if (plansInScope.length > 0) {
    summaryParts.push(
      `الخطط العلاجية النشطة: ${plansInScope.length} خطة بإجمالي ${goalsList.length} هدف.`
    );
  }
  if (sessionsStats.total > 0) {
    summaryParts.push(
      `الجلسات خلال الفترة: ${sessionsStats.total} جلسة (${sessionsStats.completed} تمت، ${sessionsStats.absent} غياب، ${sessionsStats.postponed} تأجيل).`
    );
  } else {
    summaryParts.push('لا توجد جلسات مسجلة في هذه الفترة.');
  }

  return {
    kind: 'case_report',
    hasRealData: true,
    emptyMessage: '',
    child,
    chronologicalAgeFormatted: age ? age.formattedDetailed : 'لا توجد بيانات مسجلة بعد',
    chronologicalAgeMonths: ageMonths,
    referralDisplay: formatReferralDisplay(child) || 'لا توجد بيانات مسجلة بعد',
    subscriptionDisplay: normalizeSubscriptionLabel(child.subscriptionType) || '-',
    latestAssessment: blafInOrBeforePeriod,
    developmentRatioPercent,
    suggestedDiagnosisText,
    confidenceLevelText,
    suggestedExamsText,
    domainRows,
    plansInScope,
    goalsList,
    sessionsInPeriod,
    sessionsStats,
    paymentsInPeriod,
    totalPaidInPeriod,
    paymentMethodsUsed,
    overallRemainingBalance: financeSummary.remainingBalance,
    prepaidRemainingLabel: prepaidStatus.hasPrepaidPackage ? prepaidStatus.alertMessage : '',
    parentGuidanceItems,
    chartPoints,
    executiveSummaryText: summaryParts.join(' '),
  };
}

// --- 2. Specialist Report Real Data ---

export interface SpecialistReportComputedData {
  kind: 'specialist_report';
  hasRealData: boolean;
  emptyMessage: string;
  specialist: SpecialistRecord | null;
  ageFormatted: string;
  referralDisplay: string;
  sessionsInPeriod: SessionRecord[];
  completedSessions: SessionRecord[];
  childrenNames: string[];
  totalRevenue: number | null;
  dueAmount: number | null;
  breakdownNote: string;
  executiveSummaryText: string;
  chartPoints: { label: string; value: number; maxValue: number }[];
}

export function buildSpecialistReportData(params: {
  specialist: SpecialistRecord | null;
  period: ResolvedReportPeriod;
  sessions: SessionRecord[];
  adjustments: SpecialistMonthlyAdjustmentRecord[];
}): SpecialistReportComputedData {
  const { specialist, period, sessions, adjustments } = params;

  if (!specialist || !period.isValid) {
    return {
      kind: 'specialist_report',
      hasRealData: false,
      emptyMessage: 'لا توجد جلسات مسجلة في هذه الفترة',
      specialist: null,
      ageFormatted: 'لا توجد بيانات مسجلة بعد',
      referralDisplay: 'لا توجد بيانات مسجلة بعد',
      sessionsInPeriod: [],
      completedSessions: [],
      childrenNames: [],
      totalRevenue: null,
      dueAmount: null,
      breakdownNote: '',
      executiveSummaryText: '',
      chartPoints: [],
    };
  }

  const specAge = specialist.birthDate ? calculateChronologicalAge(specialist.birthDate) : null;
  const ageFormatted = specAge ? specAge.formattedDetailed : 'لا توجد بيانات مسجلة بعد';
  const referralDisplay = formatReferralDisplay(specialist) || 'لا توجد بيانات مسجلة بعد';

  const sessionsInPeriod = [...sessions]
    .filter(
      (s) =>
        !s.archived &&
        s.specialistId === specialist.id &&
        s.sessionDate >= period.from &&
        s.sessionDate <= period.to
    )
    .sort((a, b) =>
      `${a.sessionDate} ${a.sessionTime}`.localeCompare(`${b.sessionDate} ${b.sessionTime}`)
    );

  if (sessionsInPeriod.length === 0) {
    return {
      kind: 'specialist_report',
      hasRealData: false,
      emptyMessage: 'لا توجد جلسات مسجلة في هذه الفترة',
      specialist,
      ageFormatted,
      referralDisplay,
      sessionsInPeriod: [],
      completedSessions: [],
      childrenNames: [],
      totalRevenue: null,
      dueAmount: null,
      breakdownNote: '',
      executiveSummaryText: '',
      chartPoints: [],
    };
  }

  const completedSessions = sessionsInPeriod.filter((s) => s.status === 'تمت');
  const childrenNames = Array.from(
    new Set(sessionsInPeriod.map((s) => `${s.childName} (${s.childCode})`))
  );

  const sessionPrice = Number(specialist.sessionPrice) || 0;
  const payValueNum = Number(specialist.payValue) || 0;

  // Match monthly adjustments overlapping [period.from, period.to]
  const fromYm = period.from.slice(0, 7);
  const toYm = period.to.slice(0, 7);
  const matchingAdjustments = adjustments.filter(
    (adj) =>
      adj.specialistId === specialist.id && adj.yearMonth >= fromYm && adj.yearMonth <= toYm
  );
  const totalBonus = matchingAdjustments.reduce(
    (sum, adj) => sum + (Number(adj.bonusAmount) || 0),
    0
  );
  const totalCustom = matchingAdjustments.reduce(
    (sum, adj) => sum + (Number(adj.customAgreementAmount) || 0),
    0
  );

  let totalRevenue: number | null = null;
  let dueAmount: number | null = null;
  let breakdownNote = '';

  if (completedSessions.length === 0) {
    breakdownNote = `يوجد ${sessionsInPeriod.length} جلسة مسجلة في الفترة ولكن لا توجد جلسات منفذة (تمت) لحساب مستحقات مالية بعد.`;
  } else {
    totalRevenue = sessionPrice > 0 ? completedSessions.length * sessionPrice : null;

    if (specialist.payMethod === 'نسبة من إيراد الجلسة') {
      const perSessionShare = Math.round((sessionPrice * payValueNum) / 100);
      dueAmount = completedSessions.length * perSessionShare;
      breakdownNote = `نسبة ${payValueNum}% من إيراد ${completedSessions.length} جلسة منفذة × ${sessionPrice}`;
    } else if (specialist.payMethod === 'مكافأة') {
      dueAmount = payValueNum + totalBonus;
      breakdownNote = `مبلغ أساسي (${payValueNum}) + مكافأة إضافية (${totalBonus})`;
    } else if (specialist.payMethod === 'شهري ثابت') {
      dueAmount = payValueNum;
      breakdownNote = `مرتب شهري ثابت (${payValueNum}) عن ${completedSessions.length} جلسة منفذة`;
    } else {
      dueAmount = totalCustom > 0 ? totalCustom : payValueNum;
      breakdownNote = `اتفاق خاص (${dueAmount}) عن ${completedSessions.length} جلسة منفذة`;
    }
  }

  const statusCounts = [
    { label: 'تمت', value: completedSessions.length },
    { label: 'غياب', value: sessionsInPeriod.filter((s) => s.status === 'غياب').length },
    { label: 'تأجيل', value: sessionsInPeriod.filter((s) => s.status === 'تأجيل').length },
    { label: 'محجوزة', value: sessionsInPeriod.filter((s) => s.status === 'محجوزة').length },
  ];
  const maxVal = Math.max(1, ...statusCounts.map((c) => c.value));

  return {
    kind: 'specialist_report',
    hasRealData: true,
    emptyMessage: '',
    specialist,
    ageFormatted,
    referralDisplay,
    sessionsInPeriod,
    completedSessions,
    childrenNames,
    totalRevenue,
    dueAmount,
    breakdownNote,
    executiveSummaryText: `تقرير أداء وحساب الأخصائي ${specialist.fullName} (${specialist.specialty}) خلال الفترة ${period.label}: إجمالي الجلسات ${sessionsInPeriod.length} منها ${completedSessions.length} جلسة منفذة مع ${childrenNames.length} طفل.`,
    chartPoints: statusCounts.map((c) => ({ ...c, maxValue: maxVal })),
  };
}

// --- 3. Doctor Report Real Data ---

export interface DoctorReportComputedData {
  kind: 'doctor_report';
  hasRealData: boolean;
  emptyMessage: string;
  doctor: ReferralDoctorRecord | null;
  casesInPeriod: ReferralCaseRecord[];
  incomingCases: ReferralCaseRecord[];
  outgoingCases: ReferralCaseRecord[];
  referredSessionsInPeriod: SessionRecord[];
  dueAmount: number | null;
  breakdownNote: string;
  executiveSummaryText: string;
}

export function buildDoctorReportData(params: {
  doctor: ReferralDoctorRecord | null;
  period: ResolvedReportPeriod;
  referralCases: ReferralCaseRecord[];
  sessions: SessionRecord[];
}): DoctorReportComputedData {
  const { doctor, period, referralCases, sessions } = params;

  if (!doctor || !period.isValid) {
    return {
      kind: 'doctor_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      doctor: null,
      casesInPeriod: [],
      incomingCases: [],
      outgoingCases: [],
      referredSessionsInPeriod: [],
      dueAmount: null,
      breakdownNote: '',
      executiveSummaryText: '',
    };
  }

  const doctorAllCases = referralCases.filter((c) => !c.archived && c.doctorId === doctor.id);
  const casesInPeriod = doctorAllCases
    .filter((c) => c.referralDate >= period.from && c.referralDate <= period.to)
    .sort((a, b) => b.referralDate.localeCompare(a.referralDate));

  const incomingAllIds = Array.from(
    new Set(doctorAllCases.filter((c) => c.direction === 'incoming').map((c) => c.childId))
  );

  const referredSessionsInPeriod = sessions.filter(
    (s) =>
      !s.archived &&
      s.status === 'تمت' &&
      s.sessionDate >= period.from &&
      s.sessionDate <= period.to &&
      incomingAllIds.includes(s.childId)
  );

  if (casesInPeriod.length === 0 && referredSessionsInPeriod.length === 0) {
    return {
      kind: 'doctor_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      doctor,
      casesInPeriod: [],
      incomingCases: [],
      outgoingCases: [],
      referredSessionsInPeriod: [],
      dueAmount: null,
      breakdownNote: '',
      executiveSummaryText: '',
    };
  }

  const incomingCases = casesInPeriod.filter((c) => c.direction === 'incoming');
  const outgoingCases = casesInPeriod.filter((c) => c.direction === 'outgoing');
  const rate = Number(doctor.commissionValue) || 0;

  let dueAmount: number | null = null;
  let breakdownNote = '';

  if (doctor.calcMethod === 'مجاناً' || doctor.agreementType === 'مجاناً') {
    dueAmount = null;
    breakdownNote = 'اتفاق مجاناً بدون عمولة مالية.';
  } else if (doctor.calcMethod === 'عن كل جلسة للطفل') {
    dueAmount = referredSessionsInPeriod.length * rate;
    breakdownNote = `${referredSessionsInPeriod.length} جلسة منفذة لأطفال محولين × ${rate}`;
  } else if (doctor.calcMethod === 'عن كل تحويل') {
    dueAmount = incomingCases.length * rate;
    breakdownNote = `${incomingCases.length} حالة محولة للمركز × ${rate}`;
  } else {
    dueAmount = rate;
    breakdownNote = `مبلغ شهري ثابت (${rate}) مع ${casesInPeriod.length} حالة محولة في الفترة`;
  }

  return {
    kind: 'doctor_report',
    hasRealData: true,
    emptyMessage: '',
    doctor,
    casesInPeriod,
    incomingCases,
    outgoingCases,
    referredSessionsInPeriod,
    dueAmount,
    breakdownNote,
    executiveSummaryText: `تقرير الطبيب/الجهة المحولة ${doctor.fullName} خلال الفترة ${period.label}: حالات واردة للمركز ${incomingCases.length}، حالات صادرة من المركز ${outgoingCases.length}، وجلسات منفذة للحالات المحولة ${referredSessionsInPeriod.length}.`,
  };
}

// --- 4. Trainee Report Real Data ---

export interface TraineeReportComputedData {
  kind: 'trainee_report';
  hasRealData: boolean;
  emptyMessage: string;
  trainee: TraineeFinanceRecord | null;
  ageFormatted: string;
  referralDisplay: string;
  attendanceInPeriod: TraineeFinanceRecord['attendanceLogs'];
  paymentsInPeriod: TraineeFinanceRecord['paymentsLogs'];
  attendanceUnitsInPeriod: number;
  paidInPeriod: number | null;
  totalDueOverall: number | null;
  totalPaidOverall: number | null;
  remainingDueOverall: number | null;
  pointsDisplay: string;
  hasCompletedCertificate: boolean;
  executiveSummaryText: string;
}

export function buildTraineeReportData(params: {
  trainee: TraineeFinanceRecord | null;
  period: ResolvedReportPeriod;
}): TraineeReportComputedData {
  const { trainee, period } = params;

  if (!trainee || !period.isValid) {
    return {
      kind: 'trainee_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      trainee: null,
      ageFormatted: 'لا توجد بيانات مسجلة بعد',
      referralDisplay: 'لا توجد بيانات مسجلة بعد',
      attendanceInPeriod: [],
      paymentsInPeriod: [],
      attendanceUnitsInPeriod: 0,
      paidInPeriod: null,
      totalDueOverall: null,
      totalPaidOverall: null,
      remainingDueOverall: null,
      pointsDisplay: '-',
      hasCompletedCertificate: false,
      executiveSummaryText: '',
    };
  }

  const trAge = trainee.birthDate ? calculateChronologicalAge(trainee.birthDate) : null;
  const ageFormatted = trAge ? trAge.formattedDetailed : 'لا توجد بيانات مسجلة بعد';
  const referralDisplay = formatReferralDisplay(trainee) || 'لا توجد بيانات مسجلة بعد';

  const attendanceInPeriod = (trainee.attendanceLogs ?? []).filter(
    (a) => a.date >= period.from && a.date <= period.to
  );
  const paymentsInPeriod = (trainee.paymentsLogs ?? []).filter(
    (p) => p.date >= period.from && p.date <= period.to
  );

  if (attendanceInPeriod.length === 0 && paymentsInPeriod.length === 0) {
    return {
      kind: 'trainee_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      trainee,
      ageFormatted,
      referralDisplay,
      attendanceInPeriod: [],
      paymentsInPeriod: [],
      attendanceUnitsInPeriod: 0,
      paidInPeriod: null,
      totalDueOverall: null,
      totalPaidOverall: null,
      remainingDueOverall: null,
      pointsDisplay: '-',
      hasCompletedCertificate: false,
      executiveSummaryText: '',
    };
  }

  const overall = computeTraineeAccount(trainee);
  const attendanceUnitsInPeriod = attendanceInPeriod.reduce(
    (sum, a) => sum + (Number(a.unitsCount) || 1),
    0
  );
  const paidInPeriod =
    paymentsInPeriod.length > 0
      ? paymentsInPeriod.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
      : null;

  const hasCompletedCertificate = Boolean(
    trainee.trainingCompleted ||
      (overall.hasRealAttendance && overall.remainingDue === 0 && overall.attendanceUnitsTotal > 0)
  );

  const pointsVal =
    trainee.points !== undefined && trainee.points !== null
      ? `${trainee.points} نقطة`
      : `${attendanceUnitsInPeriod} وحدة حضور مسجلة`;

  return {
    kind: 'trainee_report',
    hasRealData: true,
    emptyMessage: '',
    trainee,
    ageFormatted,
    referralDisplay,
    attendanceInPeriod,
    paymentsInPeriod,
    attendanceUnitsInPeriod,
    paidInPeriod,
    totalDueOverall: overall.totalDue,
    totalPaidOverall: overall.totalPaid,
    remainingDueOverall: overall.remainingDue,
    pointsDisplay: pointsVal,
    hasCompletedCertificate,
    executiveSummaryText: `تقرير المتدرب ${trainee.fullName} (${trainee.trainingType}) خلال الفترة ${period.label}: حضور ${attendanceUnitsInPeriod} وحدة، ${paidInPeriod !== null ? `المدفوع في الفترة ${paidInPeriod}` : 'لا توجد دفعات في الفترة'}.`,
  };
}

// --- 5. Manager Financial Report Real Data ---

export interface ManagerFinanceReportComputedData {
  kind: 'manager_finance_report';
  hasRealData: boolean;
  emptyMessage: string;
  parentsRevenue: number | null;
  traineesCollected: number | null;
  totalRevenue: number | null;
  specialistsPayable: number | null;
  doctorsPayable: number | null;
  expensesTotal: number | null;
  expensesByCategory: { category: string; amount: number }[];
  traineesRemainingDue: number | null;
  totalPayables: number | null;
  netProfit: number | null;
  paymentsCount: number;
  completedSessionsCount: number;
  activeSpecialistsRows: { name: string; sessionsCount: number; due: number }[];
  activeDoctorsRows: { name: string; casesCount: number; sessionsCount: number; due: number }[];
  executiveSummaryText: string;
  chartPoints: { label: string; value: number; maxValue: number }[];
}

export function buildManagerFinanceReportData(params: {
  period: ResolvedReportPeriod;
  payments: PaymentRecord[];
  sessions: SessionRecord[];
  specialists: SpecialistRecord[];
  adjustments: SpecialistMonthlyAdjustmentRecord[];
  doctors: ReferralDoctorRecord[];
  referralCases: ReferralCaseRecord[];
  trainees: TraineeFinanceRecord[];
  expenses?: CenterExpenseRecord[];
}): ManagerFinanceReportComputedData {
  const {
    period,
    payments,
    sessions,
    specialists,
    adjustments,
    doctors,
    referralCases,
    trainees,
    expenses = [],
  } = params;

  if (!period.isValid) {
    return {
      kind: 'manager_finance_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      parentsRevenue: null,
      traineesCollected: null,
      totalRevenue: null,
      specialistsPayable: null,
      doctorsPayable: null,
      expensesTotal: null,
      expensesByCategory: [],
      traineesRemainingDue: null,
      totalPayables: null,
      netProfit: null,
      paymentsCount: 0,
      completedSessionsCount: 0,
      activeSpecialistsRows: [],
      activeDoctorsRows: [],
      executiveSummaryText: '',
      chartPoints: [],
    };
  }

  const periodPayments = payments.filter(
    (p) => p.paymentDate >= period.from && p.paymentDate <= period.to
  );

  const periodTraineePayments = trainees
    .filter((t) => !t.archived)
    .flatMap((t) =>
      (t.paymentsLogs ?? []).filter((pl) => pl.date >= period.from && pl.date <= period.to)
    );

  const activeSpecialistsRows: { name: string; sessionsCount: number; due: number }[] = [];
  for (const sp of specialists.filter((s) => !s.archived)) {
    const rep = computeSpecialistReportSafe(sp, period, sessions, adjustments);
    if (rep.completedSessionsCount > 0 && rep.due !== null) {
      activeSpecialistsRows.push({
        name: sp.fullName,
        sessionsCount: rep.completedSessionsCount,
        due: rep.due,
      });
    }
  }

  const activeDoctorsRows: { name: string; casesCount: number; sessionsCount: number; due: number }[] =
    [];
  for (const doc of doctors.filter((d) => !d.archived)) {
    const rep = buildDoctorReportData({
      doctor: doc,
      period,
      referralCases,
      sessions,
    });
    if (rep.hasRealData && rep.dueAmount !== null) {
      activeDoctorsRows.push({
        name: doc.fullName,
        casesCount: rep.casesInPeriod.length,
        sessionsCount: rep.referredSessionsInPeriod.length,
        due: rep.dueAmount,
      });
    }
  }

  const traineesWithActivity = trainees.filter((t) => !t.archived).filter((t) => {
    const hasAtt = (t.attendanceLogs ?? []).some(
      (a) => a.date >= period.from && a.date <= period.to
    );
    const hasPay = (t.paymentsLogs ?? []).some(
      (p) => p.date >= period.from && p.date <= period.to
    );
    return hasAtt || hasPay;
  });

  const periodExpenses = expenses.filter(
    (ex) =>
      !ex.archived &&
      ex.recordType === 'center_expense' &&
      ex.expenseDate >= period.from &&
      ex.expenseDate <= period.to
  );

  const hasAnyRealActivity =
    periodPayments.length > 0 ||
    periodTraineePayments.length > 0 ||
    activeSpecialistsRows.length > 0 ||
    activeDoctorsRows.length > 0 ||
    traineesWithActivity.length > 0 ||
    periodExpenses.length > 0;

  if (!hasAnyRealActivity) {
    return {
      kind: 'manager_finance_report',
      hasRealData: false,
      emptyMessage: 'لا توجد بيانات مسجلة بعد',
      parentsRevenue: null,
      traineesCollected: null,
      totalRevenue: null,
      specialistsPayable: null,
      doctorsPayable: null,
      expensesTotal: null,
      expensesByCategory: [],
      traineesRemainingDue: null,
      totalPayables: null,
      netProfit: null,
      paymentsCount: 0,
      completedSessionsCount: 0,
      activeSpecialistsRows: [],
      activeDoctorsRows: [],
      executiveSummaryText: '',
      chartPoints: [],
    };
  }

  const parentsRevenue = periodPayments.reduce(
    (sum, p) => sum + (Number(p.paidAmount) || 0),
    0
  );
  const traineesCollected = periodTraineePayments.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0
  );
  const totalRevenue = parentsRevenue + traineesCollected;

  const specialistsPayable = activeSpecialistsRows.reduce((sum, r) => sum + r.due, 0);
  const doctorsPayable = activeDoctorsRows.reduce((sum, r) => sum + r.due, 0);
  const expensesTotal = periodExpenses.reduce((sum, ex) => sum + (Number(ex.amount) || 0), 0);

  const expCatMap = new Map<string, number>();
  for (const ex of periodExpenses) {
    expCatMap.set(ex.category, (expCatMap.get(ex.category) ?? 0) + (Number(ex.amount) || 0));
  }
  const expensesByCategory = Array.from(expCatMap.entries()).map(([category, amount]) => ({
    category,
    amount,
  }));

  const traineesRemainingDue = traineesWithActivity.reduce((sum, t) => {
    const summary = computeTraineeAccount(t);
    return sum + (summary.remainingDue ?? 0);
  }, 0);

  const totalPayables = specialistsPayable + doctorsPayable + expensesTotal;
  const netProfit = totalRevenue - totalPayables;
  const completedSessionsCount = sessions.filter(
    (s) =>
      !s.archived &&
      s.status === 'تمت' &&
      s.sessionDate >= period.from &&
      s.sessionDate <= period.to
  ).length;

  const maxChart = Math.max(
    1,
    totalRevenue,
    specialistsPayable,
    doctorsPayable,
    expensesTotal,
    Math.abs(netProfit)
  );

  return {
    kind: 'manager_finance_report',
    hasRealData: true,
    emptyMessage: '',
    parentsRevenue,
    traineesCollected,
    totalRevenue,
    specialistsPayable,
    doctorsPayable,
    expensesTotal,
    expensesByCategory,
    traineesRemainingDue,
    totalPayables,
    netProfit,
    paymentsCount: periodPayments.length,
    completedSessionsCount,
    activeSpecialistsRows,
    activeDoctorsRows,
    executiveSummaryText: `التقرير المالي للإدارة خلال الفترة ${period.label}: إجمالي الإيراد ${totalRevenue}، مستحقات الأخصائيين والأطباء ${specialistsPayable + doctorsPayable}، مصاريف المركز ${expensesTotal}، وصافي الربح ${netProfit}.`,
    chartPoints: [
      { label: 'إجمالي الإيراد', value: totalRevenue, maxValue: maxChart },
      { label: 'مستحقات الأخصائيين', value: specialistsPayable, maxValue: maxChart },
      { label: 'مستحقات الأطباء', value: doctorsPayable, maxValue: maxChart },
      { label: 'مصاريف المركز', value: expensesTotal, maxValue: maxChart },
      { label: 'صافي الربح', value: Math.max(0, netProfit), maxValue: maxChart },
    ],
  };
}

function computeSpecialistReportSafe(
  specialist: SpecialistRecord,
  period: ResolvedReportPeriod,
  sessions: SessionRecord[],
  adjustments: SpecialistMonthlyAdjustmentRecord[]
): { completedSessionsCount: number; due: number | null } {
  const rep = buildSpecialistReportData({ specialist, period, sessions, adjustments });
  return {
    completedSessionsCount: rep.completedSessions.length,
    due: rep.dueAmount,
  };
}

// --- Phase 6 Weekly Auto-Report Preparation (Ready for Phase 7 WhatsApp Automation) ---

export interface WeeklyAutoReportItem {
  childId: string;
  childCode: string;
  childName: string;
  guardianWhatsapp: string;
  periodFrom: string;
  periodTo: string;
  periodLabel: string;
  hasPeriodActivity: boolean;
  reportData: CaseReportComputedData;
  draftRecord: SmartReportRecord;
}

/**
 * Generates weekly auto-prepared case reports for all active children for the last 7 days
 * strictly from real recorded assessments, plans, sessions, and payments.
 */
export function generateWeeklyAutoCaseReports(params: {
  children: ChildProfileRecord[];
  assessments: AssessmentRecord[];
  plans: TreatmentPlanRecord[];
  sessions: SessionRecord[];
  payments: PaymentRecord[];
  packagesList: PackageRecord[];
  refDate?: Date;
}): WeeklyAutoReportItem[] {
  const ref = params.refDate ?? new Date();
  const to = getLocalDateKey(ref);
  const startDate = new Date(ref);
  startDate.setDate(ref.getDate() - 6);
  const from = getLocalDateKey(startDate);

  const period: ResolvedReportPeriod = {
    periodType: 'weekly',
    from,
    to,
    label: `أسبوعي تلقائي (${from} إلى ${to})`,
    isValid: true,
  };

  const nowIso = new Date().toISOString();
  const activeChildren = params.children.filter((c) => !c.archived && c.status === 'نشط');

  return activeChildren.map((child) => {
    const reportData = buildCaseReportData({
      child,
      period,
      assessments: params.assessments,
      plans: params.plans,
      sessions: params.sessions,
      payments: params.payments,
      packagesList: params.packagesList,
    });

    const hasPeriodActivity =
      reportData.sessionsInPeriod.length > 0 ||
      reportData.paymentsInPeriod.length > 0 ||
      Boolean(reportData.latestAssessment) ||
      reportData.plansInScope.length > 0;

    const draftRecord: SmartReportRecord = {
      id: `rep_weekly_${child.id}_${to}`,
      title: `تقرير أسبوعي - ${child.fullName} (${from} إلى ${to})`,
      createdAt: nowIso,
      updatedAt: nowIso,
      recordType: 'smart_report',
      reportKind: 'case_report',
      entityId: child.id,
      entityCode: child.code,
      entityName: child.fullName,
      childId: child.id,
      periodType: 'weekly',
      periodFrom: from,
      periodTo: to,
      periodLabel: period.label,
      sectionToggles: createDefaultSectionToggles(),
      previewLanguage: 'ar',
      showNationalIdInReport: false,
      editedTexts: {},
      customFields: [],
      isWeeklyAuto: true,
      archived: false,
    };

    return {
      childId: child.id,
      childCode: child.code,
      childName: child.fullName,
      guardianWhatsapp: child.guardianWhatsapp || child.guardianPhone || '',
      periodFrom: from,
      periodTo: to,
      periodLabel: period.label,
      hasPeriodActivity,
      reportData,
      draftRecord,
    };
  });
}

export interface AnnualCenterReportData {
  year: string;
  hasRealData: boolean;
  totalChildrenActive: number;
  childrenAddedInYear: number;
  totalSessionsInYear: number;
  completedSessionsInYear: number;
  totalRevenueInYear: number;
  totalExpensesInYear: number;
  netResultInYear: number;
  overallGoalAchievementPercent: number | null;
  topSpecialties: { specialty: string; count: number }[];
}

export function buildAnnualCenterReportData(params: {
  year: string;
  children: ChildProfileRecord[];
  plans: TreatmentPlanRecord[];
  sessions: SessionRecord[];
  payments: PaymentRecord[];
  expenses: CenterExpenseRecord[];
}): AnnualCenterReportData {
  const { year, children, plans, sessions, payments, expenses } = params;
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const activeChildren = children.filter((c) => !c.archived);
  const childrenAddedInYear = activeChildren.filter(
    (c) => (c.createdAt || '').slice(0, 4) === year
  ).length;
  const yearSessions = sessions.filter(
    (s) => !s.archived && s.sessionDate >= from && s.sessionDate <= to
  );
  const completedSessionsInYear = yearSessions.filter((s) => s.status === 'تمت').length;
  const yearPayments = payments.filter((p) => p.paymentDate >= from && p.paymentDate <= to);
  const totalRevenueInYear = yearPayments.reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0);
  const yearExpenses = expenses.filter(
    (e) =>
      !e.archived &&
      e.recordType === 'center_expense' &&
      e.expenseDate >= from &&
      e.expenseDate <= to
  );
  const totalExpensesInYear = yearExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const yearPlans = plans.filter((p) => !p.archived && (p.startDate || '').slice(0, 4) === year);
  const allGoals = (yearPlans.length > 0 ? yearPlans : plans.filter((p) => !p.archived)).flatMap(
    (p) => p.goals ?? []
  );
  const overallGoalAchievementPercent =
    allGoals.length > 0
      ? Math.round(
          (allGoals.filter((g) => g.status === 'تحقق').length / allGoals.length) * 100
        )
      : null;

  const specCount = new Map<string, number>();
  for (const s of yearSessions) {
    specCount.set(s.specialty, (specCount.get(s.specialty) ?? 0) + 1);
  }
  const topSpecialties = Array.from(specCount.entries())
    .map(([specialty, count]) => ({ specialty, count }))
    .sort((a, b) => b.count - a.count);

  const hasRealData =
    childrenAddedInYear > 0 ||
    yearSessions.length > 0 ||
    yearPayments.length > 0 ||
    yearExpenses.length > 0 ||
    yearPlans.length > 0;

  return {
    year,
    hasRealData,
    totalChildrenActive: activeChildren.length,
    childrenAddedInYear,
    totalSessionsInYear: yearSessions.length,
    completedSessionsInYear,
    totalRevenueInYear,
    totalExpensesInYear,
    netResultInYear: totalRevenueInYear - totalExpensesInYear,
    overallGoalAchievementPercent,
    topSpecialties,
  };
}

export interface ChildrenComparisonData {
  childA: ChildProfileRecord;
  childB: ChildProfileRecord;
  advisoryNote: string;
  sessionsA: number;
  sessionsB: number;
  goalsAchievedPercentA: number | null;
  goalsAchievedPercentB: number | null;
  blafTotalA: number | null;
  blafTotalB: number | null;
  domainRows: {
    domainId: string;
    domainName: string;
    scoreA: number | null;
    scoreB: number | null;
  }[];
}

export function buildChildrenComparisonData(params: {
  childA: ChildProfileRecord;
  childB: ChildProfileRecord;
  assessments: AssessmentRecord[];
  plans: TreatmentPlanRecord[];
  sessions: SessionRecord[];
}): ChildrenComparisonData {
  const { childA, childB, assessments, plans, sessions } = params;
  const getLatestBlaf = (childId: string) =>
    [...assessments]
      .filter((a) => !a.archived && a.childId === childId && a.testType === 'blaf')
      .sort((a, b) => b.assessmentDate.localeCompare(a.assessmentDate))[0] ?? null;

  const blafA = getLatestBlaf(childA.id);
  const blafB = getLatestBlaf(childB.id);

  const getGoalPct = (childId: string): number | null => {
    const goals = plans
      .filter((p) => !p.archived && p.childId === childId)
      .flatMap((p) => p.goals ?? []);
    if (goals.length === 0) return null;
    return Math.round((goals.filter((g) => g.status === 'تحقق').length / goals.length) * 100);
  };

  const domainRows = BLAF_DOMAINS.map((dom) => ({
    domainId: dom.id,
    domainName: dom.name,
    scoreA: blafA?.blafDomains?.find((d) => d.domainId === dom.id)?.score ?? null,
    scoreB: blafB?.blafDomains?.find((d) => d.domainId === dom.id)?.score ?? null,
  }));

  return {
    childA,
    childB,
    advisoryNote: 'المقارنة إرشادية فقط - كل طفل له ظروفه',
    sessionsA: sessions.filter((s) => !s.archived && s.childId === childA.id && s.status === 'تمت').length,
    sessionsB: sessions.filter((s) => !s.archived && s.childId === childB.id && s.status === 'تمت').length,
    goalsAchievedPercentA: getGoalPct(childA.id),
    goalsAchievedPercentB: getGoalPct(childB.id),
    blafTotalA: blafA?.blafTotalScore ?? null,
    blafTotalB: blafB?.blafTotalScore ?? null,
    domainRows,
  };
}

export { BLAF_DOMAINS };
