'use client';

import { useEffect } from 'react';

// Holiday tab icons, built by scripts/make-holiday-favicons.mjs.
// The iPhone home-screen icon is left alone on purpose: iOS keeps whichever
// icon it saw when the site was added, so a hat could stick around all year.
const HOLIDAY_ICONS = [
  { rel: 'icon', sizes: '32x32', href: '/holiday/favicon-32x32.png' },
  { rel: 'icon', sizes: '16x16', href: '/holiday/favicon-16x16.png' },
];

/**
 * Shows the hatted browser-tab icon while the holiday season is on.
 *
 * It adds its own links at the end of <head> after hydration instead of
 * editing the ones Next renders (React would put those back). Browsers use
 * the last icon declared, so these win. Outside the season it does nothing.
 */
export function HolidayFavicon() {
  useEffect(() => {
    if (document.documentElement.dataset.season !== 'holiday') return;

    const added = HOLIDAY_ICONS.map(({ rel, sizes, href }) => {
      const link = document.createElement('link');
      link.rel = rel;
      link.type = 'image/png';
      link.setAttribute('sizes', sizes);
      link.href = href;
      link.dataset.holiday = '';
      document.head.appendChild(link);
      return link;
    });

    return () => added.forEach((link) => link.remove());
  }, []);

  return null;
}
