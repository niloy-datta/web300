'use client';

import { useEffect, useRef } from 'react';
import styles from './ScrollExperience.module.css';

/**
 * Thin reading-progress bar at the top of the page.
 * The bar's transform is written directly once per frame, so scrolling never re-renders React.
 * Card and heading entrances are handled by ScrollReveal.
 */
export default function ScrollExperience()
{
  const bar = useRef<HTMLSpanElement>(null);

  useEffect(() =>
  {
    let frame = 0;
    const update = () =>
    {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
      {
        const scrollable = document.documentElement.scrollHeight - window.innerHeight;
        const progress = scrollable > 0 ? Math.min(1, window.scrollY / scrollable) : 0;
        if (bar.current) bar.current.style.transform = `scaleX(${progress})`;
      });
    };

    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);

    return () =>
    {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <div className={styles.progressTrack} aria-hidden="true">
      <span ref={bar} className={styles.progressBar} />
    </div>
  );
}
