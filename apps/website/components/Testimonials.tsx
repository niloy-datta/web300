import Image from 'next/image';
import cms from '@/content/site-content.json';
import styles from './Testimonials.module.css';

const testimonials = cms.testimonials.filter((item) => item.visible && item.quote.trim());
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';



const SLIDE_SECONDS = 1;
const FADE_SECONDS = 0.2;
const count = testimonials.length;
const cycle = count * SLIDE_SECONDS;
const keyframesName = `shl-testimonial-cycle-${count}`;
const pct = (seconds: number) => `${((seconds / cycle) * 100).toFixed(3)}%`;

const keyframes = `@keyframes ${keyframesName}{0%{opacity:0;transform:translateY(12px)}${pct(FADE_SECONDS)},${pct(SLIDE_SECONDS)}{opacity:1;transform:none}${pct(SLIDE_SECONDS + FADE_SECONDS)},100%{opacity:0;transform:translateY(-12px)}}`;
const slideDelay = (index: number) => `${(index * SLIDE_SECONDS - cycle - FADE_SECONDS).toFixed(2)}s`;

export default function Testimonials()
{
  if (!count) return null;

  const rotating = count > 1;
  const carouselStyle = {
    '--testimonial-count': count,
    '--testimonial-keyframes': rotating ? keyframesName : 'none',
  } as React.CSSProperties;

  return (
    <section id="testimonials" className={styles.section} aria-labelledby="testimonials-heading">
      {rotating && <style dangerouslySetInnerHTML={{ __html: keyframes }} />}
      <div className={styles.glow} aria-hidden="true" />
      <div className={styles.container}>
        <header className={styles.header}>
          <div>
            <p className={`section-eyebrow ${styles.eyebrow}`}><span /> Client stories</p>
            <h2 id="testimonials-heading" className={`section-heading ${styles.title}`}>What Customers Said</h2>
          </div>
          <p className={styles.intro}>Real partnerships, measured in deadlines met, complex shipments solved, and businesses moved forward.</p>
        </header>

        <div className={styles.carousel} style={carouselStyle}>
          <div className={styles.stage}>
            <div className={styles.storyDeck} role="region" aria-roledescription="carousel" aria-label="Customer testimonials">
              {testimonials.map((item, index) => (
                <figure
                  key={item.id}
                  className={styles.story}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${index + 1} of ${count}: ${item.client}`}
                  style={{ '--testimonial-delay': slideDelay(index) } as React.CSSProperties}
                >
                  <div className={styles.storyTop}>
                    <span className={styles.project}>{item.project}</span>
                    <span className={styles.rating} role="img" aria-label="Rated 5.0 out of 5"><b>5.0</b><span>★★★★★</span></span>
                  </div>
                  <div className={styles.quoteMark} aria-hidden="true">“</div>
                  <blockquote className={styles.quote}><p>{item.quote}</p></blockquote>
                  <figcaption className={styles.person}>
                    <Image src={basePath + item.image} alt="" width={72} height={72} className={styles.avatar} priority={index === 0} />
                    <div><strong>{item.client}</strong><span>{item.role}</span></div>
                    <span className={styles.verified}><span aria-hidden="true">✓ </span>Verified client</span>
                  </figcaption>
                </figure>
              ))}
            </div>

            <aside className={styles.proof} aria-label="Service performance">
              <p className={styles.proofLabel}>Proven across borders</p>
              <div className={styles.metric}><strong>99.4%</strong><span>On-time delivery rate</span></div>
              <div className={styles.rule} />
              <div className={styles.metric}><strong>80+</strong><span>Active trade corridors</span></div>
              <div className={styles.rule} />
              <div className={styles.metric}><strong>24/7</strong><span>Shipment visibility &amp; support</span></div>
              <a className={styles.cta} href="#quote">Start your shipment <span aria-hidden="true">↗</span></a>
            </aside>
          </div>

          <div className={styles.navigator}>
            {                                                                                                        }
            <div className={styles.nowShowingDeck} aria-hidden="true">
              {testimonials.map((item, index) => (
                <div key={item.id} className={styles.nowShowing} style={{ '--testimonial-delay': slideDelay(index) } as React.CSSProperties}>
                  <Image src={basePath + item.image} alt="" width={48} height={48} />
                  <span>Now showing</span>
                  <strong>{item.client}</strong>
                </div>
              ))}
            </div>
            {rotating && <p className={styles.rotationNote}>A new verified client story appears every second</p>}
            {rotating && <span className={styles.autoLabel} aria-hidden="true">AUTO PLAY <i /></span>}
          </div>
        </div>
      </div>
    </section>
  );
}
