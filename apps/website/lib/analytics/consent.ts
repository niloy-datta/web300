


export type Consent = 'granted' | 'denied' | 'unset';
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const CONSENT_KEY = 'shl-analytics-consent';

type PrivacyNavigator =
{ globalPrivacyControl?: boolean; doNotTrack?: string | null };

export function privacySignalActive(nav: PrivacyNavigator | undefined, win?:
{ doNotTrack?: string | null }): boolean
{
  if (!nav) return false;
  return nav.globalPrivacyControl === true || nav.doNotTrack === '1' || win?.doNotTrack === '1';
}

export function readConsent(storage: StorageLike | undefined): Consent
{
  try
  {
    const value = storage?.getItem(CONSENT_KEY);
    return value === 'granted' || value === 'denied' ? value : 'unset';
  } catch
  {
    return 'unset';
  }
}

export function writeConsent(storage: StorageLike | undefined, value: Exclude<Consent, 'unset'>)
{
  try
  { storage?.setItem(CONSENT_KEY, value); } catch
  {                           }
}

/** Tracking is allowed only with explicit consent and no browser privacy signal. */
export function trackingAllowed(consent: Consent, signalActive: boolean): boolean
{
  return consent === 'granted' && !signalActive;
}

/** The consent banner is shown only when the visitor has not chosen and no privacy signal already decided for them. */
export function shouldAskConsent(consent: Consent, signalActive: boolean, configured: boolean): boolean
{
  return configured && consent === 'unset' && !signalActive;
}
