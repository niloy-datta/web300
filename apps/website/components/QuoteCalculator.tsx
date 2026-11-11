'use client';

import { useState } from 'react';
import { siteConfig } from '@/config/site';
import cms from '@/content/site-content.json';
import { type FormStatus, submitLead } from '@/lib/submitForm';
import styles from './QuoteCalculator.module.css';

export default function QuoteCalculator()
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
      const result = await submitLead(form, 'New freight quote request — SHL International', siteConfig.forms.quoteEndpoint, siteConfig.email);
      if (result === 'sent') form.reset();
      setStatus(result === 'sent' ? 'success' : 'mailto');
    } catch
    {
      setStatus('error');
    }
  }

  return (
    <section id="quote" className={styles.calculator}>
      <div className="container">
        <div className="section-title">
          <div className={styles.eyebrowBadge}>
            <span className={styles.pulseDot} />
            <span className={styles.eyebrowText}>PLAN YOUR SHIPMENT</span>
          </div>
          <h2 className={`section-heading ${styles.title}`}>{cms.forms.quoteHeading}</h2>
          <p className={styles.subtitle}>{cms.forms.quoteDescription}</p>
        </div>
        <div className={styles.cardContainer}>
          <form onSubmit={handleSubmit}>
            <fieldset className={styles.fieldset}>
              <legend>Shipment route</legend>
              <div className={styles.formGrid}>
                <Field id="origin-country" label="Origin country" name="originCountry" autoComplete="country-name" required />
                <Field id="origin-city" label="Origin city / postal code" name="originCity" required />
                <Field id="destination-country" label="Destination country" name="destinationCountry" autoComplete="country-name" required />
                <Field id="destination-city" label="Destination city / postal code" name="destinationCity" required />
              </div>
            </fieldset>
            <fieldset className={styles.fieldset}>
              <legend>Shipment and cargo</legend>
              <div className={styles.formGrid}>
                <label className={styles.formGroup} htmlFor="transport-mode">Transport mode *<select id="transport-mode" name="transportMode" required defaultValue="" className={styles.select}><option value="" disabled>Select mode</option><option>Air Freight</option><option>Ocean Freight</option><option>Road Freight</option></select></label>
                <Field id="packages" label="Number of packages" name="packages" type="number" min="1" max="100000" step="1" required />
                <Field id="weight" label="Total weight (kg)" name="weightKg" type="number" min="0.1" max="10000000" step="0.1" required />
                <Field id="length" label="Length (cm)" name="lengthCm" type="number" min="0.1" max="5000" step="0.1" />
                <Field id="width" label="Width (cm)" name="widthCm" type="number" min="0.1" max="5000" step="0.1" />
                <Field id="height" label="Height (cm)" name="heightCm" type="number" min="0.1" max="5000" step="0.1" />
                <label className={`${styles.formGroup} ${styles.fullWidth}`} htmlFor="cargo-description">Cargo / commodity description *<textarea id="cargo-description" name="cargoDescription" required minLength={10} maxLength={1000} className={styles.textarea} /></label>
              </div>
            </fieldset>
            <fieldset className={styles.fieldset}>
              <legend>Additional requirements</legend>
              <div className={styles.formGrid}>
                <Field id="shipping-date" label="Preferred shipping date" name="shippingDate" type="date" />
                <label className={styles.formGroup} htmlFor="customs">Customs clearance needed?<select id="customs" name="customsClearance" className={styles.select}><option>Not sure</option><option>Yes</option><option>No</option></select></label>
                <label className={styles.formGroup} htmlFor="insurance">Insurance needed?<select id="insurance" name="insurance" className={styles.select}><option>Not sure</option><option>Yes</option><option>No</option></select></label>
                <label className={styles.formGroup} htmlFor="warehousing">Warehousing needed?<select id="warehousing" name="warehousing" className={styles.select}><option>Not sure</option><option>Yes</option><option>No</option></select></label>
                <Field id="handling" label="Additional notes / special handling" name="notes" maxLength={500} />
              </div>
            </fieldset>
            <fieldset className={styles.fieldset}>
              <legend>Your contact details</legend>
              <div className={styles.formGrid}>
                <Field id="quote-name" label="Name" name="name" autoComplete="name" required />
                <Field id="quote-company" label="Company" name="company" autoComplete="organization" />
                <Field id="quote-email" label="Business email" name="email" type="email" autoComplete="email" required />
                <Field id="quote-phone" label="Phone / WhatsApp" name="phone" type="tel" autoComplete="tel" />
              </div>
            </fieldset>
            <div className={styles.honeypot} aria-hidden="true"><label htmlFor="quote-website">Website</label><input id="quote-website" name="website" tabIndex={-1} autoComplete="off" /></div>
            <label className={styles.consent}><input type="checkbox" name="privacyConsent" required /><span>I agree that SHL may use these details to prepare and respond to this quote request.</span></label>
            <button type="submit" disabled={status === 'submitting'} className={styles.submitBtn}>{status === 'submitting' ? 'Sending…' : status === 'success' ? 'Request Sent' : cms.forms.quoteButton}</button>
            <p className={`${styles.formMessage} ${status === 'error' ? styles.error : ''}`} aria-live="polite" role={status === 'error' ? 'alert' : undefined}>
              {status === 'success' && 'Your request has been sent. Our team will review the shipment details and contact you.'}
              {status === 'mailto' && <>Your email app has opened with these details — press Send to deliver it to {siteConfig.email}.</>}
              {status === 'error' && <>Something went wrong. Please try again or email <a href={`mailto:${siteConfig.email}`}>{siteConfig.email}</a>.</>}
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> &
{ id: string; label: string; name: string };
function Field({ id, label, ...props }: FieldProps)
{
  return <label className={styles.formGroup} htmlFor={id}>{label}{props.required ? ' *' : ''}<input id={id} className={styles.input} maxLength={props.type === 'number' || props.type === 'date' ? undefined : 160} {...props} /></label>;
}
