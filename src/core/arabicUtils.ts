/**
 * Smart Arabic normalization & fuzzy matching utilities.
 * Handles common Arabic spelling variations: "احمد" == "أحمد", "إبراهيم" == "ابراهيم",
 * "مدرسة" == "مدرسه", "مستشفى" == "مستشفي", diacritics, and minor typos.
 */

import type {
  PaymentMethodType,
  ReferralSourceType,
  SubscriptionPlanType,
} from '../types/system';

const DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL_REGEX = /\u0640/g;

export function normalizeArabic(input: string): string {
  if (!input) return '';
  return input
    .trim()
    .toLowerCase()
    .replace(DIACRITICS_REGEX, '')
    .replace(TATWEEL_REGEX, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ');
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

export interface SmartSearchMatch<T> {
  item: T;
  score: number;
}

/**
 * General smart search function tolerant to Arabic spelling variants and minor typos.
 * Example: smartSearch(list, "احمد", (item) => [item.fullName, item.code])
 */
export function smartSearch<T>(
  items: T[],
  query: string,
  extractFields: (item: T) => string[]
): SmartSearchMatch<T>[] {
  const normQuery = normalizeArabic(query);
  if (!normQuery) return [];

  const queryTokens = normQuery.split(' ').filter(Boolean);
  const results: SmartSearchMatch<T>[] = [];

  for (const item of items) {
    const rawFields = extractFields(item).filter(Boolean);
    let bestScore = 0;

    for (const rawField of rawFields) {
      const normField = normalizeArabic(rawField);
      if (!normField) continue;

      if (normField === normQuery) {
        bestScore = Math.max(bestScore, 100);
        continue;
      }

      if (normField.startsWith(normQuery)) {
        bestScore = Math.max(bestScore, 90);
        continue;
      }

      if (normField.includes(normQuery)) {
        bestScore = Math.max(bestScore, 80);
        continue;
      }

      const fieldTokens = normField.split(' ').filter(Boolean);
      let matchedTokens = 0;
      let tokenScoreSum = 0;

      for (const qTok of queryTokens) {
        let maxTokScore = 0;
        for (const fTok of fieldTokens) {
          if (fTok === qTok) {
            maxTokScore = Math.max(maxTokScore, 75);
          } else if (fTok.startsWith(qTok) || fTok.includes(qTok)) {
            maxTokScore = Math.max(maxTokScore, 65);
          } else if (qTok.length >= 3 && fTok.length >= 3) {
            const dist = levenshteinDistance(qTok, fTok);
            const maxAllowed = qTok.length <= 4 ? 1 : 2;
            if (dist <= maxAllowed) {
              maxTokScore = Math.max(maxTokScore, 55 - dist * 10);
            }
          }
        }
        if (maxTokScore > 0) {
          matchedTokens++;
          tokenScoreSum += maxTokScore;
        }
      }

      if (matchedTokens === queryTokens.length && queryTokens.length > 0) {
        bestScore = Math.max(bestScore, Math.round(tokenScoreSum / queryTokens.length));
      }
    }

    if (bestScore > 0) {
      results.push({ item, score: bestScore });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

/**
 * Validates that a person's name is at least a full triple name (3+ complete words),
 * with no single-letter abbreviations, dots, "...", or placeholder words like "نموذج" / "تجريبي".
 */
export function validateTripleName(name: string): { valid: boolean; reason?: string } {
  const cleaned = name.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { valid: false, reason: 'اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار' };
  }
  if (
    cleaned.includes('.') ||
    cleaned.includes('...') ||
    /(^|\s)(نموذج|تجريبي|lorem)(\s|$)/i.test(cleaned)
  ) {
    return { valid: false, reason: 'اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار' };
  }
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length < 3) {
    return { valid: false, reason: 'اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار' };
  }
  if (parts.some((p) => p.length < 2)) {
    return { valid: false, reason: 'اكتب الاسم الكامل ثلاثي على الأقل بدون اختصار' };
  }
  return { valid: true };
}

export interface ChronologicalAge {
  years: number;
  months: number;
  days: number;
  formattedShort: string;
  formattedDetailed: string;
}

export function calculateChronologicalAge(
  birthDateStr: string,
  referenceDateStr?: string
): ChronologicalAge | null {
  if (!birthDateStr) return null;
  const birth = new Date(`${birthDateStr}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return null;

  let ref: Date;
  if (referenceDateStr) {
    const parsedRef = new Date(`${referenceDateStr}T00:00:00`);
    if (!Number.isNaN(parsedRef.getTime())) {
      ref = new Date(parsedRef.getFullYear(), parsedRef.getMonth(), parsedRef.getDate());
    } else {
      const today = new Date();
      ref = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    }
  } else {
    const today = new Date();
    ref = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  }

  if (birth > ref) return null;

  let years = ref.getFullYear() - birth.getFullYear();
  let months = ref.getMonth() - birth.getMonth();
  let days = ref.getDate() - birth.getDate();

  if (days < 0) {
    const prevMonthLastDay = new Date(ref.getFullYear(), ref.getMonth(), 0).getDate();
    days += prevMonthLastDay;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  return {
    years,
    months,
    days,
    formattedShort: `${years} سنة و ${months} شهر`,
    formattedDetailed: `${years} سنة و ${months} شهر و ${days} يوم`,
  };
}

export function isFutureDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  const ref = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return parsed > ref;
}

export function validateNationalId(value: string): {
  valid: boolean;
  cleaned: string;
  reason?: string;
} {
  const trimmed = value.trim();
  if (!trimmed) {
    return { valid: true, cleaned: '' };
  }
  if (/\D/.test(trimmed)) {
    return { valid: false, cleaned: trimmed, reason: 'الرقم القومي أرقام فقط' };
  }
  if (trimmed.length !== 14) {
    return {
      valid: false,
      cleaned: trimmed,
      reason: 'الرقم القومي يجب أن يكون 14 رقم',
    };
  }
  return { valid: true, cleaned: trimmed };
}

export function maskNationalId(value?: string): string {
  const cleaned = (value ?? '').trim();
  if (!cleaned) return '-';
  if (cleaned.length <= 4) return cleaned;
  return `**** **** ${cleaned.slice(-4)}`;
}

export const REFERRAL_SOURCE_OPTIONS: ReferralSourceType[] = [
  'طبيب',
  'جهة خارجية',
  'ولي أمر مباشر',
  'إعلان / سوشيال ميديا',
  'ترشيح من حالة أخرى',
  'أخرى',
];

export function formatReferralDisplay(rec: {
  referralSourceType?: string;
  referralDoctorName?: string;
  referralEntityDetails?: string;
}): string {
  const src = (rec.referralSourceType ?? '').trim();
  if (!src) return '';
  if (src === 'طبيب') {
    return rec.referralDoctorName ? `طبيب: ${rec.referralDoctorName}` : 'طبيب';
  }
  if ((src === 'جهة خارجية' || src === 'أخرى') && rec.referralEntityDetails?.trim()) {
    return `${src}: ${rec.referralEntityDetails.trim()}`;
  }
  return rec.referralEntityDetails?.trim()
    ? `${src} (${rec.referralEntityDetails.trim()})`
    : src;
}

export const SUBSCRIPTION_PLAN_OPTIONS: SubscriptionPlanType[] = [
  'جلسات فردية',
  'مجاميع',
  'رعاية نهارية',
  'برنامج مكثف شامل',
  'إقامة داخلية شاملة',
];

export function normalizeSubscriptionLabel(sub?: string): string {
  if (!sub) return '';
  if (sub === 'مكثف') return 'برنامج مكثف شامل';
  if (sub === 'إقامة داخلية') return 'إقامة داخلية شاملة';
  return sub;
}

export function matchesSubscriptionFilter(
  recordSub: string | undefined,
  filterSub: string
): boolean {
  if (!filterSub || filterSub === 'all') return true;
  if (!recordSub) return false;
  return normalizeSubscriptionLabel(recordSub) === normalizeSubscriptionLabel(filterSub);
}

export const PAYMENT_METHOD_ORDERED_OPTIONS: PaymentMethodType[] = [
  'نقدي',
  'شهري',
  'مقدم عدد جلسات',
  'فودافون كاش',
  'فيزا',
  'انستاباي',
  'تحويل بنكي',
  'تقسيط',
  'مجاناً',
];

export function formatGregorianDate(date: Date, lang: 'ar' | 'en' = 'ar'): string {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatHijriDate(date: Date, lang: 'ar' | 'en' = 'ar'): string {
  try {
    return new Intl.DateTimeFormat(
      lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura' : 'en-GB-u-ca-islamic-umalqura',
      {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }
    ).format(date);
  } catch {
    return new Intl.DateTimeFormat(
      lang === 'ar' ? 'ar-EG-u-ca-islamic' : 'en-GB-u-ca-islamic',
      {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }
    ).format(date);
  }
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
