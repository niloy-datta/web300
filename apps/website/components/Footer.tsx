import Image from 'next/image';
import { siteConfig } from '@/config/site';
import cms from '@/content/site-content.json';
import styles from './Footer.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function Footer()
{
  const year = new Date().getFullYear();
  const links = [
    { label: 'About', href: '#about' },
    { label: 'Services', href: '#services' },
    { label: 'Trading Products', href: '#trading-products' },
    { label: 'Value-Added Services', href: '#value-added-services' },
    { label: 'Coverage', href: '#coverage' },
    { label: 'How It Works', href: '#process' },
    { label: 'Testimonials', href: '#testimonials' },
    { label: 'Team', href: '#team' },
    { label: 'Careers', href: '#careers' },
    { label: 'Contact', href: '#contact' },
    { label: 'Insights', href: `${basePath}/insights/` },
    { label: 'Request a Quote', href: '#quote' },
  ];

  return (
    <footer className={styles.footer}>
      <div className={styles.footerTop}>
        <div className="container">
          <div className={styles.footerGrid}>
            <div className={styles.footerColumn}>
              <div className={styles.footerBrand}>
                <Image
                  src={`${basePath}/shl-logo.png`}
                  alt="SHL International Logo"
                  width={48}
                  height={48}
                  className={styles.footerLogo}
                />
                <div>
                  <h3 className={styles.footerTitle}>{siteConfig.companyName}</h3>
                  <span className={styles.footerTagline}>{cms.settings.tagline}</span>
                </div>
              </div>
              <p className={styles.footerDescription}>{cms.settings.footerDescription}</p>
              <div className={styles.socialLinks}>
                {siteConfig.social.facebook && (
                  <a
                    href={siteConfig.social.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.socialIcon}
                    aria-label="Facebook"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      <path fill="currentColor" d="M13.5 21v-8h2.7l.4-3.1h-3.1V8c0-.9.3-1.5 1.6-1.5h1.6V3.7c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.1H7.2V13H10v8h3.5Z" />
                    </svg>
                  </a>
                )}
                {siteConfig.social.linkedin && (
                  <a
                    href={siteConfig.social.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.socialIcon}
                    aria-label="LinkedIn"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      <path fill="currentColor" d="M5.2 7.6a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM3.5 9h3.4v11.2H3.5V9Zm5.5 0h3.3v1.5h.1c.5-.9 1.6-1.9 3.4-1.9 3.6 0 4.3 2.3 4.3 5.2v6.4h-3.5v-5.7c0-1.4 0-3.2-2-3.2s-2.3 1.5-2.3 3.1v5.8H9V9Z" />
                    </svg>
                  </a>
                )}
                {siteConfig.social.instagram && (
                  <a
                    href={siteConfig.social.instagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.socialIcon}
                    aria-label="Instagram"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none">
                      <rect x="3.25" y="3.25" width="17.5" height="17.5" rx="5.2" stroke="currentColor" strokeWidth="2" />
                      <circle cx="12" cy="12" r="4.1" stroke="currentColor" strokeWidth="2" />
                      <circle cx="17.7" cy="6.6" r="1.15" fill="currentColor" />
                    </svg>
                  </a>
                )}
              </div>
            </div>

            <div className={styles.footerColumn}>
              <h4 className={styles.columnTitle}>Quick Links</h4>
              <ul className={styles.linkList}>
                {links.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} className={styles.footerLink}>
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div className={styles.footerColumn}>
              <h4 className={styles.columnTitle}>Services</h4>
              <ul className={styles.linkList}>
                {cms.services.filter((service) => service.enabled).map((service) => (
                  <li key={service.id}>
                    <a href="#services" className={styles.footerLink}>
                      {service.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div className={styles.footerColumn}>
              <h4 className={styles.columnTitle}>Get In Touch</h4>
              <address className={styles.contactInfo}>
                <p>
                  <strong>Address:</strong>
                  <br />
                  {siteConfig.address}
                </p>
                <p>
                  <strong>Phone:</strong>{' '}
                  <a href={siteConfig.phoneHref}>{siteConfig.phone}</a>
                </p>
                <p>
                  <strong>Email:</strong>{' '}
                  <a href={`mailto:${siteConfig.email}`}>{siteConfig.email}</a>
                </p>
                <p>
                  <strong>Office Hours:</strong>
                  <br />
                  {siteConfig.businessHours} ({siteConfig.timezone})
                </p>
              </address>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.footerBottom}>
        <div className="container">
          <p className={styles.copyright}>
            © {year} {siteConfig.legalName}. All rights reserved.
          </p>
          <p>
            <a href={`${basePath}/privacy/`}>Privacy Notice</a> ·{' '}
            <a href={`${basePath}/terms/`}>Website Terms</a>
          </p>
        </div>
      </div>

      <div className={styles.devCredit}>
        <div className="container">
          <p>
            <span className={styles.devCreditLabel}>Crafted with care by</span>{' '}
            <a href="https://www.linkedin.com/in/niloy-d-9897473a8/" target="_blank" rel="noopener noreferrer">
              <span className={styles.devCreditName}>Niloy Chandra Datta</span>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M7 17 17 7M17 7H9M17 7v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </svg>
              <span className={styles.srOnly}> (opens in a new tab)</span>
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
