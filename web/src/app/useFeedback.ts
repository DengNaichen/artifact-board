import { useState, useCallback, useEffect, useRef } from 'react';
export function useFeedback() {
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  async function run<T>(
    fn: () => Promise<T>,
    errMsg: string,
    okMsg?: string | ((v: T) => string),
    rethrow = false,
  ) {
    try {
      const v = await fn();
      if (okMsg) showToast(typeof okMsg === 'function' ? okMsg(v) : okMsg);
      return v;
    } catch (err) {
      showToast(err instanceof Error ? err.message : errMsg);
      if (rethrow) throw err;
    }
  }

  return { toast, showToast, run };
}
