'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Thin progress bar at the top of the screen while moving between pages, like native apps
 * and mobile browsers show. Starts when an in-app link is tapped, finishes when the new
 * page's path is in place. Also gives a light tap vibration on phones that support it.
 */
export function RouteProgress() {
  const pathname = usePathname();
  const [progress, setProgress] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Start on taps of internal links to another page
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;

      navigator.vibrate?.(8);
      if (timer.current) clearInterval(timer.current);
      setProgress(8);
      // Creep towards 90% while waiting; never reaches 100 until the page has changed
      timer.current = setInterval(() => {
        setProgress((p) => (p === null ? null : Math.min(90, p + (90 - p) * 0.12)));
      }, 200);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Finish when the new page has arrived
  useEffect(() => {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
    setProgress((p) => (p === null ? null : 100));
    const hide = setTimeout(() => setProgress(null), 300);
    return () => clearTimeout(hide);
  }, [pathname]);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] pt-[env(safe-area-inset-top)]"
      style={{ opacity: progress === null ? 0 : 1, transition: 'opacity 300ms' }}
    >
      <div
        className="h-[3px] rounded-r-full bg-gradient-to-r from-primary via-primary to-accent shadow-[0_0_10px_hsl(var(--primary)/0.7)]"
        style={{ width: `${progress ?? 0}%`, transition: 'width 200ms ease-out' }}
      />
    </div>
  );
}
