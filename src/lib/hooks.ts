import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TripState } from '../../shared/api';
import { CallError, api, keepLink } from './api';

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = matchMedia(query);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

/** True when the person has asked their device for less movement. */
export const useCalm = (): boolean => useMedia('(prefers-reduced-motion: reduce)');

const REFRESH_EVERY = 20_000;

export interface TripStore {
  trip: TripState | null;
  problem: CallError | null;
  /** Fetches the latest plan straight away. */
  refresh: () => Promise<void>;
}

/** Keeps the plan up to date while the page is on screen. */
export function useTrip(): TripStore {
  const [trip, setTrip] = useState<TripState | null>(null);
  const [problem, setProblem] = useState<CallError | null>(null);
  const newest = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const next = await api.trip();
      if (mine !== newest.current) return; // a later request has already answered
      keepLink(next.link);
      setTrip((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
      setProblem(null);
    } catch (error) {
      if (mine !== newest.current) return;
      setProblem(error instanceof CallError ? error : new CallError(0, 'Something went wrong. Refresh the page.'));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = setInterval(whenVisible, REFRESH_EVERY);
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('online', whenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('online', whenVisible);
    };
  }, [refresh]);

  return { trip, problem, refresh };
}

/** Runs a save, and holds on to what went wrong so it can be shown beside the button. */
export function useSave(refresh: () => Promise<void>): {
  saving: boolean;
  problem: CallError | null;
  clear: () => void;
  save: (action: () => Promise<unknown>) => Promise<boolean>;
} {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<CallError | null>(null);
  const save = useCallback(
    async (action: () => Promise<unknown>) => {
      setSaving(true);
      setProblem(null);
      try {
        await action();
        await refresh();
        return true;
      } catch (error) {
        setProblem(error instanceof CallError ? error : new CallError(0, 'Something went wrong. Try again.'));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [refresh],
  );
  const clear = useCallback(() => setProblem(null), []);
  return { saving, problem, clear, save };
}
