'use client';

import Link from 'next/link';
import cms from '@/content/site-content.json';
import { trackSpotlight } from '@/lib/spotlight';
import styles from './Services.module.css';

const serviceMeta: Record<string,
{ badge: string; icon: string; spanClass: string }> = {
  ocean: { badge: 'Flagship Maritime · FCL / LCL', icon: '⚓', spanClass: styles.cardOcean },
  air: { badge: 'Expedited Air · Priority', icon: '✈', spanClass: styles.cardAir },
  warehouse: { badge: 'Hub Staging & CFS', icon: '🏭', spanClass: styles.cardThird },
  supply: { badge: 'End-to-End Orchestration', icon: '🌐', spanClass: styles.cardThird },
  customs: { badge: 'Regulatory & Compliance', icon: '📋', spanClass: styles.cardThird },
  rail: { badge: 'Eurasian Rail Corridors', icon: '🚆', spanClass: styles.cardThird },
  road: { badge: 'First & Last Mile Feeder', icon: '🚛', spanClass: styles.cardThird },
  special: { badge: 'ISO Tanks & Project Cargo', icon: '🛡', spanClass: styles.cardThird },
};

export default function Services()
{
  const allServices = cms.services.filter((service) => service.enabled);

  const ordered = [...allServices].sort((a, b) =>
  {
    const priority = ['ocean', 'air', 'warehouse', 'supply', 'customs', 'rail', 'road', 'special'];
    const idxA = priority.indexOf(a.id);
    const idxB = priority.indexOf(b.id);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });

  return (
    <section id="services" className={styles.services} aria-labelledby="services-heading">
      <div className="container" style={{maxWidth: '1320px', margin: '0 auto'}}>
        <div className="section-title">
          <p className={`section-eyebrow ${styles.eyebrow}`}>What We Do</p>
          <h2 id="services-heading" className={`section-heading ${styles.title}`}>Our Services</h2>
          <p>End-to-end multimodal logistics, customs clearance, and supply-chain coordination tailored for international business.</p>
        </div>
        <div className={styles.grid}>
          {ordered.map((service) =>
          {
            const meta = serviceMeta[service.id] ?? {
              badge: 'Logistics Service',
              icon: '📦',
              spanClass: styles.cardThird,
            };

            return (
              <article key={service.id} className={`${styles.card} ${meta.spanClass}`} onPointerMove={trackSpotlight}>
                <div className={styles.serviceHeader}>
                  <span className={styles.serviceBadge}>{meta.badge}</span>
                  <span className={styles.serviceIcon} aria-hidden="true">{meta.icon}</span>
                </div>
                <h3 className={styles.cardTitle}>{service.title}</h3>
                <p className={styles.cardDescription}>{service.description}</p>
                <Link href="/#quote" className={styles.serviceAction}>
                  <span>Inquire for {service.title}</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
