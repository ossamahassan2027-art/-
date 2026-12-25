import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Save, X } from 'lucide-react';
import {
  AUTO_SAVE_EVENT,
  formatAutoSaveClock,
  getLastAutoSaveTimestamp,
} from '../core/backupManager';

interface FooterProps {
  currentLocationLabel: string;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onClose: () => void;
  onSaveAndNext: () => void;
  onPrevious: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  currentLocationLabel,
  canGoPrevious,
  canGoNext,
  onClose,
  onSaveAndNext,
  onPrevious,
}) => {
  const [lastSavedIso, setLastSavedIso] = useState<string | null>(() =>
    getLastAutoSaveTimestamp()
  );

  useEffect(() => {
    const onAutoSaved = (e: Event) => {
      const custom = e as CustomEvent<{ savedAt?: string }>;
      setLastSavedIso(custom.detail?.savedAt || getLastAutoSaveTimestamp());
    };
    window.addEventListener(AUTO_SAVE_EVENT, onAutoSaved);
    return () => window.removeEventListener(AUTO_SAVE_EVENT, onAutoSaved);
  }, []);

  const savedClock = formatAutoSaveClock(lastSavedIso);

  return (
    <footer
      className="no-print fixed-footer footer-nav-bar shrink-0 z-30"
      aria-label="الشريط السفلي"
    >
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onClose}
          className="btn btn-sec btn-sm"
        >
          <X className="w-3.5 h-3.5" />
          <span>إغلاق</span>
        </button>

        <span
          className="hidden md:inline text-xs truncate max-w-[200px]"
          style={{ color: 'var(--text-muted)' }}
        >
          {currentLocationLabel}
        </span>

        {savedClock && (
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[11px] truncate max-w-[210px] opacity-80"
            style={{ color: 'var(--text-muted)' }}
            title="آخر حفظ تلقائي على الجهاز"
          >
            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
            <span className="truncate">تم الحفظ على الجهاز · {savedClock}</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onPrevious}
          disabled={!canGoPrevious}
          className="btn btn-soft btn-sm"
        >
          <ChevronRight className="w-3.5 h-3.5" />
          <span>السابق</span>
        </button>

        <button
          type="button"
          onClick={onSaveAndNext}
          className="btn btn-suc btn-sm"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{canGoNext ? 'حفظ والتالي' : 'حفظ'}</span>
          {canGoNext && <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
      </div>
    </footer>
  );
};
