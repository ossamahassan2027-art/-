import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  Edit3,
  Eye,
  FileBarChart,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  formatGregorianDate,
  formatHijriDate,
  getLocalDateKey,
  smartSearch,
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
import { computeDoctorMonthlyAccount } from '../core/financeEngine';
import type {
  AutofillConfirmationRequest,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  ReferralAgreementType,
  ReferralCalcMethod,
  ReferralCaseRecord,
  ReferralDoctorRecord,
  ReferralDoctorStatus,
  ScreenDefinition,
  SessionRecord,
  SystemSettings,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface ReferralsScreenProps {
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

const AGREEMENT_TYPES: ReferralAgreementType[] = [
  'عمولة %',
  'مبلغ ثابت',
  'مكافأة',
  'مجاناً',
];

const CALC_METHODS: ReferralCalcMethod[] = [
  'عن كل جلسة للطفل',
  'عن كل تحويل',
  'شهري مبلغ محدد',
  'مجاناً',
];

const DOCTOR_STATUSES: ReferralDoctorStatus[] = [
  'نشط',
  'منقطع',
  'انتظار',
  'إنهاء تعاون',
];

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const ReferralsScreen: React.FC<ReferralsScreenProps> = ({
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

  const [doctors, setDoctors] = useState<ReferralDoctorRecord[]>([]);
  const [referralCases, setReferralCases] = useState<ReferralCaseRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [sessionsList, setSessionsList] = useState<SessionRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [dFullName, setDFullName] = useState('');
  const [dSpecialty, setDSpecialty] = useState('');
  const [dPhone, setDPhone] = useState('');
  const [dWhatsapp, setDWhatsapp] = useState('');
  const [dAddress, setDAddress] = useState('');
  const [dAgreementType, setDAgreementType] =
    useState<ReferralAgreementType>('عمولة %');
  const [dCommissionValue, setDCommissionValue] = useState('');
  const [dCalcMethod, setDCalcMethod] =
    useState<ReferralCalcMethod>('عن كل تحويل');
  const [dStatus, setDStatus] = useState<ReferralDoctorStatus>('نشط');
  const [dNotes, setDNotes] = useState('');

  // Case logging state (Tab 2: الحالات المحولة)
  const [caseFormOpen, setCaseFormOpen] = useState(false);
  const [cDoctorId, setCDoctorId] = useState('');
  const [cChildId, setCChildId] = useState('');
  const [cDirection, setCDirection] = useState<'incoming' | 'outgoing'>('incoming');
  const [cDate, setCDate] = useState(getLocalDateKey());
  const [cNotes, setCNotes] = useState('');

  const [viewingDoctor, setViewingDoctor] = useState<ReferralDoctorRecord | null>(null);
  const [reportDoctor, setReportDoctor] = useState<ReferralDoctorRecord | null>(null);
  const [reportMonth, setReportMonth] = useState(getLocalDateKey().slice(0, 7));

  useForceCloseModals(() => {
    setViewingDoctor(null);
    setReportDoctor(null);
  });

  const loadData = useCallback(async () => {
    const [list, entitiesRows, kids, sessRows] = await Promise.all([
      getTableRecords<ReferralDoctorRecord>('referring_doctors'),
      getTableRecords<ReferralCaseRecord>('entities'),
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<SessionRecord>('sessions'),
    ]);
    setDoctors(list);
    setReferralCases(
      entitiesRows.filter((e) => e.recordType === 'referral_case' && !e.archived)
    );
    setChildrenList(kids.filter((k) => !k.archived));
    setSessionsList(sessRows.filter((s) => !s.archived));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    setSearchQuery('');
  }, [currentTab.id]);

  const activeDoctors = useMemo(() => {
    const base = doctors.filter((d) => !d.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (d) => [
      d.fullName,
      d.specialty,
      d.phone,
      d.address,
    ]).map((m) => m.item);
  }, [doctors, searchQuery]);

  const archivedDoctors = useMemo(() => {
    const base = doctors.filter((d) => d.archived);
    if (!searchQuery.trim()) return base;
    return smartSearch(base, searchQuery, (d) => [d.fullName, d.specialty, d.phone]).map(
      (m) => m.item
    );
  }, [doctors, searchQuery]);

  const currentCount =
    currentTab.id === 'doctors'
      ? activeDoctors.length
      : currentTab.id === 'archive'
        ? archivedDoctors.length
        : 0;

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

  const openNewDoctor = () => {
    setEditingDocId(null);
    setDFullName('');
    setDSpecialty('');
    setDPhone('');
    setDWhatsapp('');
    setDAddress('');
    setDAgreementType('عمولة %');
    setDCommissionValue('');
    setDCalcMethod('عن كل تحويل');
    setDStatus('نشط');
    setDNotes('');
    setFormOpen(true);
  };

  const openEditDoctor = (doc: ReferralDoctorRecord) => {
    setEditingDocId(doc.id);
    setDFullName(doc.fullName);
    setDSpecialty(doc.specialty);
    setDPhone(doc.phone);
    setDWhatsapp(doc.whatsapp);
    setDAddress(doc.address);
    setDAgreementType(doc.agreementType);
    setDCommissionValue(doc.commissionValue);
    setDCalcMethod(doc.calcMethod);
    setDStatus(doc.status);
    setDNotes(doc.notes);
    setFormOpen(true);
  };

  const handleSaveDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateTripleName(dFullName);
    if (!check.valid) {
      onNotify('اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار');
      return;
    }
    if (!dPhone.trim()) {
      onNotify('يرجى إدخال رقم التليفون.');
      return;
    }

    const now = new Date().toISOString();
    const existing = editingDocId
      ? doctors.find((d) => d.id === editingDocId)
      : undefined;

    const record: ReferralDoctorRecord = {
      id: existing?.id ?? uid('doc'),
      fullName: dFullName.trim().replace(/\s+/g, ' '),
      specialty: dSpecialty.trim(),
      phone: dPhone.trim(),
      whatsapp: dWhatsapp.trim(),
      address: dAddress.trim(),
      agreementType: dAgreementType,
      commissionValue: dCommissionValue.trim(),
      calcMethod: dCalcMethod,
      notes: dNotes.trim(),
      status: dStatus,
      incomingCasesCount: existing?.incomingCasesCount ?? null,
      outgoingCasesCount: existing?.outgoingCasesCount ?? null,
      totalCommissionDue: existing?.totalCommissionDue ?? null,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('referring_doctors', record);
    setFormOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(
      editingDocId ? 'تم تحديث بيانات الطبيب / الجهة.' : 'تمت إضافة الطبيب / الجهة بنجاح.'
    );
  };

  const formatMetric = (val: number | null) =>
    val === null || val === undefined ? '-' : String(val);

  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات الأطباء والجهات المحولة"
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

      {/* Tab 1: الأطباء والجهات المحولة */}
      {currentTab.id === 'doctors' && (
        <div className="no-print flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث ذكي في الأطباء والجهات..."
                className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
              />
            </div>

            <button
              type="button"
              onClick={openNewDoctor}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ إضافة طبيب / جهة جديدة</span>
            </button>
          </div>

          {formOpen && (
            <form
              onSubmit={handleSaveDoctor}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingDocId ? 'تعديل طبيب / جهة' : 'إضافة طبيب / جهة جديدة'}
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
                  الاسم الكامل للطبيب أو الجهة (ثلاثي على الأقل) *
                </label>
                <input
                  type="text"
                  value={dFullName}
                  onChange={(e) => setDFullName(e.target.value)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التخصص</label>
                <input
                  type="text"
                  value={dSpecialty}
                  onChange={(e) => setDSpecialty(e.target.value)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">التليفون *</label>
                <input
                  type="tel"
                  value={dPhone}
                  onChange={(e) => setDPhone(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">واتساب</label>
                <input
                  type="tel"
                  value={dWhatsapp}
                  onChange={(e) => setDWhatsapp(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">العنوان</label>
                <input
                  type="text"
                  value={dAddress}
                  onChange={(e) => setDAddress(e.target.value)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">نوع الاتفاق</label>
                <select
                  value={dAgreementType}
                  onChange={(e) =>
                    setDAgreementType(e.target.value as ReferralAgreementType)
                  }
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {AGREEMENT_TYPES.map((ag) => (
                    <option key={ag} value={ag}>
                      {ag}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  قيمة العمولة أو النسبة
                </label>
                <input
                  type="text"
                  value={dCommissionValue}
                  onChange={(e) => setDCommissionValue(e.target.value)}
                  className="h-9 px-3 text-sm font-mono-tabular border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">طريقة حساب الطبيب</label>
                <select
                  value={dCalcMethod}
                  onChange={(e) => setDCalcMethod(e.target.value as ReferralCalcMethod)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {CALC_METHODS.map((cm) => (
                    <option key={cm} value={cm}>
                      {cm}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">حالة الطبيب</label>
                <select
                  value={dStatus}
                  onChange={(e) => setDStatus(e.target.value as ReferralDoctorStatus)}
                  className="h-9 px-3 text-sm border border-slate-200 rounded-md"
                >
                  {DOCTOR_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">ملاحظات</label>
                <textarea
                  rows={2}
                  value={dNotes}
                  onChange={(e) => setDNotes(e.target.value)}
                  className="p-2.5 text-sm border border-slate-200 rounded-md"
                />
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
                  حفظ الطبيب / الجهة
                </button>
              </div>
            </form>
          )}

          {activeDoctors.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {activeDoctors.slice(0, visibleLimit).map((doc) => (
                <article
                  key={doc.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start gap-2">
                    <Activity
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: 'var(--color-primary)' }}
                    />
                    <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
                      {doc.fullName}
                    </h3>
                  </div>

                  <p className="text-xs text-slate-600 tabular-nums">
                    {doc.specialty || 'تخصص غير محدد'} · محول للمركز:{' '}
                    {formatMetric(doc.incomingCasesCount)} · محول من المركز:{' '}
                    {formatMetric(doc.outgoingCasesCount)} · العمولة المستحقة:{' '}
                    {formatMetric(doc.totalCommissionDue)} · {doc.status}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingDoctor(doc)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditDoctor(doc)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    {isRealWhatsappPhone(doc.whatsapp || doc.phone) && (
                      <a
                        href={buildWhatsappChatUrl(
                          doc.whatsapp || doc.phone,
                          `تحية طيبة د/ ${doc.fullName}، بخصوص الحالات المحولة من ${settings.centerName}.`
                        )}
                        onClick={(e) => {
                          e.preventDefault();
                          openWhatsApp(
                            doc.whatsapp || doc.phone,
                            `تحية طيبة د/ ${doc.fullName}، بخصوص الحالات المحولة من ${settings.centerName}.`,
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
                        await archiveRecord('referring_doctors', doc.id);
                        await loadData();
                        await onRefreshDatabaseSummary();
                        onNotify(`تمت أرشفة ${doc.fullName}.`);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <Archive className="w-3 h-3" />
                      <span>أرشفة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportDoctor(doc)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      <FileBarChart className="w-3 h-3" />
                      <span>تقرير الطبيب</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: الحالات المحولة */}
      {currentTab.id === 'cases' && (
        <div className="no-print flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              سجل الحالات المحولة بين الأطباء والمركز
            </span>
            <button
              type="button"
              onClick={() => {
                setCDoctorId(activeDoctors[0]?.id ?? '');
                setCChildId(childrenList[0]?.id ?? '');
                setCDirection('incoming');
                setCDate(getLocalDateKey());
                setCNotes('');
                setCaseFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ تسجيل حالة محولة</span>
            </button>
          </div>

          {caseFormOpen && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const doc = activeDoctors.find((d) => d.id === cDoctorId);
                const kid = childrenList.find((k) => k.id === cChildId);
                if (!doc || !kid) {
                  onNotify('يرجى اختيار الطبيب والطفل أولاً.');
                  return;
                }
                const now = new Date().toISOString();
                const rec: ReferralCaseRecord = {
                  id: uid('rcase'),
                  recordType: 'referral_case',
                  doctorId: doc.id,
                  doctorName: doc.fullName,
                  childId: kid.id,
                  childCode: kid.code,
                  childName: kid.fullName,
                  direction: cDirection,
                  referralDate: cDate || getLocalDateKey(),
                  notes: cNotes.trim(),
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                };
                await putTableRecord('entities', rec);

                // Update real incoming/outgoing case counters on doctor record
                const nextIn =
                  referralCases.filter((c) => c.doctorId === doc.id && c.direction === 'incoming')
                    .length + (cDirection === 'incoming' ? 1 : 0);
                const nextOut =
                  referralCases.filter((c) => c.doctorId === doc.id && c.direction === 'outgoing')
                    .length + (cDirection === 'outgoing' ? 1 : 0);
                await putTableRecord('referring_doctors', {
                  ...doc,
                  incomingCasesCount: nextIn > 0 ? nextIn : null,
                  outgoingCasesCount: nextOut > 0 ? nextOut : null,
                  updatedAt: now,
                });

                setCaseFormOpen(false);
                await loadData();
                await onRefreshDatabaseSummary();
                onNotify('تم تسجيل الحالة المحولة وتحديث سجل الطبيب.');
              }}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-bold text-slate-900">تسجيل حالة محولة</h2>
                <button
                  type="button"
                  onClick={() => setCaseFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {activeDoctors.length === 0 || childrenList.length === 0 ? (
                <p className="text-xs text-slate-600">
                  يرجى إضافة طبيب محول وطفل أولاً لتسجيل حالة محولة.
                </p>
              ) : (
                <>
                  <select
                    value={cDoctorId}
                    onChange={(e) => setCDoctorId(e.target.value)}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الطبيب / الجهة --</option>
                    {activeDoctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={cChildId}
                    onChange={(e) => setCChildId(e.target.value)}
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الطفل --</option>
                    {childrenList.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.fullName} ({k.code})
                      </option>
                    ))}
                  </select>
                  <select
                    value={cDirection}
                    onChange={(e) =>
                      setCDirection(e.target.value as 'incoming' | 'outgoing')
                    }
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  >
                    <option value="incoming">محول من الطبيب للمركز</option>
                    <option value="outgoing">محول من المركز للطبيب</option>
                  </select>
                  <input
                    type="date"
                    value={cDate}
                    onChange={(e) => setCDate(e.target.value)}
                    className="h-9 px-3 text-sm font-mono-tabular bg-white border border-slate-200 rounded-md w-48"
                  />
                  <input
                    type="text"
                    value={cNotes}
                    onChange={(e) => setCNotes(e.target.value)}
                    placeholder="ملاحظات التحويل..."
                    className="h-9 px-3 text-sm bg-white border border-slate-200 rounded-md"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCaseFormOpen(false)}
                      className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="h-8 px-4 rounded text-xs font-medium text-white"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      حفظ التحويل
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {referralCases.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {referralCases.map((rc) => (
                <article
                  key={rc.id}
                  className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-1"
                >
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {rc.childName} ({rc.childCode})
                  </h3>
                  <p className="text-xs text-slate-600 full-name-display tabular-nums">
                    الطبيب: {rc.doctorName} ·{' '}
                    {rc.direction === 'incoming'
                      ? 'محول من الطبيب للمركز'
                      : 'محول من المركز للطبيب'}{' '}
                    · {rc.referralDate}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: الأرشيف */}
      {currentTab.id === 'archive' && (
        <div className="no-print flex flex-col gap-3">
          {archivedDoctors.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {archivedDoctors.slice(0, visibleLimit).map((doc) => (
                <article
                  key={doc.id}
                  className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
                >
                  <h3 className="text-sm font-bold text-slate-900 full-name-display">
                    {doc.fullName}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {doc.specialty} · {doc.phone}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingDoctor(doc)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                    >
                      <Eye className="w-3 h-3" />
                      <span>عرض</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await restoreRecord('referring_doctors', doc.id);
                        await loadData();
                        await onRefreshDatabaseSummary();
                        onNotify(`تمت استعادة ${doc.fullName}.`);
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

      <CustomFieldsSection
        screenId="referrals"
        tabId={currentTab.id}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />

      {viewingDoctor && (() => {
        const docCases = referralCases.filter((rc) => rc.doctorId === viewingDoctor.id);
        return (
          <div
            className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setViewingDoctor(null); }}
        >
            <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-2 text-xs text-slate-700" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between border-b border-slate-100 pb-2">
                <h2 className="text-base font-bold text-slate-900 full-name-display">
                  {viewingDoctor.fullName}
                </h2>
                <button
                  type="button"
                  onClick={() => setViewingDoctor(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p>
                <strong>التخصص:</strong> {viewingDoctor.specialty || '-'} ·{' '}
                <strong>الحالة:</strong> {viewingDoctor.status}
              </p>
              <p>
                <strong>التليفون:</strong> {viewingDoctor.phone}
                {viewingDoctor.whatsapp ? ` · واتساب: ${viewingDoctor.whatsapp}` : ''}
              </p>
              {viewingDoctor.address && (
                <p>
                  <strong>العنوان:</strong> {viewingDoctor.address}
                </p>
              )}
              <p>
                <strong>نوع الاتفاق:</strong> {viewingDoctor.agreementType}
                {viewingDoctor.commissionValue ? ` (${viewingDoctor.commissionValue})` : ''} ·{' '}
                <strong>طريقة الحساب:</strong> {viewingDoctor.calcMethod}
              </p>
              <p className="tabular-nums">
                <strong>محول منه للمركز:</strong>{' '}
                {formatMetric(viewingDoctor.incomingCasesCount)} ·{' '}
                <strong>محول من المركز إليه:</strong>{' '}
                {formatMetric(viewingDoctor.outgoingCasesCount)} ·{' '}
                <strong>إجمالي العمولة المستحقة:</strong>{' '}
                {formatMetric(viewingDoctor.totalCommissionDue)}
              </p>
              {viewingDoctor.notes && (
                <p>
                  <strong>ملاحظات:</strong> {viewingDoctor.notes}
                </p>
              )}

              {/* Referred Children Log with Live Status */}
              <div className="pt-2 border-t border-slate-100 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <strong className="text-slate-900">سجل الأطفال المحولين ({docCases.length}):</strong>
                  {isRealWhatsappPhone(viewingDoctor.whatsapp || viewingDoctor.phone) && (
                    <a
                      href={buildWhatsappChatUrl(
                        viewingDoctor.whatsapp || viewingDoctor.phone,
                        `تحية طيبة د/ ${viewingDoctor.fullName}\nملخص الحالات المحولة في ${settings.centerName}:\nعدد الحالات: ${docCases.length}\n${docCases
                          .slice(0, 5)
                          .map((c) => {
                            const kidStatus =
                              childrenList.find((k) => k.id === c.childId)?.status || 'غير محدد';
                            return `- ${c.childName} (${c.childCode}) — الحالة: ${kidStatus}`;
                          })
                          .join('\n')}`
                      )}
                      onClick={(e) => {
                        e.preventDefault();
                        openWhatsApp(
                          viewingDoctor.whatsapp || viewingDoctor.phone,
                          `تحية طيبة د/ ${viewingDoctor.fullName}\nملخص الحالات المحولة في ${settings.centerName}:\nعدد الحالات: ${docCases.length}\n${docCases
                            .slice(0, 5)
                            .map((c) => {
                              const kidStatus =
                                childrenList.find((k) => k.id === c.childId)?.status || 'غير محدد';
                              return `- ${c.childName} (${c.childCode}) — الحالة: ${kidStatus}`;
                            })
                            .join('\n')}`,
                          { onNotify }
                        );
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>إرسال تقرير للطبيب</span>
                    </a>
                  )}
                </div>
                {docCases.length === 0 ? (
                  <p className="text-slate-500">لا توجد حالات محولة مسجلة بعد</p>
                ) : (
                  docCases.map((rc) => {
                    const liveKid = childrenList.find((k) => k.id === rc.childId);
                    return (
                      <div key={rc.id} className="border border-slate-200 rounded p-2 flex flex-col gap-0.5">
                        <span className="font-bold text-slate-900 full-name-display">
                          {rc.childName} ({rc.childCode})
                        </span>
                        <span className="text-slate-600 tabular-nums">
                          {rc.direction === 'incoming' ? 'محول للمركز' : 'محول للطبيب'} ·{' '}
                          {rc.referralDate} · الحالة الآن: {liveKid?.status || 'غير مسجل'}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* WYSIWYG Monthly Doctor Statement & Report Modal (Preview == Print Export 100%) */}
      {reportDoctor && (() => {
        const monthlyAccount = computeDoctorMonthlyAccount({
          doctor: reportDoctor,
          yearMonth: reportMonth,
          referralCases,
          sessions: sessionsList,
        });
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          
          onClick={() => { setReportDoctor(null); }}
        >
            <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
              <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="text-xs font-semibold text-slate-600">
                  كشف حساب وتقرير الطبيب الشهري
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="month"
                    value={reportMonth}
                    onChange={(e) => setReportMonth(e.target.value)}
                    className="h-8 px-2 text-xs font-mono-tabular border border-slate-200 rounded"
                  />
                  {isRealWhatsappPhone(reportDoctor.whatsapp || reportDoctor.phone) && (
                    <a
                      href={buildWhatsappChatUrl(
                        reportDoctor.whatsapp || reportDoctor.phone,
                        `تحية طيبة د/ ${reportDoctor.fullName}\nكشف حساب شهر ${reportMonth} — ${settings.centerName}:\nمحول للمركز: ${monthlyAccount.incomingCount}\nمحول للطبيب: ${monthlyAccount.outgoingCount}\nالمستحق: ${monthlyAccount.dueAmount !== null ? `${monthlyAccount.dueAmount} ${settings.currency}` : monthlyAccount.noteText}`
                      )}
                      onClick={(e) => {
                        e.preventDefault();
                        openWhatsApp(
                          reportDoctor.whatsapp || reportDoctor.phone,
                          `تحية طيبة د/ ${reportDoctor.fullName}\nكشف حساب شهر ${reportMonth} — ${settings.centerName}:\nمحول للمركز: ${monthlyAccount.incomingCount}\nمحول للطبيب: ${monthlyAccount.outgoingCount}\nالمستحق: ${monthlyAccount.dueAmount !== null ? `${monthlyAccount.dueAmount} ${settings.currency}` : monthlyAccount.noteText}`,
                          { onNotify }
                        );
                      }}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded border border-slate-200 bg-slate-50 text-xs text-slate-700"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إرسال واتساب</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة / تصدير</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportDoctor(null)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <article className="print-only-full flex flex-col gap-4">
                <div
                  className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2"
                  style={{ borderColor: settings.primaryColor }}
                >
                  <div className="flex items-center gap-2.5">
                    {settings.logoDataUrl && (
                      <img
                        src={settings.logoDataUrl}
                        alt={settings.centerName}
                        className="w-10 h-10 rounded object-cover border border-slate-200"
                      />
                    )}
                    <div>
                      <h2
                        className="text-sm font-bold"
                        style={{ color: settings.secondaryColor }}
                      >
                        {settings.centerName}
                      </h2>
                      <p className="text-xs text-slate-600">
                        كشف حساب الطبيب الشهري ({reportMonth})
                      </p>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    <div>{formatGregorianDate(new Date(), 'ar')}</div>
                    {settings.reportIncludeHijri && (
                      <div>{formatHijriDate(new Date(), 'ar')}</div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 text-xs text-slate-800">
                  <p className="full-name-display">
                    <strong>الطبيب / الجهة:</strong> {reportDoctor.fullName}
                  </p>
                  <p>
                    <strong>التخصص:</strong> {reportDoctor.specialty || '-'} ·{' '}
                    <strong>الاتفاق:</strong> {reportDoctor.agreementType}{' '}
                    {reportDoctor.commissionValue ? `(${reportDoctor.commissionValue})` : ''} ·{' '}
                    <strong>الحساب:</strong> {reportDoctor.calcMethod}
                  </p>
                  <p className="tabular-nums">
                    <strong>الحالات في الشهر (من الطبيب):</strong> {monthlyAccount.incomingCount} ·{' '}
                    <strong>إلى الطبيب:</strong> {monthlyAccount.outgoingCount} ·{' '}
                    <strong>الجلسات المرتبطة:</strong> {monthlyAccount.referredSessionsCount} ·{' '}
                    <strong>المستحق للشهر:</strong>{' '}
                    {monthlyAccount.dueAmount !== null
                      ? `${monthlyAccount.dueAmount} ${settings.currency}`
                      : monthlyAccount.noteText}
                  </p>
                </div>

                {monthlyAccount.casesInMonth.length === 0 ? (
                  <div className="border border-slate-200 rounded p-6 text-center text-xs text-slate-600">
                    لا توجد بيانات مسجلة بعد في هذا الشهر
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 text-xs">
                    {monthlyAccount.casesInMonth.map((c) => {
                      const kidStatus =
                        childrenList.find((k) => k.id === c.childId)?.status || 'غير مسجل';
                      return (
                        <div key={c.id} className="border border-slate-200 rounded p-2 tabular-nums">
                          <strong>{c.childName}</strong> ({c.childCode}) ·{' '}
                          {c.direction === 'incoming' ? 'محول للمركز' : 'محول للطبيب'} ·{' '}
                          {c.referralDate} · الحالة: {kidStatus}
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
