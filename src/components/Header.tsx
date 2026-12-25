import React from 'react';
import { Download, Menu, Settings, X } from 'lucide-react';
import type { SystemSettings } from '../types/system';

interface HeaderProps {
  settings: SystemSettings;
  uiTheme: string;
  isSidebarOpen: boolean;
  onChangeUiTheme: (themeId: string) => void;
  onToggleSidebar: () => void;
  onQuickBackup: () => void;
  onOpenSettings: () => void;
  onGoHome: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  settings,
  uiTheme,
  isSidebarOpen,
  onChangeUiTheme,
  onToggleSidebar,
  onQuickBackup,
  onOpenSettings,
  onGoHome,
}) => {
  return (
    <header
      className="no-print topbar shrink-0 w-full"
      aria-label="الشريط العلوي"
    >
      <div className="topbar-brand-group min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="lg:hidden dp-compact-icon-btn"
          aria-label={isSidebarOpen ? 'إغلاق القائمة الجانبية' : 'فتح القائمة الجانبية'}
        >
          {isSidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2 min-w-0 text-right focus:outline-none rounded cursor-pointer bg-transparent border-0 text-inherit"
        >
          {settings.logoDataUrl ? (
            <img
              src={settings.logoDataUrl}
              alt={settings.centerName || 'شعار المركز'}
              className="w-7 h-7 rounded object-cover border border-white/25 shrink-0"
            />
          ) : (
            <span
              className="w-7 h-7 rounded flex items-center justify-center text-white text-xs font-bold shrink-0"
              style={{ backgroundColor: 'var(--primary)' }}
              aria-hidden="true"
            >
              {(settings.centerName || 'م').trim().charAt(0)}
            </span>
          )}
          <span
            className="text-sm font-extrabold whitespace-nowrap overflow-hidden text-ellipsis max-w-[170px] sm:max-w-[340px]"
            style={{ color: 'var(--top-text)' }}
          >
            {settings.centerName || 'مركز التأهيل المتكامل'}
          </span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <select
          id="quickThemeSelect"
          value={uiTheme}
          onChange={(e) => onChangeUiTheme(e.target.value)}
          className="btn btn-ghost btn-sm"
          aria-label="اختيار الثيم السريع"
          title="تبديل تصميم الألوان"
        >
          <option value="day">☀️ النهاري</option>
          <option value="night">🌙 الليلي</option>
          <option value="green">🌿 الأخضر</option>
          <option value="purple">🔮 البنفسجي</option>
          <option value="pink">🌸 الوردي</option>
          <option value="sea">🌊 البحري</option>
          <option value="gold">👑 الذهبي</option>
          <option value="vision">📊 رؤية</option>
        </select>

        <button
          type="button"
          onClick={onQuickBackup}
          className="btn btn-ghost btn-sm"
          title="تحميل نسخة احتياطية JSON"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">نسخة احتياطية</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="btn btn-pri btn-sm"
          title="الإعدادات والهوية"
        >
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">الإعدادات</span>
        </button>
      </div>
    </header>
  );
};
