import React, { useEffect, useRef, useState } from 'react';
import { Globe, Printer } from 'lucide-react';
import { formatGregorianDate, formatHijriDate } from '../core/arabicUtils';
import type {
  AutofillConfirmationRequest,
  BaseEntityRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  ScreenDefinition,
  SystemSettings,
} from '../types/system';
import { CustomFieldsSection } from './CustomFieldsSection';

interface ModuleScreenProps {
  screen: ScreenDefinition;
  activeTabId: string;
  activeChildCode?: string;
  settings: SystemSettings;
  records: BaseEntityRecord[];
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  onSelectTab: (tabId: string) => void;
  onAddCustomField: (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => void;
  onUpdateCustomFieldValue: (fieldId: string, entityKey: string, value: string) => void;
  onRequestAutofillConfirm: (req: AutofillConfirmationRequest) => void;
  onNotify: (message: string) => void;
}

const PAGE_SIZE = 20;

export const ModuleScreen: React.FC<ModuleScreenProps> = ({
  screen,
  activeTabId,
  activeChildCode,
  settings,
  records,
  customFields,
  customFieldValues,
  onSelectTab,
  onAddCustomField,
  onUpdateCustomFieldValue,
  onRequestAutofillConfirm,
  onNotify,
}) => {
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [reportLang, setReportLang] = useState<'ar' | 'en'>('ar');
  const loadMoreTriggerRef = useRef<HTMLDivElement | null>(null);

  // Reset pagination slice when changing screen or tab
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [screen.id, activeTabId]);

  // Incremental scroll loader: max 20 cards/rows initially, more on scroll
  useEffect(() => {
    const el = loadMoreTriggerRef.current;
    if (!el || records.length <= visibleLimit) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, records.length));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [records.length, visibleLimit]);

  const currentTab = screen.tabs.find((t) => t.id === activeTabId) ?? screen.tabs[0];
  const visibleRecords = records.slice(0, visibleLimit);
  const now = new Date();
  const isReportPreview = screen.id === 'reports' && currentTab.id === 'builder';

  return (
    <div className="flex flex-col gap-4">
      {/* Screen Header */}
      <div className="no-print flex flex-col gap-2">
        <div className="toolbar mb-0">
          <h1 className="text-lg font-bold full-name-display">{screen.label}</h1>
          {activeChildCode && (
            <span className="badge b-neu font-mono-tabular">
              ملف الطفل: {activeChildCode}
            </span>
          )}
        </div>

        {/* Multi-Tab Bar above Screen Content */}
        <div
          className="filters mb-0"
          role="tablist"
          aria-label={`تبويبات ${screen.label}`}
        >
          <div className="top-tabs-bar">
            {screen.tabs.map((tab) => {
              const isTabActive = tab.id === currentTab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isTabActive}
                  onClick={() => onSelectTab(tab.id)}
                  className={`tab-btn ${isTabActive ? 'active' : ''}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Specialized Report Preview/Export Shell (Preview === Export 100%) */}
      {isReportPreview ? (
        <div className="flex flex-col gap-3">
          <div className="no-print toolbar mb-0">
            <div className="flex items-center gap-2 text-xs">
              <span>تبديل لغة التقرير فقط:</span>
              <button
                type="button"
                onClick={() => setReportLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
                className="btn btn-soft btn-sm"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{reportLang === 'ar' ? 'تحويل إلى English' : 'تحويل إلى العربية'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="btn btn-pri btn-sm"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{reportLang === 'ar' ? 'طباعة / تصدير التقرير' : 'Print / Export Report'}</span>
            </button>
          </div>

          {/* Exact WYSIWYG Report Sheet: Displayed == Exported 100% */}
          <article
            dir={reportLang === 'ar' ? 'rtl' : 'ltr'}
            className="print-only-full bg-white border border-slate-200 rounded-lg p-6 flex flex-col gap-5"
          >
            <div
              className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b-2"
              style={{ borderColor: settings.primaryColor }}
            >
              <div className="flex items-center gap-3 min-w-0">
                {settings.logoDataUrl && (
                  <img
                    src={settings.logoDataUrl}
                    alt={settings.centerName}
                    className="w-12 h-12 rounded object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h2
                    className="text-base font-bold full-name-display"
                    style={{ color: settings.secondaryColor }}
                  >
                    {settings.centerName || 'مركز التأهيل المتكامل'}
                  </h2>
                  {(settings.address || settings.phone || settings.email) && (
                    <p className="text-xs text-slate-600 full-name-display">
                      {[settings.address, settings.phone, settings.email].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-0.5 text-xs text-slate-600 tabular-nums">
                <span>
                  {reportLang === 'ar' ? 'التاريخ الميلادي: ' : 'Gregorian Date: '}
                  {formatGregorianDate(now, reportLang)}
                </span>
                {settings.reportIncludeHijri && (
                  <span>
                    {reportLang === 'ar' ? 'التاريخ الهجري: ' : 'Hijri Date: '}
                    {formatHijriDate(now, reportLang)}
                  </span>
                )}
              </div>
            </div>

            <div className="py-10 text-center">
              {visibleRecords.length === 0 ? (
                <p className="text-sm font-medium text-slate-600">
                  {reportLang === 'ar'
                    ? 'لا توجد بيانات مسجلة بعد'
                    : 'No records registered yet'}
                </p>
              ) : (
                <div className="flex flex-col gap-3 text-right">
                  {visibleRecords.map((rec) => (
                    <div
                      key={rec.id}
                      className="border border-slate-200 rounded-md p-3 text-sm text-slate-800"
                    >
                      {String(rec.title ?? rec.id)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </article>
        </div>
      ) : (
        /* Standard Vertical Card List / Empty State for All Other Module Screens */
        <div className="cards-stack">
          {visibleRecords.length === 0 ? (
            <div className="card">
              <div className="empty-card-state">لا توجد بيانات مسجلة بعد</div>
            </div>
          ) : (
            <>
              <div className="cards-stack mb-0">
                {visibleRecords.map((record) => (
                  <div
                    key={record.id}
                    className="card"
                  >
                    <span className="text-sm font-bold full-name-display">
                      {String(record.fullName ?? record.name ?? record.title ?? record.id)}
                    </span>
                  </div>
                ))}
              </div>
              {records.length > visibleLimit && (
                <div ref={loadMoreTriggerRef} className="py-3 text-center">
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleLimit((prev) => Math.min(prev + PAGE_SIZE, records.length))
                    }
                    className="btn btn-soft btn-sm"
                  >
                    عرض المزيد
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Custom Fields Attached to This Screen & Tab */}
      <CustomFieldsSection
        screenId={screen.id}
        tabId={currentTab.id}
        activeChildCode={activeChildCode}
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
