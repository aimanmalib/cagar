"use client";

import { useEffect, useState } from "react";

/**
 * GET `url` as JSON now and every `seconds`, pausing while the tab is hidden.
 * data = last good answer; failed = the last request failed or answered non-2xx.
 */
export function usePoll<T>(url: string, seconds: number): { data: T | null; failed: boolean; loading: boolean } {
  const [state, setState] = useState<{ data: T | null; failed: boolean; loading: boolean }>({ data: null, failed: false, loading: true });
  useEffect(() => {
    let stopped = false;
    const ctrl = new AbortController();
    const tick = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as T;
        if (!stopped) setState({ data, failed: false, loading: false });
      } catch {
        if (!stopped) setState((s) => ({ ...s, failed: true, loading: false }));
      }
    };
    void tick();
    const id = setInterval(() => void tick(), seconds * 1000);
    const onShow = () => !document.hidden && void tick();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      stopped = true;
      ctrl.abort();
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [url, seconds]);
  return state;
}
