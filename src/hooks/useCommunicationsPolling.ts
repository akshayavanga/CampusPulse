import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  ApiClientError,
  fetchActiveAlertsBanner,
  fetchUnreadNotificationCount,
} from '../services/api.ts';
import type { EmergencyAlertItem } from '../types/api.ts';

export const COMMUNICATIONS_POLL_INTERVAL_MS = 20_000;
export const COMMUNICATIONS_MIGRATION_BACKOFF_BASE_MS = 60_000;
export const COMMUNICATIONS_MAX_BACKOFF_MS = 300_000;

export type PollOutcome = 'ok' | 'unauthorized' | 'migration_pending' | 'transient_error';

/**
 * Computes the next polling delay in milliseconds based on outcome and consecutive failures.
 * Returns null when polling must stop (e.g. HTTP 401 Unauthorized).
 */
export function computeNextPollDelayMs(
  outcome: PollOutcome,
  consecutiveFailures: number,
): number | null {
  if (outcome === 'unauthorized') return null;
  if (outcome === 'ok') return COMMUNICATIONS_POLL_INTERVAL_MS;

  const exponent = Math.max(0, Math.min(consecutiveFailures - 1, 5));
  if (outcome === 'migration_pending') {
    return Math.min(COMMUNICATIONS_MIGRATION_BACKOFF_BASE_MS * 2 ** exponent, COMMUNICATIONS_MAX_BACKOFF_MS);
  }
  return Math.min(COMMUNICATIONS_POLL_INTERVAL_MS * 2 ** exponent, COMMUNICATIONS_MAX_BACKOFF_MS);
}

export interface CommunicationsPollingState {
  activeAlerts: EmergencyAlertItem[];
  totalActiveAlerts: number;
  unreadCount: number;
  migrationPending: boolean;
  pollingSuspended: boolean;
  refreshNow: () => Promise<void>;
}

/**
 * Authenticated 20-second polling hook for active emergency alerts and unread notification counts.
 * - Uses in-memory Bearer Authorization headers only (never URL query parameters).
 * - Pauses automatically while the browser tab is hidden (`document.hidden`).
 * - Suspends polling and clears local session immediately on HTTP 401.
 * - Uses bounded exponential backoff on 503 SCHEMA_MIGRATION_PENDING and transient failures.
 */
export function useCommunicationsPolling(): CommunicationsPollingState {
  const { isAuthenticated, token, clearLocalSession } = useAuth();
  const [activeAlerts, setActiveAlerts] = useState<EmergencyAlertItem[]>([]);
  const [totalActiveAlerts, setTotalActiveAlerts] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [migrationPending, setMigrationPending] = useState(false);
  const [pollingSuspended, setPollingSuspended] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const suspendedRef = useRef(false);
  const failuresRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const scheduleNextRef = useRef<(delayMs: number | null) => void>(() => {});

  const fetchSnapshot = useCallback(async (): Promise<PollOutcome> => {
    if (!isAuthenticated || !token || suspendedRef.current) {
      return 'unauthorized';
    }
    if (inFlightRef.current) {
      return 'ok';
    }

    inFlightRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const [alertsResult, unreadResult] = await Promise.allSettled([
        fetchActiveAlertsBanner(token, controller.signal),
        fetchUnreadNotificationCount(token, controller.signal),
      ]);

      if (controller.signal.aborted) {
        return 'ok';
      }

      const sawUnauthorized =
        (alertsResult.status === 'rejected' &&
          alertsResult.reason instanceof ApiClientError &&
          alertsResult.reason.status === 401) ||
        (unreadResult.status === 'rejected' &&
          unreadResult.reason instanceof ApiClientError &&
          unreadResult.reason.status === 401);

      if (sawUnauthorized) {
        suspendedRef.current = true;
        setPollingSuspended(true);
        setActiveAlerts([]);
        setTotalActiveAlerts(0);
        setUnreadCount(0);
        setMigrationPending(false);
        clearLocalSession();
        return 'unauthorized';
      }

      let sawPendingMigration = false;
      let sawTransientError = false;

      if (alertsResult.status === 'fulfilled') {
        setActiveAlerts(alertsResult.value.alerts);
        setTotalActiveAlerts(alertsResult.value.totalActive);
      } else if (
        alertsResult.reason instanceof ApiClientError &&
        alertsResult.reason.code === 'SCHEMA_MIGRATION_PENDING'
      ) {
        sawPendingMigration = true;
        setActiveAlerts([]);
        setTotalActiveAlerts(0);
      } else {
        sawTransientError = true;
      }

      if (unreadResult.status === 'fulfilled') {
        setUnreadCount(unreadResult.value.unreadCount);
      } else if (
        unreadResult.reason instanceof ApiClientError &&
        unreadResult.reason.code === 'SCHEMA_MIGRATION_PENDING'
      ) {
        sawPendingMigration = true;
        setUnreadCount(0);
      } else {
        sawTransientError = true;
      }

      setMigrationPending(sawPendingMigration);

      if (sawPendingMigration) {
        failuresRef.current += 1;
        return 'migration_pending';
      }
      if (sawTransientError) {
        failuresRef.current += 1;
        return 'transient_error';
      }

      failuresRef.current = 0;
      return 'ok';
    } finally {
      inFlightRef.current = false;
    }
  }, [isAuthenticated, token, clearLocalSession]);

  const refreshNow = useCallback(async (): Promise<void> => {
    if (suspendedRef.current) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const outcome = await fetchSnapshot();
    const delayMs = computeNextPollDelayMs(outcome, failuresRef.current);
    scheduleNextRef.current(delayMs);
  }, [fetchSnapshot]);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (!isAuthenticated || !token) {
      clearTimer();
      abortRef.current?.abort();
      suspendedRef.current = false;
      failuresRef.current = 0;
      setPollingSuspended(false);
      setActiveAlerts([]);
      setTotalActiveAlerts(0);
      setUnreadCount(0);
      setMigrationPending(false);
      return;
    }

    let cancelled = false;
    suspendedRef.current = false;
    failuresRef.current = 0;
    setPollingSuspended(false);

    const scheduleNext = (delayMs: number | null) => {
      clearTimer();
      if (cancelled || delayMs === null || suspendedRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      timerRef.current = window.setTimeout(() => {
        if (cancelled || suspendedRef.current) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        void runCycle();
      }, delayMs);
    };
    scheduleNextRef.current = scheduleNext;

    const runCycle = async () => {
      const outcome = await fetchSnapshot();
      if (cancelled) return;
      const delayMs = computeNextPollDelayMs(outcome, failuresRef.current);
      scheduleNext(delayMs);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearTimer();
      } else if (!suspendedRef.current) {
        void runCycle();
      }
    };

    if (typeof document === 'undefined' || !document.hidden) {
      void runCycle();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      clearTimer();
      abortRef.current?.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, token, fetchSnapshot]);

  return {
    activeAlerts,
    totalActiveAlerts,
    unreadCount,
    migrationPending,
    pollingSuspended,
    refreshNow,
  };
}
