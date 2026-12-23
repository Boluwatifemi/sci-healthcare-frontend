'use client';

import { useEffect } from 'react';

declare global {
  interface Window {
    /** Read by public/boot-check.js: the app is running. */
    __SCI_BOOTED__?: boolean;
  }
}

/**
 * Tells `public/boot-check.js` that React is up (#511), and puts its message
 * away if it was shown for a script the page turned out not to need.
 */
export function BootMarker() {
  useEffect(() => {
    window.__SCI_BOOTED__ = true;
    const message = document.getElementById('boot-fallback');
    if (message) message.hidden = true;
  }, []);
  return null;
}
