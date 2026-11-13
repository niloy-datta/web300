import Image from 'next/image';
import type { CSSProperties } from 'react';
import cms from '@/content/site-content.json';
import styles from './Team.module.css';

const teamMembers = cms.team.filter((member) => member.visible);

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const LinkedInIcon = () => (
  <svg className={styles.socialIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 8.76a1.68 1.68 0 1 0 0-3.36 1.68 1.68 0 0 0 0 3.36m1.4 9.74V9.92H5.06v8.58h2.8z" />
  </svg>
);

const FacebookIcon = () => (
  <svg className={styles.socialIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M22 12c0-5.52-4.48-10-10-10S2 6.48 2 12c0 4.84 3.44 8.87 8 9.8V15H8v-3h2V9.5C10 7.57 11.57 6 13.5 6H16v3h-2c-.55 0-1 .45-1 1v2h3v3h-3v6.95C18.05 21.45 22 17.19 22 12z" />
  </svg>
);

const MailIcon = () => (
  <svg className={styles.mailIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 6.5h16v11H4z" stroke="currentColor" strokeWidth="1.7" />
    <path d="m4.8 7.2 7.2 5.6 7.2-5.6" stroke="currentColor" strokeWidth="1.7" />
  </svg>
);

const WhatsAppIcon = () => (
  <svg className={styles.whatsappIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.63C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2M12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.16 12.04 20.16C10.66 20.16 9.3 19.8 8.11 19.09L7.83 18.92L4.71 19.74L5.54 16.7L5.35 16.4C4.58 15.17 4.17 13.56 4.17 11.91C4.17 7.37 7.87 3.67 12.05 3.67M9.27 7.42C9.09 7.42 8.8 7.49 8.56 7.75C8.32 8.01 7.64 8.65 7.64 9.95C7.64 11.25 8.59 12.5 8.72 12.68C8.85 12.85 10.64 15.6 13.38 16.78C15.66 17.76 16.12 17.56 16.62 17.52C17.12 17.47 18.23 16.86 18.46 16.22C18.69 15.58 18.69 15.03 18.62 14.92C18.55 14.81 18.37 14.74 18.1 14.61C17.82 14.47 16.49 13.82 16.24 13.73C16 13.64 15.82 13.59 15.63 13.87C15.45 14.14 14.93 14.74 14.77 14.92C14.61 15.11 14.45 15.13 14.18 15C13.9 14.86 12.72 14.48 11.32 13.23C10.23 12.26 9.49 11.06 9.27 10.69C9.05 10.32 9.25 10.12 9.39 9.98C9.51 9.86 9.66 9.66 9.8 9.5C9.94 9.34 9.99 9.22 10.08 9.04C10.17 8.86 10.12 8.7 10.05 8.56C9.99 8.42 9.44 7.07 9.21 6.52C8.98 5.99 8.75 6.06 8.58 6.05C8.42 6.05 8.24 6.05 8.06 6.05" />
  </svg>
);

export default function Team()
{
  const executives = teamMembers.filter((member) => 'isExecutive' in member && member.isExecutive);
  const regularMembers = teamMembers.filter((member) => !('isExecutive' in member && member.isExecutive));
  const isEven = regularMembers.length % 2 === 0;

  const sectionStyle = {
    '--team-map': `url("${basePath}/global-network-map.webp")`,
  } as CSSProperties;

  return (
    <section id="team" className={styles.teamSection} style={sectionStyle}>
      <div className={styles.ambient} aria-hidden="true" />
      <div className={styles.container}>
        {            }
        <div className={styles.heading}>
          <div>
            <div className={styles.eyebrowBadge}>
              <span className={styles.pulseDot} />
              <span>OUR LEADERSHIP // SHL GROUP</span>
            </div>
            <h2 className={`section-heading ${styles.title}`}>
              Meet the people
              <span>moving SHL forward.</span>
            </h2>
          </div>
          <div className={styles.headingMeta}>
            <span className={styles.metaLine} />
            <p>
              The multidisciplinary leadership and operations team orchestrating global freight, cross-border sourcing, customs brokerage, and supply chain logistics across 80+ international trade corridors.
            </p>
          </div>
        </div>

        {                                                                     }
        <div className={styles.executiveGrid}>
          {executives.map((member, index) =>
          {
            const isCEO = index === 0;
            return (
              <article key={member.id} className={`${styles.executiveCard} ${isCEO ? styles.executiveCardCEO : styles.executiveCardMD}`}>
                <div className={styles.executiveVisual}>
                  <div className={styles.executiveAvatarFrame}>
                    <Image
                      src={`${basePath}${member.image}`}
                      alt={`${member.name}, ${member.role}`}
                      width={160}
                      height={160}
                      className={styles.executivePhoto}
                      sizes="160px"
                    />
                  </div>
                </div>
                <div className={styles.executiveBody}>
                  <div className={styles.executiveMetaTop}>
                    <span className={styles.executiveKicker}>EXECUTIVE BOARD</span>
                    <span className={isCEO ? styles.roleBadgeGold : styles.roleBadgeCyan}>
                      {member.role}
                    </span>
                  </div>
                  <h3 className={styles.executiveName}>{member.name}</h3>
                  <p className={styles.executiveScope}>
                    {isCEO
                       ? 'Strategic Direction, Sourcing & Global Expansion'
                      : 'International Freight, Network & Group Operations'}
                  </p>
                  <div className={styles.executiveFooter}>
                    <a href={`mailto:${member.email}`} className={styles.executiveEmail}>
                      <MailIcon />
                      <span>{member.email}</span>
                    </a>
                    <div className={styles.socials}>
                      {'linkedin' in member && member.linkedin && (
                        <a
                          href={member.linkedin}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.socialLink}
                          aria-label={`${member.name} LinkedIn profile`}
                        >
                          <LinkedInIcon />
                        </a>
                      )}
                      {'facebook' in member && member.facebook && (
                        <a
                          href={member.facebook}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.socialLink}
                          aria-label={`${member.name} Facebook profile`}
                        >
                          <FacebookIcon />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {                     }
        <div className={styles.sectionDivider}>
          <span>GLOBAL SPECIALISTS</span>
          <i />
          <span>{String(regularMembers.length).padStart(2, '0')} TEAM MEMBERS</span>
        </div>

        {                                                                             }
        <div className={isEven ? styles.teamGridTwo : styles.teamGridThree}>
          {regularMembers.map((member) => (
            <article key={member.id} className={styles.memberCard}>
              {'linkedin' in member && member.linkedin && (
                <div className={styles.cardCornerAction}>
                  <a
                    href={member.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.memberSocial}
                    aria-label={`${member.name} LinkedIn profile`}
                  >
                    <LinkedInIcon />
                  </a>
                </div>
              )}

              <div className={styles.memberVisual}>
                <div className={styles.memberAvatarRing}>
                  <Image
                    src={`${basePath}${member.image}`}
                    alt={`${member.name}, ${member.role}`}
                    width={130}
                    height={135}
                    className={styles.memberPhoto}
                    sizes="130px"
                  />
                </div>
              </div>

              <div className={styles.memberInfo}>
                <span className={styles.memberRole}>{member.role}</span>
                <h3 className={styles.memberName}>{member.name}</h3>
                <div className={styles.memberContactGroup}>
                  <a href={`mailto:${member.email}`} className={styles.emailPill} title={`Email ${member.name}`}>
                    <MailIcon />
                    <span>{member.email}</span>
                  </a>
                  {'linkedin' in member && Boolean(member.linkedin) && (
                    <a
                      href={member.linkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.linkedinPill}
                      aria-label={`${member.name} on LinkedIn (opens in a new tab)`}
                    >
                      <LinkedInIcon />
                      <span>LinkedIn</span>
                    </a>
                  )}
                  {'whatsapp' in member && Boolean(member.whatsapp) && (
                    <a
                      href={`https://wa.me/${String(member.whatsapp).replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.whatsappPill}
                      title={`WhatsApp ${member.name}`}
                    >
                      <WhatsAppIcon />
                      <span>{String(member.whatsapp)}</span>
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>

        {                        }
        <div className={styles.closingBar}>
          <div className={styles.closingText}>
            <span className={styles.closingLabel}>ONE GLOBAL TEAM</span>
            <strong>Worldwide connections. Seamless delivery.</strong>
          </div>
          <a href="#quote" className={styles.closingCta}>
            <span>Work with SHL</span>
            <span aria-hidden="true" className={styles.ctaArrow}>↗</span>
          </a>
        </div>
      </div>
    </section>
  );
}
