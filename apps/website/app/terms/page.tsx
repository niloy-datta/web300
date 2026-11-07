import type { Metadata } from 'next';
import { siteConfig } from '@/config/site';
import styles from '../legal.module.css';

export const metadata: Metadata = { title: 'Website Terms', description: 'General terms for using the SHL International website.', alternates: { canonical: new URL('terms/', siteConfig.website).toString() } };

export default function TermsPage()
{
  return <main className={styles.page}><article><a href="../" className={styles.back}>← Back to SHL International</a><h1>Website Terms</h1><p>Last updated: August 13, 2026</p><h2>Website information</h2><p>This website provides general information about SHL International and its logistics services. Content may be updated without notice and should not be treated as a binding service commitment.</p><h2>Quotation requests</h2><p>Submitting a quote request does not create a contract or guarantee service availability. Prices, routes, schedules, customs requirements, and service terms are confirmed separately by the SHL team.</p><h2>Acceptable use</h2><p>Do not misuse this website, interfere with its operation, or submit unlawful, misleading, or harmful content through its forms.</p><h2>External services</h2><p>Form delivery and GitHub Pages hosting are provided by third parties and may be subject to their own terms and availability.</p><h2>Contact</h2><p>For questions, contact <a href={`mailto:${siteConfig.email}`}>{siteConfig.email}</a>. These terms should be reviewed by qualified legal counsel before a commercial launch.</p></article></main>;
}
