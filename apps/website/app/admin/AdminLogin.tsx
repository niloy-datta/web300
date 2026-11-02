'use client';

import { useState } from 'react';
import Image from 'next/image';
import styles from './AdminLogin.module.css';

type Props =
{
  busy: boolean;
  error: string;
  siteUrl: string;
  /** True when an encrypted access key is already saved on this device. */
  hasVault: boolean;
  onKeySignIn: (accessKey: string, savePassword?: string) => void;
  onUnlock: (password: string) => void;
  onForgetDevice: () => void;
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const MIN_PASSWORD = 10;

const FEATURES = [
  { title: 'Edit your whole website', text: 'Pages, products, services, team, news and photos, all in one place.' },
  { title: 'Review before you publish', text: 'See exactly what will change before anything goes live.' },
  { title: 'Undo with confidence', text: 'Every update is saved, so you can return to an earlier version.' },
];

export default function AdminLogin({ busy, error, siteUrl, hasVault, onKeySignIn, onUnlock, onForgetDevice }: Props)
{
  const [useKey, setUseKey] = useState(false);
  const [key, setKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [save, setSave] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [localError, setLocalError] = useState('');

  const passwordMode = hasVault && !useKey;
  const shownError = localError || error;

  function submit(event: React.FormEvent)
  {
    event.preventDefault();
    if (busy) return;
    setLocalError('');
    if (passwordMode)
    { onUnlock(unlockPassword); return; }
    if (save)
    {
      if (password.length < MIN_PASSWORD)
      { setLocalError(`Choose a password of at least ${MIN_PASSWORD} characters.`); return; }
      if (password !== confirm)
      { setLocalError('The two passwords do not match.'); return; }
    }
    onKeySignIn(key, save ? password : undefined);
  }

  return (
    <main className={styles.page}>
      <section className={styles.brandPanel} aria-label="About this workspace">
        <div className={styles.brand}>
          <Image src={`${basePath}/shl-logo.png`} alt="" width={44} height={44} className={styles.logo} priority />
          <span><strong>SHL</strong><small>INTERNATIONAL</small></span>
        </div>
        <div className={styles.pitch}>
          <p className={styles.eyebrow}>Website Manager</p>
          <h1>Your website,<br /><em>in your hands.</em></h1>
          <p className={styles.lead}>A private workspace for the SHL team to keep the company website accurate, current and professional.</p>
          <ul className={styles.features}>
            {FEATURES.map((item) => <li key={item.title}><span aria-hidden="true" className={styles.tick}>✓</span><div><strong>{item.title}</strong><p>{item.text}</p></div></li>)}
          </ul>
        </div>
        <p className={styles.legal}>© {new Date().getFullYear()} SHL International Co. Limited</p>
      </section>

      <section className={styles.formPanel}>
        <div className={styles.card}>
          <h2>Sign in</h2>
          <p className={styles.sub}>{passwordMode ? 'Enter your password to open the Website Manager.' : 'Enter your access key to open the Website Manager.'}</p>
          <form onSubmit={submit} noValidate>
            {passwordMode ? (
              <>
                <label htmlFor="vault-password" className={styles.label}>Password</label>
                <input id="vault-password" className={styles.field} type="password" value={unlockPassword} onChange={(event) => setUnlockPassword(event.target.value)} autoComplete="current-password" autoFocus aria-invalid={shownError ? true : undefined} />
              </>
            ) : (
              <>
                <label htmlFor="access-key" className={styles.label}>Access key</label>
                <div className={styles.inputRow}>
                  <input id="access-key" type={showKey ? 'text' : 'password'} value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" spellCheck={false} autoFocus aria-invalid={shownError ? true : undefined} placeholder="Paste your access key" />
                  <button type="button" className={styles.toggle} onClick={() => setShowKey((value) => !value)} aria-pressed={showKey}>{showKey ? 'Hide' : 'Show'}</button>
                </div>
                <label className={styles.remember}>
                  <input type="checkbox" checked={save} onChange={(event) => setSave(event.target.checked)} />
                  <span>Save on this device with a password</span>
                </label>
                {save && (
                  <div className={styles.savePanel}>
                    <label htmlFor="new-password" className={styles.label}>Choose a password</label>
                    <input id="new-password" className={styles.field} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
                    <label htmlFor="confirm-password" className={styles.label}>Confirm password</label>
                    <input id="confirm-password" className={styles.field} type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" />
                    <p className={styles.hint}>Next time you only need this password. Use at least {MIN_PASSWORD} characters. It cannot be recovered if you forget it.</p>
                  </div>
                )}
              </>
            )}
            <div role="alert" className={styles.error} hidden={!shownError}>{shownError}</div>
            <button type="submit" className={styles.submit} disabled={busy || (passwordMode ? !unlockPassword : !key.trim())}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>

          {hasVault && (
            <div className={styles.switchRow}>
              <button type="button" className={styles.linkButton} onClick={() =>
              { setUseKey((value) => !value); setLocalError(''); }}>{passwordMode ? 'Use an access key instead' : 'Back to password sign-in'}</button>
              <button type="button" className={styles.linkButton} onClick={() =>
              { if (window.confirm('Remove the saved sign-in from this device?'))
              { onForgetDevice(); setUseKey(false); } }}>Remove saved sign-in</button>
            </div>
          )}
          <p className={styles.secure}><span aria-hidden="true">🔒</span> {passwordMode ? 'Your key is stored on this device in encrypted form and opens only with your password.' : 'Your key only confirms your permission. It is saved on this device only if you choose a password above. Use this option only on your own device.'}</p>
        </div>
        <a className={styles.back} href={siteUrl}>← Back to the website</a>
      </section>
    </main>
  );
}
