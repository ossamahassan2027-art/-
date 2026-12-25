import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AssessmentsScreen } from './components/AssessmentsScreen';
import { AttendanceScreen } from './components/AttendanceScreen';
import { ChildrenScreen } from './components/ChildrenScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { FinanceScreen } from './components/FinanceScreen';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { InpatientScreen } from './components/InpatientScreen';
import { LibraryScreen } from './components/LibraryScreen';
import { ModuleScreen } from './components/ModuleScreen';
import { ParentPortalView } from './components/ParentPortalView';
import { PlansScreen } from './components/PlansScreen';
import { ReferralsScreen } from './components/ReferralsScreen';
import { ReportsScreen } from './components/ReportsScreen';
import { SaveBackupModal } from './components/SaveBackupModal';
import { SessionsScreen } from './components/SessionsScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { Sidebar } from './components/Sidebar';
import { StaffScreen } from './components/StaffScreen';
import { TrainingScreen } from './components/TrainingScreen';
import { WhatsappNotificationsScreen } from './components/WhatsappNotificationsScreen';
import {
  addCustomFieldToTab,
  checkScheduledDailyBackup,
  ensureDailyAutoBackup,
  getAllTableCounts,
  getDailyAutoBackup,
  getTableRecords,
  loadCustomFields,
  loadCustomFieldValues,
  loadSettings,
  openRehabDatabase,
  registerGlobalEngine,
  saveCustomFieldValues,
  saveSettings,
} from './core/database';
import {
  COPY_TYPE_LABELS,
  getDaysUntilExpiry,
  getOrCreateDeviceId,
  loadCopiesLog,
  loadUserLoginConfig,
  markCopyActivated,
  markCopyReceived,
  parseCopyLinkParams,
  verifyOptionalUserLogin,
} from './core/copyCenterEngine';
import { WA_NOTIFY_EVENT } from './core/whatsappLauncher';
import { forceCloseAllModals, requestCloseTopModal } from './core/modalManager';
import { ALL_21_TABLES, getScreenById, SCREENS } from './core/navigation';
import type {
  AutofillConfirmationRequest,
  BaseEntityRecord,
  ChildProfileRecord,
  ChildRecord,
  CustomFieldDefinition,
  CustomFieldValueRecord,
  DailyAutoBackupRecord,
  FontSizeOption,
  ScreenId,
  SystemSettings,
  TableName,
} from './types/system';

const FONT_SCALE_MAP: Record<FontSizeOption, number> = {
  small: 0.9,
  medium: 1,
  large: 1.15,
};

const SCREEN_TABLE_MAP: Partial<Record<ScreenId, TableName>> = {
  children: 'children',
  assessments: 'assessments',
  plans: 'plans',
  sessions: 'sessions',
  finance: 'payments',
  library: 'program_library',
  referrals: 'referring_doctors',
  training: 'courses_trainees',
  inpatient: 'entities',
  staff: 'specialists',
  reports: 'reports',
  notifications_center: 'notifications',
};

export default function App() {
  const [settings, setSettings] = useState<SystemSettings>(() => loadSettings());
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>(() =>
    loadCustomFields()
  );
  const [customFieldValues, setCustomFieldValues] = useState<CustomFieldValueRecord[]>(() =>
    loadCustomFieldValues()
  );

  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [activeTabsByScreen, setActiveTabsByScreen] = useState<Record<ScreenId, string>>(() => {
    const initial = {} as Record<ScreenId, string>;
    for (const s of SCREENS) {
      initial[s.id] = s.tabs[0].id;
    }
    return initial;
  });
  const [activeChildCode, setActiveChildCode] = useState<string | undefined>(undefined);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [childrenRecords, setChildrenRecords] = useState<ChildRecord[]>([]);
  const [screenRecords, setScreenRecords] = useState<BaseEntityRecord[]>([]);
  const [tableCounts, setTableCounts] = useState<Record<TableName, number>>(() =>
    ALL_21_TABLES.reduce((acc, t) => {
      acc[t.name] = 0;
      return acc;
    }, {} as Record<TableName, number>)
  );
  const [dailyBackup, setDailyBackup] = useState<DailyAutoBackupRecord | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [autofillConfirmReq, setAutofillConfirmReq] =
    useState<AutofillConfirmationRequest | null>(null);
  const [saveBackupModalOpen, setSaveBackupModalOpen] = useState(false);
  const [dataRefreshVersion, setDataRefreshVersion] = useState(0);

  const [uiTheme, setUiTheme] = useState<string>(() => {
    try {
      return localStorage.getItem('rehab_ui_theme') || 'day';
    } catch {
      return 'day';
    }
  });

  // Optional user login gate — strictly OFF by default (opens directly with no password)
  const [optLoginLocked, setOptLoginLocked] = useState<boolean>(() => {
    try {
      const cfg = loadUserLoginConfig();
      if (!cfg || !cfg.enabled || !cfg.username || !cfg.passwordHash) return false;
      return sessionStorage.getItem('rehab_main_opt_unlocked_v1') !== '1';
    } catch {
      return false;
    }
  });
  const [optLoginUser, setOptLoginUser] = useState('');
  const [optLoginPass, setOptLoginPass] = useState('');
  const [optLoginErr, setOptLoginErr] = useState('');

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Forward shared openWhatsApp notices/validation errors to the app toast
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) showToast(detail.message);
    };
    window.addEventListener(WA_NOTIFY_EVENT, handler);
    return () => window.removeEventListener(WA_NOTIFY_EVENT, handler);
  }, [showToast]);

  // Apply theme.css data attributes & dynamic custom color overrides cleanly
  useEffect(() => {
    const root = document.documentElement;
    const themeAttr = uiTheme === 'vision' ? 'day' : uiTheme;
    root.setAttribute('data-theme', themeAttr);
    if (uiTheme === 'vision') {
      root.setAttribute('data-kpi-vision', '1');
    } else {
      root.removeAttribute('data-kpi-vision');
    }
    root.setAttribute('data-fontsize', settings.fontSize || 'medium');
    root.setAttribute('data-density', 'normal');
    try {
      localStorage.setItem('rehab_ui_theme', uiTheme);
    } catch {
      // ignore storage quota errors
    }

    const hasCustomPrimary =
      Boolean(settings.primaryColor) && settings.primaryColor.toLowerCase() !== '#0f766e';
    if (hasCustomPrimary) {
      root.style.setProperty('--color-primary', settings.primaryColor);
      root.style.setProperty('--primary', settings.primaryColor);
    } else {
      root.style.removeProperty('--color-primary');
      root.style.removeProperty('--primary');
    }
    if (settings.secondaryColor && settings.secondaryColor.toLowerCase() !== '#1e293b') {
      root.style.setProperty('--color-secondary', settings.secondaryColor);
    } else {
      root.style.removeProperty('--color-secondary');
    }
    root.style.setProperty(
      '--app-font-scale',
      String(FONT_SCALE_MAP[settings.fontSize] ?? 1)
    );
  }, [settings.primaryColor, settings.secondaryColor, settings.fontSize, uiTheme]);

  // Keep a ref to latest settings and debounce writes so typing is instant
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const settingsSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const flushSettings = () => {
      if (settingsSaveTimerRef.current !== null) {
        window.clearTimeout(settingsSaveTimerRef.current);
        settingsSaveTimerRef.current = null;
      }
      saveSettings(settingsRef.current);
    };
    window.addEventListener('beforeunload', flushSettings);
    return () => {
      window.removeEventListener('beforeunload', flushSettings);
      flushSettings();
    };
  }, []);

  // Global Escape & Emergency Ctrl+Esc shortcut to close stuck modals immediately
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.ctrlKey) {
        e.preventDefault();
        forceCloseAllModals();
        setAutofillConfirmReq(null);
        setIsMobileSidebarOpen(false);
        showToast('تم إغلاق جميع النوافذ المفتوحة');
        return;
      }
      if (autofillConfirmReq) {
        e.preventDefault();
        setAutofillConfirmReq(null);
        return;
      }
      const hasOpenDialog = Boolean(
        document.querySelector('[role="dialog"], .modal-bd.active')
      );
      if (hasOpenDialog) {
        e.preventDefault();
        requestCloseTopModal();
        return;
      }
      if (isMobileSidebarOpen) {
        e.preventDefault();
        setIsMobileSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [autofillConfirmReq, isMobileSidebarOpen, showToast]);

  const refreshDatabaseSummary = useCallback(async () => {
    const counts = await getAllTableCounts();
    setTableCounts(counts);
    const kids = await getTableRecords<ChildRecord>('children');
    setChildrenRecords(kids);
  }, []);

  // Initialize empty 21-table IndexedDB, global engine, and daily automatic backup
  useEffect(() => {
    registerGlobalEngine();
    let mounted = true;
    (async () => {
      await openRehabDatabase();
      if (!mounted) return;
      await refreshDatabaseSummary();
      const backup =
        (await checkScheduledDailyBackup(loadSettings())) ?? (await ensureDailyAutoBackup());
      if (mounted) setDailyBackup(backup);
    })();
    return () => {
      mounted = false;
    };
  }, [refreshDatabaseSummary]);

  // Load records for the active screen (starts completely empty in Phase 0)
  useEffect(() => {
    let active = true;
    const tableName = SCREEN_TABLE_MAP[activeScreen];
    if (!tableName) {
      setScreenRecords([]);
      return;
    }
    (async () => {
      const list = await getTableRecords(tableName);
      if (active) setScreenRecords(list);
    })();
    return () => {
      active = false;
    };
  }, [activeScreen, dataRefreshVersion]);

  const handleSelectScreen = useCallback(
    (screenId: ScreenId, tabId?: string, childCode?: string) => {
      forceCloseAllModals();
      setAutofillConfirmReq(null);
      setActiveScreen(screenId);
      if (tabId) {
        setActiveTabsByScreen((prev) => ({ ...prev, [screenId]: tabId }));
      }
      setActiveChildCode(childCode);
    },
    []
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      forceCloseAllModals();
      setActiveTabsByScreen((prev) => ({ ...prev, [activeScreen]: tabId }));
    },
    [activeScreen]
  );

  const handleUpdateSettings = useCallback(
    (updater: (prev: SystemSettings) => SystemSettings) => {
      setSettings((prev) => {
        const next = updater(prev);
        settingsRef.current = next;
        if (settingsSaveTimerRef.current !== null) {
          window.clearTimeout(settingsSaveTimerRef.current);
        }
        settingsSaveTimerRef.current = window.setTimeout(() => {
          settingsSaveTimerRef.current = null;
          saveSettings(settingsRef.current);
        }, 350);
        return next;
      });
    },
    []
  );

  const handleAddCustomField = useCallback(
    (def: Omit<CustomFieldDefinition, 'id' | 'createdAt'>) => {
      const updated = addCustomFieldToTab(def);
      setCustomFields(updated);
    },
    []
  );

  const handleUpdateCustomFieldValue = useCallback(
    (fieldId: string, entityKey: string, value: string) => {
      setCustomFieldValues((prev) => {
        const idx = prev.findIndex(
          (item) => item.fieldId === fieldId && item.entityKey === entityKey
        );
        const now = new Date().toISOString();
        const next =
          idx >= 0
            ? prev.map((item, i) =>
                i === idx ? { ...item, value, updatedAt: now } : item
              )
            : [...prev, { fieldId, entityKey, value, updatedAt: now }];
        saveCustomFieldValues(next);
        return next;
      });
    },
    []
  );

  const handleQuickBackup = useCallback(() => {
    try {
      setAutofillConfirmReq(null);
      setSaveBackupModalOpen(true);
    } catch (err) {
      showToast(
        err instanceof Error
          ? `تعذر فتح نافذة حفظ البيانات: ${err.message}`
          : 'تعذر فتح نافذة حفظ البيانات.'
      );
    }
  }, [showToast]);

  const handleRefreshDailyBackup = useCallback(async () => {
    try {
      const latest = getDailyAutoBackup();
      if (latest) {
        setDailyBackup(latest);
        return;
      }
      const created = await ensureDailyAutoBackup(false);
      setDailyBackup(created);
    } catch {
      // non-blocking
    }
  }, []);

  // Flat ordered sequence of (screenId, tabId) for Footer Previous / Save & Next navigation
  const navigationSequence = useMemo(() => {
    const seq: { screenId: ScreenId; tabId: string }[] = [];
    for (const s of SCREENS) {
      for (const t of s.tabs) {
        seq.push({ screenId: s.id, tabId: t.id });
      }
    }
    return seq;
  }, []);

  const currentTabId = activeTabsByScreen[activeScreen] ?? getScreenById(activeScreen).tabs[0].id;
  const currentSeqIndex = navigationSequence.findIndex(
    (item) => item.screenId === activeScreen && item.tabId === currentTabId
  );

  const canGoPrevious = currentSeqIndex > 0;
  const canGoNext = currentSeqIndex >= 0 && currentSeqIndex < navigationSequence.length - 1;

  const handleFooterPrevious = () => {
    if (!canGoPrevious) return;
    const prevItem = navigationSequence[currentSeqIndex - 1];
    handleSelectScreen(prevItem.screenId, prevItem.tabId);
  };

  const handleFooterSaveAndNext = () => {
    try {
      const okSettings = saveSettings(settings);
      const okFields = saveCustomFieldValues(customFieldValues);
      if (!okSettings || !okFields) {
        showToast('تعذر حفظ بعض البيانات على الجهاز (تحقق من مساحة التخزين).');
        return;
      }
      if (canGoNext) {
        const nextItem = navigationSequence[currentSeqIndex + 1];
        handleSelectScreen(nextItem.screenId, nextItem.tabId);
        showToast('تم الحفظ على الجهاز والانتقال للتالي.');
      } else {
        showToast('تم حفظ جميع الإعدادات على الجهاز.');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? `حدث خطأ أثناء الحفظ: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء الحفظ.'
      );
    }
  };

  const handleFooterClose = () => {
    if (autofillConfirmReq) {
      setAutofillConfirmReq(null);
      return;
    }
    if (isMobileSidebarOpen) {
      setIsMobileSidebarOpen(false);
      return;
    }
    setActiveChildCode(undefined);
    handleSelectScreen('dashboard', 'overview');
  };

  const currentScreenDef = getScreenById(activeScreen);
  const currentTabDef =
    currentScreenDef.tabs.find((t) => t.id === currentTabId) ?? currentScreenDef.tabs[0];

  const parentViewParams = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('parentView');
    const token = params.get('token');
    if (!code || !token) return null;
    return { code, token };
  }, []);

  const copyLinkParams = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return parseCopyLinkParams(window.location.search);
  }, []);

  const copyLinkRecord = useMemo(() => {
    if (!copyLinkParams) return null;
    return loadCopiesLog().find((c) => c.copyId === copyLinkParams.copyId) ?? null;
  }, [copyLinkParams]);

  const [parentLinkUnlocked, setParentLinkUnlocked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = parseCopyLinkParams(window.location.search);
    if (!p || p.role !== 'parent') return false;
    try {
      return localStorage.getItem(`rehab_parent_unlocked_${p.copyId}`) === '1';
    } catch {
      return false;
    }
  });
  const [parentCodeInput, setParentCodeInput] = useState('');
  const [parentCodeErr, setParentCodeErr] = useState('');

  const isNonMainCopyLink = Boolean(copyLinkParams && copyLinkParams.role !== 'main_center');

  // Bind non-main copy link to the first device that opens it
  const copyLinkDeviceBlocked = useMemo(() => {
    if (!copyLinkParams || copyLinkParams.role === 'main_center') return false;
    try {
      const bindKey = `rehab_link_dev_${copyLinkParams.copyId}`;
      const myDev = getOrCreateDeviceId();
      const existing = localStorage.getItem(bindKey);
      if (!existing) {
        localStorage.setItem(bindKey, myDev);
        return false;
      }
      return existing !== myDev;
    } catch {
      return false;
    }
  }, [copyLinkParams]);

  const effectiveCopyExpiry = copyLinkRecord?.expiresAt ?? copyLinkParams?.expiresAt ?? null;
  const copyDaysLeft = useMemo(
    () => (isNonMainCopyLink ? getDaysUntilExpiry(effectiveCopyExpiry) : null),
    [isNonMainCopyLink, effectiveCopyExpiry]
  );

  // Sync activeUserRole softly when opening a non-main copy link (does not delete/alter saved settings)
  const effectiveSettings = useMemo<SystemSettings>(() => {
    if (!copyLinkParams || copyLinkParams.role === 'main_center') return settings;
    const roleMap: Record<string, SystemSettings['activeUserRole']> = {
      manager: 'manager',
      secretary: 'reception',
      specialist: 'specialist',
      parent: 'parent',
      trial: 'manager',
    };
    const mapped = roleMap[copyLinkParams.role] || settings.activeUserRole;
    return {
      ...settings,
      activeUserRole: mapped,
      activeActorName: copyLinkRecord?.recipientName || copyLinkParams.recipientName || settings.activeActorName,
    };
  }, [copyLinkParams, copyLinkRecord, settings]);

  // Track delivery status automatically when a non-main copy link is opened
  useEffect(() => {
    if (!copyLinkParams || copyLinkParams.role === 'main_center') return;
    try {
      markCopyReceived(copyLinkParams.copyId);
      const isStopped = copyLinkRecord?.status === 'موقوفة';
      const isExpired = copyDaysLeft !== null && copyDaysLeft < 0;
      if (!isStopped && !isExpired && !copyLinkDeviceBlocked) {
        if (copyLinkParams.role !== 'parent' || parentLinkUnlocked) {
          markCopyActivated(copyLinkParams.copyId);
        }
      }
    } catch {
      // non-blocking delivery tracking
    }
  }, [copyLinkParams, copyLinkRecord?.status, copyDaysLeft, copyLinkDeviceBlocked, parentLinkUnlocked]);

  if (parentViewParams) {
    return (
      <ParentPortalView
        settings={settings}
        childrenRecords={childrenRecords as ChildProfileRecord[]}
        initialChildCode={parentViewParams.code}
        initialToken={parentViewParams.token}
      />
    );
  }

  // Handle Generated Copy Link states (stopped / expired / wrong device / parent child-code gate)
  if (copyLinkParams && copyLinkParams.role !== 'main_center') {
    const isStopped = copyLinkRecord?.status === 'موقوفة';
    const isExpired = copyDaysLeft !== null && copyDaysLeft < 0;
    const centerContact = settings.whatsapp || settings.phone || settings.centerName || 'المركز';

    if (isStopped) {
      return (
        <div
          className="min-h-screen w-full flex items-center justify-center p-4"
          style={{ background: 'var(--background)', color: 'var(--text)' }}
        >
          <div className="card max-w-md w-full p-5 text-center flex flex-col gap-2">
            <h1 className="text-base font-bold text-rose-700">هذه النسخة موقوفة مؤقتاً</h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              بياناتك محفوظة ولم يتم حذفها. يرجى التواصل مع المركز: <strong>{centerContact}</strong>
            </p>
          </div>
          <div
            className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none"
            style={{ opacity: 0.6, background: 'var(--surface)', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}
          >
            حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
          </div>
        </div>
      );
    }

    if (isExpired) {
      return (
        <div
          className="min-h-screen w-full flex items-center justify-center p-4"
          style={{ background: 'var(--background)', color: 'var(--text)' }}
        >
          <div className="card max-w-md w-full p-5 text-center flex flex-col gap-2">
            <h1 className="text-base font-bold text-rose-700">انتهت صلاحية هذه النسخة</h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              تاريخ الانتهاء: <strong dir="ltr">{effectiveCopyExpiry}</strong>. بياناتك محفوظة ولم يتم حذفها. يرجى التواصل مع المركز للتجديد: <strong>{centerContact}</strong>
            </p>
          </div>
          <div
            className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none"
            style={{ opacity: 0.6, background: 'var(--surface)', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}
          >
            حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
          </div>
        </div>
      );
    }

    if (copyLinkDeviceBlocked) {
      return (
        <div
          className="min-h-screen w-full flex items-center justify-center p-4"
          style={{ background: 'var(--background)', color: 'var(--text)' }}
        >
          <div className="card max-w-md w-full p-5 text-center flex flex-col gap-2">
            <h1 className="text-base font-bold text-rose-700">هذه النسخة مفعلة لجهاز واحد فقط، تواصل مع المركز</h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              للتواصل: <strong>{centerContact}</strong>
            </p>
          </div>
          <div
            className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none"
            style={{ opacity: 0.6, background: 'var(--surface)', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}
          >
            حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
          </div>
        </div>
      );
    }

    if (copyLinkParams.role === 'parent') {
      const targetChildCode = (copyLinkRecord?.childCode || copyLinkParams.childCode || '').trim();
      if (!parentLinkUnlocked) {
        return (
          <div
            className="min-h-screen w-full flex items-center justify-center p-4"
            style={{ background: 'var(--background)', color: 'var(--text)' }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const entered = parentCodeInput.trim().toUpperCase();
                if (!entered) {
                  setParentCodeErr('يرجى إدخال كود الطفل.');
                  return;
                }
                if (targetChildCode && entered !== targetChildCode.toUpperCase()) {
                  setParentCodeErr('كود الطفل غير صحيح، يرجى التأكد من المركز.');
                  return;
                }
                try {
                  localStorage.setItem(`rehab_parent_unlocked_${copyLinkParams.copyId}`, '1');
                  markCopyActivated(copyLinkParams.copyId);
                } catch {
                  // ignore
                }
                setParentCodeErr('');
                setParentLinkUnlocked(true);
              }}
              className="card max-w-sm w-full p-5 flex flex-col gap-3 text-center"
            >
              <h1 className="text-base font-bold">
                نسخة ولي الأمر — {settings.centerName || 'مركز التأهيل'}
              </h1>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                أدخل كود الطفل بالمركز لفتح النسخة (بدون كلمة مرور):
              </p>
              <input
                type="text"
                value={parentCodeInput}
                onChange={(e) => {
                  setParentCodeInput(e.target.value);
                  setParentCodeErr('');
                }}
                placeholder="مثال: C-001"
                dir="ltr"
                className="h-10 px-3 rounded border text-center font-mono-tabular text-sm"
                style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
              />
              {parentCodeErr && <p className="text-xs text-rose-600 font-medium">{parentCodeErr}</p>}
              <button type="submit" className="btn btn-pri w-full justify-center">
                فتح النسخة
              </button>
            </form>
            <div
              className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none"
              style={{ opacity: 0.6, background: 'var(--surface)', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}
            >
              حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
            </div>
          </div>
        );
      }

      const foundLocalChild = (childrenRecords as ChildProfileRecord[]).find(
        (c) =>
          !c.archived &&
          c.code.trim().toUpperCase() === targetChildCode.toUpperCase()
      );
      if (foundLocalChild) {
        return (
          <>
            <ParentPortalView
              settings={effectiveSettings}
              childrenRecords={childrenRecords as ChildProfileRecord[]}
              initialChildCode={foundLocalChild.code}
              initialToken={foundLocalChild.parentAccessCode || targetChildCode}
              allowChildCodeMatch={true}
            />
            <div
              className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none"
              style={{ opacity: 0.6, background: 'var(--surface)', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}
            >
              حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
            </div>
          </>
        );
      }

      return (
        <div
          className="min-h-screen w-full flex items-center justify-center p-4"
          style={{ background: 'var(--background)', color: 'var(--text)' }}
        >
          <div className="card max-w-md w-full p-5 text-center flex flex-col gap-2">
            <h1 className="text-base font-bold">
              تم فتح نسخة ولي الأمر — {settings.centerName || 'مركز التأهيل'}
            </h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              تم التحقق بنجاح من كود الطفل <strong dir="ltr">{targetChildCode || '-'}</strong>. هذه النسخة مخصصة للعرض فقط على جهازك. لعرض آخر الجلسات والتقارير على هذا الجهاز، اطلب من المركز إرسال نسخة ملف HTML أوفلاين للطفل أو ملف المزامنة.
            </p>
            {centerContact && (
              <p className="text-xs font-medium">للتواصل مع المركز: <strong dir="ltr">{centerContact}</strong></p>
            )}
          </div>
          <div
            className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none"
            style={{ opacity: 0.6, background: 'var(--surface)', color: 'var(--text-muted)', borderTop: '1px solid var(--border)' }}
          >
            حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
          </div>
        </div>
      );
    }
  }

  if (optLoginLocked && !isNonMainCopyLink) {
    return (
      <div
        className="min-h-screen w-full flex items-center justify-center p-4"
        style={{ background: 'var(--background)', color: 'var(--text)' }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (verifyOptionalUserLogin(optLoginUser, optLoginPass)) {
              try {
                sessionStorage.setItem('rehab_main_opt_unlocked_v1', '1');
              } catch {
                // ignore
              }
              setOptLoginErr('');
              setOptLoginLocked(false);
            } else {
              setOptLoginErr('اسم المستخدم أو كلمة المرور غير صحيحة.');
            }
          }}
          className="card max-w-sm w-full flex flex-col gap-3 p-5"
        >
          <h1 className="text-base font-bold text-center">
            {settings.centerName || 'نظام إدارة مركز التأهيل'}
          </h1>
          <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
            تسجيل الدخول الاختياري (يمكن تعديله أو إيقافه من الإعدادات)
          </p>
          <input
            type="text"
            value={optLoginUser}
            onChange={(e) => setOptLoginUser(e.target.value)}
            placeholder="اسم المستخدم"
            className="h-9 px-3 rounded border text-sm"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            required
          />
          <input
            type="password"
            value={optLoginPass}
            onChange={(e) => setOptLoginPass(e.target.value)}
            placeholder="كلمة المرور"
            className="h-9 px-3 rounded border text-sm"
            style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
            required
          />
          {optLoginErr && <p className="text-xs text-rose-600">{optLoginErr}</p>}
          <button type="submit" className="btn btn-pri w-full justify-center">
            دخول
          </button>
        </form>
      </div>
    );
  }

  return (
    <div
      className="h-screen w-full flex flex-col overflow-hidden pb-[22px] relative"
      style={{ background: 'var(--background)', color: 'var(--text)' }}
    >
      {/* Subtle non-blocking watermark (screen & print) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none z-10 flex items-center justify-center overflow-hidden"
      >
        <span
          className="text-lg sm:text-xl font-bold whitespace-nowrap -rotate-[22deg]"
          style={{ color: 'rgba(15, 23, 42, 0.035)' }}
        >
          {isNonMainCopyLink && copyLinkParams
            ? `${effectiveSettings.activeActorName || COPY_TYPE_LABELS[copyLinkParams.role]} · ${copyLinkRecord?.copyNumber || copyLinkParams.copyId}`
            : `${settings.activeActorName || settings.centerName || 'المركز الأساسي'} · MAIN-0001`}
        </span>
      </div>

      {/* 3-day expiry warning bar inside non-main copy links */}
      {isNonMainCopyLink && copyDaysLeft !== null && copyDaysLeft <= 3 && (
        <div
          role="status"
          className="no-print bg-amber-50 border-b border-amber-300 text-amber-900 text-xs px-3 py-1.5 text-center font-medium shrink-0"
        >
          تنبيه: متبقي <strong>{copyDaysLeft}</strong> يوم على انتهاء صلاحية هذه النسخة ({effectiveCopyExpiry}).
        </div>
      )}

      <Header
        settings={effectiveSettings}
        uiTheme={uiTheme}
        isSidebarOpen={isMobileSidebarOpen}
        onChangeUiTheme={setUiTheme}
        onToggleSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
        onQuickBackup={handleQuickBackup}
        onOpenSettings={() => handleSelectScreen('settings', 'identity')}
        onGoHome={() => handleSelectScreen('dashboard', 'overview')}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <Sidebar
          activeScreen={activeScreen}
          isOpen={isMobileSidebarOpen}
          childrenRecords={childrenRecords}
          settings={settings}
          onSelectScreen={handleSelectScreen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        <main className="flex-1 min-w-0 overflow-y-auto p-3 pb-8 sm:p-5 sm:pb-8">
          <div className="container max-w-4xl mx-auto">
            {activeScreen === 'dashboard' ? (
              <DashboardScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onNavigateToTarget={handleSelectScreen}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onNotify={showToast}
              />
            ) : activeScreen === 'settings' ? (
              <SettingsScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                tableCounts={tableCounts}
                dailyBackup={dailyBackup}
                onSelectTab={handleSelectTab}
                onUpdateSettings={handleUpdateSettings}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseCounts={refreshDatabaseSummary}
                onBackupRestored={() => {
                  setSettings(loadSettings());
                  setCustomFields(loadCustomFields());
                  setCustomFieldValues(loadCustomFieldValues());
                  setDailyBackup(getDailyAutoBackup());
                  setDataRefreshVersion((v) => v + 1);
                }}
                onOpenSaveBackupModal={() => setSaveBackupModalOpen(true)}
                onDailyBackupUpdated={handleRefreshDailyBackup}
                onNotify={showToast}
                isNonMainCopy={isNonMainCopyLink}
              />
            ) : activeScreen === 'library' ? (
              <LibraryScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                childrenRecords={childrenRecords}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'children' ? (
              <ChildrenScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                initialChildCode={activeChildCode}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onOpenReportsScreen={() => handleSelectScreen('reports', 'case_report')}
                onNotify={showToast}
              />
            ) : activeScreen === 'staff' ? (
              <StaffScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'referrals' ? (
              <ReferralsScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'assessments' ? (
              <AssessmentsScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'plans' ? (
              <PlansScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'sessions' ? (
              <SessionsScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'finance' ? (
              <FinanceScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'reports' ? (
              <ReportsScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'training' ? (
              <TrainingScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'inpatient' ? (
              <InpatientScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'notifications_center' ? (
              <WhatsappNotificationsScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onNavigateScreen={handleSelectScreen}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : activeScreen === 'attendance' ? (
              <AttendanceScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                settings={settings}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onRefreshDatabaseSummary={refreshDatabaseSummary}
                onNotify={showToast}
              />
            ) : (
              <ModuleScreen
                screen={currentScreenDef}
                activeTabId={currentTabDef.id}
                activeChildCode={activeChildCode}
                settings={settings}
                records={screenRecords}
                customFields={customFields}
                customFieldValues={customFieldValues}
                onSelectTab={handleSelectTab}
                onAddCustomField={handleAddCustomField}
                onUpdateCustomFieldValue={handleUpdateCustomFieldValue}
                onRequestAutofillConfirm={setAutofillConfirmReq}
                onNotify={showToast}
              />
            )}
          </div>
        </main>
      </div>

      <Footer
        currentLocationLabel={`${currentScreenDef.label} / ${currentTabDef.label}`}
        canGoPrevious={canGoPrevious}
        canGoNext={canGoNext}
        onClose={handleFooterClose}
        onSaveAndNext={handleFooterSaveAndNext}
        onPrevious={handleFooterPrevious}
      />

      {/* Smart Autofill Manual-Overwrite Protection Modal (Rule 19) */}
      {autofillConfirmReq && (
        <div
          className="no-print modal-bd active"
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد الملء التلقائي"
          onClick={() => setAutofillConfirmReq(null)}
        >
          <div className="modal-w max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="modal-h flex items-center justify-between">
              <h2 className="text-sm font-bold">
                تأكيد استبدال البيانات المكتوبة يدوياً
              </h2>
              <button
                type="button"
                onClick={() => setAutofillConfirmReq(null)}
                className="btn btn-ghost btn-sm"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="modal-b flex flex-col gap-3">
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                الحقل <strong>{autofillConfirmReq.fieldLabel}</strong> يحتوي بالفعل على بيانات مكتوبة يدوياً. هل تريد استبدالها بالقيمة المحفوظة سابقاً؟
              </p>
              <div
                className="border rounded p-2.5 flex flex-col gap-1 text-xs"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border)' }}
              >
                <span style={{ color: 'var(--text-muted)' }}>القيمة المقترحة:</span>
                <span className="font-medium full-name-display" style={{ color: 'var(--text)' }}>
                  {autofillConfirmReq.suggestedValue}
                </span>
              </div>
            </div>
            <div className="modal-f">
              <button
                type="button"
                onClick={() => setAutofillConfirmReq(null)}
                className="btn btn-sec btn-sm"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => {
                  autofillConfirmReq.onConfirm(autofillConfirmReq.suggestedValue);
                  setAutofillConfirmReq(null);
                }}
                className="btn btn-suc btn-sm"
              >
                تأكيد الاستبدال
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Data Copy Popup Modal (showSaveFilePicker + Mobile Download Fallback) */}
      <SaveBackupModal
        isOpen={saveBackupModalOpen}
        onClose={() => setSaveBackupModalOpen(false)}
        onNotify={showToast}
        onBackupSaved={handleRefreshDailyBackup}
      />

      {/* Non-blocking Toast Feedback */}
      {toastMessage && (
        <div className="no-print app-toast-container">
          <div role="status" className="app-toast">
            {toastMessage}
          </div>
        </div>
      )}

      {/* Fixed subtle Copyright Footer — never blocks content, scrolling, or clicks */}
      <div
        className="no-print fixed bottom-0 left-0 right-0 h-[22px] z-20 flex items-center justify-center px-2 text-[10.5px] leading-none pointer-events-none select-none overflow-hidden text-ellipsis whitespace-nowrap"
        style={{
          opacity: 0.6,
          background: 'var(--surface)',
          color: 'var(--text-muted)',
          borderTop: '1px solid var(--border)',
        }}
        aria-label="حقوق الملكية"
      >
        حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
      </div>
    </div>
  );
}
