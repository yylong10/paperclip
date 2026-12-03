export interface Resource<T> {
  data: T | null;
  /** The last failure, kept next to the previous data when only a refetch failed. */
  error: Error | null;
  /** True until the first answer for the current inputs. A refetch does not set it. */
  loading: boolean;
  /** Fetch again without clearing what is shown. */
  reload: () => void;
}

/**
 * Load a value when `deps` change and again on `reload()` or when `refreshKey` changes.
 * Out-of-order answers are dropped. A failed refetch keeps the old data and reports the error.
 */

export interface LiveRooms {
  /** Goes up by one each time a `room.changed` event arrives that matters to the caller. */
  tick: number;
  /** Set when the stream could not connect or dropped, so the page can say live updates are off. */
  streamError: Error | null;
}

/**
 * Subscribe to the company's `boardroom` stream. With a `roomId`, only events for that Room count
 * (the Room page); with `null`, any Room counts (the list). The host's hook keeps every event it
 * has received, so this reads only the new ones, and it starts over when the host resets the list
 * (a reconnect).
 */

export interface StreamFallbackPoll {
  /** Goes up by one on each poll; add it to the live tick to refetch. */
  tick: number;
  /** The interval in use, or null when not polling (stream on, or the page hidden). */
  intervalMs: number | null;
}
// Maintained UI source. Build directly; do not patch compiled output.
import { BOARDROOM_STREAM_CHANNEL } from "../constants.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePluginStream } from "@paperclipai/plugin-sdk/ui";
/** @template T
 * @param {()=>Promise<T>} load
 * @param {unknown[]} deps
 * @param {number} refreshKey
 */
function useAsyncResource<T>(
  load: () => Promise<T>,
  deps: readonly unknown[],
  refreshKey = 0,
): Resource<T> {
  const [state, setState] = useState<{
    data: T | null;
    error: Error | null;
    loading: boolean;
  }>(
    /** @type {{data:T|null,error:Error|null,loading:boolean}} */ {
      data: null,
      error: null,
      loading: true,
    },
  );
  const loadRef = useRef(load);
  loadRef.current = load;
  const sequence = useRef(0);
  const run = useCallback(async (initial: boolean) => {
    const id = ++sequence.current;
    if (initial)
      setState({
        data: null,
        error: null,
        loading: true,
      });
    try {
      const data = await loadRef.current();
      if (id === sequence.current)
        setState({
          data,
          error: null,
          loading: false,
        });
    } catch (error) {
      if (id === sequence.current) {
        setState((current) => ({
          data: initial ? null : current.data,
          error: toError(error),
          loading: false,
        }));
      }
    }
  }, []);
  useEffect(() => {
    void run(true);
    return () => {
      sequence.current += 1;
    };
  }, deps);
  const firstKey = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === firstKey.current) return;
    firstKey.current = refreshKey;
    void run(false);
  }, [refreshKey, run]);
  const reload = useCallback(() => {
    void run(false);
  }, [run]);
  return {
    ...state,
    reload,
  };
}
function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
function useRoomChanged(companyId: string, roomId: string | null): LiveRooms {
  const { events, error } = usePluginStream(BOARDROOM_STREAM_CHANNEL, {
    companyId,
  });
  const [tick, setTick] = useState(0);
  const seen = useRef(0);
  useEffect(() => {
    if (events.length < seen.current) seen.current = 0;
    const fresh = events.slice(seen.current);
    seen.current = events.length;
    const relevant = fresh.some((raw) => {
      const event = raw as {
        type?: unknown;
        companyId?: unknown;
        roomId?: unknown;
      } | null;
      return (
        event?.type === "room.changed" &&
        (event.companyId === void 0 || event.companyId === companyId) &&
        (roomId === null || event.roomId === roomId)
      );
    });
    if (relevant) setTick((value) => value + 1);
  }, [events, companyId, roomId]);
  return {
    tick,
    streamError: error,
  };
}
var POLL_ACTIVE_MS = 5e3;
var POLL_IDLE_MS = 3e4;
function pageIsVisible(): boolean {
  try {
    return (
      typeof document === "undefined" || document.visibilityState !== "hidden"
    );
  } catch {
    return true;
  }
}
function useStreamFallbackPoll(
  streamOff: boolean,
  roundActive: boolean,
): StreamFallbackPoll {
  const [tick, setTick] = useState(0);
  const [visible, setVisible] = useState(pageIsVisible);
  useEffect(() => {
    if (!streamOff || typeof document === "undefined") return;
    const onChange = () => {
      const now = pageIsVisible();
      setVisible(now);
      if (now) setTick((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [streamOff]);
  const intervalMs =
    streamOff && visible ? (roundActive ? POLL_ACTIVE_MS : POLL_IDLE_MS) : null;
  useEffect(() => {
    if (intervalMs === null) return;
    const timer = setInterval(() => setTick((value) => value + 1), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return {
    tick,
    intervalMs,
  };
}
export {
  useAsyncResource,
  toError,
  useRoomChanged,
  POLL_ACTIVE_MS,
  POLL_IDLE_MS,
  pageIsVisible,
  useStreamFallbackPoll,
};
export function apiErrorCode(error: unknown): string | null {
  return error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}
