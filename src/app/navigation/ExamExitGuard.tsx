import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  useLocation,
  useNavigate,
  type NavigateFunction,
  type NavigateOptions,
  type To,
} from 'react-router-dom';

import ConfirmModal from '@/shared/components/feedback/ConfirmModal';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { useBackInterceptor } from './useBackInterceptor';
import { decideBackNavigation } from './backNavigation';
import {
  canStepBackForExamExit,
  clearExamActivationContext,
  consumeExamPopSuppressionFor,
  examExitBackSteps,
  getActiveExamSnapshot,
  getExamActivationPath,
  getExamBaseIdx,
  getExamGuardMarker,
  readExamHistoryIdx,
  readExamHistoryState,
  registerExamSession,
  setExamActivationContext,
  shouldConfirmExamExit,
  subscribeExamProtection,
  suppressNextExamPopTo,
  withExamGuardMarkerCleared,
} from './examProtection';

const EXAM_PROTECTED_CLASS = 'pk-exam-protected';

/** Events that can produce a selection or a copy/paste menu on web and WebView. */
const BLOCKED_EVENTS = [
  'selectstart',
  'copy',
  'cut',
  'contextmenu',
  'dragstart',
] as const;

let contentProtectCount = 0;
let confirmationRequester: (() => void) | null = null;

/** Used by exam page back buttons so the in-app arrow cannot bypass protection. */
export const requestExamExitConfirmation = (): boolean => {
  if (!confirmationRequester || getActiveExamSnapshot().length === 0) return false;
  confirmationRequester();
  return true;
};

const blockDefault = (event: Event): void => event.preventDefault();

/** Enabled only for the lifetime of an active exam session. */
const protectExamContent = (): void => {
  contentProtectCount += 1;
  if (contentProtectCount > 1) return;

  document.documentElement.classList.add(EXAM_PROTECTED_CLASS);
  for (const type of BLOCKED_EVENTS) {
    document.addEventListener(type, blockDefault, { capture: true, passive: false });
  }
};

const releaseExamContent = (): void => {
  contentProtectCount = Math.max(0, contentProtectCount - 1);
  if (contentProtectCount > 0) return;

  document.documentElement.classList.remove(EXAM_PROTECTED_CLASS);
  for (const type of BLOCKED_EVENTS) {
    document.removeEventListener(type, blockDefault, true);
  }
};

/** Merge an existing location.state with the sentinel marker safely. */
const guardedState = (baseState: unknown, sessionId: string) => {
  const base =
    baseState && typeof baseState === 'object'
      ? (baseState as Record<string, unknown>)
      : {};
  return { ...base, __pkExamGuard: sessionId };
};

/**
 * Registered at module evaluation, before BrowserRouter's own popstate
 * listener. React Router's history listener runs in useLayoutEffect, so any
 * restoration done here happens before the router reads window.location.
 * That keeps the exam mounted (answers, timer, position) even when several
 * Back presses arrive together and the browser coalesces them into one POP.
 */
const interceptExamPopBeforeRouter = (): void => {
  const idx = readExamHistoryIdx();
  if (consumeExamPopSuppressionFor(idx)) return;

  const activeIds = getActiveExamSnapshot();
  if (activeIds.length === 0) return;

  const state = readExamHistoryState();
  if (!shouldConfirmExamExit({ activeExamIds: activeIds, historyState: state })) return;

  const examPath = getExamActivationPath();
  if (!examPath) return;

  // Keep the guarded exam URL on top of history with a matching idx so
  // BrowserRouter's delta stays in sync. Forward history is truncated, but the
  // page we came from is either still below us or was the POP destination.
  const nextState = {
    usr: guardedState(state?.usr, activeIds[0]),
    key: state?.key,
    idx: idx + 1,
  };
  window.history.pushState(nextState, '', examPath);
  confirmationRequester?.();
};

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', interceptExamPopBeforeRouter);
}

/**
 * Keep one guarded copy of the exam URL on top of browser history. Any
 * existing guard marker counts as a sentinel, so a session id change cannot
 * stack extra entries.
 */
const ensureExamSentinel = (
  sessionId: string,
  path: string,
  navigate: NavigateFunction,
  baseState?: unknown
): void => {
  if (getExamGuardMarker(readExamHistoryState())) return;

  navigate(path, {
    state: guardedState(baseState ?? readExamHistoryState()?.usr, sessionId),
  });
};

/** Drop the duplicate sentinel when an exam ends on the same page. */
const collapseExamSentinel = (navigate: NavigateFunction): void => {
  const state = readExamHistoryState();
  if (!getExamGuardMarker(state)) return;

  const currentIdx = readExamHistoryIdx();
  window.history.replaceState(withExamGuardMarkerCleared(state), '');

  // After a coalesced Back the guarded entry already sits directly on top of
  // the pre-exam page; stepping back again would discard that page.
  if (currentIdx > (getExamBaseIdx() ?? 0)) {
    suppressNextExamPopTo(currentIdx - 1);
    navigate(-1);
  }
};

/**
 * Leave a completed exam for its result page without leaving a duplicate exam
 * entry in browser history (Back from the result must go to the previous page).
 */
export const completeExamNavigation = (
  navigate: NavigateFunction,
  to: To,
  options?: NavigateOptions
): void => {
  const state = readExamHistoryState();
  if (!getExamGuardMarker(state)) {
    navigate(to, options);
    return;
  }

  const currentIdx = readExamHistoryIdx();
  window.history.replaceState(withExamGuardMarkerCleared(state), '');

  if (currentIdx > (getExamBaseIdx() ?? 0)) {
    const targetIdx = currentIdx - 1;
    suppressNextExamPopTo(targetIdx, () => {
      navigate(to, { ...options, replace: true });
    });
    navigate(-1);
    return;
  }

  navigate(to, { ...options, replace: true });
};

/**
 * Activate exam protection for one exam surface.
 *
 * active is the authoritative runtime state of an ongoing attempt (false once
 * submitted or legitimately completed), not a URL pattern.
 */
export const useExamProtection = (active: boolean, sessionId: string): void => {
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  const locationRef = useRef(location);
  const activatedPathRef = useRef<string | null>(null);
  const wasActiveRef = useRef(false);

  navigateRef.current = navigate;
  locationRef.current = location;

  useEffect(() => {
    if (!active) return undefined;

    const release = registerExamSession(sessionId);
    protectExamContent();
    const path =
      locationRef.current.pathname +
      locationRef.current.search +
      locationRef.current.hash;
    setExamActivationContext(path, readExamHistoryIdx());
    activatedPathRef.current =
      locationRef.current.pathname + locationRef.current.search;
    ensureExamSentinel(
      sessionId,
      path,
      navigateRef.current,
      locationRef.current.state
    );

    return () => {
      release();
      releaseExamContent();
      if (getExamActivationPath() === path) clearExamActivationContext();
    };
  }, [active, sessionId]);

  useEffect(() => {
    const currentPath =
      locationRef.current.pathname + locationRef.current.search;

    // Exam completed while still on the exam page (offline exam, battle,
    // challenge): remove the sentinel so one Back leaves the exam.
    if (
      wasActiveRef.current &&
      !active &&
      activatedPathRef.current === currentPath
    ) {
      collapseExamSentinel(navigateRef.current);
      activatedPathRef.current = null;
    }
    wasActiveRef.current = active;
  }, [active, sessionId]);
};

/**
 * Single owner of the exam exit confirmation on web and Android.
 *
 * - Browser Back: the pre-router popstate interceptor restores the guarded
 *   entry and opens this confirmation without letting the exam unmount.
 * - Android Back: a topmost back interceptor consumes the native press before
 *   AndroidBackButton can navigate; ConfirmModal registers its own
 *   interceptor while open so repeated presses only cancel the dialog.
 */
const ExamExitGuard: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const activeIds = useSyncExternalStore(
    subscribeExamProtection,
    getActiveExamSnapshot,
    getActiveExamSnapshot
  );
  const examActive = activeIds.length > 0;

  const [confirmOpen, setConfirmOpen] = useState(false);
  const confirmOpenRef = useRef(false);
  const navigateRef = useRef(navigate);

  navigateRef.current = navigate;

  const closeConfirmation = useCallback(() => {
    confirmOpenRef.current = false;
    setConfirmOpen(false);
  }, []);

  const openConfirmation = useCallback(() => {
    if (confirmOpenRef.current || getActiveExamSnapshot().length === 0) return;
    confirmOpenRef.current = true;
    setConfirmOpen(true);
  }, []);

  useEffect(() => {
    confirmationRequester = openConfirmation;
    return () => {
      confirmationRequester = null;
    };
  }, [openConfirmation]);

  // Auto-submit or completion can end the exam while the dialog is open.
  useEffect(() => {
    if (!examActive) closeConfirmation();
  }, [examActive, closeConfirmation]);

  // Android hardware/gesture Back while an exam is active.
  useBackInterceptor(() => {
    openConfirmation();
    return true;
  }, examActive);

  const handleCancel = useCallback(() => {
    closeConfirmation();
  }, [closeConfirmation]);

  const handleConfirm = useCallback(() => {
    closeConfirmation();
    if (getActiveExamSnapshot().length === 0) return;

    const currentIdx = readExamHistoryIdx();
    const steps = examExitBackSteps(currentIdx, getExamBaseIdx());

    if (canStepBackForExamExit(currentIdx, steps)) {
      suppressNextExamPopTo(currentIdx - steps);
      navigateRef.current(-steps);
      return;
    }

    // No in-app predecessor (direct/deep link): keep the existing safe-parent
    // fallback instead of closing the app mid-exam.
    const decision = decideBackNavigation({
      pathname: getExamActivationPath() ?? window.location.pathname,
      canGoBack: false,
      historyIndex: 0,
      examActive: true,
    });

    if (decision.type === 'navigate') {
      navigateRef.current(decision.to, { replace: decision.replace });
    } else {
      navigateRef.current('/dashboard/home', { replace: true });
    }
  }, [closeConfirmation]);

  return (
    <ConfirmModal
      isOpen={confirmOpen}
      title={t('exam.exitConfirmTitle')}
      message={t('exam.exitConfirmMessage')}
      cancelText={t('common.no')}
      confirmText={t('common.yes')}
      onCancel={handleCancel}
      onConfirm={handleConfirm}
    />
  );
};

export default ExamExitGuard;
