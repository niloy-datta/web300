'use client';

import { useState } from 'react';
import { siteConfig } from '@/config/site';
import cms from '@/content/site-content.json';
import { type FormStatus, submitLead } from '@/lib/submitForm';
import styles from './Contact.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function Contact()
{
  const [status, setStatus] = useState<FormStatus>('idle');

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    if (status === 'submitting') return;
    // React clears currentTarget once the handler yields, so keep the form before awaiting.
    const form = event.currentTarget;
    setStatus('submitting');

    try
    {
      const result = await submitLead(form, 'New website inquiry — SHL International', siteConfig.forms.contactEndpoint, siteConfig.email);
      if (result === 'sent') form.reset();
      setStatus(result === 'sent' ? 'success' : 'mailto');
    } catch
    {
      setStatus('error');
    }
  }

  return (
    <section
      id="contact"
      className={styles.contact}
      style={{ backgroundImage: `linear-gradient(to bottom, rgba(10, 15, 28, 0.9), rgba(10, 15, 28, 0.95)), url("${basePath}/cargo-ship.webp")` }}
    >
      <div className={styles.container}>
        <div className="section-title">
          <h2 className={`section-heading ${styles.title}`}>{cms.forms.contactHeading}</h2>
          <p className={styles.subtitle}>{cms.forms.contactDescription}</p>
        </div>

        <div className={styles.frameContainer}>
          <div className={styles.contentWrapper}>
            <div className={styles.formContainer}>
              <h3 className={styles.formTitle}>{cms.forms.contactFormHeading}</h3>
              <form onSubmit={handleSubmit}>
                <div className={styles.formGrid}>
                  <div className={styles.inputGroup}>
                    <label htmlFor="contact-name">Name *</label>
                    <input id="contact-name" name="name" required maxLength={80} autoComplete="name" className={styles.input} />
                  </div>
                  <div className={styles.inputGroup}>
                    <label htmlFor="contact-company">Company name</label>
                    <input id="contact-company" name="companyName" maxLength={120} autoComplete="organization" className={styles.input} />
                  </div>
                  <div className={styles.inputGroup}>
                    <label htmlFor="contact-email">Business email *</label>
                    <input id="contact-email" type="email" name="email" required maxLength={160} autoComplete="email" className={styles.input} />
                  </div>
                  <div className={styles.inputGroup}>
                    <label htmlFor="contact-phone">Phone / WhatsApp</label>
                    <input id="contact-phone" type="tel" name="phone" maxLength={40} autoComplete="tel" className={styles.input} />
                  </div>
                  <div className={styles.inputGroup}>
                    <label htmlFor="contact-country">Country</label>
                    <input id="contact-country" name="country" maxLength={80} autoComplete="country-name" className={styles.input} />
                  </div>
                  <div className={styles.inputGroup}>
                    <label htmlFor="contact-subject">Inquiry type *</label>
                    <select id="contact-subject" name="inquiryType" required className={styles.input} defaultValue="">
                      <option value="" disabled>Select an inquiry</option>
                      {cms.forms.inquiryTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </div>
                </div>
                <div className={styles.inputGroup}>
                  <label htmlFor="contact-message">Message *</label>
                  <textarea id="contact-message" name="message" required minLength={20} maxLength={2000} className={styles.textarea} />
                </div>
                <div className={styles.honeypot} aria-hidden="true">
                  <label htmlFor="contact-website">Website</label>
                  <input id="contact-website" name="website" tabIndex={-1} autoComplete="off" />
                </div>
                <label className={styles.consent}>
                  <input type="checkbox" name="privacyConsent" required />
                  <span>I agree that SHL may use these details to respond to my inquiry. See our <a href={`${basePath}/privacy/`}>Privacy Notice</a>.</span>
                </label>
                <button type="submit" disabled={status === 'submitting'} className={styles.submitBtn}>
                  {status === 'submitting' ? 'Sending…' : status === 'success' ? 'Message Sent' : cms.forms.contactButton}
                </button>
                <p className={`${styles.formMessage} ${status === 'error' ? styles.error : ''}`} aria-live="polite" role={status === 'error' ? 'alert' : undefined}>
                  {status === 'success' && 'Thank you. Your message has been sent to the SHL team.'}
                  {status === 'mailto' && <>Your email app has opened with these details — press Send to deliver it to {siteConfig.email}.</>}
                  {status === 'error' && <>Something went wrong. Please try again or email <a href={`mailto:${siteConfig.email}`}>{siteConfig.email}</a>.</>}
                </p>
              </form>
            </div>

            <div className={styles.infoContainer}>
              <ContactItem label="Address" value={siteConfig.address} />
              <ContactItem label="Phone" value={<a href={siteConfig.phoneHref}>{siteConfig.phone}</a>} />
              <ContactItem label="Email" value={<a href={`mailto:${siteConfig.email}`}>{siteConfig.email}</a>} />
              <ContactItem label="Office hours" value={`${siteConfig.businessHours} · ${siteConfig.timezone}`} />
              <div className={styles.mapCard}>
                <div className={styles.mapHeading}>
                  <h3>Shanghai headquarters</h3>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${siteConfig.mapLocation.lat},${siteConfig.mapLocation.lng}`} target="_blank" rel="noreferrer">Open map ↗</a>
                </div>
                <iframe
                  className={styles.officeMap}
                  title="Map to SHL International Shanghai headquarters"
                  src={`https://maps.google.com/maps?q=${siteConfig.mapLocation.lat},${siteConfig.mapLocation.lng}&z=15&output=embed`}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ContactItem({ label, value }:
{ label: string; value: React.ReactNode })
{
  return <div className={styles.infoCard}><div className={styles.infoContent}><h3>{label}</h3><p>{value}</p></div></div>;
}
