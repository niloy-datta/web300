import Image from 'next/image';
import cms from '@/content/site-content.json';
const partnerBrands = cms.partners.filter((brand) => brand.visible && brand.logo.startsWith('/'));
import styles from './Brands.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

function BrandGroup({ hidden = false }:
{ hidden?: boolean })
{
  return (
    <div className={styles.group} aria-hidden={hidden || undefined}>
      {partnerBrands.map((brand) => (
        <div key={brand.name} className={styles.brandCard} title={brand.name}>
          <Image
            src={`${basePath}${brand.logo}`}
            alt={hidden ? '' : brand.name}
            width={160}
            height={56}
            className={styles.brandLogo}
          />
        </div>
      ))}
    </div>
  );
}

export default function Brands()
{
  return (
    <section className={styles.brandsSection} aria-label="Trusted Clients and Partners">
      <div className={styles.topLine}>
        <span className={styles.signal} aria-hidden="true" />
        <p className={styles.label}>Trusted Across Global Trade &amp; Supply Chains <span className={styles.labelSpark}>✦</span></p>
        <span className={styles.signal} aria-hidden="true" />
      </div>
      <div className={styles.marquee}>
        <div className={styles.track}>
          <BrandGroup />
          <BrandGroup hidden />
        </div>
      </div>
    </section>
  );
}
