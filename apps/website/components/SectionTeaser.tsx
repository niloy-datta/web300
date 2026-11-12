import Link from 'next/link';
import styles from './SectionTeaser.module.css';

type SectionTeaserProps =
{
  id: string;
  eyebrow: string;
  title: string;
  bullets: string[];
  href: string;
  ctaLabel?: string;
  emptyText?: string;
};

export default function SectionTeaser({ id, eyebrow, title, bullets, href, ctaLabel = 'View details', emptyText }: SectionTeaserProps)
{
  const items = bullets.filter((item) => item.trim());
  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-heading`}>
      <div className={styles.inner}>
        <div className={styles.head}>
          <p className={`section-eyebrow ${styles.eyebrow}`}>{eyebrow}</p>
          <h2 id={`${id}-heading`} className={`section-heading ${styles.title}`}>{title}</h2>
        </div>
        <div className={styles.body}>
          {items.length > 0 ? (
            <ul className={styles.list}>
              {items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          ) : (
            <p className={styles.empty}>{emptyText ?? 'More information coming soon.'}</p>
          )}
          <Link href={href} className={styles.cta}>{ctaLabel} <span aria-hidden="true">→</span></Link>
        </div>
      </div>
    </section>
  );
}
