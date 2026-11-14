import cms from '@/content/site-content.json';
const valueAddedServices = cms.valueAdded.filter((service) => service.visible);
import styles from './ValueAddedServices.module.css';

export default function ValueAddedServices()
{
  return (
    <section id="value-added-services" className={styles.vasSection}>
      <div className={styles.container}>
        <div className={styles.header}>
          <p className={`section-eyebrow ${styles.eyebrow}`}>{cms.valueAddedIntro.eyebrow}</p>
          <h2 className={`section-heading ${styles.title}`}>{cms.valueAddedIntro.headline}</h2>
          <p className={styles.subtitle}>
            {cms.valueAddedIntro.description}
          </p>
        </div>

        <div className={styles.grid}>
          {valueAddedServices.map((service) => (
            <article key={service.title} className={styles.card}>
              <div className={styles.cardHeader}>
                <span className={styles.icon} aria-hidden="true">
                  {service.icon}
                </span>
                <h3 className={styles.cardTitle}>{service.title}</h3>
              </div>
              <p className={styles.description}>{service.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
