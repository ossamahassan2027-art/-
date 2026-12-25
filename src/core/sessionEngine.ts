import type {
  ChildProfileRecord,
  SessionDurationOption,
  SessionRecord,
  SpecialistRecord,
  SystemSettings,
  WeekDayId,
} from '../types/system';
import { getLocalDateKey } from './arabicUtils';

const JS_DAY_TO_WEEKDAY_ID: Record<number, WeekDayId> = {
  0: 'sunday',
  1: 'monday',
  2: 'tuesday',
  3: 'wednesday',
  4: 'thursday',
  5: 'friday',
  6: 'saturday',
};

const WEEKDAY_ID_TO_ARABIC: Record<WeekDayId, string> = {
  saturday: 'السبت',
  sunday: 'الأحد',
  monday: 'الاثنين',
  tuesday: 'الثلاثاء',
  wednesday: 'الأربعاء',
  thursday: 'الخميس',
  friday: 'الجمعة',
};

export function getWeekDayIdForDate(dateStr: string): WeekDayId | null {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return JS_DAY_TO_WEEKDAY_ID[d.getDay()] ?? null;
}

export function getArabicDayLabel(dateStr: string): string {
  const dayId = getWeekDayIdForDate(dateStr);
  return dayId ? WEEKDAY_ID_TO_ARABIC[dayId] : '-';
}

export function isPastDate(dateStr: string, refDate: Date = new Date()): boolean {
  if (!dateStr) return false;
  return dateStr < getLocalDateKey(refDate);
}

export function timeToMinutes(timeStr: string): number {
  if (!timeStr || !timeStr.includes(':')) return -1;
  const [hh, mm] = timeStr.split(':').map((n) => Number(n));
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return -1;
  return hh * 60 + mm;
}

export function minutesToTime(totalMinutes: number): string {
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatTimeArabic(timeStr: string): string {
  const mins = timeToMinutes(timeStr);
  if (mins < 0) return timeStr || '-';
  const hh24 = Math.floor(mins / 60);
  const mm = mins % 60;
  const suffix = hh24 >= 12 ? 'م' : 'ص';
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${String(hh12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${suffix}`;
}

export function generateWorkingTimeSlots(
  settings: SystemSettings,
  durationMinutes: SessionDurationOption
): string[] {
  const startMins = timeToMinutes(settings.workStart || '09:00');
  const endMins = timeToMinutes(settings.workEnd || '21:00');
  if (startMins < 0 || endMins <= startMins) return [];

  const step = durationMinutes > 0 ? durationMinutes : 45;
  const slots: string[] = [];
  for (let t = startMins; t + step <= endMins; t += step) {
    slots.push(minutesToTime(t));
  }
  return slots;
}

function intervalsOverlap(
  startA: number,
  durA: number,
  startB: number,
  durB: number
): boolean {
  const endA = startA + durA;
  const endB = startB + durB;
  return startA < endB && startB < endA;
}

export interface SessionConflictValidationInput {
  childId: string;
  childName: string;
  specialistId: string;
  specialistName: string;
  sessionDate: string;
  sessionTime: string;
  durationMinutes: SessionDurationOption;
  excludeSessionId?: string;
  settings: SystemSettings;
  existingSessions: SessionRecord[];
}

export interface SessionConflictValidationResult {
  valid: boolean;
  message: string;
  suggestedTimes: string[];
}

export function getAvailableSlotsForSpecialistAndChild(params: {
  childId: string;
  specialistId: string;
  sessionDate: string;
  durationMinutes: SessionDurationOption;
  excludeSessionId?: string;
  settings: SystemSettings;
  existingSessions: SessionRecord[];
}): string[] {
  const {
    childId,
    specialistId,
    sessionDate,
    durationMinutes,
    excludeSessionId,
    settings,
    existingSessions,
  } = params;

  const dayId = getWeekDayIdForDate(sessionDate);
  if (!dayId) return [];
  if (settings.offDays.includes(dayId) || !settings.workingDays.includes(dayId)) {
    return [];
  }

  const allSlots = generateWorkingTimeSlots(settings, durationMinutes);
  const activeOnDay = existingSessions.filter(
    (s) =>
      !s.archived &&
      s.status !== 'إلغاء' &&
      s.sessionDate === sessionDate &&
      s.id !== excludeSessionId
  );

  return allSlots.filter((slotTime) => {
    const slotStart = timeToMinutes(slotTime);
    const hasConflict = activeOnDay.some((s) => {
      const sStart = timeToMinutes(s.sessionTime);
      const sDur = Number(s.durationMinutes) || settings.defaultSessionDuration || 45;
      if (!intervalsOverlap(slotStart, durationMinutes, sStart, sDur)) return false;
      return (
        (specialistId && s.specialistId === specialistId) ||
        (childId && s.childId === childId)
      );
    });
    return !hasConflict;
  });
}

export function validateSessionBooking(
  input: SessionConflictValidationInput
): SessionConflictValidationResult {
  const {
    childId,
    childName,
    specialistId,
    specialistName,
    sessionDate,
    sessionTime,
    durationMinutes,
    excludeSessionId,
    settings,
    existingSessions,
  } = input;

  if (!sessionDate) {
    return { valid: false, message: 'يرجى تحديد تاريخ الجلسة.', suggestedTimes: [] };
  }

  if (isPastDate(sessionDate)) {
    return {
      valid: false,
      message: 'لا يمكن حجز موعد في تاريخ ماضي',
      suggestedTimes: [],
    };
  }

  const dayId = getWeekDayIdForDate(sessionDate);
  if (!dayId || settings.offDays.includes(dayId) || !settings.workingDays.includes(dayId)) {
    return {
      valid: false,
      message: 'هذا اليوم إجازة',
      suggestedTimes: [],
    };
  }

  const workStartMins = timeToMinutes(settings.workStart || '09:00');
  const workEndMins = timeToMinutes(settings.workEnd || '21:00');
  const slotStart = timeToMinutes(sessionTime);
  const slotEnd = slotStart + durationMinutes;

  const availableNearby = getAvailableSlotsForSpecialistAndChild({
    childId,
    specialistId,
    sessionDate,
    durationMinutes,
    excludeSessionId,
    settings,
    existingSessions,
  });

  if (slotStart < 0 || slotStart < workStartMins || slotEnd > workEndMins) {
    return {
      valid: false,
      message: 'هذا الوقت خارج مواعيد العمل',
      suggestedTimes: availableNearby,
    };
  }

  const activeOnDay = existingSessions.filter(
    (s) =>
      !s.archived &&
      s.status !== 'إلغاء' &&
      s.sessionDate === sessionDate &&
      s.id !== excludeSessionId
  );

  // 1. Check specialist overlap
  const specConflict = activeOnDay.find((s) => {
    if (s.specialistId !== specialistId) return false;
    const sStart = timeToMinutes(s.sessionTime);
    const sDur = Number(s.durationMinutes) || settings.defaultSessionDuration || 45;
    return intervalsOverlap(slotStart, durationMinutes, sStart, sDur);
  });

  if (specConflict) {
    return {
      valid: false,
      message: `هذا الموعد محجوز - الأخصائي ${specialistName} لديه جلسة مع ${specConflict.childName} في نفس الوقت - اختر وقت آخر`,
      suggestedTimes: availableNearby,
    };
  }

  // 2. Check child overlap
  const childConflict = activeOnDay.find((s) => {
    if (s.childId !== childId) return false;
    const sStart = timeToMinutes(s.sessionTime);
    const sDur = Number(s.durationMinutes) || settings.defaultSessionDuration || 45;
    return intervalsOverlap(slotStart, durationMinutes, sStart, sDur);
  });

  if (childConflict) {
    return {
      valid: false,
      message: `الطفل ${childName} لديه جلسة أخرى في نفس الوقت - اختر وقت آخر`,
      suggestedTimes: availableNearby,
    };
  }

  return {
    valid: true,
    message: '',
    suggestedTimes: availableNearby,
  };
}

export function getCurrentWeekDateRange(refDate: Date = new Date()): {
  dateKey: string;
  dayLabel: string;
}[] {
  // Start week on Saturday (day 6 in JS)
  const ref = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const jsDay = ref.getDay(); // 0=Sun..6=Sat
  const offsetFromSat = (jsDay + 1) % 7;
  const sat = new Date(ref);
  sat.setDate(ref.getDate() - offsetFromSat);

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sat);
    d.setDate(sat.getDate() + i);
    const key = getLocalDateKey(d);
    return {
      dateKey: key,
      dayLabel: getArabicDayLabel(key),
    };
  });
}

// --- Item 7: Smart Alert Preparation Functions (تجهيز فقط للمراحل القادمة) ---

export interface ChildInactivityAlert {
  childId: string;
  childCode: string;
  childName: string;
  lastSessionDate: string | null;
  daysWithoutSession: number;
}

/**
 * Prepares alerts for active children who have not had a session in 14+ days.
 */
export function getChildrenWithoutSessionFor14Days(
  children: ChildProfileRecord[],
  sessions: SessionRecord[],
  referenceDate: Date = new Date()
): ChildInactivityAlert[] {
  const refDay = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const alerts: ChildInactivityAlert[] = [];

  for (const child of children) {
    if (child.archived || child.status !== 'نشط') continue;

    const childSessions = sessions
      .filter(
        (s) =>
          s.childId === child.id &&
          !s.archived &&
          (s.status === 'تمت' || s.status === 'محجوزة' || s.status === 'تأجيل')
      )
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));

    const latestDateStr = childSessions[0]?.sessionDate ?? null;
    const compareDateStr = latestDateStr ?? child.createdAt.slice(0, 10);
    const compareDate = new Date(`${compareDateStr}T00:00:00`);
    if (Number.isNaN(compareDate.getTime())) continue;

    const diffDays = Math.floor(
      (refDay.getTime() - compareDate.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (diffDays >= 14) {
      alerts.push({
        childId: child.id,
        childCode: child.code,
        childName: child.fullName,
        lastSessionDate: latestDateStr,
        daysWithoutSession: diffDays,
      });
    }
  }

  return alerts;
}

export interface TomorrowSessionAlert {
  sessionId: string;
  sessionDate: string;
  sessionTime: string;
  childId: string;
  childName: string;
  childCode: string;
  guardianWhatsapp: string;
  specialistId: string;
  specialistName: string;
  specialistWhatsapp: string;
  messagePreview: string;
}

/**
 * Prepares reminder payloads for tomorrow's sessions (parent + specialist).
 * Automated delivery will be wired in Phase 7.
 */
export function getTomorrowSessionReminders(
  sessions: SessionRecord[],
  children: ChildProfileRecord[],
  specialists: SpecialistRecord[],
  settings: SystemSettings,
  referenceDate: Date = new Date()
): TomorrowSessionAlert[] {
  const tomorrow = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + 1
  );
  const tomorrowKey = getLocalDateKey(tomorrow);

  return sessions
    .filter(
      (s) =>
        !s.archived &&
        (s.status === 'محجوزة' || s.status === 'تأجيل') &&
        s.sessionDate === tomorrowKey
    )
    .map((s) => {
      const child = children.find((c) => c.id === s.childId);
      const spec = specialists.find((sp) => sp.id === s.specialistId);
      const template =
        settings.appointmentReminderMessage ||
        'تذكير بموعد الجلسة غداً في المركز.';
      return {
        sessionId: s.id,
        sessionDate: s.sessionDate,
        sessionTime: s.sessionTime,
        childId: s.childId,
        childName: s.childName,
        childCode: s.childCode,
        guardianWhatsapp: child?.guardianWhatsapp ?? '',
        specialistId: s.specialistId,
        specialistName: s.specialistName,
        specialistWhatsapp: spec?.whatsapp ?? '',
        messagePreview: `${template} الطفل: ${s.childName} · التخصص: ${s.specialty} · الوقت: ${formatTimeArabic(
          s.sessionTime
        )}`,
      };
    });
}
