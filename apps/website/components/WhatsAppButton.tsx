'use client';

import { usePathname } from 'next/navigation';
import { siteConfig } from '@/config/site';
import styles from './WhatsAppButton.module.css';

const message = encodeURIComponent('Hello SHL, I would like a freight quote.');

export default function WhatsAppButton()
{
  const pathname = usePathname() ?? '';

  if (!siteConfig.whatsapp || pathname === '/admin' || pathname.startsWith('/admin/')) return null;
  const href = `https://wa.me/${siteConfig.whatsapp.replace(/[^0-9]/g, '')}?text=${message}`;

  return (
    <a className={styles.button} href={href} target="_blank" rel="noopener noreferrer" aria-label="Chat with SHL on WhatsApp (opens in a new tab)">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.63C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2M12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.16 12.04 20.16C10.66 20.16 9.3 19.8 8.11 19.09L7.83 18.92L4.71 19.74L5.54 16.7L5.35 16.4C4.58 15.17 4.17 13.56 4.17 11.91C4.17 7.37 7.87 3.67 12.05 3.67M9.27 7.42C9.09 7.42 8.8 7.49 8.56 7.75C8.32 8.01 7.64 8.65 7.64 9.95C7.64 11.25 8.59 12.5 8.72 12.68C8.85 12.85 10.64 15.6 13.38 16.78C15.66 17.76 16.12 17.56 16.62 17.52C17.12 17.47 18.23 16.86 18.46 16.22C18.69 15.58 18.69 15.03 18.62 14.92C18.55 14.81 18.37 14.74 18.1 14.61C17.82 14.47 16.49 13.82 16.24 13.73C16 13.64 15.82 13.59 15.63 13.87C15.45 14.14 14.93 14.74 14.77 14.92C14.61 15.11 14.45 15.13 14.18 15C13.9 14.86 12.72 14.48 11.32 13.23C10.23 12.26 9.49 11.06 9.27 10.69C9.05 10.32 9.25 10.12 9.39 9.98C9.51 9.86 9.66 9.66 9.8 9.5C9.94 9.34 9.99 9.22 10.08 9.04C10.17 8.86 10.12 8.7 10.05 8.56C9.99 8.42 9.44 7.07 9.21 6.52C8.98 5.99 8.75 6.06 8.58 6.05C8.42 6.05 8.24 6.05 8.06 6.05" />
      </svg>
      <span>WhatsApp us</span>
    </a>
  );
}
