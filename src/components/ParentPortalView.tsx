import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import {
  calculateChronologicalAge,
  getLocalDateKey,
  normalizeSubscriptionLabel,
} from '../core/arabicUtils';
import { getTableRecords } from '../core/database';
import { getChildFinancialSummary, getChildPrepaidPackageStatus } from '../core/financeEngine';
import { formatTimeArabic } from '../core/sessionEngine';
import type {
  BaseEntityRecord,
  ChildProfileRecord,
  PackageRecord,
  PaymentRecord,
  SessionRecord,
  SmartReportRecord,
  SystemSettings,
  TreatmentPlanRecord,
  WhatsappMessageLogRecord,
} from '../types/system';

interface ParentPortalViewProps {
  settings: SystemSettings;
  childrenRecords: ChildProfileRecord[];
  initialChildCode: string;
  initialToken: string;
  allowChildCodeMatch?: boolean;
}

export const ParentPortalView: React.FC<ParentPortalViewProps> = ({
  settings,
  childrenRecords,
  initialChildCode,
  initialToken,
  allowChildCodeMatch = false,
}) => {
  const [enteredCodeInput, setEnteredCodeInput] = useState(initialToken);
  const [plans, setPlans] = useState<TreatmentPlanRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [packagesList, setPackagesList] = useState<PackageRecord[]>([]);
  const [reports, setReports] = useState<SmartReportRecord[]>([]);
  const [messages, setMessages] = useState<WhatsappMessageLogRecord[]>([]);

  const matchedChild = childrenRecords.find(
    (c) =>
      !c.archived &&
      c.code.trim().toUpperCase() === initialChildCode.trim().toUpperCase() &&
      !c.parentLinkRevoked &&
      (allowChildCodeMatch ||
        (Boolean(c.parentAccessCode) && c.parentAccessCode === enteredCodeInput.trim()))
  );

  useEffect(() => {
    if (!matchedChild) return;
    let active = true;
    (async () => {
      const [plRows, sessRows, payRows, pkgRows, repRows, notifRows] = await Promise.all([
        getTableRecords<TreatmentPlanRecord>('plans'),
        getTableRecords<SessionRecord>('sessions'),
        getTableRecords<PaymentRecord>('payments'),
        getTableRecords<PackageRecord>('packages'),
        getTableRecords<BaseEntityRecord>('reports'),
        getTableRecords<BaseEntityRecord>('notifications'),
      ]);
      if (!active) return;

      setPlans(plRows.filter((p) => !p.archived && p.childId === matchedChild.id));
      setSessions(sessRows.filter((s) => !s.archived && s.childId === matchedChild.id));
      setPayments(payRows.filter((p) => p.childId === matchedChild.id));
      setPackagesList(pkgRows);
      setReports(
        (repRows as unknown as SmartReportRecord[]).filter(
          (r) => !r.archived && r.recordType === 'smart_report' && r.childId === matchedChild.id
        )
      );
      setMessages(
        (notifRows as unknown as WhatsappMessageLogRecord[]).filter(
          (m) =>
            m.recordType === 'wa_individual' &&
            (m.linkedChildId === matchedChild.id || m.recipientId === matchedChild.id)
        )
      );
    })();
    return () => {
      active = false;
    };
  }, [matchedChild]);

  const todayKey = getLocalDateKey();
  const currency = settings.currency || 'ج.م';

  if (!matchedChild) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 p-4 sm:p-6">
        <div className="max-w-lg mx-auto flex flex-col gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center gap-3">
            {settings.logoDataUrl && (
              <img
                src={settings.logoDataUrl}
                alt={settings.centerName}
                className="w-10 h-10 rounded object-cover border border-slate-200"
              />
            )}
            <div>
              <h1 className="text-base font-bold text-slate-900">{settings.centerName}</h1>
              <p className="text-xs text-slate-500">صفحة متابعة ولي الأمر (للقراءة فقط)</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Lock className="w-4 h-4 text-teal-700" />
              <span>التحقق من كود متابعة الطفل ({initialChildCode})</span>
            </div>
            <p className="text-xs text-slate-600">
              أدخل كود المتابعة الخاص بطفلك للاطلاع على الخطة والتقدم والجلسات والمالية.
            </p>
            <input
              type="text"
              value={enteredCodeInput}
              onChange={(e) => setEnteredCodeInput(e.target.value)}
              placeholder="أدخل كود المتابعة..."
              className="h-9 px-3 text-xs font-mono-tabular border border-slate-200 rounded bg-slate-50"
            />
            <p className="text-xs text-red-700">
              {childrenRecords.some((c) => c.code === initialChildCode && c.parentLinkRevoked)
                ? 'تم إلغاء هذا الرابط من قبل إدارة المركز.'
                : 'لا توجد بيانات مطابقة لهذا الكود أو الرابط غير نشط.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const age = calculateChronologicalAge(matchedChild.birthDate);
  const upcomingSessions = [...sessions]
    .filter(
      (s) =>
        s.sessionDate >= todayKey && (s.status === 'محجوزة' || s.status === 'تأجيل')
    )
    .sort((a, b) =>
      `${a.sessionDate} ${a.sessionTime}`.localeCompare(`${b.sessionDate} ${b.sessionTime}`)
    );

  const weeklyReports = [...reports].sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
  );
  const finSummary = getChildFinancialSummary(matchedChild.id, payments, packagesList);
  const prepaidStatus = getChildPrepaidPackageStatus(matchedChild.id, payments);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-4 sm:p-6">
      <div className="max-w-3xl mx-auto flex flex-col gap-4">
        {/* Read-Only Header */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {settings.logoDataUrl && (
              <img
                src={settings.logoDataUrl}
                alt={settings.centerName}
                className="w-11 h-11 rounded object-cover border border-slate-200"
              />
            )}
            <div>
              <h1 className="text-base font-bold text-slate-900">{settings.centerName}</h1>
              <p className="text-xs text-slate-500">
                بوابة متابعة ولي الأمر (للقراءة فقط — بدون صلاحية تعديل أو حذف)
              </p>
            </div>
          </div>
          <span className="text-xs font-mono-tabular font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded px-2.5 py-1">
            {matchedChild.code}
          </span>
        </div>

        {/* Child Basic Info */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-1.5 text-xs text-slate-700">
          <h2 className="text-base font-bold text-slate-900 full-name-display">
            {matchedChild.fullName}
          </h2>
          <p>
            <strong>العمر الزمني:</strong> {age ? age.formattedDetailed : '-'} ·{' '}
            <strong>الحالة:</strong> {matchedChild.status}
            {matchedChild.subscriptionType
              ? ` · الاشتراك: ${normalizeSubscriptionLabel(matchedChild.subscriptionType)}`
              : ''}
          </p>
        </section>

        {/* 1. خطة الطفل وأهدافه + 2. التقدم في كل تخصص */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
            الخطة العلاجية والأهداف والتقدم في كل تخصص
          </h2>
          {plans.length === 0 ? (
            <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {plans.map((pl) => (
                <div
                  key={pl.id}
                  className="border border-slate-200 rounded p-3 flex flex-col gap-1.5 bg-slate-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {pl.name} ({pl.specialty})
                    </span>
                    <span className="font-bold text-teal-800 tabular-nums">
                      التقدم: {pl.progressPercent !== null ? `${pl.progressPercent}%` : 'لا توجد بيانات مسجلة بعد'}
                    </span>
                  </div>
                  {(pl.goals ?? []).map((g) => (
                    <div key={g.id} className="border-t border-slate-200 pt-1 text-slate-700">
                      <p className="font-medium">
                        • {g.title} — الحالة: {g.status} ({g.progressPercent}%)
                      </p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. التقرير الأسبوعي */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
            التقارير الدورية والأسبوعية
          </h2>
          {weeklyReports.length === 0 ? (
            <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>
          ) : (
            <div className="flex flex-col gap-2">
              {weeklyReports.slice(0, 10).map((rep) => (
                <div
                  key={rep.id}
                  className="border border-slate-200 rounded p-2.5 flex flex-col gap-1 bg-slate-50"
                >
                  <span className="font-bold text-slate-900">{rep.periodLabel}</span>
                  {rep.editedTexts?.['case_report.execSummary'] && (
                    <p className="text-slate-700">{rep.editedTexts['case_report.execSummary']}</p>
                  )}
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    التاريخ: {(rep.updatedAt || rep.createdAt).slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. الجلسات القادمة ومواعيدها */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
            الجلسات القادمة ومواعيدها
          </h2>
          {upcomingSessions.length === 0 ? (
            <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>
          ) : (
            <div className="flex flex-col gap-2">
              {upcomingSessions.slice(0, 20).map((s) => (
                <div
                  key={s.id}
                  className="border border-slate-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2 bg-slate-50"
                >
                  <span className="font-semibold text-slate-900">
                    {s.specialty} · الأخصائي: {s.specialistName}
                  </span>
                  <span className="text-slate-700 tabular-nums">
                    {s.dayLabel} {s.sessionDate} · {formatTimeArabic(s.sessionTime)} ({s.status})
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. المدفوعات والمتبقي عليه */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
            المدفوعات والرصيد المتبقي
          </h2>
          {prepaidStatus.hasPrepaidPackage && (
            <div className="p-2.5 rounded border border-teal-200 bg-teal-50 text-teal-800 font-medium">
              {prepaidStatus.alertMessage}
            </div>
          )}
          {payments.length === 0 ? (
            <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>
          ) : (
            <>
              <p className="text-slate-800">
                <strong>إجمالي المدفوع:</strong>{' '}
                {finSummary.totalPaid !== null ? `${finSummary.totalPaid} ${currency}` : 'مجاناً'}
                {finSummary.remainingBalance !== null
                  ? ` · المتبقي: ${finSummary.remainingBalance} ${currency}`
                  : ''}
              </p>
              <div className="flex flex-col gap-1.5">
                {payments.slice(0, 20).map((p) => (
                  <div
                    key={p.id}
                    className="border border-slate-200 rounded p-2 flex flex-wrap items-center justify-between gap-2 bg-slate-50"
                  >
                    <span>
                      إيصال {p.receiptNumber} · {p.paymentMethod}
                    </span>
                    <span className="tabular-nums font-semibold">
                      {p.paymentMethod === 'مجاناً' ? 'مجاناً' : `${p.paidAmount} ${currency}`} (
                      {p.paymentDate})
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* 6. رسائل المركز */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col gap-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
            رسائل المركز
          </h2>
          {messages.length === 0 ? (
            <p className="text-slate-500">لا توجد بيانات مسجلة بعد</p>
          ) : (
            <div className="flex flex-col gap-2">
              {messages.slice(0, 20).map((m) => (
                <div
                  key={m.id}
                  className="border border-slate-200 rounded p-2.5 flex flex-col gap-1 bg-slate-50"
                >
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold text-slate-800">{m.messageType}</span>
                    <span className="tabular-nums">{m.sentAt.slice(0, 10)}</span>
                  </div>
                  <p className="text-slate-700 whitespace-pre-line">{m.messageText}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
