import styles from './Responsibility.module.css';
import cms from '@/content/site-content.json';

export default function Responsibility()
{
  return <section className={styles.responsibility} id="responsibility"><div className={styles.container}><div className={styles.sectionBadge}><span className={styles.badgeLine} /><span className={styles.badgeLabel}>{cms.responsibility.eyebrow}</span></div><div className={styles.header}><h2 className={`section-heading ${styles.title}`}>{cms.responsibility.headline}</h2><p className={styles.subtitle}>{cms.responsibility.description}</p></div><div className={styles.grid}>{cms.responsibility.reasons.map((reason, index) => <article key={`${reason.title}-${index}`} className={styles.card} data-index={index}><h3 className={styles.cardTitle}>{reason.title}</h3><p className={styles.cardDescription}>{reason.description}</p></article>)}</div></div></section>;
}
