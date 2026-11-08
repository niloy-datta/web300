'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { shouldAskConsent, trackingAllowed } from '@/lib/analytics/consent';
import { analyticsConfigured, startTracking, stopTracking, trackPageView } from '@/lib/analytics/tracker';
import { chooseConsent, useConsent } from '@/lib/analytics/useConsent';
import styles from './AnalyticsTracker.module.css';

/** Records visits after consent and shows the consent notice. Renders nothing when analytics is not configured. */
export default function AnalyticsTracker()
{
  const pathname = usePathname() ?? '/';
  const { consent, signal, ready } = useConsent();
  const allowed = ready && trackingAllowed(consent === 'server' ? 'unset' : consent, signal);
  const onAdmin = pathname === '/admin' || pathname.startsWith('/admin/');

  useEffect(() =>
  {
    if (!analyticsConfigured) return;
    if (allowed && !onAdmin) startTracking();
    else stopTracking(ready && consent === 'denied');
  }, [allowed, onAdmin, ready, consent]);

  useEffect(() =>
  {
    if (allowed && !onAdmin) trackPageView(pathname);
  }, [allowed, onAdmin, pathname]);

  if (!ready || onAdmin || !shouldAskConsent(consent === 'server' ? 'unset' : consent, signal, analyticsConfigured)) return null;

  return (
    <aside className={styles.banner} role="region" aria-label="Analytics preferences">
      <p>
        We use privacy-friendly analytics to understand which pages are useful. It never records your name, email, IP address or anything you type.
        {' '}<Link href="/privacy/">Learn more</Link>
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.decline} onClick={() => chooseConsent('denied')}>Decline</button>
        <button type="button" className={styles.accept} onClick={() => chooseConsent('granted')}>Accept</button>
      </div>
    </aside>
  );
}
