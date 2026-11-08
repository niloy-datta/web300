'use client';

import { analyticsConfigured } from '@/lib/analytics/tracker';
import { chooseConsent, useConsent } from '@/lib/analytics/useConsent';
import styles from './AnalyticsTracker.module.css';

/** Lets a visitor see and change their analytics choice at any time (shown on the privacy notice). */
export default function AnalyticsChoice()
{
  const { consent, signal, ready } = useConsent();
  if (!analyticsConfigured || !ready) return null;

  const status = signal ? 'Off, because your browser is sending a privacy signal (Global Privacy Control or Do Not Track).' : consent === 'granted' ? 'On' : consent === 'denied' ? 'Off' : 'Not chosen yet (off)';

  return (
    <div className={styles.choice}>
      <p><strong>Your analytics choice:</strong> {status}</p>
      {!signal && (
        <div className={styles.actions}>
          <button type="button" className={styles.decline} disabled={consent === 'denied'} onClick={() => chooseConsent('denied')}>Turn off</button>
          <button type="button" className={styles.accept} disabled={consent === 'granted'} onClick={() => chooseConsent('granted')}>Turn on</button>
        </div>
      )}
    </div>
  );
}
