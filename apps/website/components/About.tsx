import Image from 'next/image';
import { subsidiaries } from '@/config/site';
import cms from '@/content/site-content.json';
import styles from './About.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function About()
{
  return (
    <section id="about" className={styles.about}>
      <div className={styles.container}>
        <div className={styles.sectionBadge}><span className={styles.badgeLine} /><span className={styles.badgeLabel}>About SHL</span></div>
        <div className={styles.contentGrid}>
          <div className={styles.imageGrid}>
            {[
              ['warehouse.webp', 'Freight stored inside a modern warehouse', 'Warehousing'],
              ['container.webp', 'Cargo containers prepared for international transport', 'Ocean freight'],
              ['pallet.webp', 'Palletized cargo ready for handling', 'Cargo handling'],
              ['loading.webp', 'Cargo being loaded for onward transport', 'Coordination'],
            ].map(([src, alt, label]) => <div className={styles.imageWrapper} key={src}><Image src={`${basePath}/${src}`} alt={alt} width={300} height={250} className={styles.gridImage} /><div className={styles.imageLabel}>{label}</div></div>)}
          </div>
          <div className={styles.textContent}>
            <h2 className={`section-heading ${styles.title}`}>{cms.about.headline}</h2>
            <p className={styles.description}>{cms.about.paragraphOne}</p>
            <p className={styles.description}>{cms.about.paragraphTwo}</p>
            <ul className={styles.featureList}>
              {cms.about.features.map((feature) => <li key={feature}>{feature}</li>)}
            </ul>
          </div>
        </div>

        {                            }
        <div className={styles.subsidiariesContainer}>
          <div className={styles.subsidiariesHeader}>
            <span className={styles.subsidiariesBadge}>Corporate Network</span>
            <h3 className={styles.subsidiariesTitle}>SHL GROUP Subsidiaries</h3>
            <p className={styles.subsidiariesSubtitle}>
              {cms.about.networkIntro}
            </p>
          </div>
          <div className={styles.subsidiariesGrid}>
            {subsidiaries.map((sub) => (
              <div key={sub.name} className={styles.subsidiaryCard}>
                <span className={styles.subsidiaryLocation}>{sub.location}</span>
                <h4 className={styles.subsidiaryName}>{sub.name}</h4>
                <p className={styles.subsidiaryRole}>{sub.role}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
