// --- ONE Shared WhatsApp Launcher & Phone Normalizer for the entire project ---
// Strictly uses normal WhatsApp (com.whatsapp), NEVER WhatsApp Business.

export type WhatsAppDeviceMode = 'mobile' | 'desktop';
export type DetectedPlatform = 'android' | 'huawei' | 'iphone' | 'desktop';

export const WA_DEVICE_PREF_KEY = 'rehab_wa_device_pref_v1';
export const WA_NOTIFY_EVENT = 'rehab-whatsapp-notify';

export function emitWhatsAppNotice(message: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(WA_NOTIFY_EVENT, { detail: { message } }));
  } catch {
    // ignore event dispatch errors
  }
}

export function convertArabicDigitsToAscii(input: string): string {
  return String(input || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

/**
 * Cleans phone numbers and converts Egyptian mobiles starting with 01 into 201xxxxxxxxx.
 * Rejects empty or invalid numbers with a clear Arabic error message.
 */
export function normalizeWhatsAppPhone(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const ascii = convertArabicDigitsToAscii(raw).trim();
  if (!ascii) {
    return {
      valid: false,
      normalized: '',
      error: 'يرجى إدخال رقم موبايل المستلم أولاً قبل الإرسال على واتساب.',
    };
  }
  let digits = ascii.replace(/\D+/g, '');
  if (!digits) {
    return {
      valid: false,
      normalized: '',
      error: 'رقم الموبايل غير صحيح. يرجى كتابة أرقام فقط مثل: 01012345678.',
    };
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Egyptian mobile: 010 / 011 / 012 / 015 + 8 digits (11 digits total) -> 201xxxxxxxxx
  if (/^01[0125]\d{8}$/.test(digits)) {
    return { valid: true, normalized: `2${digits}` };
  }
  // Egyptian mobile without leading 0: 10 / 11 / 12 / 15 + 8 digits (10 digits) -> 201xxxxxxxxx
  if (/^1[0125]\d{8}$/.test(digits)) {
    return { valid: true, normalized: `20${digits}` };
  }
  // Already in Egyptian international format: 201[0125]xxxxxxxx (12 digits)
  if (/^201[0125]\d{8}$/.test(digits)) {
    return { valid: true, normalized: digits };
  }
  if (digits.startsWith('01')) {
    return {
      valid: false,
      normalized: '',
      error: 'رقم الموبايل المصري غير مكتمل أو غير صحيح (يجب أن يكون 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).',
    };
  }
  if (digits.startsWith('201')) {
    return {
      valid: false,
      normalized: '',
      error: 'رقم الموبايل الدولي غير مكتمل (يجب أن يكون 12 رقم بصيغة 201xxxxxxxxx).',
    };
  }
  if (!digits.startsWith('0') && digits.length >= 10 && digits.length <= 15) {
    return { valid: true, normalized: digits };
  }
  return {
    valid: false,
    normalized: '',
    error: 'رقم الموبايل غير صحيح. مثال صحيح: 01012345678 أو 201012345678.',
  };
}

export function detectPlatform(userAgentOverride?: string): DetectedPlatform {
  const ua =
    userAgentOverride ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iphone';
  if (/Huawei|HMSCore|HarmonyOS|HBPC|HUAWEI/i.test(ua)) return 'huawei';
  if (/Android/i.test(ua)) return 'android';
  if (
    !userAgentOverride &&
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    navigator.maxTouchPoints > 1 &&
    window.innerWidth <= 900
  ) {
    return 'android';
  }
  return 'desktop';
}

export function isMobileDevice(userAgentOverride?: string): boolean {
  return detectPlatform(userAgentOverride) !== 'desktop';
}

export function getSavedWhatsAppDeviceMode(): WhatsAppDeviceMode | null {
  try {
    const val = localStorage.getItem(WA_DEVICE_PREF_KEY);
    if (val === 'mobile' || val === 'desktop') return val;
    return null;
  } catch {
    return null;
  }
}

export function setSavedWhatsAppDeviceMode(mode: WhatsAppDeviceMode): void {
  try {
    localStorage.setItem(WA_DEVICE_PREF_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function buildWhatsAppLinks(
  phone: string,
  message: string
): {
  valid: boolean;
  error?: string;
  normalizedPhone: string;
  encodedMessage: string;
  deepLink: string;
  androidIntentUrl: string;
  waMeFallbackUrl: string;
  webUrl: string;
} {
  const check = normalizeWhatsAppPhone(phone);
  const encodedMessage = encodeURIComponent(message || '');
  if (!check.valid) {
    return {
      valid: false,
      error: check.error,
      normalizedPhone: '',
      encodedMessage,
      deepLink: '',
      androidIntentUrl: '',
      waMeFallbackUrl: '',
      webUrl: '',
    };
  }
  const p = check.normalized;
  return {
    valid: true,
    normalizedPhone: p,
    encodedMessage,
    deepLink: `whatsapp://send?phone=${p}&text=${encodedMessage}`,
    androidIntentUrl: `intent://send?phone=${p}&text=${encodedMessage}#Intent;scheme=whatsapp;package=com.whatsapp;end`,
    waMeFallbackUrl: `https://wa.me/${p}?text=${encodedMessage}`,
    webUrl: `https://web.whatsapp.com/send?phone=${p}&text=${encodedMessage}`,
  };
}

export interface OpenWhatsAppOptions {
  /** Override automatic device detection ('mobile' opens whatsapp:// app, 'desktop' opens web.whatsapp.com). */
  mode?: WhatsAppDeviceMode;
  /** Optional notification callback for showing success/error Arabic feedback. */
  onNotify?: (message: string) => void;
  /** If true, persists the chosen mode in localStorage. */
  rememberChoice?: boolean;
}

export interface OpenWhatsAppResult {
  ok: boolean;
  error?: string;
  mode?: WhatsAppDeviceMode;
  platform?: DetectedPlatform;
  normalizedPhone?: string;
  urlUsed?: string;
}

/**
 * ONE shared WhatsApp launcher for every WhatsApp button in the entire project.
 * - Mobile (Android / Huawei / iPhone): opens normal WhatsApp APP directly via whatsapp://
 *   using window.location.href IMMEDIATELY inside the click handler (NO target="_blank",
 *   NO setTimeout before opening). Android/Huawei gets intent:// fallback then wa.me after 1.5s.
 * - Computer: opens WhatsApp Web in a new tab (https://web.whatsapp.com/send?...).
 */
export function openWhatsApp(
  phone: string,
  message: string,
  options?: OpenWhatsAppOptions
): OpenWhatsAppResult {
  const notify = (msg: string) => {
    if (options?.onNotify) options.onNotify(msg);
    else emitWhatsAppNotice(msg);
  };

  try {
    const links = buildWhatsAppLinks(phone, message);
    if (!links.valid) {
      const errMsg = links.error || 'رقم الموبايل غير صحيح، لم يتم فتح واتساب.';
      notify(errMsg);
      return { ok: false, error: errMsg };
    }

    const platform = detectPlatform();
    const detectedMode: WhatsAppDeviceMode = platform === 'desktop' ? 'desktop' : 'mobile';
    const mode: WhatsAppDeviceMode = options?.mode ?? detectedMode;

    if (options?.rememberChoice && options.mode) {
      setSavedWhatsAppDeviceMode(options.mode);
    }

    if (mode === 'mobile') {
      // Track if the native WhatsApp app took focus so fallbacks cancel immediately
      let appOpened = false;
      let intentTimer: number | null = null;
      let waMeTimer: number | null = null;

      const cancelFallbacks = () => {
        appOpened = true;
        if (intentTimer !== null) {
          window.clearTimeout(intentTimer);
          intentTimer = null;
        }
        if (waMeTimer !== null) {
          window.clearTimeout(waMeTimer);
          waMeTimer = null;
        }
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', cancelFallbacks);
        window.removeEventListener('blur', cancelFallbacks);
      };

      const onVisibility = () => {
        if (document.hidden || document.visibilityState === 'hidden') {
          cancelFallbacks();
        }
      };

      if (typeof document !== 'undefined' && typeof window !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', cancelFallbacks);
        window.addEventListener('blur', cancelFallbacks);

        // OPEN IMMEDIATELY inside click handler via window.location.href (NOT window.open / NOT target="_blank")
        window.location.href = links.deepLink;

        // Android / Huawei: fallback to intent:// targeting normal WhatsApp (com.whatsapp)
        if (platform === 'android' || platform === 'huawei') {
          intentTimer = window.setTimeout(() => {
            if (!appOpened && !document.hidden) {
              try {
                window.location.href = links.androidIntentUrl;
              } catch {
                // ignore and let final wa.me fallback handle it
              }
            }
          }, 700);
        }

        // Final fallback after 1.5 seconds if the app still did not open
        waMeTimer = window.setTimeout(() => {
          const stillVisible = !appOpened && !document.hidden;
          cancelFallbacks();
          if (stillVisible) {
            window.location.href = links.waMeFallbackUrl;
          }
        }, 1500);
      }

      notify(`جارٍ فتح تطبيق واتساب على الرقم ${links.normalizedPhone} — اضغط إرسال فقط.`);
      return {
        ok: true,
        mode: 'mobile',
        platform,
        normalizedPhone: links.normalizedPhone,
        urlUsed: links.deepLink,
      };
    }

    // Computer: open WhatsApp Web in a new tab
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const opened = window.open(links.webUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        const a = document.createElement('a');
        a.href = links.webUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        window.setTimeout(() => {
          if (a.parentNode) a.parentNode.removeChild(a);
        }, 1000);
      }
    }

    notify(`تم فتح واتساب ويب على الرقم ${links.normalizedPhone} — اضغط إرسال فقط.`);
    return {
      ok: true,
      mode: 'desktop',
      platform,
      normalizedPhone: links.normalizedPhone,
      urlUsed: links.webUrl,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? `تعذر فتح واتساب: ${err.message}`
        : 'تعذر فتح واتساب، يرجى المحاولة مرة أخرى.';
    notify(errMsg);
    return { ok: false, error: errMsg };
  }
}

/**
 * Native Web Share API wrapper with safe clipboard fallback.
 */
export async function shareOrCopy(params: {
  title: string;
  text: string;
  url?: string;
}): Promise<{ method: 'share' | 'copy' | 'cancelled' | 'failed' }> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({
        title: params.title,
        text: params.text,
        url: params.url,
      });
      return { method: 'share' };
    }
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'AbortError') return { method: 'cancelled' };
    // Otherwise fall through to copy
  }

  const copyPayload = params.url ? `${params.text}\n${params.url}` : params.text;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(params.url || copyPayload);
      return { method: 'copy' };
    }
  } catch {
    // fallback textarea
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = params.url || copyPayload;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return { method: ok ? 'copy' : 'failed' };
  } catch {
    return { method: 'failed' };
  }
}
