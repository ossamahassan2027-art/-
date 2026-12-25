import { useEffect, useRef } from 'react';

export const FORCE_CLOSE_ALL_EVENT = 'rehab:force-close-modals';
export const CLOSE_TOP_MODAL_EVENT = 'rehab:close-top-modal';

declare global {
  interface Window {
    forceCloseAllModals?: () => void;
  }
}

/**
 * Clears any stuck overlays, scroll-locks, or pointer-event blocks and tells
 * every mounted screen/component to immediately close all open modals.
 */
export function forceCloseAllModals(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(FORCE_CLOSE_ALL_EVENT));

  // Defensive DOM safety net in case any overlay class or scroll lock got stuck
  try {
    document.body.style.overflow = '';
    document.body.style.pointerEvents = '';
    document.documentElement.style.overflow = '';
    document.documentElement.style.pointerEvents = '';
    document.querySelectorAll('.modal-bd.active').forEach((el) => {
      el.classList.remove('active');
    });
  } catch {
    // Ignore DOM cleanup issues in non-browser contexts
  }
}

/**
 * Requests the currently open modal(s) to close (triggered by Escape key).
 */
export function requestCloseTopModal(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CLOSE_TOP_MODAL_EVENT));
}

/**
 * Registers a screen/component callback for both Escape and emergency Ctrl+Esc
 * modal close events. Uses a ref to avoid stale closures and listener churn.
 */
export function useForceCloseModals(onCloseAll: () => void): void {
  const cbRef = useRef(onCloseAll);
  cbRef.current = onCloseAll;

  useEffect(() => {
    const handler = () => {
      cbRef.current();
    };
    window.addEventListener(FORCE_CLOSE_ALL_EVENT, handler);
    window.addEventListener(CLOSE_TOP_MODAL_EVENT, handler);
    return () => {
      window.removeEventListener(FORCE_CLOSE_ALL_EVENT, handler);
      window.removeEventListener(CLOSE_TOP_MODAL_EVENT, handler);
    };
  }, []);
}

if (typeof window !== 'undefined') {
  window.forceCloseAllModals = forceCloseAllModals;
}
