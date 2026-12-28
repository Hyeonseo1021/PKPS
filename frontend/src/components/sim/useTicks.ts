import { useEffect } from 'react';

/** Calls `tick` thirty times a second with the time that has passed in the lab. */
export function useTicks(speed: number, tick: (seconds: number) => void) {
  useEffect(() => {
    if (speed === 0) return;
    const timer = window.setInterval(() => tick(speed / 30), 1000 / 30);
    return () => window.clearInterval(timer);
  }, [speed, tick]);
}
