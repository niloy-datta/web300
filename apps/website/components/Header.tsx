'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import cms from '@/content/site-content.json';
import { siteConfig } from '@/config/site';
import styles from './Header.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const navigation = [
  { label: cms.navigation.about, href: '/about/', section: 'about' },
  { label: cms.navigation.services, href: '/services/', section: 'services' },
  { label: cms.navigation.trading, href: '/trading-products/', section: 'trading' },
  { label: cms.navigation.coverage, href: '/coverage/', section: 'coverage' },
  { label: cms.navigation.journey, href: '/how-it-works/', section: 'journey' },
  { label: cms.navigation.testimonials, href: '/testimonials/', section: 'testimonials' },
  { label: cms.navigation.team, href: '/team/', section: 'team' },
  { label: cms.navigation.careers, href: '/careers/', section: 'careers' },
  { label: cms.navigation.contact, href: '/contact/', section: 'contact' },
  { label: cms.navigation.insights, href: '/insights/', section: null },
] as const;

export default function Header()
{
  const pathname = usePathname() ?? '';
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() =>
  {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() =>
  {
    const handleKeyDown = (event: KeyboardEvent) =>
    {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const closeMenu = () => setMenuOpen(false);

  return (
    <header className={`${styles.header} ${scrolled ? styles.scrolled : ''}`}>
      <div className={styles.container}>
        <Link href="/" className={styles.logo} aria-label="SHL International home" onClick={closeMenu}>
          <div className={styles.logoImageWrapper}>
            <Image
              src={`${basePath}/shl-logo.png`}
              alt="SHL International Logo"
              width={42}
              height={42}
              className={styles.logoImage}
              priority
            />
          </div>
          <span className={styles.logoText}>
            <span className={styles.logoMain}>SHL</span>
            <span className={styles.logoSub}>International</span>
          </span>
        </Link>
        <nav id="main-navigation" aria-label="Main navigation" className={`${styles.nav} ${menuOpen ? styles.active : ''}`}>
          <ul className={styles.navList}>
            {navigation.filter((item) => item.section === null || cms.sections[item.section] !== false).map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={`${styles.navLink} ${pathname.startsWith(item.href) ? styles.navLinkActive : ''}`} aria-current={pathname.startsWith(item.href) ? 'page' : undefined} onClick={closeMenu}>{item.label}</Link>
              </li>
            ))}
          </ul>
          {siteConfig.staffPortalUrl ? (
            <a href={siteConfig.staffPortalUrl} className={styles.staffLink} rel="nofollow" onClick={closeMenu}>Staff Login</a>
          ) : null}
          <Link href="/#quote" className={styles.ctaButton} onClick={closeMenu}>{cms.navigation.quote}</Link>
        </nav>
        <div className={styles.headerActions}>
          <button type="button" className={styles.menuToggle} onClick={() => setMenuOpen((open) => !open)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="main-navigation">
            <span className={styles.bars} aria-hidden="true"><i /><i /><i /></span>
          </button>
        </div>
      </div>
    </header>
  );
}
