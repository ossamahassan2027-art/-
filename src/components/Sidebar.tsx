import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BedDouble,
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  MessageCircle,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { normalizeArabic, smartSearch } from '../core/arabicUtils';
import { hasRolePermission } from '../core/database';
import { SCREENS } from '../core/navigation';
import type { ChildRecord, ScreenId, SystemSettings } from '../types/system';

interface SidebarProps {
  activeScreen: ScreenId;
  isOpen: boolean;
  childrenRecords: ChildRecord[];
  settings?: SystemSettings;
  onSelectScreen: (screenId: ScreenId, tabId?: string, childCode?: string) => void;
  onCloseMobile: () => void;
}

const SCREEN_ICONS: Record<ScreenId, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  children: Users,
  assessments: ClipboardCheck,
  plans: FileText,
  sessions: CalendarClock,
  finance: Wallet,
  library: BookOpen,
  referrals: Activity,
  training: GraduationCap,
  inpatient: BedDouble,
  staff: UserCheck,
  reports: BarChart3,
  notifications_center: MessageCircle,
  attendance: ClipboardList,
  settings: Settings,
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeScreen,
  isOpen,
  childrenRecords,
  settings,
  onSelectScreen,
  onCloseMobile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [compactIcons, setCompactIcons] = useState(false);

  const visibleScreens = useMemo(() => {
    if (!settings || !settings.activeUserRole || settings.activeUserRole === 'manager') {
      return SCREENS;
    }
    return SCREENS.filter((scr) => {
      if (scr.id === 'finance' && !hasRolePermission(settings, 'canViewFinance')) return false;
      if (
        (scr.id === 'assessments' || scr.id === 'reports') &&
        !hasRolePermission(settings, 'canViewMedicalReports')
      ) {
        return false;
      }
      if (scr.id === 'attendance' && !hasRolePermission(settings, 'canViewAttendance')) {
        return false;
      }
      return true;
    });
  }, [settings]);

  const searchResults = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return { screens: [], children: [] as ChildRecord[] };

    const screenMatches = smartSearch(SCREENS, trimmed, (s) => [
      s.label,
      ...s.keywords,
      ...s.tabs.map((t) => t.label),
    ]).map((m) => m.item);

    const childMatches = smartSearch(childrenRecords, trimmed, (c) => [
      c.fullName,
      c.code,
      c.motherName,
    ]).map((m) => m.item);

    return {
      screens: screenMatches.slice(0, 5),
      children: childMatches.slice(0, 8),
    };
  }, [searchQuery, childrenRecords]);

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    const norm = normalizeArabic(value);
    if (!norm) return;

    // Direct smart routing: typing "تقرير" or "تقارير" opens Reports immediately
    if (norm === 'تقرير' || norm === 'تقارير' || norm === 'التقارير') {
      onSelectScreen('reports');
      return;
    }

    // If a child matches uniquely by code or full normalized name, open their file
    const exactChild = childrenRecords.find(
      (c) =>
        normalizeArabic(c.code) === norm ||
        normalizeArabic(c.fullName) === norm
    );
    if (exactChild) {
      onSelectScreen('children', 'files', exactChild.code);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchResults.children.length > 0) {
      const target = searchResults.children[0];
      onSelectScreen('children', 'files', target.code);
      onCloseMobile();
      return;
    }
    if (searchResults.screens.length > 0) {
      onSelectScreen(searchResults.screens[0].id);
      onCloseMobile();
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`no-print fixed lg:static top-[44px] bottom-[66px] right-0 z-40 shrink-0 flex flex-col transition-all duration-150 ${
          compactIcons ? 'w-[72px]' : 'w-[264px]'
        } ${isOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'}`}
        style={{
          background: 'var(--surface)',
          borderLeft: '1px solid var(--border)',
          color: 'var(--text)',
        }}
        aria-label="القائمة الجانبية"
      >
        {/* Sidebar Compact Toggle + Smart Search Box */}
        <div
          className="p-2.5 relative flex flex-col gap-2"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="hidden lg:flex items-center justify-between gap-2">
            {!compactIcons && (
              <span className="sb-header-title text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
                أقسام النظام
              </span>
            )}
            <button
              type="button"
              onClick={() => setCompactIcons((prev) => !prev)}
              className="dp-compact-icon-btn mx-auto lg:mx-0"
              style={{
                background: 'var(--surface-2)',
                color: 'var(--text)',
                borderColor: 'var(--border)',
              }}
              title={compactIcons ? 'توسيع القائمة' : 'تصغير القائمة لأيقونات فقط'}
              aria-label="تبديل حجم القائمة الجانبية"
            >
              {compactIcons ? (
                <PanelRightOpen className="w-3.5 h-3.5" />
              ) : (
                <PanelRightClose className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {!compactIcons && (
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search
                className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="بحث ذكي: تقرير، اسم طفل، كود..."
                className="f-ctrl h-9 pr-8 pl-7 text-xs"
                style={{ background: 'var(--surface-2)' }}
                aria-label="مربع البحث الذكي"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="مسح البحث"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>
          )}

          {!compactIcons && searchQuery.trim() !== '' && (
            <div
              className="mt-1 rounded-md shadow-sm max-h-60 overflow-y-auto divide-y"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderColor: 'var(--border)',
              }}
            >
              {searchResults.children.length > 0 && (
                <div className="p-1.5">
                  <div
                    className="px-2 py-1 text-[11px] font-bold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    ملفات الأطفال المطابقة
                  </div>
                  {searchResults.children.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => {
                        onSelectScreen('children', 'files', child.code);
                        onCloseMobile();
                      }}
                      className="w-full text-right px-2 py-1.5 rounded flex flex-col gap-0.5 hover:opacity-85"
                      style={{ background: 'transparent', color: 'var(--text)' }}
                    >
                      <span className="text-xs font-medium full-name-display">
                        {child.fullName}
                      </span>
                      <span
                        className="text-[11px] font-mono-tabular"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {child.code}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.screens.length > 0 && (
                <div className="p-1.5">
                  <div
                    className="px-2 py-1 text-[11px] font-bold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    الأقسام والشاشات
                  </div>
                  {searchResults.screens.map((scr) => (
                    <button
                      key={scr.id}
                      type="button"
                      onClick={() => {
                        onSelectScreen(scr.id);
                        onCloseMobile();
                      }}
                      className="w-full text-right px-2 py-1.5 rounded text-xs font-medium block hover:opacity-85"
                      style={{ color: 'var(--text)' }}
                    >
                      {scr.label}
                    </button>
                  ))}
                </div>
              )}

              {searchResults.children.length === 0 && searchResults.screens.length === 0 && (
                <div className="empty-card-state m-1.5">
                  لا توجد بيانات مسجلة بعد
                </div>
              )}
            </div>
          )}
        </div>

        {/* Navigation Items styled with theme.css sb-group-btn tokens */}
        <nav className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
          {visibleScreens.map((screen) => {
            const Icon = SCREEN_ICONS[screen.id];
            const isActive = activeScreen === screen.id;
            return (
              <button
                key={screen.id}
                type="button"
                title={screen.label}
                onClick={() => {
                  onSelectScreen(screen.id);
                  onCloseMobile();
                }}
                className={`sb-group-btn ${isActive ? 'active' : ''} ${
                  compactIcons ? 'justify-center px-1' : ''
                }`}
                style={
                  isActive
                    ? {
                        background: 'var(--primary)',
                        color: '#ffffff',
                      }
                    : undefined
                }
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!compactIcons && (
                    <span className="sb-lbl full-name-display leading-snug">{screen.label}</span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>
      </aside>
    </>
  );
};
