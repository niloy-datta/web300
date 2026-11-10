import Image from 'next/image';
import cms from '@/content/site-content.json';
import styles from './Memberships.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

type Membership =
{ id: string; name: string; logo: string; url: string; visible: boolean };

const items = (cms.memberships.items as Membership[]).filter((item) => item.visible && item.name.trim());

/** Logistics networks SHL belongs to. Kept separate from the client and partner logo strip. */
export default function Memberships()
{
  if (items.length === 0) return null;

  return (
    <section id="memberships" className={styles.section} aria-labelledby="memberships-heading">
      <div className={styles.inner}>
        <p className={styles.eyebrow}>{cms.memberships.eyebrow}</p>
        <h2 id="memberships-heading" className={styles.title}>{cms.memberships.headline}</h2>

        <ul className={styles.grid}>
          {items.map((item) =>
          {
            const mark = item.logo
              ? <Image src={`${basePath}${item.logo}`} alt={`${item.name} logo`} width={220} height={90} className={styles.logo} />
              : <span className={styles.wordmark}>{item.name}</span>;
            return (
              <li key={item.id}>
                {item.url ? (
                  <a className={styles.card} href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`${item.name} (opens in a new tab)`}>
                    {mark}
                  </a>
                ) : (
                  <div className={styles.card}>{mark}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
