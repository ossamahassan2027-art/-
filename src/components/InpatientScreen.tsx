import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BedDouble,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  formatGregorianDate,
  formatHijriDate,
  getLocalDateKey,
  smartSearch,
} from '../core/arabicUtils';
import { getTableRecords, putTableRecord } from '../core/database';
import { useForceCloseModals } from '../core/modalManager';
import { buildWhatsappChatUrl, isRealWhatsappPhone, openWhatsApp } from '../core/notificationsEngine';
import { formatTimeArabic, timeToMinutes } from '../core/sessionEngine';
import type {
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CenterRoomRecord,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  EmployeeRecord,
  InpatientScheduleItem,
  InpatientStayRecord,
  InpatientVisitItem,
  PlanSpecialty,
  ScreenDefinition,
  SessionRecord,
  SystemSettings,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface InpatientScreenProps {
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

const INPATIENT_SPECIALTIES: PlanSpecialty[] = [
  'تخاطب',
  'تنمية مهارات',
  'تكامل حسي',
  'علاج وظيفي',
  'تأهيل حركي',
  'إرشاد نفسي',
];

const DAILY_ACTIVITY_TYPES: InpatientScheduleItem['activityType'][] = [
  'وجبة',
  'نشاط',
  'رعاية',
  'راحة',
];

const PAGE_SIZE = 20;

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function intervalsCollide(startA: number, durA: number, startB: number, durB: number): boolean {
  const endA = startA + durA;
  const endB = startB + durB;
  return startA < endB && startB < endA;
}

export const InpatientScreen: React.FC<InpatientScreenProps> = ({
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

  const [stays, setStays] = useState<InpatientStayRecord[]>([]);
  const [rooms, setRooms] = useState<CenterRoomRecord[]>([]);
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [selectedMapRoom, setSelectedMapRoom] = useState<CenterRoomRecord | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Add/Edit Stay Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingStayId, setEditingStayId] = useState<string | null>(null);
  const [fChildId, setFChildId] = useState('');
  const [fStartDate, setFStartDate] = useState(() => getLocalDateKey());
  const [fExpectedEndDate, setFExpectedEndDate] = useState('');
  const [fRoomNumber, setFRoomNumber] = useState('');
  const [fSupervisorId, setFSupervisorId] = useState('');
  const [fServices, setFServices] = useState<PlanSpecialty[]>([]);
  const [fHasOtherService, setFHasOtherService] = useState(false);
  const [fOtherServiceText, setFOtherServiceText] = useState('');
  const [fMonthlyPrice, setFMonthlyPrice] = useState('');
  const paymentMethodLabels = useMemo(() => {
    const enabled = (settings.paymentMethods || []).filter((m) => m.enabled).map((m) => m.label);
    return enabled.length > 0 ? enabled : ['نقدي', 'تحويل بنكي'];
  }, [settings.paymentMethods]);

  const [fPaymentMethod, setFPaymentMethod] = useState<string>(
    settings.paymentMethods?.find((m) => m.enabled)?.label || 'نقدي'
  );
  const [fNotes, setFNotes] = useState('');

  // View Stay, Visits Log, Today Report & Daily Schedule Modal
  const [viewingStayId, setViewingStayId] = useState<string | null>(null);
  const [scheduleDate, setScheduleDate] = useState(() => getLocalDateKey());
  const [schedTime, setSchedTime] = useState('10:00');
  const [schedDuration, setSchedDuration] = useState('30');
  const [schedType, setSchedType] =
    useState<InpatientScheduleItem['activityType']>('وجبة');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedNotes, setSchedNotes] = useState('');

  const [visitFormOpen, setVisitFormOpen] = useState(false);
  const [vVisitorName, setVVisitorName] = useState('');
  const [vRelation, setVRelation] = useState('');
  const [vDate, setVDate] = useState(() => getLocalDateKey());
  const [vEntryTime, setVEntryTime] = useState('12:00');
  const [vExitTime, setVExitTime] = useState('13:00');
  const [vNotes, setVNotes] = useState('');
  const [showTodayReportPanel, setShowTodayReportPanel] = useState(false);

  // End Stay & Closing Report Modal
  const [endingStay, setEndingStay] = useState<InpatientStayRecord | null>(null);
  const [closingReportText, setClosingReportText] = useState('');

  useForceCloseModals(() => {
    setViewingStayId(null);
    setEndingStay(null);
  });

  const loadData = useCallback(async () => {
    const [entRows, kidsRows, empRows, sessRows] = await Promise.all([
      getTableRecords<BaseEntityRecord>('entities'),
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<EmployeeRecord>('employees'),
      getTableRecords<SessionRecord>('sessions'),
    ]);
    setStays(
      (entRows as unknown as InpatientStayRecord[])
        .filter((r) => r.recordType === 'inpatient_stay')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
    setRooms(
      (entRows as unknown as CenterRoomRecord[]).filter(
        (r) => r.recordType === 'center_room' && !r.archived
      )
    );
    setChildrenList(kidsRows.filter((k) => !k.archived));
    setEmployees(empRows.filter((e) => !e.archived));
    setSessions(sessRows.filter((s) => !s.archived));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [currentTab.id, searchQuery]);

  const activeStays = useMemo(() => {
    const list = stays.filter((s) => !s.archived && s.status === 'مقيم حالياً');
    return searchQuery.trim()
      ? smartSearch(list, searchQuery, (s) => [
          s.childName,
          s.childCode,
          s.roomNumber,
          s.supervisorName,
          s.includedServices.join(' '),
        ]).map((m) => m.item)
      : list;
  }, [stays, searchQuery]);

  const endedStays = useMemo(() => {
    const list = stays.filter((s) => s.archived || s.status === 'انتهت الإقامة');
    return searchQuery.trim()
      ? smartSearch(list, searchQuery, (s) => [
          s.childName,
          s.childCode,
          s.roomNumber,
          s.supervisorName,
          s.closingReportText || '',
        ]).map((m) => m.item)
      : list;
  }, [stays, searchQuery]);

  const activeCount = currentTab.id === 'stays' ? activeStays.length : endedStays.length;

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || visibleLimit >= activeCount) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, activeCount));
        }
      },
      { rootMargin: '120px' }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [visibleLimit, activeCount]);

  const viewingStay = useMemo(
    () => stays.find((s) => s.id === viewingStayId) ?? null,
    [stays, viewingStayId]
  );

  const openNewForm = () => {
    setEditingStayId(null);
    setFChildId(childrenList[0]?.id ?? '');
    setFStartDate(getLocalDateKey());
    setFExpectedEndDate('');
    setFRoomNumber('');
    setFSupervisorId(employees[0]?.id ?? '');
    setFServices([]);
    setFHasOtherService(false);
    setFOtherServiceText('');
    setFMonthlyPrice('');
    setFPaymentMethod(paymentMethodLabels[0] || 'نقدي');
    setFNotes('');
    setFormOpen(true);
  };

  const openEditForm = (stay: InpatientStayRecord) => {
    setEditingStayId(stay.id);
    setFChildId(stay.childId);
    setFStartDate(stay.startDate);
    setFExpectedEndDate(stay.expectedEndDate || '');
    setFRoomNumber(stay.roomNumber);
    setFSupervisorId(stay.supervisorId);
    setFServices(stay.includedServices ?? []);
    setFHasOtherService(Boolean(stay.otherServicesText));
    setFOtherServiceText(stay.otherServicesText || '');
    setFMonthlyPrice(stay.monthlyPrice !== null ? String(stay.monthlyPrice) : '');
    setFPaymentMethod(stay.paymentMethod || paymentMethodLabels[0] || 'نقدي');
    setFNotes(stay.notes || '');
    setFormOpen(true);
  };

  const handleToggleService = (sp: PlanSpecialty) => {
    setFServices((prev) =>
      prev.includes(sp) ? prev.filter((item) => item !== sp) : [...prev, sp]
    );
  };

  const handleSaveStay = async (e: React.FormEvent) => {
    e.preventDefault();
    const kid = childrenList.find((c) => c.id === fChildId);
    if (!kid) {
      onNotify('يرجى اختيار الطفل أولاً.');
      return;
    }
    const sup = employees.find((emp) => emp.id === fSupervisorId);
    if (!sup) {
      onNotify('يرجى اختيار المشرف المسؤول من قائمة الموظفين.');
      return;
    }
    if (!fRoomNumber.trim()) {
      onNotify('يرجى تحديد رقم الغرفة.');
      return;
    }

    const existing = editingStayId ? stays.find((s) => s.id === editingStayId) : undefined;
    const now = new Date().toISOString();
    const priceNum = fMonthlyPrice.trim() ? Number(fMonthlyPrice) : null;

    const record: InpatientStayRecord = {
      id: existing?.id ?? uid('inp'),
      recordType: 'inpatient_stay',
      childId: kid.id,
      childCode: kid.code,
      childName: kid.fullName,
      startDate: fStartDate || getLocalDateKey(),
      expectedEndDate: fExpectedEndDate.trim(),
      roomNumber: fRoomNumber.trim(),
      supervisorId: sup.id,
      supervisorName: sup.fullName,
      includedServices: fServices,
      otherServicesText: fHasOtherService ? fOtherServiceText.trim() : '',
      monthlyPrice: priceNum !== null && Number.isFinite(priceNum) ? priceNum : null,
      paymentMethod: fPaymentMethod,
      notes: fNotes.trim(),
      dailyScheduleItems: existing?.dailyScheduleItems ?? [],
      visits: existing?.visits ?? [],
      status: existing?.status ?? 'مقيم حالياً',
      closingReportText: existing?.closingReportText,
      endedAt: existing?.endedAt,
      archived: existing?.archived ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await putTableRecord('entities', record);
    setFormOpen(false);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(
      editingStayId
        ? `تم تحديث بيانات الإقامة الداخلية للطفل ${kid.fullName}.`
        : `تم تسجيل الإقامة الداخلية للطفل ${kid.fullName} (غرفة ${record.roomNumber}).`
    );
  };

  // Daily schedule builder for the viewed stay (merges real therapy sessions + care/meal items)
  const dailyTimeline = useMemo(() => {
    if (!viewingStay) return [];
    const childSessions = sessions
      .filter(
        (s) =>
          s.childId === viewingStay.childId &&
          s.sessionDate === scheduleDate &&
          s.status !== 'إلغاء'
      )
      .map((s) => ({
        id: s.id,
        source: 'session' as const,
        startTime: s.sessionTime,
        durationMinutes: Number(s.durationMinutes) || settings.defaultSessionDuration || 45,
        categoryLabel: `جلسة ${s.specialty}`,
        title: `جلسة مع الأخصائي ${s.specialistName}`,
        status: s.status,
        notes: s.notes,
      }));

    const stayCareItems = (viewingStay.dailyScheduleItems ?? [])
      .filter((item) => item.date === scheduleDate)
      .map((item) => ({
        id: item.id,
        source: 'care' as const,
        startTime: item.startTime,
        durationMinutes: item.durationMinutes,
        categoryLabel: item.activityType,
        title: item.title,
        status: 'مجدول',
        notes: item.notes || '',
      }));

    return [...childSessions, ...stayCareItems].sort(
      (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
    );
  }, [viewingStay, sessions, scheduleDate, settings.defaultSessionDuration]);

  const handleAddDailyItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewingStay) return;
    if (!schedTitle.trim()) {
      onNotify('يرجى كتابة عنوان النشاط أو الرعاية.');
      return;
    }
    const newStart = timeToMinutes(schedTime);
    const newDur = Math.max(10, Number(schedDuration) || 30);
    if (newStart < 0) {
      onNotify('يرجى إدخال وقت صحيح.');
      return;
    }

    // Check overlap against both child's therapy sessions AND existing care/meal slots on that day
    const conflict = dailyTimeline.find((entry) =>
      intervalsCollide(newStart, newDur, timeToMinutes(entry.startTime), entry.durationMinutes)
    );

    if (conflict) {
      onNotify(
        `يوجد تداخل في المواعيد مع "${conflict.categoryLabel}: ${conflict.title}" الساعة ${formatTimeArabic(
          conflict.startTime
        )} - اختر وقتاً آخر.`
      );
      return;
    }

    const newItem: InpatientScheduleItem = {
      id: uid('isched'),
      date: scheduleDate,
      startTime: schedTime,
      durationMinutes: newDur,
      activityType: schedType,
      title: schedTitle.trim(),
      notes: schedNotes.trim(),
    };

    const updated: InpatientStayRecord = {
      ...viewingStay,
      dailyScheduleItems: [...(viewingStay.dailyScheduleItems ?? []), newItem],
      updatedAt: new Date().toISOString(),
    };

    await putTableRecord('entities', updated);
    setSchedTitle('');
    setSchedNotes('');
    await loadData();
    onNotify('تمت إضافة البند للجدول اليومي للإقامة الداخلية.');
  };

  const handleDeleteDailyItem = async (itemId: string) => {
    if (!viewingStay) return;
    const updated: InpatientStayRecord = {
      ...viewingStay,
      dailyScheduleItems: (viewingStay.dailyScheduleItems ?? []).filter((i) => i.id !== itemId),
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('entities', updated);
    await loadData();
    onNotify('تمت إزالة البند من الجدول اليومي.');
  };

  const handleAddVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewingStay) return;
    if (!vVisitorName.trim() || !vRelation.trim()) {
      onNotify('يرجى إدخال اسم الزائر وصلة القرابة.');
      return;
    }
    const visit: InpatientVisitItem = {
      id: uid('visit'),
      visitorName: vVisitorName.trim(),
      relation: vRelation.trim(),
      visitDate: vDate || getLocalDateKey(),
      entryTime: vEntryTime || '',
      exitTime: vExitTime || '',
      notes: vNotes.trim(),
    };
    const updated: InpatientStayRecord = {
      ...viewingStay,
      visits: [visit, ...(viewingStay.visits ?? [])],
      updatedAt: new Date().toISOString(),
    };
    await putTableRecord('entities', updated);
    setVVisitorName('');
    setVRelation('');
    setVNotes('');
    setVisitFormOpen(false);
    await loadData();
    onNotify('تم تسجيل الزيارة في سجل زيارات الطفل.');
  };

  const buildTodayStaySummaryText = useCallback(
    (stay: InpatientStayRecord) => {
      const todayKey = getLocalDateKey();
      const todaySessions = sessions.filter(
        (s) => s.childId === stay.childId && s.sessionDate === todayKey && s.status !== 'إلغاء'
      );
      const todayCare = (stay.dailyScheduleItems ?? []).filter((item) => item.date === todayKey);
      const todayVisits = (stay.visits ?? []).filter((v) => v.visitDate === todayKey);

      const lines = [
        `${settings.centerName} — تقرير اليوم للإقامة الداخلية (${todayKey})`,
        `الطفل: ${stay.childName} (${stay.childCode}) · الغرفة: ${stay.roomNumber} · المشرف: ${stay.supervisorName}`,
        todaySessions.length > 0
          ? `الجلسات اليوم: ${todaySessions
              .map((s) => `${formatTimeArabic(s.sessionTime)} ${s.specialty} (${s.status})`)
              .join(' | ')}`
          : 'الجلسات اليوم: لا توجد جلسات مجدولة اليوم',
        todayCare.length > 0
          ? `الرعاية والوجبات والأنشطة: ${todayCare
              .map((c) => `${formatTimeArabic(c.startTime)} ${c.activityType}: ${c.title}`)
              .join(' | ')}`
          : 'الرعاية والوجبات: لا توجد بنود مسجلة اليوم',
        todayVisits.length > 0
          ? `الزيارات اليوم: ${todayVisits.map((v) => `${v.visitorName} (${v.relation})`).join(' · ')}`
          : 'الزيارات اليوم: لا توجد زيارات مسجلة اليوم',
      ];
      if (stay.notes) lines.push(`ملاحظات عامة: ${stay.notes}`);
      return lines.join('\n');
    },
    [sessions, settings.centerName]
  );

  const handleConfirmEndStay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!endingStay) return;
    if (!closingReportText.trim()) {
      onNotify('يرجى كتابة التقرير الختامي للإقامة الداخلية قبل الإنهاء.');
      return;
    }

    const now = new Date().toISOString();
    const updatedStay: InpatientStayRecord = {
      ...endingStay,
      status: 'انتهت الإقامة',
      archived: true,
      endedAt: getLocalDateKey(),
      closingReportText: closingReportText.trim(),
      updatedAt: now,
    };
    await putTableRecord('entities', updatedStay);

    // Update child status in 'children' table to 'أنهى برامجه'
    const allKids = await getTableRecords<ChildProfileRecord>('children');
    const matchedKid = allKids.find((k) => k.id === endingStay.childId);
    if (matchedKid) {
      await putTableRecord('children', {
        ...matchedKid,
        status: 'أنهى برامجه',
        updatedAt: now,
      });
    }

    setEndingStay(null);
    setClosingReportText('');
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(
      `تم إنهاء الإقامة الداخلية وحفظ التقرير الختامي وتحديث حالة الطفل ${endingStay.childName} إلى (أنهى برامجه).`
    );
  };

  const handleRestoreStay = async (stay: InpatientStayRecord) => {
    const now = new Date().toISOString();
    await putTableRecord('entities', {
      ...stay,
      status: 'مقيم حالياً',
      archived: false,
      updatedAt: now,
    } as InpatientStayRecord);
    await loadData();
    await onRefreshDatabaseSummary();
    onNotify(`تمت إعادة تفعيل الإقامة للطفل ${stay.childName}.`);
  };

  const renderStayCard = (stay: InpatientStayRecord, isArchive: boolean) => (
    <article
      key={stay.id}
      className="w-full bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <BedDouble
            className="w-4 h-4 mt-0.5 shrink-0"
            style={{ color: 'var(--color-primary)' }}
          />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 full-name-display leading-relaxed">
              {stay.childName}{' '}
              <span className="text-xs font-mono-tabular font-normal text-slate-500">
                ({stay.childCode})
              </span>
            </h3>
          </div>
        </div>
        <span className="text-[11px] font-medium text-slate-700 shrink-0">{stay.status}</span>
      </div>

      <p className="text-xs text-slate-600 full-name-display tabular-nums">
        غرفة: {stay.roomNumber} · المشرف: {stay.supervisorName} · الدخول: {stay.startDate}
        {stay.expectedEndDate ? ` · الخروج المتوقع: ${stay.expectedEndDate}` : ''}
        {stay.monthlyPrice !== null ? ` · ${stay.monthlyPrice} ${settings.currency}/شهر` : ''}
      </p>

      {(stay.includedServices.length > 0 || stay.otherServicesText) && (
        <p className="text-xs text-slate-500">
          البرامج:{' '}
          {[
            ...stay.includedServices,
            ...(stay.otherServicesText ? [stay.otherServicesText] : []),
          ].join(' · ')}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => {
            setViewingStayId(stay.id);
            setScheduleDate(getLocalDateKey());
            setShowTodayReportPanel(false);
          }}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium text-white"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          <Eye className="w-3 h-3" />
          <span>عرض والجدول اليومي</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewingStayId(stay.id);
            setScheduleDate(getLocalDateKey());
            setShowTodayReportPanel(true);
          }}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs text-teal-900"
        >
          <ClipboardList className="w-3 h-3" />
          <span>تقرير اليوم</span>
        </button>

        {!isArchive && (
          <>
            <button
              type="button"
              onClick={() => openEditForm(stay)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
            >
              <Edit3 className="w-3 h-3" />
              <span>تعديل</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEndingStay(stay);
                setClosingReportText(
                  `أتم الطفل ${stay.childName} (${stay.childCode}) فترة الإقامة الداخلية بنجاح في الغرفة ${stay.roomNumber} تحت إشراف ${stay.supervisorName}.`
                );
              }}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>إنهاء إقامة</span>
            </button>
          </>
        )}

        {isArchive && (
          <button
            type="button"
            onClick={() => handleRestoreStay(stay)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
          >
            <RotateCcw className="w-3 h-3" />
            <span>إعادة فتح</span>
          </button>
        )}
      </div>
    </article>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Header & Tabs */}
      <div className="no-print flex flex-col gap-1 border-b border-slate-200 pb-3">
        <h1 className="text-lg font-bold text-slate-900 full-name-display">{screen.label}</h1>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pt-2"
          role="tablist"
          aria-label="تبويبات الإقامة الداخلية"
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

      {/* Top Search + Add Button */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم الطفل، الكود، رقم الغرفة، أو المشرف..."
            className="w-full h-9 pr-8 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-md"
          />
        </div>

        {currentTab.id === 'stays' && (
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded text-xs font-medium text-white whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ إضافة حالة إقامة داخلية جديدة</span>
          </button>
        )}
      </div>

      {/* Center Rooms Map */}
      {currentTab.id === 'stays' && (
        <section className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-teal-700" />
              <span>خريطة الغرف وحالة الإشغال</span>
            </h2>
            <span className="text-[11px] text-slate-500">
              {rooms.length > 0 ? `${rooms.length} غرفة مسجلة` : 'تُضاف الغرف من شاشة الإعدادات'}
            </span>
          </div>

          {rooms.length === 0 ? (
            <p className="text-slate-500">لا توجد غرف مسجلة بعد — يمكن إضافة غرف المركز من تبويب التشغيل في الإعدادات.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {rooms.map((rm) => {
                const linkedStay = stays.find(
                  (st) => !st.archived && st.status === 'مقيم حالياً' && st.roomNumber === rm.roomNumber
                );
                const effectiveStatus = linkedStay ? 'مشغولة' : rm.status;
                const badgeCls =
                  effectiveStatus === 'فاضية'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : effectiveStatus === 'مشغولة'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200';
                return (
                  <div
                    key={rm.id}
                    className="border border-slate-200 rounded-md p-3 flex flex-col gap-1.5 bg-slate-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {rm.roomNumber} — {rm.name}
                      </span>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${badgeCls}`}>
                        {effectiveStatus}
                      </span>
                    </div>
                    <p className="text-slate-600">التخصص: {rm.specialty || 'عام'}</p>
                    {linkedStay ? (
                      <p className="text-slate-700 full-name-display">
                        المقيم: {linkedStay.childName} · المشرف: {linkedStay.supervisorName}
                      </p>
                    ) : rm.currentChildName ? (
                      <p className="text-slate-700 full-name-display">
                        الطفل الحالي: {rm.currentChildName}
                      </p>
                    ) : null}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedMapRoom(rm)}
                        className="text-[11px] text-teal-700 font-medium hover:underline"
                      >
                        عرض تفاصيل الغرفة
                      </button>
                      {linkedStay && (
                        <button
                          type="button"
                          onClick={() => {
                            setViewingStayId(linkedStay.id);
                            setShowTodayReportPanel(false);
                          }}
                          className="text-[11px] text-slate-700 font-medium hover:underline"
                        >
                          ملف المقيم
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {selectedMapRoom && (
            <div className="border border-teal-200 bg-teal-50/40 rounded-md p-3 flex items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="font-bold text-slate-900">
                  تفاصيل الغرفة {selectedMapRoom.roomNumber}: {selectedMapRoom.name}
                </span>
                <span className="text-slate-700">
                  التخصص: {selectedMapRoom.specialty || 'غير محدد'} · الحالة المسجلة: {selectedMapRoom.status}
                </span>
                {selectedMapRoom.notes && (
                  <span className="text-slate-600">ملاحظات: {selectedMapRoom.notes}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedMapRoom(null)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* Add / Edit Stay Form */}
      {formOpen && (
        <form
          onSubmit={handleSaveStay}
          className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">
              {editingStayId ? 'تعديل حالة إقامة داخلية' : 'إضافة حالة إقامة داخلية جديدة'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {childrenList.length === 0 || employees.length === 0 ? (
            <p className="text-xs text-slate-600">
              يرجى إضافة ملف طفل وموظف (مشرف) على الأقل قبل تسجيل حالة إقامة داخلية.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">الطفل *</label>
                  <select
                    value={fChildId}
                    onChange={(e) => setFChildId(e.target.value)}
                    className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر الطفل --</option>
                    {childrenList.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.fullName} ({k.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">المشرف المسؤول *</label>
                  <select
                    value={fSupervisorId}
                    onChange={(e) => setFSupervisorId(e.target.value)}
                    className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                    required
                  >
                    <option value="">-- اختر المشرف من الموظفين --</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.jobTitle})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">تاريخ الدخول *</label>
                  <input
                    type="date"
                    value={fStartDate}
                    onChange={(e) => setFStartDate(e.target.value)}
                    className="h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">تاريخ الخروج المتوقع</label>
                  <input
                    type="date"
                    value={fExpectedEndDate}
                    onChange={(e) => setFExpectedEndDate(e.target.value)}
                    className="h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">الغرفة *</label>
                  <input
                    type="text"
                    list="inpatient-rooms-list"
                    value={fRoomNumber}
                    onChange={(e) => setFRoomNumber(e.target.value)}
                    placeholder="مثال: غرفة 102"
                    className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                    required
                  />
                  {rooms.length > 0 && (
                    <datalist id="inpatient-rooms-list">
                      {rooms.map((rm) => (
                        <option key={rm.id} value={rm.roomNumber}>
                          {rm.name} ({rm.status})
                        </option>
                      ))}
                    </datalist>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700">
                  التخصصات والبرامج المشمولة في الإقامة
                </label>
                <div className="flex flex-wrap gap-3">
                  {INPATIENT_SPECIALTIES.map((sp) => (
                    <label
                      key={sp}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={fServices.includes(sp)}
                        onChange={() => handleToggleService(sp)}
                      />
                      <span>{sp}</span>
                    </label>
                  ))}
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fHasOtherService}
                      onChange={(e) => setFHasOtherService(e.target.checked)}
                    />
                    <span>أخرى</span>
                  </label>
                </div>
                {fHasOtherService && (
                  <input
                    type="text"
                    value={fOtherServiceText}
                    onChange={(e) => setFOtherServiceText(e.target.value)}
                    placeholder="اكتب البرامج أو الخدمات الأخرى..."
                    className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">
                    السعر الشهري ({settings.currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={fMonthlyPrice}
                    onChange={(e) => setFMonthlyPrice(e.target.value)}
                    className="h-9 px-3 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-slate-700">طريقة الدفع</label>
                  <select
                    value={fPaymentMethod}
                    onChange={(e) => setFPaymentMethod(e.target.value)}
                    className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-md"
                  >
                    {paymentMethodLabels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-700">ملاحظات الإقامة</label>
                <textarea
                  rows={2}
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  className="p-2.5 text-xs bg-white border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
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
                  {editingStayId ? 'حفظ التعديلات' : 'تسجيل الإقامة'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* List */}
      {currentTab.id === 'stays' && (
        <div className="no-print flex flex-col gap-3">
          {activeStays.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            activeStays.slice(0, visibleLimit).map((stay) => renderStayCard(stay, false))
          )}
        </div>
      )}

      {currentTab.id === 'archive' && (
        <div className="no-print flex flex-col gap-3">
          {endedStays.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-slate-600">لا توجد بيانات مسجلة بعد</p>
            </div>
          ) : (
            endedStays.slice(0, visibleLimit).map((stay) => renderStayCard(stay, true))
          )}
        </div>
      )}

      {activeCount > visibleLimit && (
        <div ref={loadMoreRef} className="no-print py-3 text-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, activeCount))}
            className="h-8 px-4 rounded border border-slate-200 bg-white text-xs text-slate-700"
          >
            عرض المزيد
          </button>
        </div>
      )}

      <div className="no-print">
        <CustomFieldsSection
          screenId="inpatient"
          tabId={currentTab.id}
          customFields={customFields}
          customFieldValues={customFieldValues}
          onAddCustomField={onAddCustomField}
          onUpdateCustomFieldValue={onUpdateCustomFieldValue}
          onRequestAutofillConfirm={onRequestAutofillConfirm}
          onNotify={onNotify}
        />
      </div>

      {/* View Stay & Daily Inpatient Schedule Modal */}
      {viewingStay && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تفاصيل الإقامة والجدول اليومي"
        
          onClick={() => { setViewingStayId(null); }}
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900 full-name-display">
                ملف الإقامة الداخلية: {viewingStay.childName} ({viewingStay.childCode})
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                >
                  <Printer className="w-3 h-3" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingStayId(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-3 flex flex-col gap-1 text-xs text-slate-700">
              <p>
                <strong>المركز:</strong> {settings.centerName} ·{' '}
                <strong>الغرفة:</strong> {viewingStay.roomNumber} ·{' '}
                <strong>المشرف:</strong> {viewingStay.supervisorName}
              </p>
              <p>
                <strong>تاريخ الدخول:</strong> {viewingStay.startDate} ·{' '}
                <strong>تاريخ الخروج المتوقع:</strong>{' '}
                {viewingStay.expectedEndDate || 'غير محدد'} ·{' '}
                <strong>الحالة:</strong> {viewingStay.status}
              </p>
              <p>
                <strong>البرامج المشمولة:</strong>{' '}
                {[
                  ...viewingStay.includedServices,
                  ...(viewingStay.otherServicesText ? [viewingStay.otherServicesText] : []),
                ].join(' · ') || 'غير محدد'}
              </p>
              {viewingStay.monthlyPrice !== null && (
                <p>
                  <strong>السعر الشهري:</strong> {viewingStay.monthlyPrice} {settings.currency} (
                  {viewingStay.paymentMethod})
                </p>
              )}
              {viewingStay.notes && (
                <p>
                  <strong>ملاحظات:</strong> {viewingStay.notes}
                </p>
              )}
              {viewingStay.closingReportText && (
                <div className="mt-2 pt-2 border-t border-slate-200">
                  <p className="font-bold text-slate-900">التقرير الختامي للإقامة:</p>
                  <p className="mt-0.5 leading-relaxed">{viewingStay.closingReportText}</p>
                  {viewingStay.endedAt && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      تاريخ الإنهاء: {viewingStay.endedAt} ({formatGregorianDate(new Date(viewingStay.endedAt))} /{' '}
                      {formatHijriDate(new Date(viewingStay.endedAt))})
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Daily Schedule Section */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <CalendarClock className="w-4 h-4 text-slate-600" />
                  <span>الجدول اليومي للإقامة (الجلسات + الرعاية والوجبات)</span>
                </h3>
                <input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="h-8 px-2.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                />
              </div>

              {dailyTimeline.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  لا توجد بنود أو جلسات مسجلة في هذا اليوم ({scheduleDate}).
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {dailyTimeline.map((item) => (
                    <div
                      key={item.id}
                      className="border border-slate-200 rounded-md p-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="font-bold text-slate-900">
                          {formatTimeArabic(item.startTime)} ({item.durationMinutes} د) —{' '}
                          {item.categoryLabel}: {item.title}
                        </span>
                        {item.notes && <span className="text-slate-500">{item.notes}</span>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-slate-500">{item.status}</span>
                        {item.source === 'care' && viewingStay.status === 'مقيم حالياً' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteDailyItem(item.id)}
                            className="no-print text-rose-600 hover:text-rose-800 p-1"
                            title="حذف البند"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add Care/Meal/Activity slot with conflict prevention */}
              {viewingStay.status === 'مقيم حالياً' && (
                <form
                  onSubmit={handleAddDailyItem}
                  className="no-print border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-2"
                >
                  <p className="text-xs font-bold text-slate-800">
                    إضافة بند رعاية / وجبة / نشاط للجدول اليومي (مع منع التداخل مع الجلسات)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="time"
                      value={schedTime}
                      onChange={(e) => setSchedTime(e.target.value)}
                      className="h-8 px-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded"
                      required
                    />
                    <select
                      value={schedDuration}
                      onChange={(e) => setSchedDuration(e.target.value)}
                      className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                    >
                      <option value="20">20 دقيقة</option>
                      <option value="30">30 دقيقة</option>
                      <option value="45">45 دقيقة</option>
                      <option value="60">60 دقيقة</option>
                    </select>
                    <select
                      value={schedType}
                      onChange={(e) =>
                        setSchedType(
                          e.target.value as InpatientScheduleItem['activityType']
                        )
                      }
                      className="h-8 px-2 text-xs bg-white border border-slate-200 rounded"
                    >
                      {DAILY_ACTIVITY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={schedTitle}
                    onChange={(e) => setSchedTitle(e.target.value)}
                    placeholder="الوصف (مثال: وجبة الغداء / وقت استراحة / نشاط حركي)..."
                    className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                    required
                  />
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={schedNotes}
                      onChange={(e) => setSchedNotes(e.target.value)}
                      placeholder="ملاحظات إضافية..."
                      className="flex-1 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded text-xs font-medium text-white shrink-0"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      إضافة للجدول
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Today Report for Parent WhatsApp */}
            <div className="border-t border-slate-200 pt-3 flex flex-col gap-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowTodayReportPanel((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 font-bold"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>{showTodayReportPanel ? 'إخفاء تقرير اليوم' : 'عرض تقرير اليوم للإرسال لولي الأمر'}</span>
                </button>
                {(() => {
                  const kid = childrenList.find((c) => c.id === viewingStay.childId);
                  const phone = kid?.guardianWhatsapp || kid?.guardianPhone || '';
                  const summary = buildTodayStaySummaryText(viewingStay);
                  return isRealWhatsappPhone(phone) ? (
                    <a
                      href={buildWhatsappChatUrl(phone, summary)}
                      onClick={(e) => {
                        e.preventDefault();
                        openWhatsApp(phone, summary, { onNotify });
                      }}
                      className="no-print inline-flex items-center gap-1.5 h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>إرسال تقرير اليوم واتساب لولي الأمر</span>
                    </a>
                  ) : (
                    <span className="text-[11px] text-slate-500">لا يوجد رقم واتساب لولي الأمر</span>
                  );
                })()}
              </div>
              {showTodayReportPanel && (
                <pre className="bg-slate-50 border border-slate-200 rounded p-3 whitespace-pre-wrap font-sans text-xs text-slate-800 leading-relaxed">
                  {buildTodayStaySummaryText(viewingStay)}
                </pre>
              )}
            </div>

            {/* Visits Log Section (سجل الزيارات + + تسجيل زيارة) */}
            <div className="border-t border-slate-200 pt-3 flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-teal-700" />
                  <span>سجل الزيارات ({(viewingStay.visits ?? []).length})</span>
                </h3>
                {viewingStay.status === 'مقيم حالياً' && (
                  <button
                    type="button"
                    onClick={() => setVisitFormOpen((prev) => !prev)}
                    className="no-print inline-flex items-center gap-1 h-7 px-2.5 rounded text-white font-medium"
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ تسجيل زيارة</span>
                  </button>
                )}
              </div>

              {visitFormOpen && (
                <form
                  onSubmit={handleAddVisit}
                  className="no-print border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={vVisitorName}
                      onChange={(e) => setVVisitorName(e.target.value)}
                      placeholder="اسم الزائر *"
                      className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                      required
                    />
                    <input
                      type="text"
                      value={vRelation}
                      onChange={(e) => setVRelation(e.target.value)}
                      placeholder="صلة القرابة (الأب / الأم / العم...) *"
                      className="h-8 px-2.5 rounded border border-slate-200 bg-white"
                      required
                    />
                    <input
                      type="date"
                      value={vDate}
                      onChange={(e) => setVDate(e.target.value)}
                      className="h-8 px-2.5 rounded border border-slate-200 bg-white font-mono-tabular"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={vEntryTime}
                        onChange={(e) => setVEntryTime(e.target.value)}
                        aria-label="وقت الدخول"
                        className="flex-1 h-8 px-2 rounded border border-slate-200 bg-white font-mono-tabular"
                      />
                      <span className="text-slate-500">←</span>
                      <input
                        type="time"
                        value={vExitTime}
                        onChange={(e) => setVExitTime(e.target.value)}
                        aria-label="وقت الخروج"
                        className="flex-1 h-8 px-2 rounded border border-slate-200 bg-white font-mono-tabular"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={vNotes}
                      onChange={(e) => setVNotes(e.target.value)}
                      placeholder="ملاحظات الزيارة..."
                      className="flex-1 h-8 px-2.5 rounded border border-slate-200 bg-white"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded text-white font-medium"
                      style={{ backgroundColor: 'var(--color-primary)' }}
                    >
                      حفظ الزيارة
                    </button>
                  </div>
                </form>
              )}

              {(viewingStay.visits ?? []).length === 0 ? (
                <p className="text-slate-500">لا توجد زيارات مسجلة بعد.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {(viewingStay.visits ?? []).map((vs) => (
                    <div
                      key={vs.id}
                      className="border border-slate-200 rounded p-2.5 flex flex-col gap-0.5 bg-slate-50"
                    >
                      <span className="font-bold text-slate-900 full-name-display">
                        {vs.visitorName} ({vs.relation})
                      </span>
                      <span className="text-slate-600 tabular-nums">
                        التاريخ: {vs.visitDate} · الدخول: {formatTimeArabic(vs.entryTime)} · الخروج:{' '}
                        {formatTimeArabic(vs.exitTime)}
                      </span>
                      {vs.notes && <span className="text-slate-500">ملاحظات: {vs.notes}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* End Stay & Closing Report Modal */}
      {endingStay && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="إنهاء الإقامة الداخلية"
        
          onClick={() => { setEndingStay(null); }}
        >
          <form
            onSubmit={handleConfirmEndStay}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-4 flex flex-col gap-3"
           onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h2 className="text-sm font-bold text-slate-900">
                إنهاء الإقامة الداخلية — {endingStay.childName}
              </h2>
              <button
                type="button"
                onClick={() => setEndingStay(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              سيتم نقل الإقامة إلى الحالات المنتهية وحفظ التقرير الختامي، وتحويل حالة الطفل في ملفه تلقائياً إلى <strong>أنهى برامجه</strong>.
            </p>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-700">التقرير الختامي للإقامة *</label>
              <textarea
                rows={4}
                value={closingReportText}
                onChange={(e) => setClosingReportText(e.target.value)}
                className="p-2.5 text-xs bg-white border border-slate-200 rounded-md"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEndingStay(null)}
                className="h-8 px-3 rounded border border-slate-200 text-xs text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-8 px-4 rounded text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--color-primary)' }}
              >
                تأكيد إنهاء الإقامة وحفظ التقرير
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
