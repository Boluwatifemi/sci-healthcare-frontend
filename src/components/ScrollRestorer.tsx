'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

import {
  readScrollPosition,
  restoreStep,
  RESTORE_TIMEOUT_MS,
  saveScrollPosition,
  scrollKey,
} from '@/lib/scroll-restoration';

/**
 * Returns the reader to their place in a list on Back and Forward (#498).
 *
 * Mounted once in the root layout. It does three things:
 *
 * 1. Remembers the window's scroll offset for the current path and query,
 *    once per frame at most, while the reader scrolls.
 * 2. On `popstate` (Back, Forward, or `router.back()`), reads the offset
 *    remembered for the screen being returned to — before the browser's own
 *    restoration can fire a scroll event that overwrites it — and stops
 *    recording until restoration is over.
 * 3. Once that screen has rendered, waits frame by frame for it to be tall
 *    enough (SWR rows arriving, a virtualised list measuring itself) and
 *    then scrolls there. It gives up after `RESTORE_TIMEOUT_MS`, and the
 *    moment the reader scrolls, taps or presses a key themselves: their own
 *    intent always wins.
 *
 * Push navigations are left alone, so following a link still starts at the
 * top of the new page.
 */

/** A reader doing any of these has taken over scrolling. */
const INTENT_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

type Pending = {
  key: string;
  pathname: string;
  y: number;
  startedAt: number;
};

export function ScrollRestorer() {
  const pathname = usePathname();
  const renderedPath = useRef(pathname);
  const pending = useRef<Pending | null>(null);
  // Set by the effect below so the pathname effect can start a restore.
  const start = useRef<(target: Pending) => void>(() => {});

  useEffect(() => {
    let saveFrame = 0;
    let restoreFrame = 0;
    let giveUp: ReturnType<typeof setTimeout> | null = null;

    const currentKey = () =>
      scrollKey(window.location.pathname, window.location.search);

    const stopListening = () => {
      for (const type of INTENT_EVENTS) {
        window.removeEventListener(type, stop, true);
      }
    };

    function stop() {
      if (restoreFrame) cancelAnimationFrame(restoreFrame);
      restoreFrame = 0;
      if (giveUp) clearTimeout(giveUp);
      giveUp = null;
      pending.current = null;
      stopListening();
    }

    const run = (target: Pending) => {
      if (restoreFrame) return;
      const tick = () => {
        restoreFrame = 0;
        if (pending.current !== target) return;
        const scrollable =
          document.documentElement.scrollHeight - window.innerHeight;
        const step = restoreStep({
          target: target.y,
          scrollable,
          elapsedMs: performance.now() - target.startedAt,
        });
        if (step.scrollTo !== null) {
          window.scrollTo({ top: step.scrollTo, behavior: 'instant' });
        }
        if (step.done) {
          stop();
          // Record where restoration actually left the page.
          saveScrollPosition(currentKey(), window.scrollY);
          return;
        }
        restoreFrame = requestAnimationFrame(tick);
      };
      restoreFrame = requestAnimationFrame(tick);
    };
    start.current = run;

    const save = () => {
      saveFrame = 0;
      // While a restore is pending, scroll events belong to the page being
      // left or to the browser's early, clamped restoration; neither is the
      // reader's position on the screen being returned to.
      if (pending.current) return;
      saveScrollPosition(currentKey(), window.scrollY);
    };

    const onScroll = () => {
      if (!saveFrame) saveFrame = requestAnimationFrame(save);
    };

    const onPopState = () => {
      stop();
      const key = currentKey();
      const y = readScrollPosition(key);
      if (y === null || y <= 0) return;
      const target: Pending = {
        key,
        pathname: window.location.pathname,
        y,
        startedAt: performance.now(),
      };
      pending.current = target;
      for (const type of INTENT_EVENTS) {
        window.addEventListener(type, stop, { capture: true, passive: true });
      }
      // A screen that never renders (a redirect, an error) must not leave
      // recording switched off.
      giveUp = setTimeout(stop, RESTORE_TIMEOUT_MS + 1000);
      // Only the query changed (filters written with the History API): the
      // page on screen is already the one being returned to.
      if (target.pathname === renderedPath.current) run(target);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onPopState);
      if (saveFrame) cancelAnimationFrame(saveFrame);
      stop();
      start.current = () => {};
    };
  }, []);

  // The route being returned to has committed: start waiting for it to grow.
  useEffect(() => {
    renderedPath.current = pathname;
    const target = pending.current;
    if (target && target.pathname === pathname) start.current(target);
  }, [pathname]);

  return null;
}
