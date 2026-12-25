import { getLocalDateKey } from './arabicUtils';
import type {
  PackageRecord,
  PaymentRecord,
  ReferralCaseRecord,
  ReferralDoctorRecord,
  SessionRecord,
  SpecialistMonthlyAdjustmentRecord,
  SpecialistRecord,
  TraineeFinanceRecord,
} from '../types/system';

export interface PrepaidPackageBalanceInfo {
  hasPrepaidPackage: boolean;
  totalSessions: number;
  consumedSessions: number;
  remainingSessions: number;
  alertLevel: 'none' | 'low' | 'exhausted';
  alertMessage: string;
}

/**
 * Computes real remaining prepaid sessions for a child from actual prepaid PaymentRecords
 * minus tracked consumed sessions (`consumedSessionIds`).
 */
export function getChildPrepaidPackageStatus(
  childId: string,
  payments: PaymentRecord[]
): PrepaidPackageBalanceInfo {
  const prepaidPayments = payments.filter(
    (p) =>
      p.childId === childId &&
      p.paymentMethod === 'مقدم عدد جلسات' &&
      (p.prepaidSessionsCount ?? 0) > 0
  );

  if (prepaidPayments.length === 0) {
    return {
      hasPrepaidPackage: false,
      totalSessions: 0,
      consumedSessions: 0,
      remainingSessions: 0,
      alertLevel: 'none',
      alertMessage: '',
    };
  }

  let totalSessions = 0;
  let consumedSessions = 0;

  for (const p of prepaidPayments) {
    const count = Number(p.prepaidSessionsCount) || 0;
    const consumed = Array.isArray(p.consumedSessionIds) ? p.consumedSessionIds.length : 0;
    totalSessions += count;
    consumedSessions += Math.min(count, consumed);
  }

  const remainingSessions = Math.max(0, totalSessions - consumedSessions);

  if (remainingSessions <= 0) {
    return {
      hasPrepaidPackage: true,
      totalSessions,
      consumedSessions,
      remainingSessions: 0,
      alertLevel: 'exhausted',
      alertMessage: 'انتهت الباقة - يلزم تجديد',
    };
  }

  if (remainingSessions <= 2) {
    return {
      hasPrepaidPackage: true,
      totalSessions,
      consumedSessions,
      remainingSessions,
      alertLevel: 'low',
      alertMessage: `الباقة قربت تخلص - باقي ${remainingSessions} جلسة`,
    };
  }

  return {
    hasPrepaidPackage: true,
    totalSessions,
    consumedSessions,
    remainingSessions,
    alertLevel: 'none',
    alertMessage: `المتبقي من الباقة: ${remainingSessions} جلسة`,
  };
}

/**
 * Computes a child's real unpaid/installment remaining balance across recorded payments.
 */
export function getChildFinancialSummary(
  childId: string,
  payments: PaymentRecord[],
  packagesList: PackageRecord[]
): {
  totalPaid: number | null;
  remainingBalance: number | null;
  lastMethod: string;
  lastPackageName: string;
  lastPrice: number | null;
} {
  const childPayments = [...payments]
    .filter((p) => p.childId === childId)
    .sort((a, b) => (b.paymentDate || b.createdAt).localeCompare(a.paymentDate || a.createdAt));

  if (childPayments.length === 0) {
    return {
      totalPaid: null,
      remainingBalance: null,
      lastMethod: '',
      lastPackageName: '',
      lastPrice: null,
    };
  }

  const totalPaid = childPayments.reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0);
  const installmentTotals = childPayments
    .filter((p) => p.paymentMethod === 'تقسيط' && (p.installmentTotalAmount ?? 0) > 0)
    .reduce((sum, p) => sum + (Number(p.installmentTotalAmount) || 0), 0);
  const installmentPaid = childPayments
    .filter((p) => p.paymentMethod === 'تقسيط')
    .reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0);

  const remainingBalance =
    installmentTotals > 0 ? Math.max(0, installmentTotals - installmentPaid) : null;

  const latest = childPayments[0];
  const matchedPkg = latest.packageId
    ? packagesList.find((pk) => pk.id === latest.packageId)
    : undefined;
  const lastPrice =
    matchedPkg?.discountedPrice ?? matchedPkg?.originalPrice ?? latest.paidAmount ?? null;

  return {
    totalPaid,
    remainingBalance,
    lastMethod: latest.paymentMethod,
    lastPackageName: latest.packageName ?? matchedPkg?.name ?? '',
    lastPrice,
  };
}

export interface SpecialistSessionLineItem {
  sessionId: string;
  date: string;
  time: string;
  childName: string;
  childCode: string;
  specialty: string;
  sessionPrice: number;
  specialistShare: number;
}

export interface SpecialistMonthlyAccountSummary {
  specialist: SpecialistRecord;
  yearMonth: string;
  sessionsCount: number;
  hasRealSessions: boolean;
  totalRevenue: number | null;
  dueAmount: number | null;
  sessionDetails: SpecialistSessionLineItem[];
  noteText: string;
}

/**
 * Rule 21: Computes Specialist monthly account strictly from real executed ('تمت') sessions.
 * Never invents payout amounts if sessionsCount === 0.
 */
export function computeSpecialistMonthlyAccount(params: {
  specialist: SpecialistRecord;
  yearMonth: string; // YYYY-MM
  sessions: SessionRecord[];
  adjustment?: SpecialistMonthlyAdjustmentRecord;
}): SpecialistMonthlyAccountSummary {
  const { specialist, yearMonth, sessions, adjustment } = params;

  const completedSessions = sessions
    .filter(
      (s) =>
        !s.archived &&
        s.specialistId === specialist.id &&
        s.status === 'تمت' &&
        (s.sessionDate || '').startsWith(yearMonth)
    )
    .sort((a, b) =>
      `${a.sessionDate} ${a.sessionTime}`.localeCompare(`${b.sessionDate} ${b.sessionTime}`)
    );

  if (completedSessions.length === 0) {
    return {
      specialist,
      yearMonth,
      sessionsCount: 0,
      hasRealSessions: false,
      totalRevenue: null,
      dueAmount: null,
      sessionDetails: [],
      noteText: 'لا توجد جلسات مسجلة في هذا الشهر',
    };
  }

  const sessionPrice = Number(specialist.sessionPrice) || 0;
  const payValueNum = Number(specialist.payValue) || 0;

  if (specialist.payMethod === 'نسبة من إيراد الجلسة') {
    const details: SpecialistSessionLineItem[] = completedSessions.map((s) => {
      const share = Math.round((sessionPrice * payValueNum) / 100);
      return {
        sessionId: s.id,
        date: s.sessionDate,
        time: s.sessionTime,
        childName: s.childName,
        childCode: s.childCode,
        specialty: s.specialty,
        sessionPrice,
        specialistShare: share,
      };
    });
    const totalRev = details.reduce((sum, d) => sum + d.sessionPrice, 0);
    const totalDue = details.reduce((sum, d) => sum + d.specialistShare, 0);
    return {
      specialist,
      yearMonth,
      sessionsCount: completedSessions.length,
      hasRealSessions: true,
      totalRevenue: totalRev,
      dueAmount: totalDue,
      sessionDetails: details,
      noteText: `نسبة ${payValueNum}% من إيراد ${completedSessions.length} جلسة منفذة`,
    };
  }

  if (specialist.payMethod === 'مكافأة') {
    const bonus = Number(adjustment?.bonusAmount) || 0;
    const totalRev = sessionPrice > 0 ? completedSessions.length * sessionPrice : null;
    const details: SpecialistSessionLineItem[] = completedSessions.map((s) => ({
      sessionId: s.id,
      date: s.sessionDate,
      time: s.sessionTime,
      childName: s.childName,
      childCode: s.childCode,
      specialty: s.specialty,
      sessionPrice,
      specialistShare: 0,
    }));
    return {
      specialist,
      yearMonth,
      sessionsCount: completedSessions.length,
      hasRealSessions: true,
      totalRevenue: totalRev,
      dueAmount: payValueNum + bonus,
      sessionDetails: details,
      noteText: adjustment?.bonusReason
        ? `مبلغ ثابت (${payValueNum}) + مكافأة (${bonus}) — السبب: ${adjustment.bonusReason}`
        : `مبلغ ثابت (${payValueNum}) + مكافأة (${bonus})`,
    };
  }

  if (specialist.payMethod === 'شهري ثابت') {
    const totalRev = sessionPrice > 0 ? completedSessions.length * sessionPrice : null;
    const details: SpecialistSessionLineItem[] = completedSessions.map((s) => ({
      sessionId: s.id,
      date: s.sessionDate,
      time: s.sessionTime,
      childName: s.childName,
      childCode: s.childCode,
      specialty: s.specialty,
      sessionPrice,
      specialistShare: 0,
    }));
    return {
      specialist,
      yearMonth,
      sessionsCount: completedSessions.length,
      hasRealSessions: true,
      totalRevenue: totalRev,
      dueAmount: payValueNum,
      sessionDetails: details,
      noteText: `مرتب شهري ثابت (${payValueNum}) مع مراجعة ${completedSessions.length} جلسة منفذة`,
    };
  }

  // 'إضافة أخرى'
  const customAmt = adjustment?.customAgreementAmount
    ? Number(adjustment.customAgreementAmount) || 0
    : payValueNum;
  const totalRev = sessionPrice > 0 ? completedSessions.length * sessionPrice : null;
  const details: SpecialistSessionLineItem[] = completedSessions.map((s) => ({
    sessionId: s.id,
    date: s.sessionDate,
    time: s.sessionTime,
    childName: s.childName,
    childCode: s.childCode,
    specialty: s.specialty,
    sessionPrice,
    specialistShare: 0,
  }));
  return {
    specialist,
    yearMonth,
    sessionsCount: completedSessions.length,
    hasRealSessions: true,
    totalRevenue: totalRev,
    dueAmount: customAmt,
    sessionDetails: details,
    noteText: adjustment?.customAgreementReason
      ? `اتفاق خاص: ${adjustment.customAgreementReason}`
      : 'اتفاق خاص يدوي',
  };
}

export interface DoctorMonthlyAccountSummary {
  doctor: ReferralDoctorRecord;
  yearMonth: string;
  hasRealCases: boolean;
  incomingCount: number;
  outgoingCount: number;
  referredSessionsCount: number;
  dueAmount: number | null;
  noteText: string;
  casesInMonth: ReferralCaseRecord[];
}

/**
 * Rule 21: Computes Referring Doctor commission strictly from real recorded ReferralCaseRecords
 * and real executed ('تمت') sessions of those referred children in the selected YYYY-MM.
 */
export function computeDoctorMonthlyAccount(params: {
  doctor: ReferralDoctorRecord;
  yearMonth: string;
  referralCases: ReferralCaseRecord[];
  sessions: SessionRecord[];
}): DoctorMonthlyAccountSummary {
  const { doctor, yearMonth, referralCases, sessions } = params;

  const doctorCasesAll = referralCases.filter(
    (c) => !c.archived && c.doctorId === doctor.id
  );
  const casesInMonth = doctorCasesAll.filter((c) =>
    (c.referralDate || '').startsWith(yearMonth)
  );
  const incomingAllIds = Array.from(
    new Set(
      doctorCasesAll.filter((c) => c.direction === 'incoming').map((c) => c.childId)
    )
  );

  const incomingCount = casesInMonth.filter((c) => c.direction === 'incoming').length;
  const outgoingCount = casesInMonth.filter((c) => c.direction === 'outgoing').length;

  const referredSessionsInMonth = sessions.filter(
    (s) =>
      !s.archived &&
      s.status === 'تمت' &&
      (s.sessionDate || '').startsWith(yearMonth) &&
      incomingAllIds.includes(s.childId)
  );

  const hasAnyRealActivity =
    casesInMonth.length > 0 || referredSessionsInMonth.length > 0;

  if (!hasAnyRealActivity) {
    return {
      doctor,
      yearMonth,
      hasRealCases: false,
      incomingCount: 0,
      outgoingCount: 0,
      referredSessionsCount: 0,
      dueAmount: null,
      noteText: 'لا توجد حالات محولة مسجلة في هذا الشهر',
      casesInMonth: [],
    };
  }

  const agreedValue = Number(doctor.commissionValue) || 0;

  if (doctor.calcMethod === 'مجاناً' || doctor.agreementType === 'مجاناً') {
    return {
      doctor,
      yearMonth,
      hasRealCases: true,
      incomingCount,
      outgoingCount,
      referredSessionsCount: referredSessionsInMonth.length,
      dueAmount: null,
      noteText: 'اتفاق مجاناً',
      casesInMonth,
    };
  }

  if (doctor.calcMethod === 'عن كل جلسة للطفل') {
    const due = referredSessionsInMonth.length * agreedValue;
    return {
      doctor,
      yearMonth,
      hasRealCases: true,
      incomingCount,
      outgoingCount,
      referredSessionsCount: referredSessionsInMonth.length,
      dueAmount: due,
      noteText: `${referredSessionsInMonth.length} جلسة منفذة لأطفال محولين × ${agreedValue}`,
      casesInMonth,
    };
  }

  if (doctor.calcMethod === 'عن كل تحويل') {
    const due = incomingCount * agreedValue;
    return {
      doctor,
      yearMonth,
      hasRealCases: true,
      incomingCount,
      outgoingCount,
      referredSessionsCount: referredSessionsInMonth.length,
      dueAmount: due,
      noteText: `${incomingCount} حالة جديدة محولة للمركز × ${agreedValue}`,
      casesInMonth,
    };
  }

  // 'شهري مبلغ محدد'
  return {
    doctor,
    yearMonth,
    hasRealCases: true,
    incomingCount,
    outgoingCount,
    referredSessionsCount: referredSessionsInMonth.length,
    dueAmount: agreedValue,
    noteText: `مبلغ شهري محدد (${agreedValue}) مع ${
      incomingCount + outgoingCount
    } حالة مراجعة`,
    casesInMonth,
  };
}

export interface TraineeAccountSummary {
  trainee: TraineeFinanceRecord;
  hasRealAttendance: boolean;
  attendanceUnitsTotal: number;
  totalDue: number | null;
  totalPaid: number | null;
  remainingDue: number | null;
  noteText: string;
}

/**
 * Rule 21: Computes Trainee account strictly from real recorded attendanceLogs.
 * Never calculates fees if attendanceLogs.length === 0.
 */
export function computeTraineeAccount(
  trainee: TraineeFinanceRecord
): TraineeAccountSummary {
  const attendance = trainee.attendanceLogs ?? [];
  const pays = trainee.paymentsLogs ?? [];
  const totalPaid =
    pays.length > 0 ? pays.reduce((sum, p) => sum + (Number(p.amount) || 0), 0) : null;

  if (attendance.length === 0) {
    return {
      trainee,
      hasRealAttendance: false,
      attendanceUnitsTotal: 0,
      totalDue: null,
      totalPaid,
      remainingDue: null,
      noteText: 'لا يوجد حضور مسجل لهذا المتدرب بعد',
    };
  }

  const unitsTotal = attendance.reduce(
    (sum, a) => sum + (Number(a.unitsCount) || 1),
    0
  );
  const rate = Number(trainee.unitRate) || 0;

  let totalDue = 0;
  if (
    trainee.calcMethod === 'كورس محدد' ||
    trainee.calcMethod === 'دبلومة محددة' ||
    trainee.calcMethod === 'تدريب عملي محدد'
  ) {
    totalDue = rate;
  } else {
    totalDue = unitsTotal * rate;
  }

  const paidNum = totalPaid ?? 0;
  const remainingDue = Math.max(0, totalDue - paidNum);

  return {
    trainee,
    hasRealAttendance: true,
    attendanceUnitsTotal: unitsTotal,
    totalDue,
    totalPaid: paidNum,
    remainingDue,
    noteText: `${trainee.calcMethod} · وحدات الحضور المسجلة: ${unitsTotal}`,
  };
}

export type DateFilterPeriod = 'today' | 'week' | 'month' | 'year' | 'custom';

export function getPeriodDateBounds(
  period: DateFilterPeriod,
  customFrom: string,
  customTo: string,
  refDate: Date = new Date()
): { from: string; to: string } {
  const today = getLocalDateKey(refDate);
  if (period === 'today') return { from: today, to: today };
  if (period === 'week') {
    const start = new Date(refDate);
    start.setDate(refDate.getDate() - 6);
    return { from: getLocalDateKey(start), to: today };
  }
  if (period === 'month') {
    const ym = today.slice(0, 7);
    return { from: `${ym}-01`, to: `${ym}-31` };
  }
  if (period === 'year') {
    const y = today.slice(0, 4);
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  return {
    from: customFrom || '1900-01-01',
    to: customTo || '2999-12-31',
  };
}
