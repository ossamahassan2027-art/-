import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  FileText,
  Link2,
  MessageCircle,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Stethoscope,
  Trash2,
  Upload,
  User,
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
  matchesSubscriptionFilter,
  normalizeArabic,
  normalizeSubscriptionLabel,
  REFERRAL_SOURCE_OPTIONS,
  smartSearch,
  SUBSCRIPTION_PLAN_OPTIONS,
  validateNationalId,
  validateTripleName,
} from '../core/arabicUtils';
import {
  archiveRecord,
  copyProgramToChild,
  copyTestToChild,
  findMatchingOrSimilarChildren,
  generateNextChildCode,
  getTableRecords,
  putTableRecord,
  removeProgramFromChildFile,
  removeTestFromChildFile,
  restoreRecord,
} from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { formatMonthsAsYearsAndMonths } from '../core/blafEngine';
import { buildWhatsAppLinks, openWhatsApp } from '../core/whatsappLauncher';
import {
  getChildFinancialSummary,
  getChildPrepaidPackageStatus,
} from '../core/financeEngine';
import { buildQrMatrix } from '../core/qrGenerator';
import { formatTimeArabic } from '../core/sessionEngine';
import { parseImportedTestFile } from '../core/testImporter';
import type {
  AssessmentRecord,
  AutofillConfirmationRequest,
  BaseEntityRecord,
  BloodTypeOption,
  ChildAttachment,
  ChildAttachmentCategory,
  ChildIndependentProgramCopy,
  ChildIndependentTestCopy,
  ChildProfileRecord,
  ChildStatus,
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValueRecord,
  PackageRecord,
  ParentRecord,
  PaymentRecord,
  PlanGoalStatus as GoalStatus,
  ProgramCustomField,
  ReferralCaseRecord,
  ReferralDoctorRecord,
  ReferralSourceType,
  RehabProgramRecord,
  RehabTestRecord,
  ScreenDefinition,
  SessionRecord,
  SmartReportRecord,
  SubscriptionPlanType,
  SystemSettings,
  TreatmentPlanRecord,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface ChildrenScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  initialChildCode?: string;
  settings?: SystemSettings;
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  onSelectTab: (tabId: string) => void;
  onAddCustomField: (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => void;
  onUpdateCustomFieldValue: (fieldId: string, entityKey: string, value: string) => void;
  onRequestAutofillConfirm: (req: AutofillConfirmationRequest) => void;
  onRefreshDatabaseSummary: () => Promise<void>;
  onOpenReportsScreen?: () => void;
  onNotify: (message: string) => void;
}

const PAGE_SIZE = 20;

const CHILD_STATUSES: ChildStatus[] = ['نشط', 'منقطع', 'انتظار', 'أنهى برامجه'];
const SUBSCRIPTION_TYPES: SubscriptionPlanType[] = SUBSCRIPTION_PLAN_OPTIONS;
const BLOOD_TYPES: BloodTypeOption[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const ATTACHMENT_CATEGORIES: ChildAttachmentCategory[] = [
  'صور',
  'تحاليل',
  'تقارير طبية',
  'ملف قبل وبعد (صور ومستندات)',
];

const CHILD_PROFILE_TABS = [
  { id: 'info', label: '1. بيانات الطفل' },
  { id: 'tests', label: '2. الاختبارات' },
  { id: 'plans', label: '3. الخطط' },
  { id: 'child_library', label: '4. مكتبة الطفل' },
  { id: 'goals_activities', label: '5. الأهداف والأنشطة' },
  { id: 'sessions', label: '6. الجلسات والمواعيد' },
  { id: 'finance', label: '7. المالية' },
  { id: 'reports', label: '8. التقارير' },
  { id: 'attachments', label: '9. المرفقات' },
] as const;

type ChildProfileTabId = (typeof CHILD_PROFILE_TABS)[number]['id'];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function daysBetweenDateKeys(fromKey: string, toKey: string): number {
  if (!fromKey || !toKey) return 0;
  const a = new Date(fromKey.slice(0, 10)).getTime();
  const b = new Date(toKey.slice(0, 10)).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86400000);
}

function getSpecialtyColor(specialty: string): string {
  if (specialty.includes('تخاطب')) return '#0d9488';
  if (specialty.includes('مهارات')) return '#0284c7';
  if (specialty.includes('حسي')) return '#7c3aed';
  if (specialty.includes('وظيفي')) return '#d97706';
  if (specialty.includes('صعوبات')) return '#dc2626';
  return '#475569';
}

function sanitizeWhatsappUrl(phone: string, text?: string): string {
  const links = buildWhatsAppLinks(phone, text || '');
  if (!links) return '#';
  return links.deepLink;
}

export const ChildrenScreen: React.FC<ChildrenScreenProps> = ({
  screen,
  activeTabId,
  initialChildCode,
  settings,
  customFields,
  customFieldValues,
  onSelectTab,
  onAddCustomField,
  onUpdateCustomFieldValue,
  onRequestAutofillConfirm,
  onRefreshDatabaseSummary,
  onOpenReportsScreen,
  onNotify,
}) => {
  const currentTab = screen.tabs.find((t) => t.id === activeTabId) ?? screen.tabs[0];
  const currencyLabel = settings?.currency || 'ج.م';

  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [parentsList, setParentsList] = useState<ParentRecord[]>([]);
  const [libraryPrograms, setLibraryPrograms] = useState<RehabProgramRecord[]>([]);
  const [libraryTests, setLibraryTests] = useState<RehabTestRecord[]>([]);

  const [childPlansRecords, setChildPlansRecords] = useState<BaseEntityRecord[]>([]);
  const [childAssessmentsRecords, setChildAssessmentsRecords] = useState<AssessmentRecord[]>([]);
  const [childSessionsRecords, setChildSessionsRecords] = useState<SessionRecord[]>([]);
  const [childPaymentsRecords, setChildPaymentsRecords] = useState<PaymentRecord[]>([]);
  const [packagesRecords, setPackagesRecords] = useState<PackageRecord[]>([]);
  const [childReportsRecords, setChildReportsRecords] = useState<BaseEntityRecord[]>([]);
  const [referringDoctors, setReferringDoctors] = useState<ReferralDoctorRecord[]>([]);
  const [referralCases, setReferralCases] = useState<ReferralCaseRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterSubscription, setFilterSubscription] = useState<string>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Selected Child File (9 tabs)
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<ChildProfileTabId>('info');
  const [isParentReadOnlyPreview, setIsParentReadOnlyPreview] = useState(false);

  // Add/Edit Child Form
  const [formOpen, setFormOpen] = useState(false);
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [fFullName, setFFullName] = useState('');
  const [fBirthDate, setFBirthDate] = useState('');
  const [fNationalId, setFNationalId] = useState('');
  const [fMotherName, setFMotherName] = useState('');
  const [fGuardianName, setFGuardianName] = useState('');
  const [fGuardianPhone, setFGuardianPhone] = useState('');
  const [fGuardianWhatsapp, setFGuardianWhatsapp] = useState('');
  const [fAddress, setFAddress] = useState('');
  const [fDiagnosis, setFDiagnosis] = useState('');
  const [fSubscription, setFSubscription] = useState<SubscriptionPlanType | ''>('');
  const [fReferralSourceType, setFReferralSourceType] = useState<ReferralSourceType | ''>('');
  const [fReferralDoctorId, setFReferralDoctorId] = useState('');
  const [fReferralEntityDetails, setFReferralEntityDetails] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fStatus, setFStatus] = useState<ChildStatus>('نشط');
  const [fPhotoDataUrl, setFPhotoDataUrl] = useState('');
  const [fBloodType, setFBloodType] = useState<BloodTypeOption | ''>('');
  const [fAllergies, setFAllergies] = useState('');
  const [fMedications, setFMedications] = useState('');
  const [fCustomFields, setFCustomFields] = useState<ProgramCustomField[]>([]);

  // Inline Custom Field inside Child Form
  const [addingFormFieldOpen, setAddingFormFieldOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [newFieldScope, setNewFieldScope] = useState<'single_child' | 'all_children'>(
    'single_child'
  );

  // Exact Name & National ID Duplicate Alerts
  const [exactMatchAlert, setExactMatchAlert] = useState<ChildProfileRecord | null>(null);
  const [duplicateNationalIdAlert, setDuplicateNationalIdAlert] =
    useState<ChildProfileRecord | null>(null);

  // Child Profile Tab helpers (select test/program from library, edit child program copy)
  const [selectedLibTestId, setSelectedLibTestId] = useState('');
  const [selectedLibProgId, setSelectedLibProgId] = useState('');
  const [editingChildProgramCopy, setEditingChildProgramCopy] =
    useState<ChildIndependentProgramCopy | null>(null);
  const childTestImportRef = useRef<HTMLInputElement | null>(null);

  // Tab 1: Printable QR Modal
  const [printingQrChild, setPrintingQrChild] = useState<ChildProfileRecord | null>(null);
  // Tab 2: Assessment Comparison
  const [compareAssessmentsOpen, setCompareAssessmentsOpen] = useState(false);
  const [compareIdA, setCompareIdA] = useState('');
  const [compareIdB, setCompareIdB] = useState('');
  // Tab 3: Copy Child Plan to Another Child
  const [copyPlanTarget, setCopyPlanTarget] = useState<TreatmentPlanRecord | null>(null);
  const [copyPlanTargetChildId, setCopyPlanTargetChildId] = useState('');
  // Tab 5: Quick Goal Review
  const [reviewGoalTarget, setReviewGoalTarget] = useState<{
    planId: string;
    goalId: string;
    title: string;
    status: GoalStatus;
    progressPercent: number;
    notes: string;
  } | null>(null);
  // Tab 6: Compact Calendar
  const [calendarMonth, setCalendarMonth] = useState(getLocalDateKey().slice(0, 7));
  const [selectedCalendarDay, setSelectedCalendarDay] = useState('');
  // Tab 7: Printable Child Financial Statement
  const [statementOpen, setStatementOpen] = useState(false);
  // Tab 9: Categorized Archive-Only Attachments (NO VIDEOS)
  const [attachmentCategory, setAttachmentCategory] =
    useState<ChildAttachmentCategory>('صور');
  const [filterAttachmentCategory, setFilterAttachmentCategory] = useState<string>('all');
  const [showArchivedAttachments, setShowArchivedAttachments] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<ChildAttachment | null>(null);

  useForceCloseModals(() => {
    setPrintingQrChild(null);
    setCopyPlanTarget(null);
    setReviewGoalTarget(null);
    setStatementOpen(false);
    setPreviewAttachment(null);
    setExactMatchAlert(null);
    setDuplicateNationalIdAlert(null);
  });

  const loadData = useCallback(async () => {
    const [
      kids,
      parents,
      progs,
      tsts,
      plans,
      assRows,
      sessions,
      payments,
      pkgs,
      reports,
      docs,
      entities,
    ] = await Promise.all([
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<ParentRecord>('parents'),
      getTableRecords<RehabProgramRecord>('program_library'),
      getTableRecords<RehabTestRecord>('test_library'),
      getTableRecords<BaseEntityRecord>('plans'),
      getTableRecords<AssessmentRecord>('assessments'),
      getTableRecords<SessionRecord>('sessions'),
      getTableRecords<PaymentRecord>('payments'),
      getTableRecords<PackageRecord>('packages'),
      getTableRecords<BaseEntityRecord>('reports'),
      getTableRecords<ReferralDoctorRecord>('referring_doctors'),
      getTableRecords<ReferralCaseRecord>('entities'),
    ]);
    setChildrenList(kids);
    setParentsList(parents);
    setLibraryPrograms(progs.filter((p) => !p.archived));
    setLibraryTests(tsts.filter((t) => !t.archived));
    setChildPlansRecords(plans);
    setChildAssessmentsRecords(assRows);
    setChildSessionsRecords(sessions);
    setChildPaymentsRecords(payments);
    setPackagesRecords(pkgs);
    setChildReportsRecords(reports);
    setReferringDoctors(docs.filter((d) => !d.archived));
    setReferralCases(entities.filter((e) => e.recordType === 'referral_case'));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Open child file automatically if navigated from Sidebar Smart Search with initialChildCode
  useEffect(() => {
    if (!initialChildCode || childrenList.length === 0) return;
    const target = childrenList.find((c) => c.code === initialChildCode);
    if (target) {
      setSelectedChildId(target.id);
      setProfileTab('info');
    }
  }, [initialChildCode, childrenList]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [currentTab.id, searchQuery, filterStatus, filterSubscription]);

  const activeChildren = useMemo(() => {
    let base = childrenList.filter((c) => !c.archived);
    if (filterStatus !== 'all') {
      base = base.filter((c) => c.status === filterStatus);
    }
    if (filterSubscription !== 'all') {
      base = base.filter((c) => matchesSubscriptionFilter(c.subscriptionType, filterSubscription));
    }
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (c) => {
      const age = calculateChronologicalAge(c.birthDate);
      return [
        c.fullName,
        c.code,
        c.motherName,
        c.guardianName,
        c.guardianPhone,
        c.guardianWhatsapp,
        c.nationalId ?? '',
        age ? `${age.formattedShort} ${age.formattedDetailed} ${age.years} سنة` : '',
        formatReferralDisplay(c),
        c.referralDoctorName ?? '',
        c.referralEntityDetails ?? '',
        normalizeSubscriptionLabel(c.subscriptionType),
      ];
    }).map((m) => m.item);
  }, [childrenList, filterStatus, filterSubscription, searchQuery]);

  const archivedChildren = useMemo(() => {
    const base = childrenList.filter((c) => c.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (c) => [
      c.fullName,
      c.code,
      c.motherName,
      c.guardianPhone,
    ]).map((m) => m.item);
  }, [childrenList, searchQuery]);

  const filteredParents = useMemo(() => {
    if (!searchQuery.trim()) return parentsList;
    return smartSearch(parentsList, searchQuery, (p) => [
      p.fullName,
      p.phone,
      p.whatsapp,
    ]).map((m) => m.item);
  }, [parentsList, searchQuery]);

  const currentCount =
    currentTab.id === 'files'
      ? activeChildren.length
      : currentTab.id === 'parents'
        ? filteredParents.length
        : archivedChildren.length;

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

  const selectedChild = useMemo(
    () => childrenList.find((c) => c.id === selectedChildId) ?? null,
    [childrenList, selectedChildId]
  );

  const computedFormAge = useMemo(
    () => calculateChronologicalAge(fBirthDate),
    [fBirthDate]
  );

  // --- Form Openers ---
  const openNewChildForm = () => {
    const sharedFieldsMap = new Map<string, ProgramCustomField>();
    for (const c of childrenList) {
      for (const cf of c.customFields ?? []) {
        if (cf.scope === 'all_programs' && !sharedFieldsMap.has(cf.label)) {
          sharedFieldsMap.set(cf.label, { ...cf, value: '' });
        }
      }
    }

    setEditingChildId(null);
    setFFullName('');
    setFBirthDate('');
    setFNationalId('');
    setFMotherName('');
    setFGuardianName('');
    setFGuardianPhone('');
    setFGuardianWhatsapp('');
    setFAddress('');
    setFDiagnosis('');
    setFSubscription('');
    setFReferralSourceType('');
    setFReferralDoctorId('');
    setFReferralEntityDetails('');
    setFNotes('');
    setFStatus('نشط');
    setFPhotoDataUrl('');
    setFBloodType('');
    setFAllergies('');
    setFMedications('');
    setFCustomFields(Array.from(sharedFieldsMap.values()));
    setAddingFormFieldOpen(false);
    setFormOpen(true);
  };

  const openEditChildForm = (child: ChildProfileRecord) => {
    setEditingChildId(child.id);
    setFFullName(child.fullName);
    setFBirthDate(child.birthDate);
    setFNationalId(child.nationalId ?? '');
    setFMotherName(child.motherName);
    setFGuardianName(child.guardianName ?? '');
    setFGuardianPhone(child.guardianPhone ?? '');
    setFGuardianWhatsapp(child.guardianWhatsapp ?? '');
    setFAddress(child.address ?? '');
    setFDiagnosis(child.diagnosis ?? '');
    setFSubscription(
      (normalizeSubscriptionLabel(child.subscriptionType) as SubscriptionPlanType | '') ?? ''
    );
    setFReferralSourceType(child.referralSourceType ?? '');
    setFReferralDoctorId(child.referralDoctorId ?? '');
    setFReferralEntityDetails(child.referralEntityDetails ?? '');
    setFNotes(child.notes ?? '');
    setFStatus(child.status ?? 'نشط');
    setFPhotoDataUrl(child.photoDataUrl ?? '');
    setFBloodType(child.bloodType ?? '');
    setFAllergies(child.allergies ?? '');
    setFMedications(child.medications ?? '');
    setFCustomFields(JSON.parse(JSON.stringify(child.customFields ?? [])));
    setAddingFormFieldOpen(false);
    setFormOpen(true);
  };

  // Guardian Smart Autofill: typing guardian name looks up existing parent record
  const handleGuardianNameBlur = () => {
    const norm = normalizeArabic(fGuardianName);
    if (!norm) return;
    const match = parentsList.find((p) => normalizeArabic(p.fullName) === norm);
    if (!match) return;

    const applyParentData = () => {
      if (match.phone) setFGuardianPhone(match.phone);
      if (match.whatsapp) setFGuardianWhatsapp(match.whatsapp);
      if (match.address) setFAddress(match.address);
      onNotify('تم جلب بيانات ولي الأمر المسجلة مسبقاً تلقائياً.');
    };

    const hasManualContact =
      fGuardianPhone.trim() !== '' || fGuardianWhatsapp.trim() !== '';
    if (!hasManualContact) {
      applyParentData();
      return;
    }

    if (
      fGuardianPhone.trim() === match.phone &&
      fGuardianWhatsapp.trim() === match.whatsapp
    ) {
      return;
    }

    onRequestAutofillConfirm({
      fieldKey: 'guardian_autofill',
      fieldLabel: 'بيانات التواصل لولي الأمر',
      currentValue: `${fGuardianPhone} / ${fGuardianWhatsapp}`,
      suggestedValue: `${match.phone} / ${match.whatsapp}`,
      onConfirm: () => applyParentData(),
    });
  };

  const handleAddInlineCustomField = () => {
    const trimmed = newFieldLabel.trim();
    if (!trimmed) {
      onNotify('يرجى إدخال اسم الحقل الجديد.');
      return;
    }
    const parsedOptions =
      newFieldType === 'select'
        ? newFieldOptions
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    if (newFieldType === 'select' && (!parsedOptions || parsedOptions.length === 0)) {
      onNotify('يرجى إدخال خيارات القائمة المنسدلة.');
      return;
    }

    const field: ProgramCustomField = {
      id: uid('ccf'),
      label: trimmed,
      type: newFieldType,
      options: parsedOptions,
      value: '',
      scope: newFieldScope === 'all_children' ? 'all_programs' : 'single_program',
    };

    setFCustomFields((prev) => [...prev, field]);
    setNewFieldLabel('');
    setNewFieldOptions('');
    setAddingFormFieldOpen(false);
    onNotify('تمت إضافة الحقل الجديد بدون حذف أي حقول سابقة.');
  };

  const executePersistChild = async (
    forceAllowExactName = false,
    forceAllowDuplicateNationalId = false
  ) => {
    const nameCheck = validateTripleName(fFullName);
    if (!nameCheck.valid) {
      onNotify('اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار');
      return;
    }

    if (
      !fBirthDate ||
      !fMotherName.trim() ||
      !fGuardianName.trim() ||
      !fGuardianPhone.trim() ||
      !fGuardianWhatsapp.trim()
    ) {
      onNotify('يرجى استكمال جميع الحقول الإجبارية للطفل وولي الأمر.');
      return;
    }

    if (isFutureDate(fBirthDate)) {
      onNotify('تاريخ الميلاد لا يمكن أن يكون في المستقبل');
      return;
    }

    const nidCheck = validateNationalId(fNationalId);
    if (!nidCheck.valid) {
      onNotify(nidCheck.reason ?? 'الرقم القومي يجب أن يكون 14 رقم');
      return;
    }

    if (nidCheck.cleaned && !forceAllowDuplicateNationalId) {
      const nidHit = childrenList.find(
        (c) => c.id !== editingChildId && (c.nationalId ?? '').trim() === nidCheck.cleaned
      );
      if (nidHit) {
        setDuplicateNationalIdAlert(nidHit);
        return;
      }
    }

    if (fReferralSourceType === 'طبيب' && !fReferralDoctorId) {
      onNotify('يرجى اختيار الطبيب المحول من القائمة.');
      return;
    }

    if (
      (fReferralSourceType === 'جهة خارجية' || fReferralSourceType === 'أخرى') &&
      !fReferralEntityDetails.trim()
    ) {
      onNotify('يرجى كتابة اسم الجهة / التفاصيل لحقل محول من.');
      return;
    }

    const { exactMatches, similarMatches } = findMatchingOrSimilarChildren(
      fFullName,
      childrenList,
      editingChildId ?? undefined
    );

    const normMotherInput = normalizeArabic(fMotherName);
    const sameChildDuplicate = exactMatches.find(
      (c) =>
        c.birthDate === fBirthDate &&
        normalizeArabic(c.motherName) === normMotherInput
    );

    if (sameChildDuplicate) {
      setExactMatchAlert(sameChildDuplicate);
      onNotify(
        `تنبيه: نفس الطفل مسجل مسبقاً بالكود (${sameChildDuplicate.code}) — لا يمكن تكرار نفس الطفل بالاسم وتاريخ الميلاد واسم الأم.`
      );
      return;
    }

    if (!forceAllowExactName && exactMatches.length > 0) {
      setExactMatchAlert(exactMatches[0]);
      return;
    }

    const now = new Date().toISOString();
    const existing = editingChildId
      ? childrenList.find((c) => c.id === editingChildId)
      : undefined;

    const code = existing?.code ?? generateNextChildCode(childrenList);
    const parentAccessCode =
      existing?.parentAccessCode ??
      `PV-${code}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const selectedDoc =
      fReferralSourceType === 'طبيب'
        ? referringDoctors.find((d) => d.id === fReferralDoctorId)
        : undefined;

    const record: ChildProfileRecord = {
      ...(existing ?? {}),
      id: existing?.id ?? uid('child'),
      code,
      fullName: fFullName.trim().replace(/\s+/g, ' '),
      birthDate: fBirthDate,
      nationalId: nidCheck.cleaned,
      motherName: fMotherName.trim().replace(/\s+/g, ' '),
      guardianName: fGuardianName.trim().replace(/\s+/g, ' '),
      guardianPhone: fGuardianPhone.trim(),
      guardianWhatsapp: fGuardianWhatsapp.trim(),
      address: fAddress.trim(),
      diagnosis: fDiagnosis.trim(),
      subscriptionType: fSubscription,
      referralSourceType: fReferralSourceType,
      referralDoctorId: selectedDoc ? selectedDoc.id : '',
      referralDoctorName: selectedDoc ? selectedDoc.fullName : '',
      referralEntityDetails: fReferralSourceType === 'طبيب' ? '' : fReferralEntityDetails.trim(),
      notes: fNotes.trim(),
      photoDataUrl: fPhotoDataUrl || undefined,
      bloodType: fBloodType || undefined,
      allergies: fAllergies.trim() || undefined,
      medications: fMedications.trim() || undefined,
      status: existing ? fStatus : 'نشط',
      archived: existing?.archived ?? false,
      parentAccessCode,
      independentPrograms: existing?.independentPrograms ?? [],
      independentTests: existing?.independentTests ?? [],
      attachments: existing?.attachments ?? [],
      customFields: fCustomFields,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('children', record);

    // Auto-sync child referral -> Referring Doctor record & incoming ReferralCaseRecord
    const linkedCaseId = `rcase_child_${record.id}`;
    const existingLinkedCase = referralCases.find((rc) => rc.id === linkedCaseId);
    const touchedDoctorIds = new Set<string>();
    if (existingLinkedCase?.doctorId) touchedDoctorIds.add(existingLinkedCase.doctorId);
    if (selectedDoc?.id) touchedDoctorIds.add(selectedDoc.id);

    let nextReferralCases = [...referralCases];
    if (selectedDoc) {
      const caseRec: ReferralCaseRecord = {
        id: linkedCaseId,
        recordType: 'referral_case',
        doctorId: selectedDoc.id,
        doctorName: selectedDoc.fullName,
        childId: record.id,
        childCode: record.code,
        childName: record.fullName,
        direction: 'incoming',
        referralDate: existingLinkedCase?.referralDate ?? getLocalDateKey(),
        notes: 'تحويل تلقائي من ملف الطفل',
        archived: false,
        createdAt: existingLinkedCase?.createdAt ?? now,
        updatedAt: now,
      };
      await putTableRecord('entities', caseRec);
      nextReferralCases = [
        ...nextReferralCases.filter((rc) => rc.id !== linkedCaseId),
        caseRec,
      ];
    } else if (existingLinkedCase && !existingLinkedCase.archived) {
      const archivedCase: ReferralCaseRecord = {
        ...existingLinkedCase,
        archived: true,
        updatedAt: now,
      };
      await putTableRecord('entities', archivedCase);
      nextReferralCases = nextReferralCases.map((rc) =>
        rc.id === linkedCaseId ? archivedCase : rc
      );
    }

    for (const docId of touchedDoctorIds) {
      const doc = referringDoctors.find((d) => d.id === docId);
      if (!doc) continue;
      const inCount = nextReferralCases.filter(
        (rc) => !rc.archived && rc.doctorId === doc.id && rc.direction === 'incoming'
      ).length;
      const outCount = nextReferralCases.filter(
        (rc) => !rc.archived && rc.doctorId === doc.id && rc.direction === 'outgoing'
      ).length;
      await putTableRecord('referring_doctors', {
        ...doc,
        incomingCasesCount: inCount > 0 ? inCount : null,
        outgoingCasesCount: outCount > 0 ? outCount : null,
        updatedAt: now,
      });
    }

    // Propagate 'all_children' custom fields to other children without deleting old fields
    const sharedFields = fCustomFields.filter((f) => f.scope === 'all_programs');
    if (sharedFields.length > 0) {
      for (const other of childrenList) {
        if (other.id === record.id) continue;
        const existingLabels = new Set((other.customFields ?? []).map((f) => f.label));
        const missing = sharedFields
          .filter((f) => !existingLabels.has(f.label))
          .map((f) => ({ ...f, id: uid('ccf'), value: '' }));
        if (missing.length > 0) {
          await putTableRecord('children', {
            ...other,
            customFields: [...(other.customFields ?? []), ...missing],
            updatedAt: now,
          });
        }
      }
    }

    // Save/Update guardian in `parents` table for future autofill
    const normGuardian = normalizeArabic(record.guardianName);
    const existingParent = parentsList.find(
      (p) => normalizeArabic(p.fullName) === normGuardian
    );
    await putTableRecord<ParentRecord>('parents', {
      id: existingParent?.id ?? uid('par'),
      fullName: record.guardianName,
      phone: record.guardianPhone,
      whatsapp: record.guardianWhatsapp,
      address: record.address,
      createdAt: existingParent?.createdAt ?? now,
      updatedAt: now,
    });

    setFormOpen(false);
    setExactMatchAlert(null);
    setDuplicateNationalIdAlert(null);
    await loadData();
    await onRefreshDatabaseSummary();

    if (similarMatches.length > 0 || (forceAllowExactName && exactMatches.length > 0)) {
      onNotify(`يوجد اسم مشابه - تم التمييز بالكود (${code}) + تاريخ الميلاد.`);
    } else {
      onNotify(
        editingChildId
          ? `تم تحديث ملف الطفل (${code}).`
          : `تمت إضافة الطفل بالكود (${code}) بحالة نشط.`
      );
    }
  };

  // --- Child 9-Tab Operations ---
  const handleAddLibraryTestToChild = async () => {
    if (!selectedChild || !selectedLibTestId) return;
    const res = await copyTestToChild(selectedLibTestId, selectedChild.id);
    onNotify(res.message);
    if (res.success) {
      await loadData();
      await onRefreshDatabaseSummary();
    }
  };

  const handleImportTestIntoChild = async (file: File | null) => {
    if (!file || !selectedChild) return;
    try {
      const draft = await parseImportedTestFile(file);
      const now = new Date().toISOString();
      const copy: ChildIndependentTestCopy = {
        copyId: `ctest_${selectedChild.code}_${Date.now()}`,
        sourceTestId: 'imported_to_child',
        childId: selectedChild.id,
        childCode: selectedChild.code,
        name: draft.name,
        description: draft.description,
        category: draft.category,
        questionCount: draft.questions.length,
        scoringMethod: draft.scoringMethod,
        questions: draft.questions,
        copiedAt: now,
        isIndependentCopy: true,
      };
      const existingTests = Array.isArray(selectedChild.independentTests)
        ? selectedChild.independentTests
        : [];
      await putTableRecord('children', {
        ...selectedChild,
        independentTests: [...existingTests, copy],
        updatedAt: now,
      });
      await putTableRecord('assessments', {
        id: copy.copyId,
        childId: selectedChild.id,
        childCode: selectedChild.code,
        childName: selectedChild.fullName,
        sourceTestId: 'imported_to_child',
        name: copy.name,
        description: copy.description,
        category: copy.category,
        questionCount: copy.questionCount,
        scoringMethod: copy.scoringMethod,
        questions: copy.questions,
        isIndependentCopy: true,
        createdAt: now,
        updatedAt: now,
      });
      await loadData();
      await onRefreshDatabaseSummary();
      onNotify(`تم استيراد الاختبار "${draft.name}" إلى ملف الطفل فقط.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر استيراد الاختبار.');
    }
  };

  const handleRemoveTestFromChild = async (copyId: string) => {
    if (!selectedChild) return;
    await removeTestFromChildFile(selectedChild.id, copyId);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حذف الاختبار من ملف الطفل فقط (المكتبة العامة لم تتأثر).');
  };

  const handleAddLibraryProgramToChild = async () => {
    if (!selectedChild || !selectedLibProgId) return;
    const res = await copyProgramToChild(selectedLibProgId, selectedChild.id);
    onNotify(res.message);
    if (res.success) {
      await loadData();
      await onRefreshDatabaseSummary();
    }
  };

  const handleRemoveProgramFromChild = async (copyId: string) => {
    if (!selectedChild) return;
    await removeProgramFromChildFile(selectedChild.id, copyId);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify('تم حذف البرنامج من ملف الطفل فقط (المكتبة العامة لم تتأثر).');
  };

  const handleSaveEditedChildProgramCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChild || !editingChildProgramCopy) return;
    const now = new Date().toISOString();
    const updatedProgs = (selectedChild.independentPrograms ?? []).map((p) =>
      p.copyId === editingChildProgramCopy.copyId ? editingChildProgramCopy : p
    );
    await putTableRecord('children', {
      ...selectedChild,
      independentPrograms: updatedProgs,
      updatedAt: now,
    });
    await putTableRecord('plans', {
      id: editingChildProgramCopy.copyId,
      childId: selectedChild.id,
      childCode: selectedChild.code,
      childName: selectedChild.fullName,
      sourceProgramId: editingChildProgramCopy.sourceProgramId,
      title: editingChildProgramCopy.name,
      description: editingChildProgramCopy.description,
      category: editingChildProgramCopy.category,
      stages: editingChildProgramCopy.stages,
      isIndependentCopy: true,
      createdAt: editingChildProgramCopy.copiedAt,
      updatedAt: now,
    });
    setEditingChildProgramCopy(null);
    await loadData();
    onNotify('تم حفظ التعديلات على نسخة الطفل المستقلة دون تغيير المكتبة الأصلية.');
  };

  const handleUploadAttachment = (file: File | null) => {
    if (!file || !selectedChild) return;
    if (file.type.startsWith('video/')) {
      onNotify('غير مسموح برفع ملفات فيديو — يسمح بالصور والمستندات والتحاليل والتقارير فقط.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      const newAtt: ChildAttachment = {
        id: uid('att'),
        name: file.name,
        fileType: file.type || 'application/octet-stream',
        category: attachmentCategory,
        dataUrl: reader.result,
        uploadedAt: new Date().toISOString(),
        archived: false,
      };
      const existingAtts = Array.isArray(selectedChild.attachments)
        ? selectedChild.attachments
        : [];
      await putTableRecord('children', {
        ...selectedChild,
        attachments: [...existingAtts, newAtt],
        updatedAt: new Date().toISOString(),
      });
      await loadData();
      onNotify(`تم رفع المرفق "${file.name}" (${attachmentCategory}) إلى ملف الطفل.`);
    };
    reader.readAsDataURL(file);
  };

  const handleArchiveAttachment = async (attId: string, archived: boolean) => {
    if (!selectedChild) return;
    const nextAtts = (selectedChild.attachments ?? []).map((a) =>
      a.id === attId ? { ...a, archived } : a
    );
    await putTableRecord('children', {
      ...selectedChild,
      attachments: nextAtts,
      updatedAt: new Date().toISOString(),
    });
    await loadData();
    onNotify(
      archived
        ? 'تم نقل المرفق إلى الأرشيف (بدون حذف نهائي).'
        : 'تمت استعادة المرفق إلى الملف النشط.'
    );
  };

  const handleConfirmCopyPlanToChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copyPlanTarget || !copyPlanTargetChildId) return;
    const targetChild = childrenList.find((c) => c.id === copyPlanTargetChildId);
    if (!targetChild) return;
    const now = new Date().toISOString();
    const clonedGoals = (copyPlanTarget.goals ?? []).map((g) => ({
      ...g,
      id: uid('goal'),
      status: 'لم يبدأ' as GoalStatus,
      progressPercent: 0,
      lastProgressDate: getLocalDateKey(),
      activities: (g.activities ?? []).map((a) => ({ ...a, id: uid('act') })),
    }));
    const newPlan: TreatmentPlanRecord = {
      ...copyPlanTarget,
      id: uid('plan'),
      childId: targetChild.id,
      childCode: targetChild.code,
      childName: targetChild.fullName,
      name: `${copyPlanTarget.name} — ${targetChild.fullName}`,
      startDate: getLocalDateKey(),
      status: 'نشطة',
      progressPercent: 0,
      goals: clonedGoals,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await putTableRecord('plans', newPlan);
    setCopyPlanTarget(null);
    setCopyPlanTargetChildId('');
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(`تم نسخ الخطة بنجاح إلى ملف الطفل ${targetChild.fullName} (${targetChild.code}).`);
  };

  const handleSaveGoalReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewGoalTarget) return;
    const planRec = childPlansRecords.find(
      (p) => p.id === reviewGoalTarget.planId
    ) as unknown as TreatmentPlanRecord | undefined;
    if (!planRec) return;

    const now = new Date().toISOString();
    const updatedGoals = (planRec.goals ?? []).map((g) =>
      g.id === reviewGoalTarget.goalId
        ? {
            ...g,
            status: reviewGoalTarget.status,
            progressPercent:
              reviewGoalTarget.status === 'تحقق'
                ? 100
                : Math.min(100, Math.max(0, reviewGoalTarget.progressPercent)),
            notes: reviewGoalTarget.notes.trim(),
            lastProgressDate: getLocalDateKey(),
          }
        : g
    );
    const totalPct =
      updatedGoals.length > 0
        ? Math.round(
            updatedGoals.reduce((acc, item) => acc + (item.progressPercent || 0), 0) /
              updatedGoals.length
          )
        : 0;
    const updatedPlan: TreatmentPlanRecord = {
      ...planRec,
      goals: updatedGoals,
      progressPercent: totalPct,
      updatedAt: now,
    };
    await putTableRecord('plans', updatedPlan);
    setReviewGoalTarget(null);
    await loadData();
    onNotify('تم تحديث تقييم الهدف ونسبة الإنجاز.');
  };

  const getParentFollowupUrl = (child: ChildProfileRecord): string => {
    const base =
      typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
    return `${base}?parentView=${encodeURIComponent(child.code)}&token=${encodeURIComponent(
      child.parentAccessCode
    )}`;
  };

  const handleCopyParentLink = async (child: ChildProfileRecord) => {
    let targetChild = child;
    if (!child.parentAccessCode || child.parentLinkRevoked) {
      const freshCode = `${child.code}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      targetChild = {
        ...child,
        parentAccessCode: freshCode,
        parentLinkRevoked: false,
        updatedAt: new Date().toISOString(),
      };
      await putTableRecord('children', targetChild);
      await loadData();
    }
    const link = getParentFollowupUrl(targetChild);
    try {
      await navigator.clipboard.writeText(
        `${link}\nكود الدخول: ${targetChild.parentAccessCode}`
      );
      onNotify(
        `تم تجهيز ونسخ لينك متابعة ولي الأمر (${targetChild.code}) — كود الدخول: ${targetChild.parentAccessCode}`
      );
    } catch {
      onNotify(`لينك المتابعة: ${link} | الكود: ${targetChild.parentAccessCode}`);
    }
  };

  const handleRevokeParentLink = async (child: ChildProfileRecord) => {
    const updated: ChildProfileRecord = {
      ...child,
      parentAccessCode: '',
      parentLinkRevoked: true,
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('children', updated);
    await loadData();
    onNotify(
      `تم إلغاء لينك متابعة ولي الأمر للطفل (${child.code}). اللينك القديم لم يعد يعمل.`
    );
  };

  // --- If Viewing a Specific Child's 9-Tab File ---
  if (selectedChild) {
    const age = calculateChronologicalAge(selectedChild.birthDate);
    const childTests = selectedChild.independentTests ?? [];
    const childAssessments = childAssessmentsRecords.filter(
      (a) => a.childId === selectedChild.id
    );
    const childPrograms = selectedChild.independentPrograms ?? [];
    const childAttachments = selectedChild.attachments ?? [];
    const childPlans = childPlansRecords.filter(
      (p) => p.childId === selectedChild.id && !p.archived
    );
    const childSessions = childSessionsRecords.filter((s) => s.childId === selectedChild.id);
    const childPayments = [...childPaymentsRecords]
      .filter((p) => p.childId === selectedChild.id)
      .sort((a, b) => (b.paymentDate || b.createdAt).localeCompare(a.paymentDate || a.createdAt));
    const childPrepaidStatus = getChildPrepaidPackageStatus(
      selectedChild.id,
      childPaymentsRecords
    );
    const childFinanceSummary = getChildFinancialSummary(
      selectedChild.id,
      childPaymentsRecords,
      packagesRecords
    );
    const childReports = childReportsRecords.filter((r) => r.childId === selectedChild.id);

    const seenGoalIds = new Set<string>();
    const childGoalsList: {
      id: string;
      planId?: string;
      planStartDate?: string;
      lastProgressDate?: string;
      notes?: string;
      title: string;
      sourceName: string;
      status?: GoalStatus;
      progressPercent?: number;
      expectedSessionsToAchieve?: string;
      activities: { id: string; name: string }[];
    }[] = [];

    for (const planRec of childPlans) {
      const typedPlan = planRec as unknown as TreatmentPlanRecord;
      for (const g of typedPlan.goals ?? []) {
        if (seenGoalIds.has(g.id)) continue;
        seenGoalIds.add(g.id);
        childGoalsList.push({
          id: g.id,
          planId: typedPlan.id,
          planStartDate: typedPlan.startDate,
          lastProgressDate: g.lastProgressDate,
          notes: g.notes,
          title: g.title,
          sourceName: `خطة: ${typedPlan.name || String(planRec.title ?? '')}`,
          status: g.status,
          progressPercent: g.progressPercent,
          expectedSessionsToAchieve: g.expectedSessionsToAchieve,
          activities: (g.activities ?? []).map((a) => ({ id: a.id, name: a.name })),
        });
      }
    }

    for (const prog of childPrograms) {
      for (const stg of prog.stages ?? []) {
        for (const g of stg.goals ?? []) {
          if (seenGoalIds.has(g.id)) continue;
          seenGoalIds.add(g.id);
          childGoalsList.push({
            id: g.id,
            title: g.title,
            sourceName: `برنامج: ${prog.name}`,
            activities: (g.activities ?? []).map((a) => ({ id: a.id, name: a.name })),
          });
        }
      }
    }

    const linkedDoctor =
      selectedChild.referralSourceType === 'طبيب' && selectedChild.referralDoctorId
        ? referringDoctors.find((d) => d.id === selectedChild.referralDoctorId)
        : undefined;
    const qrPayload =
      selectedChild.parentAccessCode && !selectedChild.parentLinkRevoked
        ? getParentFollowupUrl(selectedChild)
        : `${selectedChild.code} | ${selectedChild.fullName}`;
    const qrMatrix = buildQrMatrix(qrPayload);

    if (isParentReadOnlyPreview) {
      return (
        <div className="flex flex-col gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-semibold text-slate-500">
                معاينة شاشة متابعة ولي الأمر (للقراءة فقط - بدون صلاحية تعديل)
              </span>
              <h1 className="text-base font-bold text-slate-900 full-name-display">
                {selectedChild.fullName} ({selectedChild.code})
              </h1>
            </div>
            <button
              type="button"
              onClick={() => setIsParentReadOnlyPreview(false)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة لملف الطفل الإداري</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs text-slate-700">
            <p>
              <strong>الحالة:</strong> {selectedChild.status}
            </p>
            <p>
              <strong>العمر الزمني:</strong> {age ? age.formattedDetailed : '-'}
            </p>
            <p>
              <strong>نظام الاشتراك:</strong>{' '}
              {normalizeSubscriptionLabel(selectedChild.subscriptionType) || 'غير محدد'}
            </p>
            <p>
              <strong>البرامج المفعلة:</strong>{' '}
              {childPrograms.length > 0
                ? childPrograms.map((p) => p.name).join(' · ')
                : 'لا توجد بيانات مسجلة بعد'}
            </p>
            <p>
              <strong>الاختبارات المطبقة:</strong>{' '}
              {childTests.length > 0
                ? childTests.map((t) => t.name).join(' · ')
                : 'لا توجد بيانات مسجلة بعد'}
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-4">
        {/* Top Child File Bar */}
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedChildId(null);
                  setIsParentReadOnlyPreview(false);
                }}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 shrink-0"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>قائمة الأطفال</span>
              </button>
              <span className="text-xs font-mono-tabular font-semibold text-slate-600 shrink-0">
                {selectedChild.code}
              </span>
              <h1 className="text-base font-bold text-slate-900 full-name-display">
                {selectedChild.fullName}
              </h1>
            </div>
            <span className="text-xs font-medium text-slate-600">
              الحالة: {selectedChild.status}
              {age ? ` · ${age.formattedShort}` : ''}
            </span>
          </div>

          {/* 9 Profile Tabs */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto pt-1"
            role="tablist"
            aria-label="تبويبات ملف الطفل"
          >
            {CHILD_PROFILE_TABS.map((t) => {
              const active = profileTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setProfileTab(t.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                  style={active ? { backgroundColor: 'var(--color-primary)' } : undefined}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab 1: بيانات الطفل */}
        {profileTab === 'info' && (
          <div className="flex flex-col gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2.5 text-xs text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  {selectedChild.photoDataUrl ? (
                    <img
                      src={selectedChild.photoDataUrl}
                      alt={selectedChild.fullName}
                      className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : null}
                  <h2 className="text-sm font-bold text-slate-900">البيانات الشخصية وولي الأمر</h2>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditChildForm(selectedChild)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyParentLink(selectedChild)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>إرسال لينك متابعة لولي الأمر</span>
                  </button>
                  {!selectedChild.parentLinkRevoked && selectedChild.parentAccessCode && (
                    <button
                      type="button"
                      onClick={() => handleRevokeParentLink(selectedChild)}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-medium text-rose-700"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>إلغاء لينك المتابعة</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsParentReadOnlyPreview(true)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>معاينة شاشة ولي الأمر</span>
                  </button>
                </div>
              </div>

              <p className="full-name-display">
                <strong>الاسم الكامل:</strong> {selectedChild.fullName}
              </p>
              <p className="font-mono-tabular">
                <strong>الكود الخاص:</strong> {selectedChild.code}
                {selectedChild.bloodType ? ` · فصيلة الدم: ${selectedChild.bloodType}` : ''}
              </p>
              <p>
                <strong>تاريخ الميلاد:</strong> {selectedChild.birthDate || '-'} ·{' '}
                <strong>السن:</strong>{' '}
                {age ? age.formattedDetailed : 'لا توجد بيانات مسجلة بعد'}
              </p>
              <p className="font-mono-tabular">
                <strong>الرقم القومي:</strong> {selectedChild.nationalId || '-'}
              </p>
              <p className="full-name-display">
                <strong>اسم الأم:</strong> {selectedChild.motherName}
              </p>
              <p className="full-name-display">
                <strong>ولي الأمر:</strong> {selectedChild.guardianName} ·{' '}
                <strong>تليفون:</strong> {selectedChild.guardianPhone} ·{' '}
                <strong>واتساب:</strong> {selectedChild.guardianWhatsapp}
              </p>
              {selectedChild.address && (
                <p>
                  <strong>العنوان:</strong> {selectedChild.address}
                </p>
              )}
              {selectedChild.diagnosis && (
                <p>
                  <strong>التشخيص:</strong> {selectedChild.diagnosis}
                </p>
              )}
              {(selectedChild.allergies || selectedChild.medications) && (
                <p className="bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
                  {selectedChild.allergies ? (
                    <span>
                      <strong>الحساسية:</strong> {selectedChild.allergies}{' '}
                    </span>
                  ) : null}
                  {selectedChild.medications ? (
                    <span>
                      {selectedChild.allergies ? '· ' : ''}
                      <strong>الأدوية الحالية:</strong> {selectedChild.medications}
                    </span>
                  ) : null}
                </p>
              )}
              <p>
                <strong>نوع الاشتراك:</strong>{' '}
                {normalizeSubscriptionLabel(selectedChild.subscriptionType) || 'غير محدد'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="full-name-display">
                  <strong>محول من:</strong>{' '}
                  {formatReferralDisplay(selectedChild) || 'لا توجد بيانات مسجلة بعد'}
                </p>
                {linkedDoctor &&
                  (linkedDoctor.whatsapp || linkedDoctor.phone).replace(/[^\d]/g, '').length >=
                    8 && (
                    <a
                      href={sanitizeWhatsappUrl(
                        linkedDoctor.whatsapp || linkedDoctor.phone,
                        `تحية طيبة د/ ${linkedDoctor.fullName}\nتقرير متابعة الحالة المحولة:\nالطفل: ${selectedChild.fullName} (${selectedChild.code})\nالحالة: ${selectedChild.status}\nالخطط النشطة: ${childPlans.length} · الجلسات المسجلة: ${childSessions.length}\n${settings?.centerName || ''}`
                      )}
                      onClick={(e) => {
                        e.preventDefault();
                        openWhatsApp(
                          linkedDoctor.whatsapp || linkedDoctor.phone,
                          `تحية طيبة د/ ${linkedDoctor.fullName}\nتقرير متابعة الحالة المحولة:\nالطفل: ${selectedChild.fullName} (${selectedChild.code})\nالحالة: ${selectedChild.status}\nالخطط النشطة: ${childPlans.length} · الجلسات المسجلة: ${childSessions.length}\n${settings?.centerName || ''}`,
                          { onNotify }
                        );
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Stethoscope className="w-3.5 h-3.5" />
                      <span>إرسال تقرير للطبيب</span>
                    </a>
                  )}
              </div>
              {selectedChild.notes && (
                <p>
                  <strong>ملاحظات:</strong> {selectedChild.notes}
                </p>
              )}

              {/* Offline QR Card for Child File / Attendance / Parent Follow-up */}
              <div className="border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <svg
                    width={84}
                    height={84}
                    viewBox={`0 0 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                    className="bg-white border border-slate-200 rounded p-1 shrink-0"
                    aria-label={`QR Code ${selectedChild.code}`}
                  >
                    <rect
                      width={qrMatrix.length + 4}
                      height={qrMatrix.length + 4}
                      fill="#ffffff"
                    />
                    {qrMatrix.map((row, r) =>
                      row.map((cell, c) =>
                        cell ? (
                          <rect key={`${r}-${c}`} x={c + 2} y={r + 2} width={1} height={1} fill="#0f172a" />
                        ) : null
                      )
                    )}
                  </svg>
                  <div className="flex flex-col gap-0.5 text-xs">
                    <span className="font-bold text-slate-900 inline-flex items-center gap-1">
                      <QrCode className="w-3.5 h-3.5" />
                      كود QR الخاص بالطفل ({selectedChild.code})
                    </span>
                    <span className="text-slate-600">
                      يمسح لفتح ملف المتابعة والتحقق السريع من بيانات الطفل
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPrintingQrChild(selectedChild)}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة كارت QR</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 font-mono-tabular break-all">
                  {selectedChild.parentLinkRevoked || !selectedChild.parentAccessCode
                    ? 'لينك متابعة ولي الأمر ملغي حالياً — اضغط "إرسال لينك متابعة لولي الأمر" لإنشاء رابط وكود جديد.'
                    : `كود متابعة ولي الأمر (للقراءة فقط): ${selectedChild.parentAccessCode}`}
                </span>
                {selectedChild.guardianWhatsapp.replace(/[^\d]/g, '').length >= 8 &&
                  !selectedChild.parentLinkRevoked &&
                  selectedChild.parentAccessCode && (
                    <a
                      href={sanitizeWhatsappUrl(
                        selectedChild.guardianWhatsapp,
                        `رابط متابعة ملف الطفل ${selectedChild.fullName} (${selectedChild.code}): ${getParentFollowupUrl(
                          selectedChild
                        )}\nكود الدخول: ${selectedChild.parentAccessCode}`
                      )}
                      onClick={(e) => {
                        e.preventDefault();
                        openWhatsApp(
                          selectedChild.guardianWhatsapp,
                          `رابط متابعة ملف الطفل ${selectedChild.fullName} (${selectedChild.code}): ${getParentFollowupUrl(
                            selectedChild
                          )}\nكود الدخول: ${selectedChild.parentAccessCode}`,
                          { onNotify }
                        );
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>إرسال عبر واتساب</span>
                    </a>
                  )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: الاختبارات */}
        {profileTab === 'tests' && (
          <div className="flex flex-col gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-2">
              <select
                value={selectedLibTestId}
                onChange={(e) => setSelectedLibTestId(e.target.value)}
                className="flex-1 min-w-[200px] h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="">-- اختر اختباراً من المكتبة العامة --</option>
                {libraryTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddLibraryTestToChild}
                disabled={!selectedLibTestId}
                className="h-9 px-3 rounded text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                إضافة اختبار من المكتبة
              </button>
              <button
                type="button"
                onClick={() => childTestImportRef.current?.click()}
                className="inline-flex items-center gap-1 h-9 px-3 rounded border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد اختبار جديد</span>
              </button>
              {childAssessments.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setCompareIdA(childAssessments[0]?.id ?? '');
                    setCompareIdB(childAssessments[1]?.id ?? '');
                    setCompareAssessmentsOpen((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  <span>مقارنة بين تقييمين</span>
                </button>
              )}
              <input
                ref={childTestImportRef}
                type="file"
                accept=".doc,.docx,.xls,.xlsx,.csv,.tsv,.pdf,.json,.txt,image/*"
                onChange={(e) => {
                  handleImportTestIntoChild(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            {compareAssessmentsOpen && childAssessments.length >= 2 && (() => {
              const assA = childAssessments.find((a) => a.id === compareIdA) ?? childAssessments[0];
              const assB = childAssessments.find((a) => a.id === compareIdB) ?? childAssessments[1];
              return (
                <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h3 className="text-sm font-bold text-slate-900">مقارنة بين تقييمين</h3>
                    <button
                      type="button"
                      onClick={() => setCompareAssessmentsOpen(false)}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={assA.id}
                      onChange={(e) => setCompareIdA(e.target.value)}
                      className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
                    >
                      {childAssessments.map((a) => (
                        <option key={a.id} value={a.id}>
                          الأول: {a.testName} ({a.assessmentDate || a.createdAt.slice(0, 10)})
                        </option>
                      ))}
                    </select>
                    <select
                      value={assB.id}
                      onChange={(e) => setCompareIdB(e.target.value)}
                      className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
                    >
                      {childAssessments.map((a) => (
                        <option key={a.id} value={a.id}>
                          الثاني: {a.testName} ({a.assessmentDate || a.createdAt.slice(0, 10)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {assA.testType === 'blaf' && assB.testType === 'blaf' ? (
                    <div className="flex flex-col gap-2 text-xs">
                      <p className="font-semibold text-slate-800 tabular-nums">
                        المجموع الكلي: {assA.blafTotalScore ?? 0}/60 ← {assB.blafTotalScore ?? 0}/60 (الفرق:{' '}
                        {(assB.blafTotalScore ?? 0) - (assA.blafTotalScore ?? 0) >= 0 ? '+' : ''}
                        {(assB.blafTotalScore ?? 0) - (assA.blafTotalScore ?? 0)})
                      </p>
                      {(assA.blafDomains ?? []).map((dA) => {
                        const dB = (assB.blafDomains ?? []).find((d) => d.domainId === dA.domainId);
                        const diff = (dB?.score ?? 0) - (dA.score ?? 0);
                        return (
                          <div
                            key={dA.domainId}
                            className="border border-slate-200 rounded p-2 flex items-center justify-between tabular-nums"
                          >
                            <span className="font-medium text-slate-800">{dA.domainName}</span>
                            <span>
                              {dA.score ?? 0} ← {dB?.score ?? 0}{' '}
                              <strong className={diff >= 0 ? 'text-teal-700' : 'text-rose-700'}>
                                ({diff >= 0 ? `+${diff}` : diff})
                              </strong>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 text-xs text-slate-700">
                      <div className="border border-slate-200 rounded p-2.5">
                        <strong>التقييم الأول:</strong> {assA.testName} ({assA.assessmentDate || '-'}) —{' '}
                        {assA.genericSummary ||
                          (assA.blafTotalScore !== undefined
                            ? `BLAF ${assA.blafTotalScore}/60`
                            : 'تقييم مسجل')}
                      </div>
                      <div className="border border-slate-200 rounded p-2.5">
                        <strong>التقييم الثاني:</strong> {assB.testName} ({assB.assessmentDate || '-'}) —{' '}
                        {assB.genericSummary ||
                          (assB.blafTotalScore !== undefined
                            ? `BLAF ${assB.blafTotalScore}/60`
                            : 'تقييم مسجل')}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {childTests.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {childTests.map((tst) => {
                  const matchedAss = childAssessments.find((a) => a.id === tst.copyId);
                  return (
                    <article
                      key={tst.copyId}
                      className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                    >
                      <h3 className="text-sm font-bold text-slate-900 full-name-display">
                        {tst.name}
                      </h3>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {matchedAss?.testType === 'blaf'
                          ? `BLAF (12 مجال) · المجموع: ${matchedAss.blafTotalScore ?? '-'}/60 · العمر العقلي: ${formatMonthsAsYearsAndMonths(
                              matchedAss.blafGeneralMentalAgeMonths ?? null
                            )} · التاريخ: ${matchedAss.assessmentDate}`
                          : matchedAss?.genericSummary
                            ? `${tst.category} · ${matchedAss.genericSummary} · التاريخ: ${matchedAss.assessmentDate}`
                            : `${tst.category} · ${tst.questions.length} سؤال · نسخة مستقلة بملف الطفل`}
                      </p>
                      {matchedAss?.testType === 'blaf' && (
                        <p className="text-xs text-slate-500">
                          القوة: {(matchedAss.strengths ?? []).join(' · ') || '-'} | الضعف:{' '}
                          {(matchedAss.weaknesses ?? []).join(' · ') || '-'}
                        </p>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleRemoveTestFromChild(tst.copyId)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-xs text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف اختبار من ملف الطفل</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: الخطط */}
        {profileTab === 'plans' && (
          <div className="flex flex-col gap-3">
            {childPlans.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {childPlans.map((plan) => {
                  const typedPlan = plan as unknown as TreatmentPlanRecord;
                  const goalsLen = Array.isArray(typedPlan.goals)
                    ? typedPlan.goals.length
                    : 0;
                  const progressText =
                    typedPlan.progressPercent !== undefined &&
                    typedPlan.progressPercent !== null
                      ? `${typedPlan.progressPercent}%`
                      : '-';
                  return (
                    <article
                      key={plan.id}
                      className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                    >
                      <h3 className="text-sm font-bold text-slate-900 full-name-display">
                        {String(plan.name ?? plan.title ?? '')}
                      </h3>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {String(plan.specialty ?? plan.category ?? '-')} ·{' '}
                        {typedPlan.specialistName
                          ? `الأخصائي: ${typedPlan.specialistName} · `
                          : ''}
                        الأهداف: {goalsLen > 0 ? goalsLen : '-'} · الإنجاز: {progressText}
                      </p>
                      {goalsLen > 0 && (
                        <div className="pt-1 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const firstOther = childrenList.find(
                                (c) => !c.archived && c.id !== selectedChild.id
                              );
                              setCopyPlanTargetChildId(firstOther?.id ?? '');
                              setCopyPlanTarget(typedPlan);
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                          >
                            <Copy className="w-3 h-3" />
                            <span>نسخ الخطة لطفل تاني</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: مكتبة الطفل */}
        {profileTab === 'child_library' && (
          <div className="flex flex-col gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-2">
              <select
                value={selectedLibProgId}
                onChange={(e) => setSelectedLibProgId(e.target.value)}
                className="flex-1 min-w-[200px] h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="">-- اختر برنامجاً من المكتبة العامة --</option>
                {libraryPrograms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.category})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddLibraryProgramToChild}
                disabled={!selectedLibProgId}
                className="h-9 px-3.5 rounded text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                إضافة برنامج من المكتبة
              </button>
            </div>

            {editingChildProgramCopy && (
              <form
                onSubmit={handleSaveEditedChildProgramCopy}
                className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
              >
                <h3 className="text-sm font-bold text-slate-900">
                  تعديل نسخة الطفل المستقلة (لا يؤثر على المكتبة الأصلية)
                </h3>
                <input
                  type="text"
                  value={editingChildProgramCopy.name}
                  onChange={(e) =>
                    setEditingChildProgramCopy({
                      ...editingChildProgramCopy,
                      name: e.target.value,
                    })
                  }
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                />
                <textarea
                  rows={2}
                  value={editingChildProgramCopy.description}
                  onChange={(e) =>
                    setEditingChildProgramCopy({
                      ...editingChildProgramCopy,
                      description: e.target.value,
                    })
                  }
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingChildProgramCopy(null)}
                    className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="h-8 px-4 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    حفظ التعديل المستقل
                  </button>
                </div>
              </form>
            )}

            {childPrograms.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {childPrograms.map((prog) => (
                  <article
                    key={prog.copyId}
                    className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    <h3 className="text-sm font-bold text-slate-900 full-name-display">
                      {prog.name}
                    </h3>
                    <p className="text-xs text-slate-600 full-name-display">
                      {prog.category}
                      {prog.description ? ` · ${prog.description}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingChildProgramCopy(JSON.parse(JSON.stringify(prog)))
                        }
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل نسخة الطفل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveProgramFromChild(prog.copyId)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 text-xs text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف برنامج من ملف الطفل</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 5: الأهداف والأنشطة */}
        {profileTab === 'goals_activities' && (
          <div className="flex flex-col gap-3">
            {childGoalsList.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {childGoalsList.map((g) => {
                  const daysSinceProg =
                    g.planId && g.status !== 'تحقق'
                      ? daysBetweenDateKeys(
                          (g.lastProgressDate || g.planStartDate || '').slice(0, 10),
                          getLocalDateKey()
                        )
                      : 0;
                  const isStalled = Boolean(g.planId) && g.status !== 'تحقق' && daysSinceProg >= 30;
                  return (
                    <article
                      key={g.id}
                      className={`bg-white border rounded-lg p-4 flex flex-col gap-1.5 ${
                        isStalled ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 full-name-display">
                          {g.title}
                        </h3>
                        {isStalled && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[11px] font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            هدف متعثر - {daysSinceProg} يوم بدون تقدم
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {g.sourceName}
                        {g.status ? ` · الحالة: ${g.status}` : ''}
                        {g.progressPercent !== undefined ? ` · الإنجاز: ${g.progressPercent}%` : ''}
                        {g.expectedSessionsToAchieve
                          ? ` · متوقع: ${g.expectedSessionsToAchieve} جلسة`
                          : ''}
                        {` · الأنشطة: ${g.activities.length}`}
                      </p>
                      {g.activities.length > 0 && (
                        <ul className="list-disc pr-5 text-xs text-slate-700">
                          {g.activities.map((a) => (
                            <li key={a.id}>{a.name || 'نشاط بدون اسم'}</li>
                          ))}
                        </ul>
                      )}
                      {g.planId && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setReviewGoalTarget({
                                planId: g.planId!,
                                goalId: g.id,
                                title: g.title,
                                status: g.status ?? 'قيد التنفيذ',
                                progressPercent: g.progressPercent ?? 0,
                                notes: g.notes ?? '',
                              })
                            }
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>مراجعة الهدف</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 6: الجلسات والمواعيد (تقويم مصغر ملون + الجلسات) */}
        {profileTab === 'sessions' && (() => {
          const [yrStr, moStr] = calendarMonth.split('-');
          const yr = Number(yrStr) || new Date().getFullYear();
          const mo = Number(moStr) || new Date().getMonth() + 1;
          const daysInMonth = new Date(yr, mo, 0).getDate();
          const sessionsInMonth = childSessions.filter((s) =>
            (s.sessionDate || '').startsWith(calendarMonth)
          );
          const displayedChildSessions = [...childSessions]
            .filter((s) => !selectedCalendarDay || s.sessionDate === selectedCalendarDay)
            .sort((a, b) =>
              `${b.sessionDate} ${b.sessionTime}`.localeCompare(
                `${a.sessionDate} ${a.sessionTime}`
              )
            );
          return (
            <div className="flex flex-col gap-3">
              {/* Compact Specialty-Colored Monthly Calendar */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--color-primary)' }} />
                    التقويم الشهري لجلسات الطفل
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="month"
                      value={calendarMonth}
                      onChange={(e) => {
                        setCalendarMonth(e.target.value);
                        setSelectedCalendarDay('');
                      }}
                      className="h-8 px-2 text-xs font-mono-tabular border border-slate-200 rounded bg-slate-50"
                    />
                    {selectedCalendarDay && (
                      <button
                        type="button"
                        onClick={() => setSelectedCalendarDay('')}
                        className="h-8 px-2.5 text-xs rounded border border-slate-200 bg-white text-slate-700"
                      >
                        عرض كل الأيام
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-1 text-[11px]">
                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const dayNum = i + 1;
                    const dayKey = `${calendarMonth}-${String(dayNum).padStart(2, '0')}`;
                    const daySess = sessionsInMonth.filter((s) => s.sessionDate === dayKey);
                    const isSelected = selectedCalendarDay === dayKey;
                    return (
                      <button
                        key={dayKey}
                        type="button"
                        onClick={() =>
                          setSelectedCalendarDay(isSelected ? '' : dayKey)
                        }
                        className={`p-1.5 rounded border text-right flex flex-col gap-0.5 min-h-[38px] transition-colors ${
                          isSelected
                            ? 'border-teal-600 bg-teal-50'
                            : 'border-slate-200 bg-slate-50/40 hover:bg-slate-100'
                        }`}
                      >
                        <span className="font-mono-tabular font-semibold text-slate-700">
                          {dayNum}
                        </span>
                        <div className="flex flex-wrap gap-0.5">
                          {daySess.map((ds) => (
                            <span
                              key={ds.id}
                              title={`${ds.specialty} (${ds.sessionTime})`}
                              className="w-2 h-2 rounded-full inline-block"
                              style={{ backgroundColor: getSpecialtyColor(ds.specialty) }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {displayedChildSessions.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                  <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {displayedChildSessions.map((s) => (
                    <article
                      key={s.id}
                      className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-1.5 text-xs text-slate-700"
                      style={{
                        borderRightWidth: '4px',
                        borderRightColor: getSpecialtyColor(s.specialty),
                      }}
                    >
                      <h3 className="text-sm font-bold text-slate-900 full-name-display">
                        {s.specialty} · الأخصائي: {s.specialistName}
                      </h3>
                      <p className="text-slate-600 tabular-nums">
                        {s.dayLabel} {s.sessionDate} · {formatTimeArabic(s.sessionTime)} (
                        {s.durationMinutes} د) · الحالة: {s.status}
                        {s.roomName ? ` · الغرفة: ${s.roomName}` : ''}
                      </p>
                      {s.sessionSummary && (
                        <p>
                          <strong>ما تم في الجلسة:</strong> {s.sessionSummary}
                          {s.performanceLevel ? ` · الأداء: ${s.performanceLevel}` : ''}
                        </p>
                      )}
                      {s.specialistSessionNote && (
                        <p>
                          <strong>ملاحظة الأخصائي:</strong> {s.specialistSessionNote}
                        </p>
                      )}
                      {(s.completedActivityNames ?? []).length > 0 && (
                        <p>
                          <strong>الأنشطة:</strong> {s.completedActivityNames!.join(' · ')}
                        </p>
                      )}
                      {s.parentNotes && (
                        <p>
                          <strong>ملاحظات لولي الأمر:</strong> {s.parentNotes}
                        </p>
                      )}
                      {s.absenceReason && (
                        <p className="text-red-700">
                          <strong>سبب الغياب:</strong> {s.absenceReason}
                        </p>
                      )}
                      {s.cancelReason && (
                        <p className="text-red-700">
                          <strong>سبب الإلغاء:</strong> {s.cancelReason}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Tab 7: المالية */}
        {profileTab === 'finance' && (
          <div className="flex flex-col gap-3">
            {childPrepaidStatus.hasPrepaidPackage && (
              <div
                className={`rounded-lg border p-3 text-xs font-medium ${
                  childPrepaidStatus.alertLevel === 'exhausted'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : childPrepaidStatus.alertLevel === 'low'
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-teal-50 border-teal-200 text-teal-800'
                }`}
              >
                {childPrepaidStatus.alertMessage} (المستخدم: {childPrepaidStatus.consumedSessions} من{' '}
                {childPrepaidStatus.totalSessions} جلسة)
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  <strong>عدد العمليات:</strong> {childPayments.length}
                </span>
                <span>
                  <strong>إجمالي المدفوع:</strong>{' '}
                  {childFinanceSummary.totalPaid !== null
                    ? `${childFinanceSummary.totalPaid} ${currencyLabel}`
                    : childPayments.length > 0
                      ? 'مجاناً'
                      : '-'}
                </span>
                {childFinanceSummary.remainingBalance !== null && (
                  <span className="text-amber-700 font-semibold">
                    <strong>المتبقي من التقسيط:</strong> {childFinanceSummary.remainingBalance}{' '}
                    {currencyLabel}
                  </span>
                )}
                {childFinanceSummary.lastPackageName && (
                  <span>
                    <strong>آخر باقة:</strong> {childFinanceSummary.lastPackageName}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setStatementOpen(true)}
                className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white shrink-0"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>كشف حساب الطفل</span>
              </button>
            </div>

            {childPayments.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {childPayments.map((p) => {
                  const prepaidRem =
                    p.paymentMethod === 'مقدم عدد جلسات' && (p.prepaidSessionsCount ?? 0) > 0
                      ? Math.max(
                          0,
                          (p.prepaidSessionsCount ?? 0) - (p.consumedSessionIds?.length ?? 0)
                        )
                      : null;
                  return (
                    <article
                      key={p.id}
                      className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-1.5 text-xs text-slate-700"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          إيصال {p.receiptNumber} · {p.paymentMethod}
                        </h3>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {p.paymentMethod === 'مجاناً'
                            ? 'مجاناً'
                            : `${p.paidAmount} ${currencyLabel}`}
                        </span>
                      </div>
                      <p className="text-slate-600 tabular-nums">
                        التاريخ: {p.paymentDate}
                        {p.packageName ? ` · الباقة: ${p.packageName}` : ''}
                      </p>
                      {prepaidRem !== null && (
                        <p className="text-teal-700 font-medium">
                          الرصيد: {prepaidRem} من {p.prepaidSessionsCount} جلسة متبقية
                        </p>
                      )}
                      {p.paymentMethod === 'تقسيط' && p.installmentRemaining !== undefined && (
                        <p className="text-amber-700">
                          إجمالي المبلغ: {p.installmentTotalAmount} {currencyLabel} · المتبقي:{' '}
                          {p.installmentRemaining} {currencyLabel}
                          {p.installmentsCount ? ` (عدد الأقساط: ${p.installmentsCount})` : ''}
                        </p>
                      )}
                      {p.paymentMethod === 'مجاناً' && p.freeReason && (
                        <p className="text-slate-600">
                          <strong>سبب الإعفاء:</strong> {p.freeReason}
                        </p>
                      )}
                      {p.notes && (
                        <p className="text-slate-600">
                          <strong>ملاحظات:</strong> {p.notes}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 8: التقارير */}
        {profileTab === 'reports' && (
          <div className="flex flex-col gap-3">
            {onOpenReportsScreen && (
              <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">
                  التقارير الذكية المولدة والمحفوظة لهذا الطفل
                </span>
                <button
                  type="button"
                  onClick={onOpenReportsScreen}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>فتح التقارير الذكية</span>
                </button>
              </div>
            )}

            {childReports.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {[...childReports]
                  .filter((r) => !(r as unknown as SmartReportRecord).archived)
                  .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
                  .map((r) => {
                    const sr = r as unknown as SmartReportRecord;
                    return (
                      <article
                        key={r.id}
                        className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-1.5 text-xs text-slate-700"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900 full-name-display">
                            {sr.periodLabel ? `تقرير حالة — ${sr.periodLabel}` : String(r.title ?? r.id)}
                          </h3>
                          <span className="text-slate-500 tabular-nums">
                            {(r.updatedAt || r.createdAt).slice(0, 10)}
                          </span>
                        </div>
                        <p className="text-slate-600">
                          اللغة: {sr.previewLanguage === 'en' ? 'إنجليزي' : 'عربي'}
                          {sr.isWeeklyAuto ? ' · تقرير أسبوعي تلقائي' : ''}
                          {sr.editedTexts && Object.keys(sr.editedTexts).length > 0
                            ? ` · تعديلات محفوظة: ${Object.keys(sr.editedTexts).length}`
                            : ''}
                        </p>
                      </article>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* Tab 9: المرفقات (تصنيف - بدون فيديوهات - أرشفة فقط بدون حذف) */}
        {profileTab === 'attachments' && (() => {
          const visibleAttachments = childAttachments.filter((att) => {
            const matchesArchive = showArchivedAttachments ? Boolean(att.archived) : !att.archived;
            const matchesCat =
              filterAttachmentCategory === 'all' ||
              (att.category ?? 'صور') === filterAttachmentCategory;
            return matchesArchive && matchesCat;
          });
          return (
            <div className="flex flex-col gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={attachmentCategory}
                    onChange={(e) =>
                      setAttachmentCategory(e.target.value as ChildAttachmentCategory)
                    }
                    aria-label="تصنيف المرفق الجديد"
                    className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
                  >
                    {ATTACHMENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <input
                    type="file"
                    accept="image/*,.pdf,.doc,.docx,.txt"
                    onChange={(e) => {
                      handleUploadAttachment(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                    className="text-xs text-slate-600"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={filterAttachmentCategory}
                    onChange={(e) => setFilterAttachmentCategory(e.target.value)}
                    aria-label="فلترة المرفقات"
                    className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded"
                  >
                    <option value="all">كل التصنيفات</option>
                    {ATTACHMENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowArchivedAttachments((prev) => !prev)}
                    className="h-8 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                  >
                    {showArchivedAttachments ? 'عرض النشط' : 'عرض الأرشيف'}
                  </button>
                </div>
              </div>

              {visibleAttachments.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
                  <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {visibleAttachments.map((att) => (
                    <article
                      key={att.id}
                      className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                            <span className="text-xs font-bold text-slate-900 full-name-display">
                              {att.name}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            {att.category || 'صور'} · {att.uploadedAt.slice(0, 10)} · {att.fileType}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewAttachment(att)}
                            className="h-7 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="w-3 h-3" />
                            <span>عرض</span>
                          </button>
                          <a
                            href={att.dataUrl}
                            download={att.name}
                            className="h-7 px-2.5 inline-flex items-center rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            تحميل
                          </a>
                          <button
                            type="button"
                            onClick={() => handleArchiveAttachment(att.id, !att.archived)}
                            className="h-7 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-100"
                          >
                            {att.archived ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                <span>استعادة</span>
                              </>
                            ) : (
                              <>
                                <Archive className="w-3 h-3" />
                                <span>أرشفة</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      {att.fileType.startsWith('image/') && (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="max-h-56 object-contain rounded border border-slate-100"
                        />
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Custom Fields per Tab & Child */}
        <CustomFieldsSection
          screenId="children"
          tabId={profileTab}
          activeChildCode={selectedChild.code}
          customFields={customFields}
          customFieldValues={customFieldValues}
          onAddCustomField={onAddCustomField}
          onUpdateCustomFieldValue={onUpdateCustomFieldValue}
          onRequestAutofillConfirm={onRequestAutofillConfirm}
          onNotify={onNotify}
        />

        {/* Print QR Card Modal */}
        {printingQrChild && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setPrintingQrChild(null); }}
        >
            <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
              <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-800">طباعة كارت QR للطفل</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    طباعة
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintingQrChild(null)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <article className="print-only-full border border-slate-200 rounded p-4 flex flex-col items-center gap-2 text-center">
                <strong className="text-sm text-slate-900">{settings?.centerName || 'مركز التأهيل'}</strong>
                <svg
                  width={150}
                  height={150}
                  viewBox={`0 0 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                  className="bg-white border border-slate-200 rounded p-1"
                >
                  <rect width={qrMatrix.length + 4} height={qrMatrix.length + 4} fill="#ffffff" />
                  {qrMatrix.map((row, r) =>
                    row.map((cell, c) =>
                      cell ? (
                        <rect key={`${r}-${c}`} x={c + 2} y={r + 2} width={1} height={1} fill="#0f172a" />
                      ) : null
                    )
                  )}
                </svg>
                <p className="text-xs font-bold text-slate-900 full-name-display">
                  {printingQrChild.fullName}
                </p>
                <p className="text-xs font-mono-tabular text-slate-600">{printingQrChild.code}</p>
              </article>
            </div>
          </div>
        )}

        {/* Copy Child Plan Modal */}
        {copyPlanTarget && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setCopyPlanTarget(null); }}
        >
            <form
              onSubmit={handleConfirmCopyPlanToChild}
              className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs"
             onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">نسخ خطة الطفل لطفل تاني</h3>
                <button
                  type="button"
                  onClick={() => setCopyPlanTarget(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-slate-700">
                سيتم إنشاء نسخة مستقلة من الخطة <strong>{copyPlanTarget.name}</strong> بنفس أهدافها وأنشطتها للطفل المختار.
              </p>
              {childrenList.filter((c) => !c.archived && c.id !== selectedChild.id).length === 0 ? (
                <p className="text-slate-500">لا يوجد أطفال آخرون لنسخ الخطة إليهم.</p>
              ) : (
                <select
                  value={copyPlanTargetChildId}
                  onChange={(e) => setCopyPlanTargetChildId(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-slate-200 rounded"
                  required
                >
                  {childrenList
                    .filter((c) => !c.archived && c.id !== selectedChild.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.code})
                      </option>
                    ))}
                </select>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCopyPlanTarget(null)}
                  className="h-8 px-3 rounded border border-slate-200 text-slate-600"
                >
                  إلغاء
                </button>
                {childrenList.filter((c) => !c.archived && c.id !== selectedChild.id).length > 0 && (
                  <button
                    type="submit"
                    className="h-8 px-4 rounded text-white font-medium"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    نسخ الخطة الآن
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {/* Quick Goal Review Modal */}
        {reviewGoalTarget && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setReviewGoalTarget(null); }}
        >
            <form
              onSubmit={handleSaveGoalReview}
              className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3 text-xs"
             onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-bold text-slate-900">مراجعة الهدف</h3>
                <button
                  type="button"
                  onClick={() => setReviewGoalTarget(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="font-bold text-slate-800">{reviewGoalTarget.title}</p>
              <select
                value={reviewGoalTarget.status}
                onChange={(e) =>
                  setReviewGoalTarget({
                    ...reviewGoalTarget,
                    status: e.target.value as GoalStatus,
                  })
                }
                className="h-9 px-3 text-xs bg-white border border-slate-200 rounded"
              >
                <option value="لم يبدأ">لم يبدأ</option>
                <option value="قيد التنفيذ">قيد التنفيذ</option>
                <option value="تحقق">تحقق</option>
                <option value="متوقف مؤقتاً">متوقف مؤقتاً</option>
              </select>
              <div className="flex flex-col gap-1">
                <label className="text-slate-700">نسبة الإنجاز (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={reviewGoalTarget.progressPercent}
                  onChange={(e) =>
                    setReviewGoalTarget({
                      ...reviewGoalTarget,
                      progressPercent: Number(e.target.value) || 0,
                    })
                  }
                  className="h-9 px-3 font-mono-tabular border border-slate-200 rounded"
                />
              </div>
              <textarea
                rows={2}
                value={reviewGoalTarget.notes}
                onChange={(e) =>
                  setReviewGoalTarget({ ...reviewGoalTarget, notes: e.target.value })
                }
                placeholder="ملاحظات المراجعة..."
                className="p-2 border border-slate-200 rounded"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewGoalTarget(null)}
                  className="h-8 px-3 rounded border border-slate-200 text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded text-white font-medium"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  حفظ المراجعة
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Child Financial Statement WYSIWYG Modal */}
        {statementOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setStatementOpen(false); }}
        >
            <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
              <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-800">
                  كشف حساب الطفل ({selectedChild.code})
                </span>
                <div className="flex items-center gap-2">
                  {(selectedChild.guardianWhatsapp || selectedChild.guardianPhone).replace(/[^\d]/g, '').length >= 8 && (
                    <a
                      href={sanitizeWhatsappUrl(
                        selectedChild.guardianWhatsapp || selectedChild.guardianPhone,
                        `كشف حساب الطفل: ${selectedChild.fullName} (${selectedChild.code})\nإجمالي المدفوع: ${childFinanceSummary.totalPaid ?? 0} ${currencyLabel}\nالمتبقي: ${childFinanceSummary.remainingBalance ?? 0} ${currencyLabel}`
                      )}
                      onClick={(e) => {
                        e.preventDefault();
                        openWhatsApp(
                          selectedChild.guardianWhatsapp || selectedChild.guardianPhone,
                          `كشف حساب الطفل: ${selectedChild.fullName} (${selectedChild.code})\nإجمالي المدفوع: ${childFinanceSummary.totalPaid ?? 0} ${currencyLabel}\nالمتبقي: ${childFinanceSummary.remainingBalance ?? 0} ${currencyLabel}`,
                          { onNotify }
                        );
                      }}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إرسال واتساب لولي الأمر</span>
                    </a>
                  )}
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
                    onClick={() => setStatementOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <article className="print-only-full flex flex-col gap-3 text-xs text-slate-800">
                <div className="flex justify-between border-b-2 pb-2" style={{ borderColor: settings?.primaryColor || '#0d9488' }}>
                  <div>
                    <h2 className="text-sm font-bold">{settings?.centerName || 'مركز التأهيل'}</h2>
                    <p>كشف حساب مالي للطفل</p>
                  </div>
                  <div className="tabular-nums">
                    <div>{formatGregorianDate(new Date(), 'ar')}</div>
                    {settings?.reportIncludeHijri && <div>{formatHijriDate(new Date(), 'ar')}</div>}
                  </div>
                </div>
                <p className="full-name-display">
                  <strong>الطفل:</strong> {selectedChild.fullName} ({selectedChild.code}) ·{' '}
                  <strong>ولي الأمر:</strong> {selectedChild.guardianName}
                </p>
                <p className="tabular-nums">
                  <strong>إجمالي المدفوع:</strong>{' '}
                  {childFinanceSummary.totalPaid !== null
                    ? `${childFinanceSummary.totalPaid} ${currencyLabel}`
                    : '-'}{' '}
                  · <strong>المتبقي:</strong>{' '}
                  {childFinanceSummary.remainingBalance !== null
                    ? `${childFinanceSummary.remainingBalance} ${currencyLabel}`
                    : '-'}
                </p>
                {childPayments.length === 0 ? (
                  <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {childPayments.map((p) => (
                      <div key={p.id} className="border border-slate-200 rounded p-2 tabular-nums">
                        {p.paymentDate} · إيصال {p.receiptNumber} · {p.paymentMethod} ·{' '}
                        {p.paymentMethod === 'مجاناً'
                          ? 'مجاناً'
                          : `${p.paidAmount} ${currencyLabel}`}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </div>
          </div>
        )}

        {/* Attachment Preview Modal */}
        {previewAttachment && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setPreviewAttachment(null); }}
        >
            <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-sm font-bold text-slate-900 full-name-display">
                  {previewAttachment.name}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {previewAttachment.fileType.startsWith('image/') ? (
                <img
                  src={previewAttachment.dataUrl}
                  alt={previewAttachment.name}
                  className="max-h-[70vh] object-contain mx-auto rounded"
                />
              ) : (
                <div className="flex flex-col gap-2 text-xs text-slate-700">
                  <p>النوع: {previewAttachment.fileType}</p>
                  <a
                    href={previewAttachment.dataUrl}
                    download={previewAttachment.name}
                    className="inline-flex items-center justify-center h-9 px-4 rounded text-white font-medium w-fit"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    تحميل الملف للمعاينة
                  </a>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Main Children Screen (List + Parents + Archive) ---
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات الأطفال"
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

      {/* Add / Edit Child Form */}
      {formOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executePersistChild(false);
          }}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">
              {editingChildId ? 'تعديل بيانات الطفل' : 'إضافة طفل جديد'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">
              الاسم الكامل (ثلاثي على الأقل بدون اختصار) *
            </label>
            <input
              type="text"
              value={fFullName}
              onChange={(e) => setFFullName(e.target.value)}
              placeholder="مثال: الاسم الأول اسم الأب اسم الجد"
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">تاريخ الميلاد *</label>
              <input
                type="date"
                value={fBirthDate}
                onChange={(e) => setFBirthDate(e.target.value)}
                className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
                required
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
                  isFutureDate(fBirthDate)
                    ? 'تاريخ الميلاد لا يمكن أن يكون في المستقبل'
                    : computedFormAge
                      ? computedFormAge.formattedDetailed
                      : 'لا توجد بيانات مسجلة بعد'
                }
                className={`h-9 px-3 text-xs border rounded-md tabular-nums ${
                  isFutureDate(fBirthDate)
                    ? 'bg-rose-50 border-rose-300 text-rose-700 font-medium'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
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
              value={fNationalId}
              onChange={(e) => setFNationalId(e.target.value)}
              placeholder="14 رقم (اختياري)"
              className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">اسم الأم *</label>
            <input
              type="text"
              value={fMotherName}
              onChange={(e) => setFMotherName(e.target.value)}
              placeholder="الاسم الكامل للأم"
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">
              اسم ولي الأمر (يجلب بياناته تلقائياً إذا سُجل من قبل) *
            </label>
            <input
              type="text"
              value={fGuardianName}
              onChange={(e) => setFGuardianName(e.target.value)}
              onBlur={handleGuardianNameBlur}
              placeholder="الاسم الكامل لولي الأمر"
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">تليفون ولي الأمر *</label>
            <input
              type="tel"
              value={fGuardianPhone}
              onChange={(e) => setFGuardianPhone(e.target.value)}
              placeholder="رقم الهاتف"
              className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">واتساب ولي الأمر *</label>
            <input
              type="tel"
              value={fGuardianWhatsapp}
              onChange={(e) => setFGuardianWhatsapp(e.target.value)}
              placeholder="رقم الواتساب"
              className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">العنوان (اختياري)</label>
            <input
              type="text"
              value={fAddress}
              onChange={(e) => setFAddress(e.target.value)}
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">التشخيص (اختياري)</label>
            <input
              type="text"
              value={fDiagnosis}
              onChange={(e) => setFDiagnosis(e.target.value)}
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">الاشتراك (اختياري)</label>
            <select
              value={fSubscription}
              onChange={(e) =>
                setFSubscription(e.target.value as SubscriptionPlanType | '')
              }
              className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
            >
              <option value="">-- غير محدد --</option>
              {SUBSCRIPTION_TYPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2 border border-slate-200 rounded-md p-3 bg-slate-50/70">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">محول من (اختياري)</label>
              <select
                value={fReferralSourceType}
                onChange={(e) => {
                  const val = e.target.value as ReferralSourceType | '';
                  setFReferralSourceType(val);
                  if (val !== 'طبيب') setFReferralDoctorId('');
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

            {fReferralSourceType === 'طبيب' && (
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-700">
                  اختر الطبيب المحول *
                </label>
                {referringDoctors.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                    لا يوجد أطباء محولين مسجلين بعد — يمكنك إضافة الطبيب من شاشة الأطباء المحولين.
                  </p>
                ) : (
                  <select
                    value={fReferralDoctorId}
                    onChange={(e) => setFReferralDoctorId(e.target.value)}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الطبيب --</option>
                    {referringDoctors.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.fullName} {doc.specialty ? `(${doc.specialty})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {(fReferralSourceType === 'جهة خارجية' ||
              fReferralSourceType === 'أخرى' ||
              fReferralSourceType === 'ولي أمر مباشر' ||
              fReferralSourceType === 'إعلان / سوشيال ميديا' ||
              fReferralSourceType === 'ترشيح من حالة أخرى') && (
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-700">
                  {fReferralSourceType === 'جهة خارجية' || fReferralSourceType === 'أخرى'
                    ? 'اسم الجهة / التفاصيل *'
                    : 'تفاصيل إضافية (اختياري)'}
                </label>
                <input
                  type="text"
                  value={fReferralEntityDetails}
                  onChange={(e) => setFReferralEntityDetails(e.target.value)}
                  placeholder="اكتب اسم الجهة أو الشخص أو التفاصيل..."
                  required={
                    fReferralSourceType === 'جهة خارجية' || fReferralSourceType === 'أخرى'
                  }
                  className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                />
              </div>
            )}
          </div>

          {editingChildId && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">حالة الطفل</label>
              <select
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value as ChildStatus)}
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                {CHILD_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-slate-200 rounded-md p-3 bg-slate-50/50">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">
                صورة الطفل (اختياري)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setFPhotoDataUrl(reader.result);
                  };
                  reader.readAsDataURL(file);
                }}
                className="text-xs text-slate-600"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">فصيلة الدم (اختياري)</label>
              <select
                value={fBloodType}
                onChange={(e) => setFBloodType(e.target.value as BloodTypeOption | '')}
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              >
                <option value="">-- غير محدد --</option>
                {BLOOD_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">الحساسية (اختياري)</label>
              <input
                type="text"
                value={fAllergies}
                onChange={(e) => setFAllergies(e.target.value)}
                placeholder="مثال: حساسية ألبان / غبار..."
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">الأدوية الحالية (اختياري)</label>
              <input
                type="text"
                value={fMedications}
                onChange={(e) => setFMedications(e.target.value)}
                placeholder="أسماء الأدوية والجرعة إن وجدت"
                className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">ملاحظات (اختياري)</label>
            <textarea
              rows={2}
              value={fNotes}
              onChange={(e) => setFNotes(e.target.value)}
              className="p-2.5 text-sm bg-white border border-slate-200 rounded-md"
            />
          </div>

          {/* Inline Custom Field Builder inside Child Form */}
          <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">حقول إضافية</span>
              <button
                type="button"
                onClick={() => setAddingFormFieldOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
              >
                <Plus className="w-3 h-3" />
                <span>+ إضافة حقل</span>
              </button>
            </div>

            {addingFormFieldOpen && (
              <div className="border border-slate-200 rounded p-3 bg-slate-50 flex flex-col gap-2">
                <input
                  type="text"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  placeholder="اسم الحقل الجديد"
                  className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as CustomFieldType)}
                    className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                  >
                    <option value="text">نص</option>
                    <option value="number">رقم</option>
                    <option value="date">تاريخ</option>
                    <option value="select">قائمة منسدلة</option>
                    <option value="image">صورة</option>
                  </select>
                  <select
                    value={newFieldScope}
                    onChange={(e) =>
                      setNewFieldScope(
                        e.target.value as 'single_child' | 'all_children'
                      )
                    }
                    className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                  >
                    <option value="single_child">لهذا الطفل فقط</option>
                    <option value="all_children">لكل الأطفال</option>
                  </select>
                </div>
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
                    onClick={() => setAddingFormFieldOpen(false)}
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
                    إدراج الحقل
                  </button>
                </div>
              </div>
            )}

            {fCustomFields.map((cf) => (
              <div
                key={cf.id}
                className="border border-slate-200 rounded p-2.5 flex flex-col gap-1.5"
              >
                <span className="text-xs font-medium text-slate-800">{cf.label}</span>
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
                          const img = reader.result;
                          setFCustomFields((prev) =>
                            prev.map((item) =>
                              item.id === cf.id ? { ...item, value: img } : item
                            )
                          );
                        }
                      };
                      reader.readAsDataURL(file);
                    }}
                    className="text-xs"
                  />
                ) : (
                  <input
                    type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                    value={cf.value}
                    onChange={(e) =>
                      setFCustomFields((prev) =>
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
              {editingChildId ? 'حفظ التعديلات' : 'حفظ الطفل'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 1: ملفات الأطفال */}
      {currentTab.id === 'files' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث ذكي: الاسم، الكود (C-001)، الرقم القومي، السن، محول من، الأم، التليفون..."
                  className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
                />
              </div>

              <button
                type="button"
                onClick={openNewChildForm}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ إضافة طفل جديد</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                aria-label="فلترة حسب الحالة"
                className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="all">كل الحالات</option>
                {CHILD_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                value={filterSubscription}
                onChange={(e) => setFilterSubscription(e.target.value)}
                aria-label="فلترة حسب الاشتراك"
                className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="all">كل الاشتراكات</option>
                {SUBSCRIPTION_TYPES.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeChildren.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activeChildren.slice(0, visibleLimit).map((child) => {
                const age = calculateChronologicalAge(child.birthDate);
                const refText = formatReferralDisplay(child);
                return (
                  <article
                    key={child.id}
                    className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                  >
                    {/* Line 1: Icon + Code + Full Name */}
                    <div className="flex items-start gap-2">
                      <User
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{ color: 'var(--color-primary)' }}
                      />
                      <span className="text-xs font-mono-tabular font-semibold text-slate-600 mt-0.5 shrink-0">
                        {child.code}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                        {child.fullName}
                      </h3>
                    </div>

                    {/* Line 2: Age + Masked National ID + Subscription + Referral + Mother + Phone */}
                    <p className="text-xs text-slate-600 full-name-display tabular-nums">
                      السن: {age ? age.formattedShort : child.birthDate || '-'}
                      {child.nationalId ? ` · الرقم القومي: ${maskNationalId(child.nationalId)}` : ''}
                      {child.subscriptionType
                        ? ` · الاشتراك: ${normalizeSubscriptionLabel(child.subscriptionType)}`
                        : ''}
                      {refText ? ` · محول من: ${refText}` : ''} · الأم: {child.motherName} ·{' '}
                      {child.guardianPhone} · {child.status}
                    </p>

                    {/* Line 3: Compact action buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedChildId(child.id);
                          setProfileTab('info');
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        <Eye className="w-3 h-3" />
                        <span>عرض الملف</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditChildForm(child)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل</span>
                      </button>
                      {(child.guardianWhatsapp || child.guardianPhone).replace(/[^\d]/g, '').length >= 8 && (
                        <a
                          href={sanitizeWhatsappUrl(
                            child.guardianWhatsapp || child.guardianPhone,
                            `السلام عليكم ولي أمر الطفل ${child.fullName} (${child.code})، نود متابعة الحالة معكم.`
                          )}
                          onClick={(e) => {
                            e.preventDefault();
                            openWhatsApp(
                              child.guardianWhatsapp || child.guardianPhone,
                              `السلام عليكم ولي أمر الطفل ${child.fullName} (${child.code})، نود متابعة الحالة معكم.`,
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
                          await archiveRecord('children', child.id);
                          await loadData();
                          await onRefreshDatabaseSummary();
                          onNotify(`تمت أرشفة ملف الطفل ${child.fullName} (${child.code}).`);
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

      {/* Tab 2: أولياء الأمور */}
      {currentTab.id === 'parents' && (
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في أولياء الأمور بالاسم أو التليفون..."
              className="w-full h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
            />
          </div>

          {filteredParents.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredParents.slice(0, visibleLimit).map((par) => (
                <article
                  key={par.id}
                  className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-1"
                >
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {par.fullName}
                  </h3>
                  <p className="text-xs text-slate-600 font-mono-tabular">
                    هاتف: {par.phone} · واتساب: {par.whatsapp}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: الأرشيف */}
      {currentTab.id === 'archive' && (
        <div className="flex flex-col gap-3">
          {archivedChildren.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {archivedChildren.slice(0, visibleLimit).map((child) => (
                <article
                  key={child.id}
                  className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {child.code} · {child.fullName}
                  </h3>
                  <p className="text-xs text-slate-600">
                    الأم: {child.motherName} · {child.guardianPhone}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChildId(child.id);
                        setProfileTab('info');
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض الملف</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreRecord('children', child.id);
                        await loadData();
                        await onRefreshDatabaseSummary();
                        onNotify(`تمت استعادة ملف الطفل ${child.fullName}.`);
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
        screenId="children"
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />

      {/* Exact Name Match Confirmation Modal */}
      {exactMatchAlert && (() => {
        const isTrueSameChild =
          exactMatchAlert.birthDate === fBirthDate &&
          normalizeArabic(exactMatchAlert.motherName) === normalizeArabic(fMotherName);
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setExactMatchAlert(null); }}
        >
            <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
              <h2 className="text-sm font-bold text-slate-900">
                {isTrueSameChild ? 'تنبيه: نفس الطفل مسجل مسبقاً' : 'تنبيه تطابق الاسم'}
              </h2>
              <p className="text-xs text-slate-700 leading-relaxed">
                {isTrueSameChild
                  ? 'هذا الطفل مسجل مسبقاً بنفس الاسم الكامل وتاريخ الميلاد واسم الأم. لا يمكن تكرار نفس الطفل مرتين، يمكنك فتح ملفه أو تعديل البيانات إن كان طفلاً آخر.'
                  : 'يوجد اسم مطابق - هل ده نفس الطفل ولا طفل تاني؟ عند الحفظ كطفل جديد سيتم تمييزه بكود خاص جديد.'}
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded p-2.5 text-xs text-slate-700 flex flex-col gap-0.5">
                <span className="font-bold full-name-display">{exactMatchAlert.fullName}</span>
                <span>
                  الكود: {exactMatchAlert.code} · الأم: {exactMatchAlert.motherName} · الميلاد:{' '}
                  {exactMatchAlert.birthDate}
                </span>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setExactMatchAlert(null)}
                  className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                >
                  {isTrueSameChild ? 'تعديل البيانات' : 'إلغاء'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = exactMatchAlert;
                    setExactMatchAlert(null);
                    setFormOpen(false);
                    setSelectedChildId(target.id);
                    setProfileTab('info');
                  }}
                  className="h-8 px-3 rounded border border-slate-200 bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800"
                >
                  نفس الطفل (فتح الملف)
                </button>
                {!isTrueSameChild && (
                  <button
                    type="button"
                    onClick={() => executePersistChild(true)}
                    className="h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    طفل جديد (حفظ بكود جديد)
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Duplicate National ID Alert Modal */}
      {duplicateNationalIdAlert && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        
          onClick={() => { setDuplicateNationalIdAlert(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-bold text-rose-800">تنبيه: الرقم القومي مسجل لطفل آخر</h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              هذا الرقم القومي مسجل لطفل آخر: {duplicateNationalIdAlert.fullName} (
              {duplicateNationalIdAlert.code}) - هل ده نفس الطفل ولا طفل تاني؟
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDuplicateNationalIdAlert(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                تعديل الرقم القومي
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = duplicateNationalIdAlert;
                  setDuplicateNationalIdAlert(null);
                  setFormOpen(false);
                  setSelectedChildId(target.id);
                  setProfileTab('info');
                }}
                className="h-8 px-3 rounded border border-slate-200 bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800"
              >
                نفس الطفل (فتح الملف)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDuplicateNationalIdAlert(null);
                  executePersistChild(false, true);
                }}
                className="h-8 px-3 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                طفل تاني (حفظ مع التنبيه)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
