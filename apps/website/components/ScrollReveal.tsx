'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const SELECTOR = 'main section[id]:not(#home) :is(h2, article, [class*="_card_"], [class*="_brandCard_"])';

/**
 * Lets section headings and cards fade in as they scroll into view.
 * Content is only hidden by this script after it has loaded, so nothing is lost if scripts fail,
 * and nothing animates for visitors who prefer reduced motion.
 */
export default function ScrollReveal()
{
  const pathname = usePathname();

  useEffect(() =>
  {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    if (pathname === '/admin' || pathname?.startsWith('/admin/')) return;

    const targets = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR)).filter((element) => !element.closest('[aria-hidden="true"]'));
    const clear = (element: HTMLElement) =>
    { element.classList.remove('reveal', 'reveal-in'); element.style.removeProperty('--reveal-delay'); element.style.removeProperty('--reveal-x'); };

    const observer = new IntersectionObserver((entries) =>
    {
      for (const entry of entries)
      {
        if (!entry.isIntersecting) continue;
        const element = entry.target as HTMLElement;
        observer.unobserve(element);
        element.classList.add('reveal-in');
        element.addEventListener('animationend', () => clear(element), { once: true });
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

    targets.forEach((element, index) =>
    {
      element.classList.add('reveal');

      const reach = window.innerWidth < 720 ? 28 : 64;
      element.style.setProperty('--reveal-x', `${index % 2 === 0 ? -reach : reach}px`);
      element.style.setProperty("--reveal-delay", `${(index % 4) * 80}ms`);
      observer.observe(element);
    });

    return () =>
    { observer.disconnect(); targets.forEach(clear); };
  }, [pathname]);

  return null;
}
