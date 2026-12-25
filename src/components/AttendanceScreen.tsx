import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  LogIn,
  LogOut,
  Printer,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { getLocalDateKey } from '../core/arabicUtils';
import { getTableRecords, hasRolePermission, putTableRecord } from '../core/database';
import { formatTimeArabic } from '../core/sessionEngine';
import type {
  AutofillConfirmationRequest,
  CenterPresenceRecord,
  ChildProfileRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  EmployeeRecord,
  PresenceStatus,
  ScreenDefinition,
  SessionRecord,
  SpecialistRecord,
  SystemSettings,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface AttendanceScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  settings: SystemSettings;
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  onSelectTab: (tabId: string) => void;
  onAddCustomField: (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => void;
  onUpdateCustomFieldValue: (fieldId: string, entityKey: string, value: string) => void;
  onRequestAutofillConfirm: (req: AutofillConfirmationRequest) => void;
  onRefreshDatabaseSummary: () => void;
  onNotify: (msg: string) => void;
}

function calcLateMinutes(checkInHHmm: string, workStartHHmm: string): number {
  const [ch, cm] = checkInHHmm.split(':').map(Number);
  const [wh, wm] = (workStartHHmm || '09:00').split(':').map(Number);
  if ([ch, cm, wh, wm].some((n) => Number.isNaN(n))) return 0;
  return Math.max(0, ch * 60 + cm - (wh * 60 + wm));
}

export const AttendanceScreen: React.FC<AttendanceScreenProps> = ({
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
  const [childrenList, setChildrenList] = useState<ChildProfileRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [presences, setPresences] = useState<CenterPresenceRecord[]>([]);

  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey());
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getLocalDateKey().slice(0, 7));

  const [staffSelectKey, setStaffSelectKey] = useState<string>('');
  const [staffCustomTime, setStaffCustomTime] = useState<string>('');
  const [staffMonth, setStaffMonth] = useState<string>(() => getLocalDateKey().slice(0, 7));

  const canEdit = hasRolePermission(settings, 'canEditAttendance');

  const loadData = useCallback(async () => {
    const [kids, specs, emps, sess, appts] = await Promise.all([
      getTableRecords<ChildProfileRecord>('children'),
      getTableRecords<SpecialistRecord>('specialists'),
      getTableRecords<EmployeeRecord>('employees'),
      getTableRecords<SessionRecord>('sessions'),
      getTableRecords<CenterPresenceRecord>('appointments'),
    ]);
    setChildrenList(kids.filter((c) => !c.archived));
    setSpecialists(specs.filter((s) => !s.archived));
    setEmployees(emps.filter((e) => !e.archived));
    setSessions(sess.filter((s) => !s.archived));
    setPresences(appts.filter((a) => a.recordType === 'presence_checkin'));
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const nowHHmm = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // --- 1. Daily Overview (Children Expected Today + Reception Printable Sheet) ---
  const dailyRows = useMemo(() => {
    const daySessions = sessions.filter((s) => s.sessionDate === selectedDate);
    const dayPresences = presences.filter(
      (p) => p.dateKey === selectedDate && p.personKind === 'child'
    );
    const childMap = new Map<
      string,
      {
        childId: string;
        childCode: string;
        childName: string;
        sessions: SessionRecord[];
        presence: CenterPresenceRecord | null;
      }
    >();

    for (const s of daySessions) {
      if (!childMap.has(s.childId)) {
        childMap.set(s.childId, {
          childId: s.childId,
          childCode: s.childCode,
          childName: s.childName,
          sessions: [],
          presence: dayPresences.find((p) => p.personId === s.childId) ?? null,
        });
      }
      childMap.get(s.childId)!.sessions.push(s);
    }

    for (const c of childrenList) {
      const pr = dayPresences.find((p) => p.personId === c.id);
      if (pr && !childMap.has(c.id)) {
        childMap.set(c.id, {
          childId: c.id,
          childCode: c.code,
          childName: c.fullName,
          sessions: [],
          presence: pr,
        });
      }
    }

    return Array.from(childMap.values()).sort((a, b) =>
      a.childName.localeCompare(b.childName, 'ar')
    );
  }, [childrenList, presences, selectedDate, sessions]);

  const handleMarkChildPresence = async (
    childId: string,
    childCode: string,
    childName: string,
    mode: 'present' | 'absent' | 'checkout' | 'cancel_present' | 'cancel_absent'
  ) => {
    if (!canEdit) {
      onNotify('ليس لديك صلاحية تعديل الحضور والغياب.');
      return;
    }
    const existing = presences.find(
      (p) => p.personKind === 'child' && p.personId === childId && p.dateKey === selectedDate
    );
    const nowIso = new Date().toISOString();
    const clock = nowHHmm();

    if (mode === 'present') {
      const rec: CenterPresenceRecord = existing
        ? { ...existing, status: 'موجود', notes: '', checkInTime: existing.checkInTime || clock, checkOutTime: '', updatedAt: nowIso }
        : {
            id: `pres_child_${childId}_${selectedDate}`,
            createdAt: nowIso,
            updatedAt: nowIso,
            recordType: 'presence_checkin',
            personKind: 'child',
            personId: childId,
            personCode: childCode,
            personName: childName,
            dateKey: selectedDate,
            checkInTime: clock,
            status: 'موجود',
          };
      await putTableRecord('appointments', rec);
      onNotify(`تم تسجيل حضور الطفل ${childName}.`);
    } else if (mode === 'checkout') {
      const rec: CenterPresenceRecord = existing
        ? { ...existing, status: 'انصرف', notes: '', checkOutTime: clock, updatedAt: nowIso }
        : {
            id: `pres_child_${childId}_${selectedDate}`,
            createdAt: nowIso,
            updatedAt: nowIso,
            recordType: 'presence_checkin',
            personKind: 'child',
            personId: childId,
            personCode: childCode,
            personName: childName,
            dateKey: selectedDate,
            checkInTime: clock,
            checkOutTime: clock,
            status: 'انصرف',
          };
      await putTableRecord('appointments', rec);
      onNotify(`تم تسجيل انصراف الطفل ${childName}.`);
    } else if (mode === 'cancel_present') {
      if (existing) {
        await putTableRecord('appointments', {
          ...existing,
          status: 'انصرف',
          checkInTime: '',
          checkOutTime: '',
          notes: 'ملغي',
          updatedAt: nowIso,
        });
      }
      onNotify(`تم إلغاء تسجيل حضور الطفل ${childName}.`);
    } else if (mode === 'cancel_absent') {
      const dayAbsent = sessions.filter(
        (s) => s.childId === childId && s.sessionDate === selectedDate && s.status === 'غياب'
      );
      for (const s of dayAbsent) {
        await putTableRecord('sessions', {
          ...s,
          status: 'محجوزة',
          absenceReason: '',
          updatedAt: nowIso,
        });
      }
      if (existing) {
        await putTableRecord('appointments', {
          ...existing,
          status: 'انصرف',
          checkInTime: '',
          checkOutTime: '',
          notes: 'ملغي',
          updatedAt: nowIso,
        });
      }
      onNotify(`تم إلغاء تسجيل غياب الطفل ${childName}.`);
    } else {
      // Mark absent on today's booked sessions for this child + record absence presence row
      const dayBooked = sessions.filter(
        (s) =>
          s.childId === childId &&
          s.sessionDate === selectedDate &&
          (s.status === 'محجوزة' || s.status === 'تأجيل')
      );
      for (const s of dayBooked) {
        await putTableRecord('sessions', {
          ...s,
          status: 'غياب',
          absenceReason: s.absenceReason || 'غياب مسجل من شاشة الاستقبال',
          updatedAt: nowIso,
        });
      }
      const absentRec: CenterPresenceRecord = existing
        ? { ...existing, status: 'انصرف', notes: 'غياب', updatedAt: nowIso }
        : {
            id: `pres_child_${childId}_${selectedDate}`,
            createdAt: nowIso,
            updatedAt: nowIso,
            recordType: 'presence_checkin',
            personKind: 'child',
            personId: childId,
            personCode: childCode,
            personName: childName,
            dateKey: selectedDate,
            checkInTime: '',
            checkOutTime: '',
            status: 'انصرف',
            notes: 'غياب',
          };
      await putTableRecord('appointments', absentRec);
      onNotify(`تم تسجيل غياب الطفل ${childName}.`);
    }
    await loadData();
    onRefreshDatabaseSummary();
  };

  // --- 2. Monthly Child Attendance Report ---
  const selectedChild = useMemo(
    () => childrenList.find((c) => c.id === selectedChildId) ?? null,
    [childrenList, selectedChildId]
  );

  const monthlyChildSummary = useMemo(() => {
    if (!selectedChild) return null;
    const childSessions = sessions
      .filter(
        (s) => s.childId === selectedChild.id && (s.sessionDate || '').slice(0, 7) === selectedMonth
      )
      .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));

    const attended = childSessions.filter((s) => s.status === 'تمت').length;
    const absent = childSessions.filter((s) => s.status === 'غياب').length;
    const cancelled = childSessions.filter((s) => s.status === 'إلغاء' || s.status === 'تأجيل').length;
    const totalConsidered = attended + absent;
    const ratePercent = totalConsidered > 0 ? Math.round((attended / totalConsidered) * 100) : null;

    return {
      childSessions,
      attended,
      absent,
      cancelled,
      ratePercent,
    };
  }, [selectedChild, selectedMonth, sessions]);

  // --- 3. Staff Fingerprint Check-In / Break / Check-Out & Lateness ---
  const allStaffOptions = useMemo(() => {
    return [
      ...specialists.map((s) => ({
        key: `specialist:${s.id}`,
        kind: 'specialist' as const,
        id: s.id,
        name: s.fullName,
        roleLabel: `أخصائي — ${s.specialty}`,
      })),
      ...employees.map((e) => ({
        key: `employee:${e.id}`,
        kind: 'employee' as const,
        id: e.id,
        name: e.fullName,
        roleLabel: `موظف — ${e.jobTitle}`,
      })),
    ];
  }, [employees, specialists]);

  const handleStaffFingerprint = async (actionStatus: PresenceStatus) => {
    if (!canEdit) {
      onNotify('ليس لديك صلاحية تسجيل البصمة.');
      return;
    }
    const target = allStaffOptions.find((o) => o.key === staffSelectKey);
    if (!target) {
      onNotify('يرجى اختيار الأخصائي أو الموظف أولاً.');
      return;
    }
    const todayKey = getLocalDateKey();
    const clock = staffCustomTime.trim() || nowHHmm();
    const nowIso = new Date().toISOString();
    const existing = presences.find(
      (p) =>
        p.personKind === target.kind && p.personId === target.id && p.dateKey === todayKey
    );

    const lateMinutes =
      existing && existing.checkInTime
        ? existing.lateMinutes ?? calcLateMinutes(existing.checkInTime, settings.workStart)
        : calcLateMinutes(clock, settings.workStart);

    const rec: CenterPresenceRecord = existing
      ? {
          ...existing,
          status: actionStatus,
          checkInTime: existing.checkInTime || clock,
          checkOutTime: actionStatus === 'انصرف' ? clock : existing.checkOutTime,
          lateMinutes,
          updatedAt: nowIso,
        }
      : {
          id: `pres_staff_${target.kind}_${target.id}_${todayKey}`,
          createdAt: nowIso,
          updatedAt: nowIso,
          recordType: 'presence_checkin',
          personKind: target.kind,
          personId: target.id,
          personName: target.name,
          dateKey: todayKey,
          checkInTime: clock,
          checkOutTime: actionStatus === 'انصرف' ? clock : undefined,
          status: actionStatus,
          lateMinutes,
        };

    await putTableRecord('appointments', rec);
    setStaffCustomTime('');
    await loadData();
    onRefreshDatabaseSummary();

    if (actionStatus === 'موجود' && lateMinutes > 0) {
      onNotify(`تم تسجيل دخول ${target.name} — تأخير ${lateMinutes} دقيقة.`);
    } else {
      onNotify(`تم تسجيل (${actionStatus}) لـ ${target.name} الساعة ${formatTimeArabic(clock)}.`);
    }
  };

  const monthlyStaffSummary = useMemo(() => {
    const staffPresences = presences.filter(
      (p) =>
        (p.personKind === 'specialist' || p.personKind === 'employee') &&
        (p.dateKey || '').slice(0, 7) === staffMonth
    );
    const byPerson = new Map<
      string,
      { name: string; kindLabel: string; days: number; lateDays: number; totalLateMinutes: number }
    >();
    for (const p of staffPresences) {
      const k = `${p.personKind}:${p.personId}`;
      const prev = byPerson.get(k) ?? {
        name: p.personName,
        kindLabel: p.personKind === 'specialist' ? 'أخصائي' : 'موظف',
        days: 0,
        lateDays: 0,
        totalLateMinutes: 0,
      };
      prev.days += 1;
      const lm = Number(p.lateMinutes) || 0;
      if (lm > 0) {
        prev.lateDays += 1;
        prev.totalLateMinutes += lm;
      }
      byPerson.set(k, prev);
    }
    return Array.from(byPerson.values());
  }, [presences, staffMonth]);

  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 sm:p-5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h1 className="text-lg font-bold flex items-center gap-2">
              <UserCheck className="w-5 h-5" style={{ color: 'var(--primary)' }} />
              {screen.label}
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              متابعة حضور الأطفال اليومي والشهري، وبصمة حضور وتأخير الأخصائيين والموظفين.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="btn btn-sec btn-sm flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>تصدير / طباعة الكشف</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {screen.tabs.map((tab) => {
            const active = activeTabId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`btn btn-sm ${active ? 'btn-pri' : 'btn-sec'}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: DAILY OVERVIEW + MORNING RECEPTION SHEET */}
      {activeTabId === 'daily_overview' && (
        <div className="flex flex-col gap-4 print-only-full">
          <div className="card p-4 sm:p-5 flex flex-wrap items-end justify-between gap-3 no-print">
            <div>
              <label className="text-xs font-bold block mb-1">تاريخ كشف الحضور</label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="f-ctrl text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="btn btn-pri btn-sm flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>تصدير كشف حضور اليوم</span>
            </button>
          </div>

          <div className="card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h2 className="text-sm font-bold">
                  {settings.centerName} — كشف حضور اليوم ({selectedDate})
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  الأطفال المتوقع حضورهم وحالتهم المسجلة
                </p>
              </div>
              <span className="text-xs font-bold">العدد: {dailyRows.length}</span>
            </div>

            {dailyRows.length === 0 ? (
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            ) : (
              <div className="cards-stack">
                {dailyRows.map((row) => {
                  const hasDoneSession = row.sessions.some((s) => s.status === 'تمت');
                  const allAbsent =
                    row.sessions.length > 0 && row.sessions.every((s) => s.status === 'غياب');
                  const statusLabel = row.presence
                    ? row.presence.notes === 'ملغي'
                      ? 'لم يسجل بعد'
                      : row.presence.status === 'انصرف' && row.presence.notes === 'غياب'
                        ? 'غاب'
                        : row.presence.status === 'انصرف'
                          ? `حضر ثم انصرف (${formatTimeArabic(row.presence.checkOutTime || '')})`
                          : `حضر (${formatTimeArabic(row.presence.checkInTime)})`
                    : hasDoneSession
                      ? 'حضر (جلسة منفذة)'
                      : allAbsent
                        ? 'غاب'
                        : 'لم يسجل بعد';

                  return (
                    <div key={row.childId} className="apt-c flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-bold full-name-display">{row.childName}</span>
                          <span className="text-xs mr-2 font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                            ({row.childCode})
                          </span>
                        </div>
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded ${
                            statusLabel.includes('حضر')
                              ? 'bg-emerald-50 text-emerald-700'
                              : statusLabel === 'غاب'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      {row.sessions.length > 0 && (
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          الجلسات اليوم:{' '}
                          {row.sessions
                            .map((s) => `${s.specialty} (${formatTimeArabic(s.sessionTime)} — ${s.status})`)
                            .join(' | ')}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 no-print">
                        <button
                          type="button"
                          onClick={() =>
                            void handleMarkChildPresence(
                              row.childId,
                              row.childCode,
                              row.childName,
                              'present'
                            )
                          }
                          className="btn btn-suc btn-sm flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>حضر</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleMarkChildPresence(
                              row.childId,
                              row.childCode,
                              row.childName,
                              'checkout'
                            )
                          }
                          className="btn btn-sec btn-sm flex items-center gap-1"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>انصراف</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleMarkChildPresence(
                              row.childId,
                              row.childCode,
                              row.childName,
                              'absent'
                            )
                          }
                          className="btn btn-dan btn-sm flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>غاب</span>
                        </button>
                        {statusLabel.includes('حضر') && row.presence && row.presence.notes !== 'ملغي' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleMarkChildPresence(
                                row.childId,
                                row.childCode,
                                row.childName,
                                'cancel_present'
                              )
                            }
                            className="btn btn-sec btn-sm flex items-center gap-1"
                          >
                            <span>إلغاء الحضور</span>
                          </button>
                        )}
                        {statusLabel === 'غاب' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleMarkChildPresence(
                                row.childId,
                                row.childCode,
                                row.childName,
                                'cancel_absent'
                              )
                            }
                            className="btn btn-sec btn-sm flex items-center gap-1"
                          >
                            <span>إلغاء الغياب</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MONTHLY CHILD ATTENDANCE REPORT */}
      {activeTabId === 'monthly_child' && (
        <div className="flex flex-col gap-4 print-only-full">
          <div className="card p-4 sm:p-5 no-print">
            <h2 className="text-sm font-bold mb-3 flex items-center gap-2">
              <CalendarDays className="w-4 h-4" style={{ color: 'var(--primary)' }} />
              تقرير حضور الطفل الشهري
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold block mb-1">اختر الطفل</label>
                <select
                  value={selectedChildId}
                  onChange={(e) => setSelectedChildId(e.target.value)}
                  className="f-ctrl text-xs"
                >
                  <option value="">-- اختر الطفل --</option>
                  {childrenList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">الشهر</label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="f-ctrl text-xs"
                />
              </div>
            </div>
          </div>

          {!selectedChild || !monthlyChildSummary ? (
            <div className="card p-5">
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            </div>
          ) : (
            <div className="card p-4 sm:p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--border)' }}>
                <div>
                  <h3 className="text-sm font-bold full-name-display">
                    تقرير حضور الطفل الشهري: {selectedChild.fullName} ({selectedChild.code})
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    الفترة: {selectedMonth}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn btn-sec btn-sm no-print flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
              </div>

              <div className="cards-stack">
                <div className="apt-c flex flex-wrap justify-between gap-2">
                  <span className="text-xs font-bold">حضر (جلسات تمت)</span>
                  <span className="text-sm font-bold text-emerald-700">{monthlyChildSummary.attended}</span>
                </div>
                <div className="apt-c flex flex-wrap justify-between gap-2">
                  <span className="text-xs font-bold">غاب</span>
                  <span className="text-sm font-bold text-red-700">{monthlyChildSummary.absent}</span>
                </div>
                <div className="apt-c flex flex-wrap justify-between gap-2">
                  <span className="text-xs font-bold">ألغى / أجل</span>
                  <span className="text-sm font-bold text-amber-700">{monthlyChildSummary.cancelled}</span>
                </div>
                <div className="apt-c flex flex-wrap justify-between gap-2">
                  <span className="text-xs font-bold">نسبة الحضور</span>
                  <span className="text-sm font-bold" style={{ color: 'var(--primary)' }}>
                    {monthlyChildSummary.ratePercent !== null
                      ? `${monthlyChildSummary.ratePercent}%`
                      : 'لا توجد بيانات مسجلة بعد'}
                  </span>
                </div>
              </div>

              {monthlyChildSummary.childSessions.length === 0 ? (
                <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
              ) : (
                <div className="cards-stack">
                  {monthlyChildSummary.childSessions.map((s) => (
                    <div key={s.id} className="apt-c flex flex-wrap justify-between gap-2 text-xs">
                      <span className="font-medium">
                        {s.sessionDate} — {formatTimeArabic(s.sessionTime)} — {s.specialty} ({s.specialistName})
                      </span>
                      <span className="font-bold">{s.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: STAFF & SPECIALISTS FINGERPRINT ATTENDANCE */}
      {activeTabId === 'staff_fingerprint' && (
        <div className="flex flex-col gap-4">
          <div className="card p-4 sm:p-5 no-print">
            <h2 className="text-sm font-bold mb-2 flex items-center gap-2">
              <Clock className="w-4 h-4" style={{ color: 'var(--primary)' }} />
              تسجيل حضور وانصراف الكوادر (البصمة)
            </h2>
            <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
              بداية العمل الرسمية من الإعدادات: {formatTimeArabic(settings.workStart)}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="text-xs font-bold block mb-1">الأخصائي / الموظف</label>
                <select
                  value={staffSelectKey}
                  onChange={(e) => setStaffSelectKey(e.target.value)}
                  className="f-ctrl text-xs"
                >
                  <option value="">-- اختر --</option>
                  {allStaffOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.name} ({opt.roleLabel})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">
                  وقت التسجيل (اختياري — اتركه فارغاً للوقت الحالي)
                </label>
                <input
                  type="time"
                  value={staffCustomTime}
                  onChange={(e) => setStaffCustomTime(e.target.value)}
                  className="f-ctrl text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleStaffFingerprint('موجود')}
                className="btn btn-suc btn-sm flex items-center gap-1.5"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>تسجيل دخول</span>
              </button>
              <button
                type="button"
                onClick={() => void handleStaffFingerprint('في استراحة')}
                className="btn btn-sec btn-sm flex items-center gap-1.5"
              >
                <Coffee className="w-3.5 h-3.5" />
                <span>في استراحة</span>
              </button>
              <button
                type="button"
                onClick={() => void handleStaffFingerprint('انصرف')}
                className="btn btn-pri btn-sm flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل انصراف</span>
              </button>
            </div>
          </div>

          <div className="card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold">سجل اليوم ({getLocalDateKey()})</h3>
            </div>
            {presences.filter(
              (p) =>
                p.dateKey === getLocalDateKey() &&
                (p.personKind === 'specialist' || p.personKind === 'employee')
            ).length === 0 ? (
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            ) : (
              <div className="cards-stack">
                {presences
                  .filter(
                    (p) =>
                      p.dateKey === getLocalDateKey() &&
                      (p.personKind === 'specialist' || p.personKind === 'employee')
                  )
                  .map((p) => (
                    <div key={p.id} className="apt-c flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold full-name-display">{p.personName}</span>
                        <span className="text-[11px] mr-2" style={{ color: 'var(--text-muted)' }}>
                          ({p.personKind === 'specialist' ? 'أخصائي' : 'موظف'})
                        </span>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          دخول: {formatTimeArabic(p.checkInTime)}
                          {p.checkOutTime ? ` | انصراف: ${formatTimeArabic(p.checkOutTime)}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {Number(p.lateMinutes) > 0 && (
                          <span className="text-xs font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded">
                            تأخير {p.lateMinutes} دقيقة
                          </span>
                        )}
                        <span className="text-xs font-bold">{p.status}</span>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="card p-4 sm:p-5 print-only-full">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold">تقرير حضور وتأخير الموظفين الشهري</h3>
              <input
                type="month"
                value={staffMonth}
                onChange={(e) => setStaffMonth(e.target.value)}
                className="f-ctrl text-xs w-auto no-print"
              />
            </div>
            {monthlyStaffSummary.length === 0 ? (
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            ) : (
              <div className="cards-stack">
                {monthlyStaffSummary.map((item) => (
                  <div key={`${item.kindLabel}_${item.name}`} className="apt-c flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold full-name-display">{item.name}</span>
                      <span className="text-[11px] mr-2" style={{ color: 'var(--text-muted)' }}>
                        ({item.kindLabel})
                      </span>
                    </div>
                    <div className="text-xs">
                      أيام الحضور: <strong>{item.days}</strong> | أيام التأخير:{' '}
                      <strong>{item.lateDays}</strong> | إجمالي دقائق التأخير:{' '}
                      <strong>{item.totalLateMinutes} دقيقة</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <CustomFieldsSection
        screenId={screen.id}
        tabId={activeTabId}
        customFields={customFields}
        customFieldValues={customFieldValues}
        onAddCustomField={onAddCustomField}
        onUpdateCustomFieldValue={onUpdateCustomFieldValue}
        onRequestAutofillConfirm={onRequestAutofillConfirm}
        onNotify={onNotify}
      />
    </div>
  );
};
