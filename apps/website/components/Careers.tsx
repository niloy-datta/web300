'use client';

import { useState } from 'react';
import { careerBenefits, siteConfig } from '@/config/site';
import cms from '@/content/site-content.json';
const careerOpenings = cms.careers.filter((job) => job.visible);

import styles from './Careers.module.css';

export default function Careers()
{
  const [selectedDept, setSelectedDept] = useState<string>('All');
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);

  const departments = ['All', ...Array.from(new Set(careerOpenings.map((job) => job.department)))];

  const filteredJobs =
    selectedDept === 'All'
      ? careerOpenings
      : careerOpenings.filter((job) => job.department === selectedDept);

  const toggleExpand = (id: string) =>
  {
    setExpandedJobId((prev) => (prev === id ? null : id));
  };

  const getApplyMailto = (jobTitle: string) =>
  {
    const subject = encodeURIComponent(`Application: ${jobTitle} - [Your Name]`);
    const body = encodeURIComponent(
      `Dear SHL International Talent Acquisition Team,\n\nI am applying for the position of ${jobTitle} at SHL International.\n\nPlease find attached my CV / Resume and portfolio.\n\nKey Highlights & Experience:\n- [Brief overview of experience]\n- [Current Location & Notice Period]\n- [Contact Number & LinkedIn Profile]\n\nBest regards,\n[Your Full Name]`
    );
    return `mailto:${siteConfig.email}?subject=${subject}&body=${body}`;
  };

  const spontaneousMailto = `mailto:${siteConfig.email}?subject=${encodeURIComponent(
    'Spontaneous Career Application - SHL International'
  )}&body=${encodeURIComponent(
    'Dear SHL International HR Team,\n\nI am writing to express my strong interest in joining SHL International.\n\nPreferred Area / Role:\n[e.g., Freight Forwarding / SCM / Quality Control / BD / IT]\n\nPlease find attached my resume for future opportunities.\n\nBest regards,\n[Your Name]'
  )}`;

  return (
    <section className={styles.careers} id="careers">
      <div className={styles.container}>
        {            }
        <div className={styles.header}>
          <div className={styles.badge}>
            <span>✦</span> Join Our Global Team <span>✦</span>
          </div>
          <h2 className={`section-heading ${styles.title}`}>{cms.careersIntro.headline}</h2>
          <p className={styles.subtitle}>
            {cms.careersIntro.description}
          </p>
        </div>

        {                                }
        <div className={styles.benefitsGrid}>
          {careerBenefits.map((benefit, idx) => (
            <div key={idx} className={styles.benefitCard}>
              <span className={styles.benefitIcon} role="img" aria-label={benefit.title}>
                {benefit.icon}
              </span>
              <h3 className={styles.benefitTitle}>{benefit.title}</h3>
              <p className={styles.benefitDesc}>{benefit.description}</p>
            </div>
          ))}
        </div>

        {                       }
        <div className={styles.positionsSection}>
          <div className={styles.sectionHeadingRow}>
            <div>
              <h3 className={styles.positionsTitle}>Current Career Opportunities</h3>
              <p className={styles.positionsSubtitle}>
                Explore open positions across our global offices and port hubs
              </p>
            </div>

            {                        }
            <div className={styles.filtersWrapper} role="tablist" aria-label="Filter jobs by department">
              {departments.map((dept) => (
                <button
                  key={dept}
                  className={`${styles.filterBtn} ${selectedDept === dept ? styles.filterBtnActive : ''}`}
                  onClick={() => setSelectedDept(dept)}
                  role="tab"
                  aria-selected={selectedDept === dept}
                >
                  {dept}
                </button>
              ))}
            </div>
          </div>

          {                  }
          <div className={styles.jobsList}>
            {filteredJobs.map((job) =>
            {
              const isExpanded = expandedJobId === job.id;
              return (
                <article key={job.id} className={styles.jobCard}>
                  <div className={styles.jobCardHeader}>
                    <div className={styles.jobMainInfo}>
                      <h4 className={styles.jobTitle}>{job.title}</h4>
                      <div className={styles.badgesRow}>
                        <span className={`${styles.tagBadge} ${styles.tagBadgeGold}`}>
                          {job.department}
                        </span>
                        <span className={styles.tagBadge}>📍 {job.location}</span>
                        <span className={styles.tagBadge}>⏱ {job.type}</span>
                        <span className={styles.tagBadge}>💼 {job.experience}</span>
                      </div>
                      <p className={styles.jobSummary}>{job.summary}</p>
                    </div>

                    <div className={styles.jobActions}>
                      <button
                        className={styles.detailsBtn}
                        onClick={() => toggleExpand(job.id)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? 'Hide Details' : 'View Requirements'}
                      </button>
                      <a
                        href={getApplyMailto(job.title)}
                        className={styles.applyBtn}
                        aria-label={`Apply for ${job.title}`}
                      >
                        Apply Now <span>↗</span>
                      </a>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className={styles.jobExpanded}>
                      <h5 className={styles.requirementsTitle}>Key Responsibilities & Qualifications</h5>
                      <ul className={styles.requirementsList}>
                        {job.requirements.map((req, rIdx) => (
                          <li key={rIdx} className={styles.requirementItem}>
                            <span className={styles.checkMark}>✔</span>
                            <span>{req}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        {                                 }
        <div className={styles.spontaneousCard}>
          <div className={styles.spontaneousContent}>
            <h3 className={styles.spontaneousTitle}>Don&apos;t see your specific role listed?</h3>
            <p className={styles.spontaneousDesc}>
              We are constantly seeking ambitious supply chain specialists, multilingual freight
              coordinators, and international trade talents. Send your resume and cover note directly to
              our talent desk.
            </p>
          </div>
          <a href={spontaneousMailto} className={styles.spontaneousBtn}>
            Send Spontaneous CV <span>✉</span>
          </a>
        </div>
      </div>
    </section>
  );
}
