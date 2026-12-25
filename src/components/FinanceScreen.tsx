import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calculator,
  CreditCard,
  Edit3,
  Eye,
  GraduationCap,
  MessageCircle,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Stethoscope,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  calculateChronologicalAge,
  formatGregorianDate,
  formatHijriDate,
  formatReferralDisplay,
  getLocalDateKey,
  isFutureDate,
  maskNationalId,
  normalizeSubscriptionLabel,
  PAYMENT_METHOD_ORDERED_OPTIONS,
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
import { buildWhatsappChatUrl, isRealWhatsappPhone, openWhatsApp } from '../core/notificationsEngine';
import {
  computeDoctorMonthlyAccount,
  computeSpecialistMonthlyAccount,
  computeTraineeAccount,
  type DateFilterPeriod,
  type DoctorMonthlyAccountSummary,
  getChildFinancialSummary,
  getChildPrepaidPackageStatus,
  getPeriodDateBounds,
  type SpecialistMonthlyAccountSummary,
  type TraineeAccountSummary,
} from '../core/financeEngine';
import type {
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CenterExpenseRecord,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  ExpenseCategory,
  PackageRecord,
  PackageType,
  PaymentMethodType,
  PaymentRecord,
  ProgramCustomField,
  ReferralCaseRecord,
  ReferralDoctorRecord,
  ReferralSourceType,
  ScreenDefinition,
  SessionRecord,
  SpecialistMonthlyAdjustmentRecord,
  SpecialistRecord,
  SystemSettings,
  TraineeCalcMethod,
  TraineeFinanceRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface FinanceScreenProps {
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

const PAYMENT_METHODS: PaymentMethodType[] = PAYMENT_METHOD_ORDERED_OPTIONS;

const PACKAGE_TYPES: PackageType[] = [
  'باقة جلسات',
  'اشتراك شهري',
  'عرض شهري',
  'عرض على الجلسات',
];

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

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'إيجار',
  'كهرباء',
  'مياه',
  'أدوات',
  'مرتبات',
  'صيانة',
  'أخرى',
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getDaysElapsed(dateIso: string, todayIso: string): number {
  if (!dateIso) return 0;
  const a = new Date(dateIso.slice(0, 10)).getTime();
  const b = new Date(todayIso.slice(0, 10)).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86400000);
}

export const FinanceScreen: React.FC<FinanceScreenProps> = ({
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

  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [packagesList, setPackagesList] = useState<PackageRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [doctors, setDoctors] = useState<ReferralDoctorRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [referralCases, setReferralCases] = useState<ReferralCaseRecord[]>([]);
  const [trainees, setTrainees] = useState<TraineeFinanceRecord[]>([]);
  const [adjustments, setAdjustments] = useState<SpecialistMonthlyAdjustmentRecord[]>([]);
  const [expenses, setExpenses] = useState<CenterExpenseRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterPaymentMethod, setFilterPaymentMethod] = useState<string>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Treasury & Expenses state
  const [showTreasuryPanel, setShowTreasuryPanel] = useState(false);
  const [treasuryFrom, setTreasuryFrom] = useState(todayKey);
  const [treasuryTo, setTreasuryTo] = useState(todayKey);
  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [showArchivedExpenses, setShowArchivedExpenses] = useState(false);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('أدوات');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayKey);
  const [expNotes, setExpNotes] = useState('');

  // Manager Summary Period Filter
  const [summaryPeriod, setSummaryPeriod] = useState<DateFilterPeriod>('month');
  const [summaryFrom, setSummaryFrom] = useState(todayKey);
  const [summaryTo, setSummaryTo] = useState(todayKey);

  // Month/Year selector for Specialist & Doctor accounts
  const [accountMonth, setAccountMonth] = useState(todayKey.slice(5, 7));
  const [accountYear, setAccountYear] = useState(todayKey.slice(0, 4));
  const [selectedSpecFilterId, setSelectedSpecFilterId] = useState<string>('all');
  const [selectedDocFilterId, setSelectedDocFilterId] = useState<string>('all');

  const availablePaymentMethods = useMemo(() => {
    const enabledFromSettings = (settings.paymentMethods || [])
      .filter((pm) => pm.enabled)
      .map((pm) => pm.label);
    const ordered: string[] = [];
    for (const def of PAYMENT_METHOD_ORDERED_OPTIONS) {
      ordered.push(def);
    }
    for (const lbl of enabledFromSettings) {
      if (lbl && !ordered.includes(lbl)) ordered.push(lbl);
    }
    return ordered;
  }, [settings.paymentMethods]);

  // --- Payment Form State ---
  const [paymentFormOpen, setPaymentFormOpen] = useState(false);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [pChildId, setPChildId] = useState('');
  const [pPackageId, setPPackageId] = useState('');
  const [pMethod, setPMethod] = useState<PaymentMethodType>('نقدي');
  const [pAmount, setPAmount] = useState('');
  const [pDate, setPDate] = useState(todayKey);
  const [pPayerName, setPPayerName] = useState('');
  const [pReceiptNo, setPReceiptNo] = useState('');
  const [pNotes, setPNotes] = useState('');
  // Prepaid sessions
  const [pPrepaidSessions, setPPrepaidSessions] = useState('');
  const [pPrepaidUnitPrice, setPPrepaidUnitPrice] = useState('');
  // Installments
  const [pInstTotal, setPInstTotal] = useState('');
  const [pInstDown, setPInstDown] = useState('');
  const [pInstCount, setPInstCount] = useState('');
  // Free
  const [pFreeReason, setPFreeReason] = useState('');
  // Inline custom fields inside payment
  const [pCustomFields, setPCustomFields] = useState<ProgramCustomField[]>([]);
  const [addingFieldOpen, setAddingFieldOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');

  // --- Packages Form & View State ---
  const [showPackagesPanel, setShowPackagesPanel] = useState(false);
  const [pkgFormOpen, setPkgFormOpen] = useState(false);
  const [editingPkgId, setEditingPkgId] = useState<string | null>(null);
  const [pkName, setPkName] = useState('');
  const [pkType, setPkType] = useState<PackageType>('باقة جلسات');
  const [pkSessionsCount, setPkSessionsCount] = useState('');
  const [pkOriginalPrice, setPkOriginalPrice] = useState('');
  const [pkDiscountedPrice, setPkDiscountedPrice] = useState('');
  const [pkStartDate, setPkStartDate] = useState('');
  const [pkEndDate, setPkEndDate] = useState('');
  const [pkNotes, setPkNotes] = useState('');
  const [viewingPackage, setViewingPackage] = useState<PackageRecord | null>(null);

  // --- Modals for Payments, Specialists, Doctors ---
  const [viewingPayment, setViewingPayment] = useState<PaymentRecord | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState<PaymentRecord | null>(null);
  const [viewingSpecAccount, setViewingSpecAccount] =
    useState<SpecialistMonthlyAccountSummary | null>(null);
  const [printingSpecAccount, setPrintingSpecAccount] =
    useState<SpecialistMonthlyAccountSummary | null>(null);
  const [editingSpecAdj, setEditingSpecAdj] =
    useState<SpecialistMonthlyAccountSummary | null>(null);
  const [adjBonusAmount, setAdjBonusAmount] = useState('');
  const [adjBonusReason, setAdjBonusReason] = useState('');
  const [adjCustomAmount, setAdjCustomAmount] = useState('');
  const [adjCustomReason, setAdjCustomReason] = useState('');

  const [viewingDocAccount, setViewingDocAccount] =
    useState<DoctorMonthlyAccountSummary | null>(null);
  const [printingDocAccount, setPrintingDocAccount] =
    useState<DoctorMonthlyAccountSummary | null>(null);

  // --- Trainee Forms & Modals ---
  const [traineeFormOpen, setTraineeFormOpen] = useState(false);
  const [editingTraineeId, setEditingTraineeId] = useState<string | null>(null);
  const [tFullName, setTFullName] = useState('');
  const [tBirthDate, setTBirthDate] = useState('');
  const [tNationalId, setTNationalId] = useState('');
  const [tReferralSourceType, setTReferralSourceType] = useState<ReferralSourceType | ''>('');
  const [tReferralDoctorId, setTReferralDoctorId] = useState('');
  const [tReferralEntityDetails, setTReferralEntityDetails] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tTrainingType, setTTrainingType] = useState('');
  const [tCalcMethod, setTCalcMethod] =
    useState<TraineeCalcMethod>('عن كل جلسة يحضرها');
  const [tUnitRate, setTUnitRate] = useState('');
  const [tNotes, setTNotes] = useState('');
  const [traineeDupNidAlert, setTraineeDupNidAlert] = useState<{
    otherName: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const traineeLiveAge = useMemo(
    () => (tBirthDate && !isFutureDate(tBirthDate) ? calculateChronologicalAge(tBirthDate) : null),
    [tBirthDate]
  );

  const [attendanceModalTrainee, setAttendanceModalTrainee] =
    useState<TraineeFinanceRecord | null>(null);
  const [attDate, setAttDate] = useState(todayKey);
  const [attUnits, setAttUnits] = useState('1');
  const [attNotes, setAttNotes] = useState('');

  const [traineePayModal, setTraineePayModal] =
    useState<TraineeFinanceRecord | null>(null);
  const [tpDate, setTpDate] = useState(todayKey);
  const [tpAmount, setTpAmount] = useState('');
  const [tpMethod, setTpMethod] = useState('نقدي');
  const [tpNotes, setTpNotes] = useState('');

  const [viewingTraineeAccount, setViewingTraineeAccount] =
    useState<TraineeAccountSummary | null>(null);
  const [printingTraineeAccount, setPrintingTraineeAccount] =
    useState<TraineeAccountSummary | null>(null);

  useForceCloseModals(() => {
    setViewingPayment(null);
    setViewingPackage(null);
    setPrintingReceipt(null);
    setViewingSpecAccount(null);
    setEditingSpecAdj(null);
    setPrintingSpecAccount(null);
    setViewingDocAccount(null);
    setPrintingDocAccount(null);
    setAttendanceModalTrainee(null);
    setTraineePayModal(null);
    setViewingTraineeAccount(null);
    setPrintingTraineeAccount(null);
    setTraineeDupNidAlert(null);
  });

  const loadData = useCallback(async () => {
    const [
      kids,
      payRows,
      pkgRows,
      specRows,
      docRows,
      sessRows,
      entityRows,
      ctRows,
      subRows,
    ] = await Promise.all([
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<PaymentRecord>('payments'),
      getTableRecords<PackageRecord>('packages'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<ReferralDoctorRecord>('referring_doctors'),
      getTableRecords<SessionRecord>('sessions'),
      getTableRecords<ReferralCaseRecord>('entities'),
      getTableRecords<TraineeFinanceRecord>('courses_trainees'),
      getTableRecords<SpecialistMonthlyAdjustmentRecord>('subscriptions'),
    ]);

    setChildrenList(kids.filter((k) => !k.archived));
    setPayments(payRows);
    setPackagesList(pkgRows);
    setSpecialists(specRows.filter((s) => !s.archived));
    setDoctors(docRows.filter((d) => !d.archived));
    setSessions(sessRows);
    setReferralCases(
      entityRows.filter((e) => e.recordType === 'referral_case' && !e.archived)
    );
    setTrainees(ctRows.filter((t) => t.recordType === 'trainee' && !t.archived));
    setAdjustments(
      subRows.filter((s) => s.recordType === 'specialist_monthly_adjustment')
    );
    setExpenses(
      (entityRows as unknown as CenterExpenseRecord[]).filter(
        (e) => e.recordType === 'center_expense'
      )
    );
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setSearchQuery('');
  }, [currentTab.id]);

  // Live calculation for prepaid sessions total
  useEffect(() => {
    if (pMethod === 'مقدم عدد جلسات') {
      const cnt = Number(pPrepaidSessions) || 0;
      const unit = Number(pPrepaidUnitPrice) || 0;
      if (cnt > 0 && unit > 0) {
        setPAmount(String(cnt * unit));
      }
    }
  }, [pMethod, pPrepaidSessions, pPrepaidUnitPrice]);

  // Live calculation for installments down payment
  useEffect(() => {
    if (pMethod === 'تقسيط') {
      const down = Number(pInstDown);
      if (Number.isFinite(down) && pInstDown.trim() !== '') {
        setPAmount(String(down));
      }
    }
  }, [pMethod, pInstDown]);

  // Autofill child info in payment form
  const pChildSummary = useMemo(
    () => (pChildId ? getChildFinancialSummary(pChildId, payments, packagesList) : null),
    [pChildId, payments, packagesList]
  );

  const pChildPrepaidStatus = useMemo(
    () => (pChildId ? getChildPrepaidPackageStatus(pChildId, payments) : null),
    [pChildId, payments]
  );

  const handleSelectPaymentChild = (childId: string) => {
    setPChildId(childId);
    const kid = childrenList.find((c) => c.id === childId);
    if (!kid) return;

    const sum = getChildFinancialSummary(childId, payments, packagesList);
    if (!pPayerName.trim()) {
      setPPayerName(kid.guardianName || '');
    }
    if (kid.subscriptionType === 'جلسات فردية') {
      if (sum.lastMethod === 'نقدي' || sum.lastMethod === 'فودافون كاش') {
        setPMethod(sum.lastMethod as PaymentMethodType);
      } else {
        setPMethod('نقدي');
      }
    } else if (sum.lastMethod && availablePaymentMethods.includes(sum.lastMethod)) {
      setPMethod(sum.lastMethod as PaymentMethodType);
    }
  };

  const handleSelectPaymentPackage = (packageId: string) => {
    setPPackageId(packageId);
    const pkg = packagesList.find((pk) => pk.id === packageId);
    if (!pkg) return;

    const effectivePrice = pkg.discountedPrice ?? pkg.originalPrice;
    if (effectivePrice !== null && effectivePrice > 0) {
      setPAmount(String(effectivePrice));
    }
    if (pkg.sessionsCount && pkg.sessionsCount > 0) {
      setPMethod('مقدم عدد جلسات');
      setPPrepaidSessions(String(pkg.sessionsCount));
      if (effectivePrice && effectivePrice > 0) {
        setPPrepaidUnitPrice(String(Math.round(effectivePrice / pkg.sessionsCount)));
      }
    }
  };

  const openNewPaymentForm = () => {
    setEditingPaymentId(null);
    const firstChild = childrenList[0];
    setPPackageId('');
    let initialMethod: PaymentMethodType = 'نقدي';
    if (firstChild) {
      const sum = getChildFinancialSummary(firstChild.id, payments, packagesList);
      if (firstChild.subscriptionType === 'جلسات فردية') {
        initialMethod =
          sum.lastMethod === 'فودافون كاش' ? 'فودافون كاش' : 'نقدي';
      } else if (sum.lastMethod && availablePaymentMethods.includes(sum.lastMethod)) {
        initialMethod = sum.lastMethod as PaymentMethodType;
      }
    }
    setPMethod(initialMethod);
    setPAmount('');
    setPDate(todayKey);
    setPPayerName(firstChild?.guardianName ?? '');
    setPReceiptNo(`REC-${String(payments.length + 1).padStart(3, '0')}`);
    setPNotes('');
    setPPrepaidSessions('');
    setPPrepaidUnitPrice('');
    setPInstTotal('');
    setPInstDown('');
    setPInstCount('');
    setPFreeReason('');
    setPCustomFields([]);
    setAddingFieldOpen(false);
    if (firstChild) {
      setPChildId(firstChild.id);
    } else {
      setPChildId('');
    }
    setPaymentFormOpen(true);
  };

  const openEditPaymentForm = (pay: PaymentRecord) => {
    setEditingPaymentId(pay.id);
    setPChildId(pay.childId);
    setPPackageId(pay.packageId ?? '');
    setPMethod(pay.paymentMethod);
    setPAmount(pay.paidAmount !== null ? String(pay.paidAmount) : '');
    setPDate(pay.paymentDate || todayKey);
    setPPayerName(pay.payerName || '');
    setPReceiptNo(pay.receiptNumber || '');
    setPNotes(pay.notes || '');
    setPPrepaidSessions(
      pay.prepaidSessionsCount !== undefined && pay.prepaidSessionsCount !== null
        ? String(pay.prepaidSessionsCount)
        : ''
    );
    setPPrepaidUnitPrice(
      pay.prepaidSessionPrice !== undefined && pay.prepaidSessionPrice !== null
        ? String(pay.prepaidSessionPrice)
        : ''
    );
    setPInstTotal(
      pay.installmentTotalAmount !== undefined && pay.installmentTotalAmount !== null
        ? String(pay.installmentTotalAmount)
        : ''
    );
    setPInstDown(
      pay.installmentDownPayment !== undefined && pay.installmentDownPayment !== null
        ? String(pay.installmentDownPayment)
        : ''
    );
    setPInstCount(
      pay.installmentCount !== undefined && pay.installmentCount !== null
        ? String(pay.installmentCount)
        : ''
    );
    setPFreeReason(pay.freeReason ?? '');
    setPCustomFields(
      pay.customFields ? JSON.parse(JSON.stringify(pay.customFields)) : []
    );
    setAddingFieldOpen(false);
    setPaymentFormOpen(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const kid = childrenList.find((c) => c.id === pChildId);
    if (!kid) {
      onNotify('ممنوع حفظ دفع بدون اختيار طفل.');
      return;
    }

    const isFree = pMethod === 'مجاناً';
    const numericAmount = Number(pAmount);
    if (!isFree && (!Number.isFinite(numericAmount) || numericAmount <= 0)) {
      onNotify('يرجى إدخال مبلغ دفع حقيقي أكبر من صفر (أو اختيار طريقة مجاناً).');
      return;
    }
    if (isFree && !pFreeReason.trim()) {
      onNotify('يرجى كتابة سبب المجانية (منحة / اتفاق خاص).');
      return;
    }

    const existing = editingPaymentId
      ? payments.find((p) => p.id === editingPaymentId)
      : undefined;
    const pkg = packagesList.find((pk) => pk.id === pPackageId);
    const now = new Date().toISOString();

    const instTotalNum = pMethod === 'تقسيط' ? Number(pInstTotal) || 0 : null;
    const instDownNum = pMethod === 'تقسيط' ? Number(pInstDown) || 0 : null;
    const instCountNum = pMethod === 'تقسيط' ? Math.max(1, Number(pInstCount) || 1) : null;
    const instRem =
      pMethod === 'تقسيط' && instTotalNum !== null && instDownNum !== null
        ? Math.max(0, instTotalNum - instDownNum)
        : null;
    const instPer =
      instRem !== null && instCountNum !== null && instCountNum > 0
        ? Math.round(instRem / instCountNum)
        : null;

    const record: PaymentRecord = {
      id: existing?.id ?? uid('pay'),
      childId: kid.id,
      childCode: kid.code,
      childName: kid.fullName,
      packageId: pkg?.id ?? existing?.packageId,
      packageName: pkg?.name ?? existing?.packageName,
      paymentMethod: pMethod,
      paidAmount: isFree ? null : numericAmount,
      paymentDate: pDate || todayKey,
      payerName: pPayerName.trim(),
      receiptNumber: pReceiptNo.trim() || `REC-${payments.length + 1}`,
      notes: pNotes.trim(),
      prepaidSessionsCount:
        pMethod === 'مقدم عدد جلسات' ? Number(pPrepaidSessions) || 0 : undefined,
      prepaidSessionPrice:
        pMethod === 'مقدم عدد جلسات' ? Number(pPrepaidUnitPrice) || 0 : undefined,
      consumedSessionIds: existing?.consumedSessionIds ?? [],
      installmentTotalAmount: instTotalNum ?? undefined,
      installmentDownPayment: instDownNum ?? undefined,
      installmentCount: instCountNum ?? undefined,
      installmentRemaining: instRem ?? undefined,
      installmentPerUnit: instPer ?? undefined,
      freeReason: isFree ? pFreeReason.trim() : undefined,
      remainingBalanceSnapshot: instRem,
      customFields: pCustomFields,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('payments', record);
    setPaymentFormOpen(false);
    setEditingPaymentId(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حفظ عملية الدفع بنجاح.');
  };

  // --- Package Save ---
  const openNewPackageForm = () => {
    setEditingPkgId(null);
    setPkName('');
    setPkType('باقة جلسات');
    setPkSessionsCount('');
    setPkOriginalPrice('');
    setPkDiscountedPrice('');
    setPkStartDate('');
    setPkEndDate('');
    setPkNotes('');
    setPkgFormOpen(true);
    setShowPackagesPanel(true);
  };

  const openEditPackageForm = (pkg: PackageRecord) => {
    setEditingPkgId(pkg.id);
    setPkName(pkg.name);
    setPkType(pkg.packageType);
    setPkSessionsCount(pkg.sessionsCount !== null ? String(pkg.sessionsCount) : '');
    setPkOriginalPrice(pkg.originalPrice !== null ? String(pkg.originalPrice) : '');
    setPkDiscountedPrice(pkg.discountedPrice !== null ? String(pkg.discountedPrice) : '');
    setPkStartDate(pkg.offerStartDate || '');
    setPkEndDate(pkg.offerEndDate || '');
    setPkNotes(pkg.notes || '');
    setPkgFormOpen(true);
    setShowPackagesPanel(true);
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkName.trim()) {
      onNotify('يرجى كتابة اسم الباقة كاملاً.');
      return;
    }
    const existing = editingPkgId
      ? packagesList.find((p) => p.id === editingPkgId)
      : undefined;
    const now = new Date().toISOString();
    const rec: PackageRecord = {
      id: existing?.id ?? uid('pkg'),
      name: pkName.trim(),
      packageType: pkType,
      sessionsCount: pkSessionsCount.trim() ? Number(pkSessionsCount) || null : null,
      originalPrice: pkOriginalPrice.trim() ? Number(pkOriginalPrice) || null : null,
      discountedPrice: pkDiscountedPrice.trim() ? Number(pkDiscountedPrice) || null : null,
      offerStartDate: pkStartDate,
      offerEndDate: pkEndDate,
      notes: pkNotes.trim(),
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await putTableRecord('packages', rec);
    setPkgFormOpen(false);
    setEditingPkgId(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حفظ الباقة / العرض بنجاح.');
  };

  // --- Inline Custom Field in Payment ---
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
    setPCustomFields((prev) => [
      ...prev,
      {
        id: uid('finf'),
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
  };

  // --- Computed Accounts ---
  const selectedYearMonth = `${accountYear}-${accountMonth}`;

  const specialistAccounts = useMemo(() => {
    const baseSpecs =
      selectedSpecFilterId === 'all'
        ? specialists
        : specialists.filter((s) => s.id === selectedSpecFilterId);
    const filtered = searchQuery.trim()
      ? smartSearch(baseSpecs, searchQuery, (s) => [s.fullName, s.specialty]).map(
          (m) => m.item
        )
      : baseSpecs;

    return filtered.map((spec) => {
      const adj = adjustments.find(
        (a) => a.specialistId === spec.id && a.yearMonth === selectedYearMonth
      );
      return computeSpecialistMonthlyAccount({
        specialist: spec,
        yearMonth: selectedYearMonth,
        sessions,
        adjustment: adj,
      });
    });
  }, [
    specialists,
    selectedSpecFilterId,
    searchQuery,
    adjustments,
    selectedYearMonth,
    sessions,
  ]);

  const doctorAccounts = useMemo(() => {
    const baseDocs =
      selectedDocFilterId === 'all'
        ? doctors
        : doctors.filter((d) => d.id === selectedDocFilterId);
    const filtered = searchQuery.trim()
      ? smartSearch(baseDocs, searchQuery, (d) => [d.fullName, d.specialty]).map(
          (m) => m.item
        )
      : baseDocs;

    return filtered.map((doc) =>
      computeDoctorMonthlyAccount({
        doctor: doc,
        yearMonth: selectedYearMonth,
        referralCases,
        sessions,
      })
    );
  }, [doctors, selectedDocFilterId, searchQuery, selectedYearMonth, referralCases, sessions]);

  const traineeAccounts = useMemo(() => {
    const filtered = searchQuery.trim()
      ? smartSearch(trainees, searchQuery, (t) => [
          t.fullName,
          t.trainingType,
          t.phone,
          t.nationalId ?? '',
          t.birthDate ? calculateChronologicalAge(t.birthDate)?.formattedDetailed ?? '' : '',
          formatReferralDisplay(t),
        ]).map((m) => m.item)
      : trainees;
    return filtered.map((tr) => computeTraineeAccount(tr));
  }, [trainees, searchQuery]);

  const filteredPayments = useMemo(() => {
    let sorted = [...payments].sort((a, b) =>
      (b.paymentDate || b.createdAt).localeCompare(a.paymentDate || a.createdAt)
    );
    if (filterPaymentMethod !== 'all') {
      sorted = sorted.filter((p) => p.paymentMethod === filterPaymentMethod);
    }
    if (!searchQuery.trim()) return sorted;
    return smartSearch(sorted, searchQuery, (p) => {
      const kid = childrenList.find((c) => c.id === p.childId);
      return [
        p.childName,
        p.childCode,
        p.receiptNumber,
        p.payerName,
        p.paymentMethod,
        kid?.nationalId ?? '',
        normalizeSubscriptionLabel(kid?.subscriptionType),
      ];
    }).map((m) => m.item);
  }, [payments, filterPaymentMethod, searchQuery, childrenList]);

  // --- Manager Financial Summary (Strictly Real Records in Period) ---
  const managerSummary = useMemo(() => {
    const { from, to } = getPeriodDateBounds(summaryPeriod, summaryFrom, summaryTo);

    const periodParentPayments = payments.filter(
      (p) => (p.paymentDate || '').slice(0, 10) >= from && (p.paymentDate || '').slice(0, 10) <= to
    );
    const parentRevenue = periodParentPayments.reduce(
      (sum, p) => sum + (Number(p.paidAmount) || 0),
      0
    );

    const periodTraineePayments = trainees.flatMap((t) =>
      (t.paymentsLogs ?? []).filter((pl) => pl.date >= from && pl.date <= to)
    );
    const traineeCollected = periodTraineePayments.reduce(
      (sum, pl) => sum + (Number(pl.amount) || 0),
      0
    );

    // Real completed sessions within [from, to]
    const periodCompletedSessions = sessions.filter(
      (s) =>
        !s.archived &&
        s.status === 'تمت' &&
        s.sessionDate >= from &&
        s.sessionDate <= to
    );

    // Distinct YYYY-MM covered by completed sessions or referral cases in period
    const ymSet = new Set<string>();
    periodCompletedSessions.forEach((s) => ymSet.add(s.sessionDate.slice(0, 7)));
    const periodCases = referralCases.filter(
      (c) => c.referralDate >= from && c.referralDate <= to
    );
    periodCases.forEach((c) => ymSet.add(c.referralDate.slice(0, 7)));

    let specialistsDueTotal = 0;
    let hasSpecActivity = false;
    for (const ym of ymSet) {
      for (const spec of specialists) {
        const adj = adjustments.find(
          (a) => a.specialistId === spec.id && a.yearMonth === ym
        );
        const res = computeSpecialistMonthlyAccount({
          specialist: spec,
          yearMonth: ym,
          sessions: periodCompletedSessions,
          adjustment: adj,
        });
        if (res.hasRealSessions && res.dueAmount !== null) {
          hasSpecActivity = true;
          specialistsDueTotal += res.dueAmount;
        }
      }
    }

    let doctorsDueTotal = 0;
    let hasDocActivity = false;
    for (const ym of ymSet) {
      for (const doc of doctors) {
        const res = computeDoctorMonthlyAccount({
          doctor: doc,
          yearMonth: ym,
          referralCases: periodCases,
          sessions: periodCompletedSessions,
        });
        if (res.hasRealCases && res.dueAmount !== null) {
          hasDocActivity = true;
          doctorsDueTotal += res.dueAmount;
        }
      }
    }

    const traineesDueTotal = trainees.reduce((sum, t) => {
      const hasAttInPeriod = (t.attendanceLogs ?? []).some(
        (a) => a.date >= from && a.date <= to
      );
      if (!hasAttInPeriod) return sum;
      const acct = computeTraineeAccount(t);
      return sum + (acct.totalDue ?? 0);
    }, 0);

    const periodExpenses = expenses.filter(
      (ex) => !ex.archived && ex.expenseDate >= from && ex.expenseDate <= to
    );
    const expensesTotal = periodExpenses.reduce((sum, ex) => sum + (Number(ex.amount) || 0), 0);

    const hasRevenueActivity =
      periodParentPayments.length > 0 || periodTraineePayments.length > 0;
    const totalRevenue = parentRevenue + traineeCollected;
    const hasAnyData =
      hasRevenueActivity ||
      hasSpecActivity ||
      hasDocActivity ||
      traineesDueTotal > 0 ||
      expensesTotal > 0;

    return {
      hasAnyData,
      hasRevenueActivity,
      totalRevenue,
      expensesTotal: periodExpenses.length > 0 ? expensesTotal : null,
      specialistsDueTotal: hasSpecActivity ? specialistsDueTotal : null,
      doctorsDueTotal: hasDocActivity ? doctorsDueTotal : null,
      traineesDueTotal: traineesDueTotal > 0 ? traineesDueTotal : null,
      netProfit: totalRevenue - (specialistsDueTotal + doctorsDueTotal + expensesTotal),
    };
  }, [
    summaryPeriod,
    summaryFrom,
    summaryTo,
    payments,
    trainees,
    sessions,
    referralCases,
    specialists,
    adjustments,
    doctors,
    expenses,
  ]);

  const treasurySummary = useMemo(() => {
    const inParent = payments
      .filter(
        (p) =>
          (p.paymentDate || '').slice(0, 10) >= treasuryFrom &&
          (p.paymentDate || '').slice(0, 10) <= treasuryTo
      )
      .reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0);
    const inTrainee = trainees
      .flatMap((t) => t.paymentsLogs ?? [])
      .filter((pl) => pl.date >= treasuryFrom && pl.date <= treasuryTo)
      .reduce((sum, pl) => sum + (Number(pl.amount) || 0), 0);
    const totalIn = inParent + inTrainee;

    const matchingExpenses = expenses
      .filter(
        (ex) =>
          !ex.archived && ex.expenseDate >= treasuryFrom && ex.expenseDate <= treasuryTo
      )
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
    const totalOut = matchingExpenses.reduce((sum, ex) => sum + (Number(ex.amount) || 0), 0);
    return {
      totalIn,
      totalOut,
      remaining: totalIn - totalOut,
      matchingExpenses,
    };
  }, [payments, trainees, expenses, treasuryFrom, treasuryTo]);

  const overdueInstallmentsCount = useMemo(
    () =>
      payments.filter(
        (p) =>
          p.paymentMethod === 'تقسيط' &&
          (p.installmentRemaining ?? 0) > 0 &&
          getDaysElapsed(p.paymentDate, todayKey) >= 7
      ).length,
    [payments, todayKey]
  );

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('يرجى إدخال قيمة مصروف صحيحة أكبر من صفر.');
      return;
    }
    const now = new Date().toISOString();
    const rec: CenterExpenseRecord = {
      id: uid('exp'),
      recordType: 'center_expense',
      category: expCategory,
      amount: amt,
      expenseDate: expDate || todayKey,
      notes: expNotes.trim(),
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await putTableRecord('entities', rec as unknown as BaseEntityRecord);
    setExpAmount('');
    setExpNotes('');
    setExpenseFormOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم تسجيل المصروف وتحديث كشف الخزنة.');
  };

  const handleToggleArchiveExpense = async (exp: CenterExpenseRecord) => {
    await putTableRecord('entities', {
      ...exp,
      archived: !exp.archived,
      updatedAt: new Date().toISOString(),
    } as unknown as BaseEntityRecord);
    await loadData();
    onNotify(exp.archived ? 'تمت استعادة المصروف.' : 'تمت أرشفة المصروف (بدون حذف نهائي).');
  };

  const currentCount =
    currentTab.id === 'payments'
      ? filteredPayments.length
      : currentTab.id === 'specialists'
        ? specialistAccounts.length
        : currentTab.id === 'doctors'
          ? doctorAccounts.length
          : traineeAccounts.length;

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

  const handleSaveSpecialistAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSpecAdj) return;
    const existing = adjustments.find(
      (a) =>
        a.specialistId === editingSpecAdj.specialist.id &&
        a.yearMonth === editingSpecAdj.yearMonth
    );
    const now = new Date().toISOString();
    const rec: SpecialistMonthlyAdjustmentRecord = {
      id: existing?.id ?? `sadj_${editingSpecAdj.specialist.id}_${editingSpecAdj.yearMonth}`,
      recordType: 'specialist_monthly_adjustment',
      specialistId: editingSpecAdj.specialist.id,
      yearMonth: editingSpecAdj.yearMonth,
      bonusAmount: adjBonusAmount.trim(),
      bonusReason: adjBonusReason.trim(),
      customAgreementAmount: adjCustomAmount.trim(),
      customAgreementReason: adjCustomReason.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await putTableRecord('subscriptions', rec);
    setEditingSpecAdj(null);
    await loadData();
    onNotify('تم حفظ تعديل مستحقات الأخصائي.');
  };

  // --- Trainee Actions ---
  const openEditTraineeForm = (tr: TraineeFinanceRecord) => {
    setEditingTraineeId(tr.id);
    setTFullName(tr.fullName);
    setTBirthDate(tr.birthDate ?? '');
    setTNationalId(tr.nationalId ?? '');
    setTReferralSourceType(tr.referralSourceType ?? '');
    setTReferralDoctorId(tr.referralDoctorId ?? '');
    setTReferralEntityDetails(tr.referralEntityDetails ?? '');
    setTPhone(tr.phone ?? '');
    setTTrainingType(tr.trainingType ?? '');
    setTCalcMethod(tr.calcMethod);
    setTUnitRate(tr.unitRate !== null && tr.unitRate !== undefined ? String(tr.unitRate) : '');
    setTNotes(tr.notes ?? '');
    setTraineeFormOpen(true);
  };

  const handleSaveTrainee = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameCheck = validateTripleName(tFullName);
    if (!nameCheck.valid) {
      onNotify(nameCheck.reason ?? 'اكتب الاسم الكامل ثلاثي على الأقل');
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

    const persist = async () => {
      const existing = editingTraineeId
        ? trainees.find((t) => t.id === editingTraineeId)
        : undefined;
      const now = new Date().toISOString();
      const refDoc =
        tReferralSourceType === 'طبيب'
          ? doctors.find((d) => d.id === tReferralDoctorId)
          : undefined;
      const rec: TraineeFinanceRecord = {
        ...existing,
        id: existing?.id ?? uid('trn'),
        recordType: 'trainee',
        fullName: tFullName.trim().replace(/\s+/g, ' '),
        birthDate: tBirthDate || undefined,
        nationalId: nidCheck.cleaned || undefined,
        referralSourceType: tReferralSourceType || undefined,
        referralDoctorId: refDoc?.id,
        referralDoctorName: refDoc?.fullName,
        referralEntityDetails: tReferralEntityDetails.trim() || undefined,
        phone: tPhone.trim(),
        trainingType: tTrainingType.trim() || 'تدريب عملي',
        calcMethod: tCalcMethod,
        unitRate: tUnitRate.trim() ? Number(tUnitRate) || 0 : null,
        attendanceLogs: existing?.attendanceLogs ?? [],
        paymentsLogs: existing?.paymentsLogs ?? [],
        notes: tNotes.trim(),
        archived: existing?.archived ?? false,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await putTableRecord('courses_trainees', rec);
      setTraineeFormOpen(false);
      setEditingTraineeId(null);
      await loadData();
      await onRefreshDatabaseSummary();
      onNotify('تم حفظ بيانات المتدرب.');
    };

    if (nidCheck.cleaned) {
      const dup = trainees.find(
        (t) => t.id !== editingTraineeId && t.nationalId === nidCheck.cleaned
      );
      if (dup) {
        setTraineeDupNidAlert({
          otherName: dup.fullName,
          onConfirm: persist,
        });
        return;
      }
    }

    await persist();
  };

  const handleSaveTraineeAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attendanceModalTrainee) return;
    const units = Math.max(1, Number(attUnits) || 1);
    const updated: TraineeFinanceRecord = {
      ...attendanceModalTrainee,
      attendanceLogs: [
        ...(attendanceModalTrainee.attendanceLogs ?? []),
        {
          id: uid('tatt'),
          date: attDate || todayKey,
          unitsCount: units,
          notes: attNotes.trim(),
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('courses_trainees', updated);
    setAttendanceModalTrainee(null);
    await loadData();
    onNotify('تم تسجيل حضور المتدرب وتحديث حسابه المالي.');
  };

  const handleSaveTraineePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!traineePayModal) return;
    const amt = Number(tpAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('يرجى إدخال مبلغ دفع صحيح أكبر من صفر.');
      return;
    }
    const updated: TraineeFinanceRecord = {
      ...traineePayModal,
      paymentsLogs: [
        ...(traineePayModal.paymentsLogs ?? []),
        {
          id: uid('tpay'),
          date: tpDate || todayKey,
          amount: amt,
          method: tpMethod,
          notes: tpNotes.trim(),
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('courses_trainees', updated);
    setTraineePayModal(null);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم تسجيل دفعة المتدرب.');
  };

  const activePackages = packagesList.filter((p) => !p.archived);
  const archivedPackages = packagesList.filter((p) => p.archived);

  return (
    <div className="flex flex-col gap-4">
      {/* Header & 4 Tabs */}
      <div className="no-print flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات المالية"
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

      {/* 7. Manager Financial Summary (Strictly Real Data Only) */}
      <section
        aria-label="الملخص المالي للمدير"
        className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4" style={{ color: 'var(--color-primary)' }} />
            <h2 className="text-sm font-bold text-slate-900">الملخص المالي للمدير</h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <select
              value={summaryPeriod}
              onChange={(e) => setSummaryPeriod(e.target.value as DateFilterPeriod)}
              className="h-8 px-2 bg-slate-50 border border-slate-200 rounded text-xs"
            >
              <option value="today">اليوم</option>
              <option value="week">الأسبوع</option>
              <option value="month">الشهر</option>
              <option value="year">السنة</option>
              <option value="custom">فترة محددة</option>
            </select>
            {summaryPeriod === 'custom' && (
              <>
                <input
                  type="date"
                  value={summaryFrom}
                  onChange={(e) => setSummaryFrom(e.target.value)}
                  className="h-8 px-2 font-mono-tabular bg-white border border-slate-200 rounded text-xs"
                />
                <span className="text-slate-500">إلى</span>
                <input
                  type="date"
                  value={summaryTo}
                  onChange={(e) => setSummaryTo(e.target.value)}
                  className="h-8 px-2 font-mono-tabular bg-white border border-slate-200 rounded text-xs"
                />
              </>
            )}
          </div>
        </div>

        {!managerSummary.hasAnyData ? (
          <p className="text-xs text-slate-500">لا توجد بيانات مسجلة بعد</p>
        ) : (
          <div className="text-xs text-slate-700 flex flex-col gap-1 tabular-nums">
            <span>
              <strong>إجمالي الإيراد في الفترة:</strong>{' '}
              {managerSummary.hasRevenueActivity
                ? `${managerSummary.totalRevenue} ${settings.currency}`
                : '-'}{' '}
              · <strong>المستحق للأخصائيين:</strong>{' '}
              {managerSummary.specialistsDueTotal !== null
                ? `${managerSummary.specialistsDueTotal} ${settings.currency}`
                : '-'}{' '}
              · <strong>المستحق للأطباء:</strong>{' '}
              {managerSummary.doctorsDueTotal !== null
                ? `${managerSummary.doctorsDueTotal} ${settings.currency}`
                : '-'}
            </span>
            <span>
              <strong>المستحق من المتدربين:</strong>{' '}
              {managerSummary.traineesDueTotal !== null
                ? `${managerSummary.traineesDueTotal} ${settings.currency}`
                : '-'}{' '}
              · <strong>مصروفات المركز:</strong>{' '}
              {managerSummary.expensesTotal !== null
                ? `${managerSummary.expensesTotal} ${settings.currency}`
                : '-'}{' '}
              · <strong>صافي الربح:</strong>{' '}
              <span className="font-bold text-slate-900">
                {managerSummary.netProfit} {settings.currency}
              </span>
            </span>
          </div>
        )}
      </section>

      {/* Top Search & Context Action Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث ذكي بالاسم أو الكود أو رقم الإيصال..."
            className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
          />
        </div>

        {currentTab.id === 'payments' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={filterPaymentMethod}
              onChange={(e) => setFilterPaymentMethod(e.target.value)}
              aria-label="فلتر طريقة الدفع"
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded text-xs"
            >
              <option value="all">كل طرق الدفع</option>
              {availablePaymentMethods.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowTreasuryPanel((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 whitespace-nowrap"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>الخزنة والمصروفات</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPackagesPanel((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 whitespace-nowrap"
            >
              <Package className="w-3.5 h-3.5" />
              <span>الباقات والعروض ({activePackages.length})</span>
            </button>
            <button
              type="button"
              onClick={openNewPackageForm}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ إضافة باقة / عرض جديد</span>
            </button>
            <button
              type="button"
              onClick={openNewPaymentForm}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ دفع جديد</span>
            </button>
          </div>
        )}

        {(currentTab.id === 'specialists' || currentTab.id === 'doctors') && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <select
              value={accountMonth}
              onChange={(e) => setAccountMonth(e.target.value)}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded text-xs"
            >
              {MONTHS_AR.map((m) => (
                <option key={m.val} value={m.val}>
                  {m.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={accountYear}
              onChange={(e) => setAccountYear(e.target.value)}
              min={2020}
              max={2040}
              className="h-9 px-2.5 w-24 font-mono-tabular bg-slate-50 border border-slate-200 rounded text-xs"
            />
            {currentTab.id === 'specialists' && (
              <select
                value={selectedSpecFilterId}
                onChange={(e) => setSelectedSpecFilterId(e.target.value)}
                className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded text-xs"
              >
                <option value="all">كل الأخصائيين</option>
                {specialists.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            )}
            {currentTab.id === 'doctors' && (
              <select
                value={selectedDocFilterId}
                onChange={(e) => setSelectedDocFilterId(e.target.value)}
                className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded text-xs"
              >
                <option value="all">كل الأطباء</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {currentTab.id === 'trainees' && (
          <button
            type="button"
            onClick={() => {
              setEditingTraineeId(null);
              setTFullName('');
              setTBirthDate('');
              setTNationalId('');
              setTReferralSourceType('');
              setTReferralDoctorId('');
              setTReferralEntityDetails('');
              setTPhone('');
              setTTrainingType('');
              setTCalcMethod('عن كل جلسة يحضرها');
              setTUnitRate('');
              setTNotes('');
              setTraineeFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ إضافة متدرب جديد</span>
          </button>
        )}
      </div>

      {/* TAB 1: مدفوعات أولياء الأمور + الباقات والعروض + الخزنة والمصروفات */}
      {currentTab.id === 'payments' && (
        <div className="no-print flex flex-col gap-3">
          {/* Overdue Installment Alert Banner */}
          {overdueInstallmentsCount > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex items-center gap-2 text-xs text-amber-900 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                يوجد {overdueInstallmentsCount} قسط متأخر (مر أكثر من 7 أيام) — يمكنك إرسال تذكير واتساب مباشرة من بطاقة الدفعة.
              </span>
            </div>
          )}

          {/* Daily Treasury & Center Expenses Panel */}
          {showTreasuryPanel && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <Wallet className="w-4 h-4" style={{ color: 'var(--color-primary)' }} />
                  كشف حساب يومي للخزنة والمصروفات
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>من</span>
                  <input
                    type="date"
                    value={treasuryFrom}
                    onChange={(e) => setTreasuryFrom(e.target.value)}
                    className="h-8 px-2 font-mono-tabular border border-slate-200 rounded"
                  />
                  <span>إلى</span>
                  <input
                    type="date"
                    value={treasuryTo}
                    onChange={(e) => setTreasuryTo(e.target.value)}
                    className="h-8 px-2 font-mono-tabular border border-slate-200 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => setExpenseFormOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ إضافة مصروف</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowArchivedExpenses((prev) => !prev)}
                    className="h-8 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                  >
                    {showArchivedExpenses ? 'المصروفات النشطة' : 'أرشيف المصروفات'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs tabular-nums">
                <div className="border border-slate-200 rounded p-2.5 bg-teal-50/40">
                  <span className="text-slate-600">الداخل (إيراد الفترة): </span>
                  <strong className="text-teal-800">
                    {treasurySummary.totalIn} {settings.currency}
                  </strong>
                </div>
                <div className="border border-slate-200 rounded p-2.5 bg-rose-50/40">
                  <span className="text-slate-600">الخارج (مصروفات الفترة): </span>
                  <strong className="text-rose-800">
                    {treasurySummary.totalOut} {settings.currency}
                  </strong>
                </div>
                <div className="border border-slate-200 rounded p-2.5 bg-slate-50">
                  <span className="text-slate-600">الباقي في الخزنة: </span>
                  <strong className="text-slate-900">
                    {treasurySummary.remaining} {settings.currency}
                  </strong>
                </div>
              </div>

              {expenseFormOpen && (
                <form
                  onSubmit={handleSaveExpense}
                  className="border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-2.5 text-xs"
                >
                  <h3 className="font-bold text-slate-900">تسجيل مصروف للمركز</h3>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={expCategory}
                      onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                      className="h-9 px-2.5 bg-white border border-slate-200 rounded"
                    >
                      {EXPENSE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder={`المبلغ (${settings.currency}) *`}
                      className="h-9 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded w-36"
                      required
                    />
                    <input
                      type="date"
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                      className="h-9 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded"
                    />
                  </div>
                  <input
                    type="text"
                    value={expNotes}
                    onChange={(e) => setExpNotes(e.target.value)}
                    placeholder="تفاصيل أو ملاحظات المصروف..."
                    className="h-9 px-2.5 bg-white border border-slate-200 rounded"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setExpenseFormOpen(false)}
                      className="h-8 px-3 rounded border border-slate-200 bg-white text-slate-600"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="h-8 px-4 rounded text-white font-medium"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      حفظ المصروف
                    </button>
                  </div>
                </form>
              )}

              <div className="flex flex-col gap-2">
                {showArchivedExpenses ? (
                  expenses.filter((ex) => ex.archived).length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد مصروفات مؤرشفة</p>
                  ) : (
                    expenses
                      .filter((ex) => ex.archived)
                      .map((ex) => (
                        <div
                          key={ex.id}
                          className="border border-slate-200 rounded p-2.5 flex items-center justify-between text-xs"
                        >
                          <span className="tabular-nums">
                            {ex.category} · {ex.amount} {settings.currency} · {ex.expenseDate}
                            {ex.notes ? ` · ${ex.notes}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleArchiveExpense(ex)}
                            className="h-7 px-2.5 rounded text-white"
                            style={{ backgroundColor: 'var(--color-primary)' }}
                          >
                            استعادة
                          </button>
                        </div>
                      ))
                  )
                ) : treasurySummary.matchingExpenses.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد مصروفات مسجلة في هذه الفترة</p>
                ) : (
                  treasurySummary.matchingExpenses.map((ex) => (
                    <div
                      key={ex.id}
                      className="border border-slate-200 rounded p-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="tabular-nums">
                        <strong>{ex.category}</strong> · {ex.amount} {settings.currency} ·{' '}
                        {ex.expenseDate}
                        {ex.notes ? ` · ${ex.notes}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleArchiveExpense(ex)}
                        className="h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                      >
                        أرشفة
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Packages & Offers Panel / Form */}
          {showPackagesPanel && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">الباقات والعروض</h2>
                <button
                  type="button"
                  onClick={() => setShowPackagesPanel(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {pkgFormOpen && (
                <form
                  onSubmit={handleSavePackage}
                  className="border border-slate-200 rounded-md p-3 bg-slate-50/50 flex flex-col gap-2.5"
                >
                  <h3 className="text-xs font-bold text-slate-900">
                    {editingPkgId ? 'تعديل باقة / عرض' : 'إضافة باقة / عرض جديد'}
                  </h3>
                  <input
                    type="text"
                    value={pkName}
                    onChange={(e) => setPkName(e.target.value)}
                    placeholder="اسم الباقة كاملاً - مثال: باقة 10 جلسات تخاطب *"
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded"
                    required
                  />
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={pkType}
                      onChange={(e) => setPkType(e.target.value as PackageType)}
                      className="h-9 px-3 text-xs bg-white border border-slate-200 rounded"
                    >
                      {PACKAGE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={pkSessionsCount}
                      onChange={(e) => setPkSessionsCount(e.target.value)}
                      placeholder="عدد الجلسات"
                      className="h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded w-36"
                    />
                    <input
                      type="number"
                      min={0}
                      value={pkOriginalPrice}
                      onChange={(e) => setPkOriginalPrice(e.target.value)}
                      placeholder="السعر الأصلي"
                      className="h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded w-36"
                    />
                    <input
                      type="number"
                      min={0}
                      value={pkDiscountedPrice}
                      onChange={(e) => setPkDiscountedPrice(e.target.value)}
                      placeholder="السعر بعد الخصم"
                      className="h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded w-36"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2 items-center text-xs">
                    <span>تاريخ بدء العرض:</span>
                    <input
                      type="date"
                      value={pkStartDate}
                      onChange={(e) => setPkStartDate(e.target.value)}
                      className="h-8 px-2 font-mono-tabular bg-white border border-slate-200 rounded"
                    />
                    <span>تاريخ انتهاء العرض:</span>
                    <input
                      type="date"
                      value={pkEndDate}
                      onChange={(e) => setPkEndDate(e.target.value)}
                      className="h-8 px-2 font-mono-tabular bg-white border border-slate-200 rounded"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={pkNotes}
                    onChange={(e) => setPkNotes(e.target.value)}
                    placeholder="ملاحظات الباقة..."
                    className="p-2 text-xs bg-white border border-slate-200 rounded"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPkgFormOpen(false)}
                      className="h-8 px-3 rounded border border-slate-200 bg-white text-xs text-slate-600"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="h-8 px-4 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      حفظ الباقة
                    </button>
                  </div>
                </form>
              )}

              {activePackages.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد بيانات مسجلة بعد</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {activePackages.map((pkg) => (
                    <article
                      key={pkg.id}
                      className="w-full border border-slate-200 rounded-md p-3 flex flex-col gap-1.5"
                    >
                      <h3 className="text-sm font-bold text-slate-900 full-name-display">
                        {pkg.name}
                      </h3>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {pkg.packageType} · السعر:{' '}
                        {pkg.discountedPrice ?? pkg.originalPrice ?? '-'} {settings.currency} ·
                        عدد الجلسات: {pkg.sessionsCount ?? '-'} · الانتهاء:{' '}
                        {pkg.offerEndDate || '-'}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingPackage(pkg)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                        >
                          <Eye className="w-3 h-3" />
                          <span>عرض</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditPackageForm(pkg)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>تعديل</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await archiveRecord('packages', pkg.id);
                            await loadData();
                            await onRefreshDatabaseSummary();
                            onNotify('تمت أرشفة الباقة.');
                          }}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-xs text-red-600 hover:bg-red-50"
                        >
                          <Archive className="w-3 h-3" />
                          <span>أرشفة</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {archivedPackages.length > 0 && (
                <div className="border-t border-slate-100 pt-2 flex flex-col gap-2">
                  <span className="text-xs font-bold text-slate-600">الباقات المؤرشفة</span>
                  {archivedPackages.map((pkg) => (
                    <div
                      key={pkg.id}
                      className="border border-slate-200 rounded p-2.5 flex items-center justify-between text-xs"
                    >
                      <span>{pkg.name}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await restoreRecord('packages', pkg.id);
                          await loadData();
                          onNotify('تمت استعادة الباقة.');
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-white text-xs"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>استعادة</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* + دفع جديد Form */}
          {paymentFormOpen && (
            <form
              onSubmit={handleSavePayment}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingPaymentId ? 'تعديل عملية دفع' : 'تسجيل دفع جديد'}
                </h2>
                <button
                  type="button"
                  onClick={() => setPaymentFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {childrenList.length === 0 ? (
                <p className="text-xs text-slate-600">
                  لا توجد بيانات مسجلة بعد في شاشة الأطفال. أضف طفلاً أولاً لتسجيل دفعة.
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      اختر الطفل (يمتلئ الباقة والسعر والمتبقي وطريقة الدفع الأخيرة تلقائياً) *
                    </label>
                    <select
                      value={pChildId}
                      onChange={(e) => handleSelectPaymentChild(e.target.value)}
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

                  {pChildId && (
                    <div className="bg-slate-50 border border-slate-200 rounded p-3 flex flex-col gap-1 text-xs text-slate-700 tabular-nums">
                      <span>
                        <strong>الباقة / الاشتراك:</strong>{' '}
                        {pChildSummary?.lastPackageName ||
                          childrenList.find((c) => c.id === pChildId)?.subscriptionType ||
                          '-'}{' '}
                        · <strong>آخر سعر:</strong>{' '}
                        {pChildSummary?.lastPrice !== null &&
                        pChildSummary?.lastPrice !== undefined
                          ? `${pChildSummary.lastPrice} ${settings.currency}`
                          : '-'}
                      </span>
                      <span>
                        <strong>المتبقي عليه:</strong>{' '}
                        {pChildSummary?.remainingBalance !== null &&
                        pChildSummary?.remainingBalance !== undefined
                          ? `${pChildSummary.remainingBalance} ${settings.currency}`
                          : '-'}{' '}
                        · <strong>طريقة الدفع الأخيرة:</strong>{' '}
                        {pChildSummary?.lastMethod || '-'}
                      </span>
                      {pChildPrepaidStatus?.hasPrepaidPackage && (
                        <span
                          className={`font-bold px-2 py-1 rounded mt-1 ${
                            pChildPrepaidStatus.alertLevel === 'exhausted'
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : pChildPrepaidStatus.alertLevel === 'low'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'text-slate-800'
                          }`}
                        >
                          {pChildPrepaidStatus.alertMessage}
                        </span>
                      )}
                    </div>
                  )}

                  {activePackages.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">
                        اختر باقة / عرض (اختياري - يملأ السعر تلقائياً)
                      </label>
                      <select
                        value={pPackageId}
                        onChange={(e) => handleSelectPaymentPackage(e.target.value)}
                        className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                      >
                        <option value="">-- بدون باقة محددة --</option>
                        {activePackages.map((pk) => (
                          <option key={pk.id} value={pk.id}>
                            {pk.name} ({pk.discountedPrice ?? pk.originalPrice ?? '-'}{' '}
                            {settings.currency})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-slate-700">طريقة الدفع *</label>
                    <select
                      value={pMethod}
                      onChange={(e) => {
                        const nextM = e.target.value as PaymentMethodType;
                        setPMethod(nextM);
                        if (nextM === 'مجاناً') setPAmount('');
                      }}
                      className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    >
                      {availablePaymentMethods.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                    {childrenList.find((c) => c.id === pChildId)?.subscriptionType ===
                      'جلسات فردية' && (
                      <span className="text-[11px] text-teal-800">
                        اشتراك الطفل: جلسات فردية — الافتراضي الدفع النقدي (ويمكن اختيار فودافون كاش أو أي طريقة أخرى).
                      </span>
                    )}
                  </div>

                  {/* نظام المقدم - عدد جلسات */}
                  {pMethod === 'مقدم عدد جلسات' && (
                    <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-wrap gap-3 text-xs">
                      <div className="flex flex-col gap-1">
                        <label className="font-medium text-slate-700">
                          عدد الجلسات المدفوعة مقدماً *
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={pPrepaidSessions}
                          onChange={(e) => setPPrepaidSessions(e.target.value)}
                          className="h-8 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded w-40"
                          required
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="font-medium text-slate-700">سعر الجلسة الواحدة *</label>
                        <input
                          type="number"
                          min={1}
                          value={pPrepaidUnitPrice}
                          onChange={(e) => setPPrepaidUnitPrice(e.target.value)}
                          className="h-8 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded w-40"
                          required
                        />
                      </div>
                    </div>
                  )}

                  {/* نظام التقسيط */}
                  {pMethod === 'تقسيط' && (
                    <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-col gap-2 text-xs">
                      <div className="flex flex-wrap gap-3">
                        <div className="flex flex-col gap-1">
                          <label className="font-medium text-slate-700">المبلغ الكلي *</label>
                          <input
                            type="number"
                            min={1}
                            value={pInstTotal}
                            onChange={(e) => setPInstTotal(e.target.value)}
                            className="h-8 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded w-36"
                            required
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="font-medium text-slate-700">المبلغ المقدم *</label>
                          <input
                            type="number"
                            min={0}
                            value={pInstDown}
                            onChange={(e) => setPInstDown(e.target.value)}
                            className="h-8 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded w-36"
                            required
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="font-medium text-slate-700">عدد الأقساط *</label>
                          <input
                            type="number"
                            min={1}
                            value={pInstCount}
                            onChange={(e) => setPInstCount(e.target.value)}
                            className="h-8 px-2.5 font-mono-tabular bg-white border border-slate-200 rounded w-28"
                            required
                          />
                        </div>
                      </div>
                      {pInstTotal && pInstDown && (
                        <span className="font-semibold text-slate-800 tabular-nums">
                          المتبقي: {Math.max(0, Number(pInstTotal) - Number(pInstDown))}{' '}
                          {settings.currency} · قيمة كل قسط:{' '}
                          {Math.round(
                            Math.max(0, Number(pInstTotal) - Number(pInstDown)) /
                              Math.max(1, Number(pInstCount) || 1)
                          )}{' '}
                          {settings.currency}
                        </span>
                      )}
                    </div>
                  )}

                  {/* نظام المجاناً */}
                  {pMethod === 'مجاناً' ? (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">
                        سبب المجانية (منحة / اتفاق خاص) *
                      </label>
                      <input
                        type="text"
                        value={pFreeReason}
                        onChange={(e) => setPFreeReason(e.target.value)}
                        placeholder="مثال: منحة كاملة / اتفاق خاص..."
                        className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                        required
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">
                        المبلغ المدفوع ({settings.currency}) *
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="any"
                        value={pAmount}
                        onChange={(e) => setPAmount(e.target.value)}
                        className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-52"
                        required
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">التاريخ</label>
                      <input
                        type="date"
                        value={pDate}
                        onChange={(e) => setPDate(e.target.value)}
                        className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-44"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5 flex-1 min-w-[180px]">
                      <label className="text-xs font-medium text-slate-700">اسم اللي دفع</label>
                      <input
                        type="text"
                        value={pPayerName}
                        onChange={(e) => setPPayerName(e.target.value)}
                        className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-slate-700">رقم الإيصال</label>
                      <input
                        type="text"
                        value={pReceiptNo}
                        onChange={(e) => setPReceiptNo(e.target.value)}
                        className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-36"
                      />
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={pNotes}
                    onChange={(e) => setPNotes(e.target.value)}
                    placeholder="ملاحظات عملية الدفع (اختياري)..."
                    className="p-2.5 text-sm border border-slate-200 rounded-md"
                  />

                  {/* + إضافة حقل */}
                  <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">حقول إضافية للدفع</span>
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

                    {pCustomFields.map((cf) => (
                      <div key={cf.id} className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-slate-800">
                          {cf.label}
                        </label>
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
                            setPCustomFields((prev) =>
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
                      onClick={() => setPaymentFormOpen(false)}
                      className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="h-8 px-4 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      حفظ الدفع
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {/* Vertical Payments List */}
          {filteredPayments.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredPayments.slice(0, visibleLimit).map((pay) => {
                const pkgInfo =
                  pay.paymentMethod === 'مقدم عدد جلسات'
                    ? getChildPrepaidPackageStatus(pay.childId, payments)
                    : null;
                const kid = childrenList.find((c) => c.id === pay.childId);
                const overdueDays =
                  pay.paymentMethod === 'تقسيط' && (pay.installmentRemaining ?? 0) > 0
                    ? getDaysElapsed(pay.paymentDate, todayKey)
                    : 0;
                const isOverdueInstallment = overdueDays >= 7;
                const instReminderMsg = (
                  settings.installmentReminderMessage ||
                  'تذكير بموعد سداد القسط المستحق للطفل {childName}.'
                )
                  .replace('{childName}', pay.childName)
                  .replace('{amount}', String(pay.installmentRemaining ?? ''))
                  .replace('{centerName}', settings.centerName);
                return (
                  <article
                    key={pay.id}
                    className={`w-full bg-white border rounded-lg p-4 flex flex-col gap-2 ${
                      isOverdueInstallment ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <CreditCard
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{ color: 'var(--color-primary)' }}
                      />
                      <span className="text-xs font-mono-tabular font-semibold text-slate-600 mt-0.5 shrink-0">
                        {pay.childCode}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                        {pay.childName}
                      </h3>
                    </div>

                    <p className="text-xs text-slate-600 tabular-nums">
                      المبلغ:{' '}
                      {pay.paymentMethod === 'مجاناً'
                        ? `مجاناً (${pay.freeReason || '-'})`
                        : `${pay.paidAmount ?? '-'} ${settings.currency}`}{' '}
                      · طريقة الدفع: {pay.paymentMethod} · التاريخ: {pay.paymentDate} · المتبقي:{' '}
                      {pay.installmentRemaining !== undefined &&
                      pay.installmentRemaining !== null
                        ? `${pay.installmentRemaining} ${settings.currency}`
                        : '-'}
                    </p>

                    {isOverdueInstallment && (
                      <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1">
                        قسط متأخر منذ {overdueDays} يوم — المتبقي: {pay.installmentRemaining}{' '}
                        {settings.currency}
                      </p>
                    )}

                    {pkgInfo?.hasPrepaidPackage && (
                      <p
                        className={`text-xs font-semibold px-2.5 py-1 rounded ${
                          pkgInfo.alertLevel === 'exhausted'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : pkgInfo.alertLevel === 'low'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-50 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {pkgInfo.alertMessage}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewingPayment(pay)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Eye className="w-3 h-3" />
                        <span>عرض</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPaymentForm(pay)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل</span>
                      </button>
                      {isOverdueInstallment &&
                        kid &&
                        isRealWhatsappPhone(kid.guardianWhatsapp || kid.guardianPhone) && (
                          <a
                            href={buildWhatsappChatUrl(
                              kid.guardianWhatsapp || kid.guardianPhone,
                              instReminderMsg
                            )}
                            onClick={(e) => {
                              e.preventDefault();
                              openWhatsApp(
                                kid.guardianWhatsapp || kid.guardianPhone,
                                instReminderMsg,
                                { onNotify }
                              );
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-medium text-amber-900"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>إرسال تذكير قسط</span>
                          </a>
                        )}
                      <button
                        type="button"
                        onClick={() => setPrintingReceipt(pay)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <Printer className="w-3 h-3" />
                        <span>إيصال دفع</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: حساب الأخصائيين */}
      {currentTab.id === 'specialists' && (
        <div className="no-print flex flex-col gap-3">
          {specialistAccounts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {specialistAccounts.slice(0, visibleLimit).map((acct) => (
                <article
                  key={acct.specialist.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <UserCheck
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {acct.specialist.fullName}
                    </h3>
                  </div>

                  {!acct.hasRealSessions ? (
                    <p className="text-xs text-slate-500">
                      الشهر: {acct.yearMonth} · لا توجد جلسات مسجلة في هذا الشهر
                    </p>
                  ) : (
                    <p className="text-xs text-slate-600 tabular-nums">
                      الشهر: {acct.yearMonth} · عدد الجلسات: {acct.sessionsCount} · إجمالي
                      الإيراد:{' '}
                      {acct.totalRevenue !== null
                        ? `${acct.totalRevenue} ${settings.currency}`
                        : '-'}{' '}
                      · <strong>المستحق له:</strong>{' '}
                      {acct.dueAmount !== null
                        ? `${acct.dueAmount} ${settings.currency}`
                        : '-'}{' '}
                      ({acct.specialist.payMethod})
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingSpecAccount(acct)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض التفصيل</span>
                    </button>
                    {acct.hasRealSessions &&
                      (acct.specialist.payMethod === 'مكافأة' ||
                        acct.specialist.payMethod === 'إضافة أخرى') && (
                        <button
                          type="button"
                          onClick={() => {
                            const prevAdj = adjustments.find(
                              (a) =>
                                a.specialistId === acct.specialist.id &&
                                a.yearMonth === acct.yearMonth
                            );
                            setAdjBonusAmount(prevAdj?.bonusAmount ?? '');
                            setAdjBonusReason(prevAdj?.bonusReason ?? '');
                            setAdjCustomAmount(prevAdj?.customAgreementAmount ?? '');
                            setAdjCustomReason(prevAdj?.customAgreementReason ?? '');
                            setEditingSpecAdj(acct);
                          }}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>تعديل المكافأة / الاتفاق</span>
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => setPrintingSpecAccount(acct)}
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
        </div>
      )}

      {/* TAB 3: حساب الأطباء المحولين */}
      {currentTab.id === 'doctors' && (
        <div className="no-print flex flex-col gap-3">
          {doctorAccounts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {doctorAccounts.slice(0, visibleLimit).map((acct) => (
                <article
                  key={acct.doctor.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <Stethoscope
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {acct.doctor.fullName}
                    </h3>
                  </div>

                  {!acct.hasRealCases ? (
                    <p className="text-xs text-slate-500">
                      الشهر: {acct.yearMonth} · {acct.noteText}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-600 tabular-nums">
                      الشهر: {acct.yearMonth} · محول منه للمركز: {acct.incomingCount} · محول
                      من المركز إليه: {acct.outgoingCount} · المستحق:{' '}
                      {acct.doctor.calcMethod === 'مجاناً' ||
                      acct.doctor.agreementType === 'مجاناً'
                        ? 'اتفاق مجاناً'
                        : acct.dueAmount !== null
                          ? `${acct.dueAmount} ${settings.currency}`
                          : '-'}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingDocAccount(acct)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض التفصيل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintingDocAccount(acct)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <Printer className="w-3 h-3" />
                      <span>طباعة تقرير الطبيب</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: حساب المتدربين (7 طرق حساب) */}
      {currentTab.id === 'trainees' && (
        <div className="no-print flex flex-col gap-3">
          {traineeFormOpen && (
            <form
              onSubmit={handleSaveTrainee}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingTraineeId ? 'تعديل بيانات المتدرب' : 'إضافة متدرب جديد'}
                </h2>
                <button
                  type="button"
                  onClick={() => setTraineeFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={tFullName}
                onChange={(e) => setTFullName(e.target.value)}
                placeholder="الاسم الكامل (ثلاثي على الأقل) *"
                className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                required
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">تاريخ الميلاد</label>
                  <input
                    type="date"
                    max={todayKey}
                    value={tBirthDate}
                    onChange={(e) => setTBirthDate(e.target.value)}
                    className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">السن (تلقائي)</label>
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
                    className={`h-9 px-3 text-xs border rounded-md ${
                      tBirthDate && isFutureDate(tBirthDate)
                        ? 'border-red-300 bg-red-50 text-red-700'
                        : 'border-slate-200 bg-slate-100 text-slate-700'
                    }`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={14}
                  value={tNationalId}
                  onChange={(e) => setTNationalId(e.target.value)}
                  placeholder="الرقم القومي (14 رقم - اختياري)"
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
                <select
                  value={tReferralSourceType}
                  onChange={(e) => {
                    const val = e.target.value as ReferralSourceType | '';
                    setTReferralSourceType(val);
                    if (val !== 'طبيب') setTReferralDoctorId('');
                  }}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="">محول من: غير محدد</option>
                  {REFERRAL_SOURCE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              {tReferralSourceType === 'طبيب' && (
                <select
                  value={tReferralDoctorId}
                  onChange={(e) => setTReferralDoctorId(e.target.value)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="">-- اختر الطبيب المحول --</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName} {d.specialty ? `— ${d.specialty}` : ''}
                    </option>
                  ))}
                </select>
              )}
              {tReferralSourceType && tReferralSourceType !== 'طبيب' && (
                <input
                  type="text"
                  value={tReferralEntityDetails}
                  onChange={(e) => setTReferralEntityDetails(e.target.value)}
                  placeholder={
                    tReferralSourceType === 'جهة خارجية' || tReferralSourceType === 'أخرى'
                      ? 'تفاصيل الجهة أو المصدر في محول من *'
                      : 'تفاصيل إضافية عن المصدر (اختياري)'
                  }
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                />
              )}
              <input
                type="tel"
                value={tPhone}
                onChange={(e) => setTPhone(e.target.value)}
                placeholder="رقم التليفون"
                className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
              />
              <input
                type="text"
                value={tTrainingType}
                onChange={(e) => setTTrainingType(e.target.value)}
                placeholder="نوع التدريب (كورس / دبلومة / تدريب عملي) *"
                className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                required
              />
              <div className="flex flex-wrap gap-2">
                <select
                  value={tCalcMethod}
                  onChange={(e) => setTCalcMethod(e.target.value as TraineeCalcMethod)}
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {TRAINEE_CALC_METHODS.map((cm) => (
                    <option key={cm} value={cm}>
                      {cm}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={tUnitRate}
                  onChange={(e) => setTUnitRate(e.target.value)}
                  placeholder="القيمة / الرسوم المحددة"
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md w-48"
                />
              </div>
              <textarea
                rows={2}
                value={tNotes}
                onChange={(e) => setTNotes(e.target.value)}
                placeholder="ملاحظات..."
                className="p-2.5 text-sm border border-slate-200 rounded-md"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTraineeFormOpen(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  حفظ المتدرب
                </button>
              </div>
            </form>
          )}

          {traineeAccounts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {traineeAccounts.slice(0, visibleLimit).map((acct) => {
                const trAge = acct.trainee.birthDate
                  ? calculateChronologicalAge(acct.trainee.birthDate)
                  : null;
                const trRef = formatReferralDisplay(acct.trainee);
                return (
                <article
                  key={acct.trainee.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <GraduationCap
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {acct.trainee.fullName}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 tabular-nums">
                    نوع التدريب: {acct.trainee.trainingType} ({acct.trainee.calcMethod}) ·
                    {acct.hasRealAttendance
                      ? ` إجمالي المدفوع: ${acct.totalPaid ?? 0} ${settings.currency} · المتبقي: ${acct.remainingDue ?? 0} ${settings.currency}`
                      : ` ${acct.noteText}`}
                  </p>
                  {(trAge || acct.trainee.nationalId || trRef) && (
                    <p className="text-xs text-slate-500 tabular-nums">
                      {trAge ? `السن: ${trAge.formattedShort}` : ''}
                      {trAge && acct.trainee.nationalId ? ' · ' : ''}
                      {acct.trainee.nationalId
                        ? `الرقم القومي: ${maskNationalId(acct.trainee.nationalId)}`
                        : ''}
                      {(trAge || acct.trainee.nationalId) && trRef ? ' · ' : ''}
                      {trRef ? `محول من: ${trRef}` : ''}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingTraineeAccount(acct)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTraineeForm(acct.trainee)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttDate(todayKey);
                        setAttUnits('1');
                        setAttNotes('');
                        setAttendanceModalTrainee(acct.trainee);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Plus className="w-3 h-3" />
                      <span>تسجيل حضور</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTpDate(todayKey);
                        setTpAmount('');
                        setTpMethod('نقدي');
                        setTpNotes('');
                        setTraineePayModal(acct.trainee);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <CreditCard className="w-3 h-3" />
                      <span>تسجيل دفع</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintingTraineeAccount(acct)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <Printer className="w-3 h-3" />
                      <span>طباعة</span>
                    </button>
                    {isRealWhatsappPhone(acct.trainee.whatsapp || acct.trainee.phone) && (
                      <a
                        href={buildWhatsappChatUrl(
                          acct.trainee.whatsapp || acct.trainee.phone,
                          `مرحباً أ/ ${acct.trainee.fullName}، بخصوص برنامج ${acct.trainee.trainingType} في ${settings.centerName}.`
                        )}
                        onClick={(e) => {
                          e.preventDefault();
                          openWhatsApp(
                            acct.trainee.whatsapp || acct.trainee.phone,
                            `مرحباً أ/ ${acct.trainee.fullName}، بخصوص برنامج ${acct.trainee.trainingType} في ${settings.centerName}.`,
                            { onNotify }
                          );
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>واتساب</span>
                      </a>
                    )}
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {currentCount > visibleLimit && (
        <div ref={loadMoreRef} className="no-print py-3 text-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, currentCount))}
            className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
          >
            عرض المزيد
          </button>
        </div>
      )}

      <div className="no-print">
        <CustomFieldsSection
          screenId="finance"
          tabId={currentTab.id}
          customFields={customFields}
          customFieldValues={customFieldValues}
          onAddCustomField={onAddCustomField}
          onUpdateCustomFieldValue={onUpdateCustomFieldValue}
          onRequestAutofillConfirm={onRequestAutofillConfirm}
          onNotify={onNotify}
        />
      </div>

      {/* View Payment Modal */}
      {viewingPayment && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingPayment(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                {viewingPayment.childName} ({viewingPayment.childCode})
              </h2>
              <button
                type="button"
                onClick={() => setViewingPayment(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>رقم الإيصال:</strong> {viewingPayment.receiptNumber} ·{' '}
              <strong>التاريخ:</strong> {viewingPayment.paymentDate}
            </p>
            <p>
              <strong>طريقة الدفع:</strong> {viewingPayment.paymentMethod} ·{' '}
              <strong>المبلغ:</strong>{' '}
              {viewingPayment.paymentMethod === 'مجاناً'
                ? `مجاناً (${viewingPayment.freeReason})`
                : `${viewingPayment.paidAmount} ${settings.currency}`}
            </p>
            {viewingPayment.payerName && (
              <p>
                <strong>اسم الدافع:</strong> {viewingPayment.payerName}
              </p>
            )}
            {viewingPayment.packageName && (
              <p>
                <strong>الباقة:</strong> {viewingPayment.packageName}
              </p>
            )}
            {viewingPayment.notes && (
              <p>
                <strong>ملاحظات:</strong> {viewingPayment.notes}
              </p>
            )}
          </div>
        </div>
      )}

      {/* View Package Modal */}
      {viewingPackage && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingPackage(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900">{viewingPackage.name}</h2>
              <button
                type="button"
                onClick={() => setViewingPackage(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>النوع:</strong> {viewingPackage.packageType} ·{' '}
              <strong>عدد الجلسات:</strong> {viewingPackage.sessionsCount ?? '-'}
            </p>
            <p>
              <strong>السعر الأصلي:</strong>{' '}
              {viewingPackage.originalPrice ?? '-'} {settings.currency} ·{' '}
              <strong>السعر بعد الخصم:</strong>{' '}
              {viewingPackage.discountedPrice ?? '-'} {settings.currency}
            </p>
            <p>
              <strong>تاريخ البداية:</strong> {viewingPackage.offerStartDate || '-'} ·{' '}
              <strong>تاريخ الانتهاء:</strong> {viewingPackage.offerEndDate || '-'}
            </p>
            {viewingPackage.notes && (
              <p>
                <strong>ملاحظات:</strong> {viewingPackage.notes}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Print Receipt Modal (WYSIWYG 100%) */}
      {printingReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setPrintingReceipt(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة الإيصال (مطابق 100%)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingReceipt(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <article className="print-only-full border border-slate-200 rounded p-4 flex flex-col gap-2 text-xs text-slate-800">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <strong className="text-sm">{settings.centerName}</strong>
                <span className="font-mono-tabular">{printingReceipt.receiptNumber}</span>
              </div>
              <p className="full-name-display">
                <strong>الطفل:</strong> {printingReceipt.childName} ({printingReceipt.childCode})
              </p>
              <p className="tabular-nums">
                <strong>المبلغ:</strong>{' '}
                {printingReceipt.paymentMethod === 'مجاناً'
                  ? `مجاناً (${printingReceipt.freeReason})`
                  : `${printingReceipt.paidAmount} ${settings.currency}`}
              </p>
              <p>
                <strong>طريقة الدفع:</strong> {printingReceipt.paymentMethod}
              </p>
              <p className="font-mono-tabular">
                <strong>التاريخ:</strong> {printingReceipt.paymentDate}
              </p>
              <p className="tabular-nums">
                <strong>المتبقي:</strong>{' '}
                {printingReceipt.installmentRemaining !== undefined &&
                printingReceipt.installmentRemaining !== null
                  ? `${printingReceipt.installmentRemaining} ${settings.currency}`
                  : printingReceipt.paymentMethod === 'مقدم عدد جلسات'
                    ? getChildPrepaidPackageStatus(printingReceipt.childId, payments)
                        .alertMessage
                    : '-'}
              </p>
            </article>
          </div>
        </div>
      )}

      {/* Specialist Account Details & Edit Adjustment & Print */}
      {viewingSpecAccount && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingSpecAccount(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-2.5 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                تفصيل حساب الأخصائي: {viewingSpecAccount.specialist.fullName}
              </h2>
              <button
                type="button"
                onClick={() => setViewingSpecAccount(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>الشهر:</strong> {viewingSpecAccount.yearMonth} ·{' '}
              <strong>الطريقة:</strong> {viewingSpecAccount.specialist.payMethod} ·{' '}
              <strong>البيان:</strong> {viewingSpecAccount.noteText}
            </p>
            {!viewingSpecAccount.hasRealSessions ? (
              <p className="text-slate-500">لا توجد جلسات مسجلة في هذا الشهر</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {viewingSpecAccount.sessionDetails.map((sd) => (
                  <div
                    key={sd.sessionId}
                    className="border border-slate-200 rounded p-2 tabular-nums"
                  >
                    <strong>{sd.childName}</strong> ({sd.childCode}) · {sd.date} {sd.time} ·{' '}
                    سعر الجلسة: {sd.sessionPrice} {settings.currency}
                    {viewingSpecAccount.specialist.payMethod === 'نسبة من إيراد الجلسة'
                      ? ` · نسبة الأخصائي: ${sd.specialistShare} ${settings.currency}`
                      : ''}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {editingSpecAdj && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setEditingSpecAdj(null); }}
        >
          <form
            onSubmit={handleSaveSpecialistAdjustment}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900 full-name-display">
              تعديل مستحقات {editingSpecAdj.specialist.fullName} ({editingSpecAdj.yearMonth})
            </h2>
            {editingSpecAdj.specialist.payMethod === 'مكافأة' ? (
              <>
                <input
                  type="number"
                  value={adjBonusAmount}
                  onChange={(e) => setAdjBonusAmount(e.target.value)}
                  placeholder="قيمة المكافأة المضافة..."
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded"
                />
                <input
                  type="text"
                  value={adjBonusReason}
                  onChange={(e) => setAdjBonusReason(e.target.value)}
                  placeholder="سبب المكافأة..."
                  className="h-9 px-3 text-sm border border-slate-200 rounded"
                />
              </>
            ) : (
              <>
                <input
                  type="number"
                  value={adjCustomAmount}
                  onChange={(e) => setAdjCustomAmount(e.target.value)}
                  placeholder="المبلغ المتفق عليه يدوياً..."
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded"
                />
                <input
                  type="text"
                  value={adjCustomReason}
                  onChange={(e) => setAdjCustomReason(e.target.value)}
                  placeholder="سبب الاتفاق الخاص..."
                  className="h-9 px-3 text-sm border border-slate-200 rounded"
                />
              </>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSpecAdj(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {printingSpecAccount && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setPrintingSpecAccount(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة كشف الأخصائي
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingSpecAccount(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <article className="print-only-full flex flex-col gap-3 text-xs text-slate-800">
              <div className="flex justify-between border-b-2 pb-2" style={{ borderColor: settings.primaryColor }}>
                <div>
                  <h2 className="text-sm font-bold">{settings.centerName}</h2>
                  <p>كشف حساب الأخصائي الشهري ({printingSpecAccount.yearMonth})</p>
                </div>
                <div className="tabular-nums">
                  <div>{formatGregorianDate(new Date(), 'ar')}</div>
                  {settings.reportIncludeHijri && <div>{formatHijriDate(new Date(), 'ar')}</div>}
                </div>
              </div>
              <p className="full-name-display">
                <strong>الأخصائي:</strong> {printingSpecAccount.specialist.fullName} ·{' '}
                <strong>طريقة الحساب:</strong> {printingSpecAccount.specialist.payMethod}
              </p>
              <p className="tabular-nums">
                <strong>عدد الجلسات:</strong> {printingSpecAccount.sessionsCount} ·{' '}
                <strong>المستحق:</strong>{' '}
                {printingSpecAccount.dueAmount !== null
                  ? `${printingSpecAccount.dueAmount} ${settings.currency}`
                  : '-'}
              </p>
              {printingSpecAccount.sessionDetails.map((sd) => (
                <div key={sd.sessionId} className="border border-slate-200 rounded p-2 tabular-nums">
                  {sd.date} {sd.time} · {sd.childName} ({sd.childCode}) · {sd.sessionPrice}{' '}
                  {settings.currency}
                </div>
              ))}
            </article>
          </div>
        </div>
      )}

      {/* Doctor Details & Print */}
      {viewingDocAccount && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingDocAccount(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                {viewingDocAccount.doctor.fullName} ({viewingDocAccount.yearMonth})
              </h2>
              <button
                type="button"
                onClick={() => setViewingDocAccount(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>{viewingDocAccount.noteText}</p>
            <p className="tabular-nums">
              محول منه للمركز: {viewingDocAccount.incomingCount} · محول من المركز إليه:{' '}
              {viewingDocAccount.outgoingCount} · جلسات الحالات:{' '}
              {viewingDocAccount.referredSessionsCount}
            </p>
            {viewingDocAccount.casesInMonth.map((c) => (
              <div key={c.id} className="border border-slate-200 rounded p-2">
                {c.childName} ({c.childCode}) ·{' '}
                {c.direction === 'incoming' ? 'محول للمركز' : 'محول للطبيب'} · {c.referralDate}
              </div>
            ))}
          </div>
        </div>
      )}

      {printingDocAccount && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setPrintingDocAccount(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة تقرير الطبيب المحول
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingDocAccount(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <article className="print-only-full flex flex-col gap-2 text-xs text-slate-800">
              <h2 className="text-sm font-bold">{settings.centerName}</h2>
              <p className="full-name-display">
                <strong>الطبيب:</strong> {printingDocAccount.doctor.fullName} ·{' '}
                <strong>الشهر:</strong> {printingDocAccount.yearMonth}
              </p>
              <p>{printingDocAccount.noteText}</p>
              <p className="tabular-nums">
                <strong>المستحق:</strong>{' '}
                {printingDocAccount.dueAmount !== null
                  ? `${printingDocAccount.dueAmount} ${settings.currency}`
                  : '-'}
              </p>
            </article>
          </div>
        </div>
      )}

      {/* Trainee Attendance / Payment / View / Print Modals */}
      {attendanceModalTrainee && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setAttendanceModalTrainee(null); }}
        >
          <form
            onSubmit={handleSaveTraineeAttendance}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900 full-name-display">
              تسجيل حضور متدرب: {attendanceModalTrainee.fullName}
            </h2>
            <input
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
              className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded"
            />
            <input
              type="number"
              min={1}
              value={attUnits}
              onChange={(e) => setAttUnits(e.target.value)}
              placeholder="عدد الوحدات (جلسات / ورش / أيام)"
              className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded"
            />
            <input
              type="text"
              value={attNotes}
              onChange={(e) => setAttNotes(e.target.value)}
              placeholder="ملاحظات الحضور..."
              className="h-9 px-3 text-sm border border-slate-200 rounded"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAttendanceModalTrainee(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                حفظ الحضور
              </button>
            </div>
          </form>
        </div>
      )}

      {traineePayModal && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setTraineePayModal(null); }}
        >
          <form
            onSubmit={handleSaveTraineePayment}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs text-slate-700"
           onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-slate-900 full-name-display">
              تسجيل دفعة متدرب: {traineePayModal.fullName}
            </h2>
            <input
              type="number"
              min={1}
              value={tpAmount}
              onChange={(e) => setTpAmount(e.target.value)}
              placeholder={`المبلغ (${settings.currency}) *`}
              className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded"
              required
            />
            <input
              type="date"
              value={tpDate}
              onChange={(e) => setTpDate(e.target.value)}
              className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded"
            />
            <select
              value={tpMethod}
              onChange={(e) => setTpMethod(e.target.value)}
              aria-label="طريقة الدفع"
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded"
            >
              {availablePaymentMethods.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={tpNotes}
              onChange={(e) => setTpNotes(e.target.value)}
              placeholder="ملاحظات..."
              className="h-9 px-3 text-sm border border-slate-200 rounded"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTraineePayModal(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                حفظ الدفع
              </button>
            </div>
          </form>
        </div>
      )}

      {viewingTraineeAccount && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setViewingTraineeAccount(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-slate-100 pb-2">
              <h2 className="text-base font-bold text-slate-900 full-name-display">
                {viewingTraineeAccount.trainee.fullName}
              </h2>
              <button
                type="button"
                onClick={() => setViewingTraineeAccount(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p>
              <strong>تاريخ الميلاد:</strong> {viewingTraineeAccount.trainee.birthDate || '-'} ·{' '}
              <strong>السن:</strong>{' '}
              {viewingTraineeAccount.trainee.birthDate
                ? calculateChronologicalAge(viewingTraineeAccount.trainee.birthDate)
                    ?.formattedDetailed || '-'
                : 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p className="tabular-nums">
              <strong>الرقم القومي:</strong> {viewingTraineeAccount.trainee.nationalId || '-'} ·{' '}
              <strong>محول من:</strong> {formatReferralDisplay(viewingTraineeAccount.trainee) || '-'}
            </p>
            <p>
              <strong>التدريب:</strong> {viewingTraineeAccount.trainee.trainingType} ·{' '}
              <strong>الحساب:</strong> {viewingTraineeAccount.trainee.calcMethod}
            </p>
            <p className="tabular-nums">
              <strong>الإجمالي المستحق:</strong>{' '}
              {viewingTraineeAccount.totalDue !== null
                ? `${viewingTraineeAccount.totalDue} ${settings.currency}`
                : '-'}{' '}
              · <strong>المدفوع:</strong>{' '}
              {viewingTraineeAccount.totalPaid !== null
                ? `${viewingTraineeAccount.totalPaid} ${settings.currency}`
                : '-'}{' '}
              · <strong>المتبقي:</strong>{' '}
              {viewingTraineeAccount.remainingDue !== null
                ? `${viewingTraineeAccount.remainingDue} ${settings.currency}`
                : '-'}
            </p>
            <p>
              <strong>سجل الحضور ({viewingTraineeAccount.trainee.attendanceLogs.length}):</strong>
            </p>
            {viewingTraineeAccount.trainee.attendanceLogs.length === 0 ? (
              <span className="text-slate-500">لا يوجد حضور مسجل بعد</span>
            ) : (
              viewingTraineeAccount.trainee.attendanceLogs.map((a) => (
                <div key={a.id} className="border border-slate-200 rounded p-2 tabular-nums">
                  {a.date} · وحدات: {a.unitsCount} {a.notes ? `(${a.notes})` : ''}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {printingTraineeAccount && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setPrintingTraineeAccount(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة كشف المتدرب
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingTraineeAccount(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <article className="print-only-full flex flex-col gap-2 text-xs text-slate-800">
              <h2 className="text-sm font-bold">{settings.centerName}</h2>
              <p className="full-name-display">
                <strong>المتدرب:</strong> {printingTraineeAccount.trainee.fullName} ·{' '}
                {printingTraineeAccount.trainee.trainingType}
              </p>
              {(printingTraineeAccount.trainee.birthDate ||
                formatReferralDisplay(printingTraineeAccount.trainee)) && (
                <p>
                  <strong>السن:</strong>{' '}
                  {printingTraineeAccount.trainee.birthDate
                    ? calculateChronologicalAge(printingTraineeAccount.trainee.birthDate)
                        ?.formattedDetailed || '-'
                    : '-'}{' '}
                  · <strong>محول من:</strong>{' '}
                  {formatReferralDisplay(printingTraineeAccount.trainee) || '-'}
                </p>
              )}
              <p className="tabular-nums">
                <strong>المستحق:</strong>{' '}
                {printingTraineeAccount.totalDue !== null
                  ? `${printingTraineeAccount.totalDue} ${settings.currency}`
                  : '-'}{' '}
                · <strong>المدفوع:</strong>{' '}
                {printingTraineeAccount.totalPaid !== null
                  ? `${printingTraineeAccount.totalPaid} ${settings.currency}`
                  : '-'}{' '}
                · <strong>المتبقي:</strong>{' '}
                {printingTraineeAccount.remainingDue !== null
                  ? `${printingTraineeAccount.remainingDue} ${settings.currency}`
                  : '-'}
              </p>
            </article>
          </div>
        </div>
      )}

      {/* Duplicate National ID Confirmation Modal for Trainee */}
      {traineeDupNidAlert && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setTraineeDupNidAlert(null); }}
        >
          <div className="bg-white border border-amber-300 rounded-lg max-w-md w-full p-5 flex flex-col gap-3 text-xs text-slate-800" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-amber-800">تنبيه: رقم قومي مكرر</h3>
            <p>
              هذا الرقم القومي مسجل مسبقاً للمتدرب: <strong>{traineeDupNidAlert.otherName}</strong>. هل
              تريد المتابعة والحفظ أم التراجع؟
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTraineeDupNidAlert(null)}
                className="h-8 px-3 rounded border border-slate-200 bg-white text-slate-700"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = traineeDupNidAlert.onConfirm;
                  setTraineeDupNidAlert(null);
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
    </div>
  );
};
