import { useCallback, useEffect, useRef, useState } from 'react';

/** A delete button that asks once: the first press arms it (the label changes), a second press within a few seconds runs it. */
export function useArmed(ms = 4000) {
  const [armed, setArmed] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const press = useCallback((key: string, action: () => void) => {
    if (timer.current) window.clearTimeout(timer.current);
    if (armed === key) { setArmed(null); action(); return; }
    setArmed(key);
    timer.current = window.setTimeout(() => setArmed(null), ms);
  }, [armed, ms]);
  return { armed, press };
}
