'use client';

import { useSyncExternalStore } from 'react';
import { privacySignalActive, readConsent, writeConsent, type Consent } from './consent';

const CHANGE_EVENT = 'shl-consent-change';

export type ConsentState = Consent | 'server';

function subscribe(notify: () => void)
{
  window.addEventListener(CHANGE_EVENT, notify);
  window.addEventListener('storage', notify);
  return () =>
  { window.removeEventListener(CHANGE_EVENT, notify); window.removeEventListener('storage', notify); };
}

const consentSnapshot = (): ConsentState => readConsent(window.localStorage);
const signalSnapshot = () => privacySignalActive(navigator as Navigator &
{ globalPrivacyControl?: boolean }, window as unknown as
{ doNotTrack?: string | null });

/** Reads the visitor's analytics choice without a hydration mismatch ('server' until the browser takes over). */
export function useConsent()
{
  const consent = useSyncExternalStore(subscribe, consentSnapshot, () => 'server' as ConsentState);
  const signal = useSyncExternalStore(subscribe, signalSnapshot, () => false);
  return { consent, signal, ready: consent !== 'server' };
}

export function chooseConsent(value: 'granted' | 'denied')
{
  writeConsent(window.localStorage, value);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
