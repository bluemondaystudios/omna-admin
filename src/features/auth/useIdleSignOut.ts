import { useEffect } from 'react';
import { ACTIVITY_EVENTS, msUntilIdleSignOut } from '../../lib/idle';
import { signOut } from './signOut';

const KEY = 'omnacare:last-activity';

/** Signs out after `minutes` without activity, across tabs, so a shared reception PC doesn't stay open. */
export function useIdleSignOut(minutes: number) {
  useEffect(() => {
    const read = () => {
      try {
        return Number(localStorage.getItem(KEY)) || Date.now();
      } catch {
        return Date.now();
      }
    };
    const touch = () => {
      try {
        localStorage.setItem(KEY, String(Date.now()));
      } catch {
        /* private mode: the timer below still works for this tab */
      }
      schedule();
    };
    let timer: number | undefined;
    let throttle = 0;
    function schedule() {
      window.clearTimeout(timer);
      const wait = msUntilIdleSignOut(read(), Date.now(), minutes);
      if (wait === 0) void signOut();
      else timer = window.setTimeout(schedule, wait);
    }
    const onActivity = () => {
      const now = Date.now();
      if (now - throttle > 5_000) {
        throttle = now;
        touch();
      }
    };
    // A phone that slept past the limit signs out as soon as it wakes
    const onVisible = () => document.visibilityState === 'visible' && schedule();

    touch();
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [minutes]);
}
