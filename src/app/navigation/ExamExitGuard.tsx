import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  useLocation,
  useNavigate,
  type NavigateFunction,
  type NavigateOptions,
  type To,
} from 'react-router-dom';

import ConfirmModal from '@/shared/components/feedback/ConfirmModal';
import { acquireContentProtection } from '@/shared/lib/contentProtection';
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

let confirmationRequester: (() => void) | null = null;

/** Used by exam page back buttons so the in-app arrow cannot bypass protection. */
export const requestExamExitConfirmation = (): boolean => {
  if (!confirmationRequester || getActiveExamSnapshot().length === 0) return false;
  confirmationRequester();
  return true;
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
    // Exam questions and options must not be selectable or copyable for the
    // whole attempt, in the browser and in the Android WebView.
    const releaseContent = acquireContentProtection();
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
      releaseContent();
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
  // One accepted exit at a time: a second tap on "হ্যাঁ" before the page
  // changes must not navigate twice or reopen the dialog.
  const leavingRef = useRef(false);
  const leavingTimerRef = useRef<number | null>(null);

  navigateRef.current = navigate;

  const closeConfirmation = useCallback(() => {
    confirmOpenRef.current = false;
    setConfirmOpen(false);
  }, []);

  const openConfirmation = useCallback(() => {
    if (leavingRef.current || confirmOpenRef.current) return;
    if (getActiveExamSnapshot().length === 0) return;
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
    if (!examActive) {
      closeConfirmation();
      leavingRef.current = false;
    }
  }, [examActive, closeConfirmation]);

  useEffect(
    () => () => {
      if (leavingTimerRef.current !== null) {
        window.clearTimeout(leavingTimerRef.current);
      }
    },
    []
  );

  // Android hardware/gesture Back while an exam is active.
  useBackInterceptor(() => {
    openConfirmation();
    return true;
  }, examActive);

  const handleCancel = useCallback(() => {
    closeConfirmation();
  }, [closeConfirmation]);

  const handleConfirm = useCallback(() => {
    if (leavingRef.current) return;
    closeConfirmation();
    if (getActiveExamSnapshot().length === 0) return;

    // Hold the exit for the length of the transition. The exam unmounts and
    // releases its session, which clears the flag as well.
    leavingRef.current = true;
    if (leavingTimerRef.current !== null) {
      window.clearTimeout(leavingTimerRef.current);
    }
    leavingTimerRef.current = window.setTimeout(() => {
      leavingTimerRef.current = null;
      leavingRef.current = false;
    }, 1500);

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
