'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import Image from 'next/image';
import cms from '@/content/site-content.json';
import { trackSpotlight } from '@/lib/spotlight';
import styles from './TradingProducts.module.css';

const tradingCatalog = cms.trading.catalog;

type CatalogKey = keyof typeof tradingCatalog;
type Product =
{ name: string; cas?: string };
type CatalogItem = Product &
{ group: string };
const categories = cms.trading.categories;
const keys = ['steel', 'chemicals', 'trucks'] as const;
const isCatalogKey = (id: string): id is CatalogKey => id in tradingCatalog;
const productCount = (key: CatalogKey) => tradingCatalog[key].groups.reduce((sum, group) => sum + group.products.length, 0);

const productImages: Record<CatalogKey,
{ src: string; alt: string }> = {
  steel: {
    src: '/trading/steel-products.webp',
    alt: 'Steel pipes, coils and structural beams in a modern warehouse',
  },
  chemicals: {
    src: '/trading/chemical-products.webp',
    alt: 'Sealed industrial chemical drums and raw material containers',
  },
  trucks: {
    src: '/trading/truck-products.webp',
    alt: 'Heavy-duty commercial trucks at a logistics warehouse',
  },
};

function ProductArtwork({ kind }:
{ kind: CatalogKey })
{
  const image = productImages[kind];

  return (
    <Image
      src={image.src}
      alt={image.alt}
      fill
      sizes="(max-width: 590px) 100vw, (max-width: 860px) 230px, 33vw"
      className={styles.artwork}
    />
  );
}

export default function TradingProducts()
{
  const [selected, setSelected] = useState<CatalogKey>('steel');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All products');
  const [expanded, setExpanded] = useState(false);
  const current = categories.find(category => category.id === selected);
  const currentCatalog = tradingCatalog[selected];
  const groupNames = currentCatalog.groups.map(group => group.title);
  const allItems = useMemo<CatalogItem[]>(() => currentCatalog.groups.flatMap(group =>
    group.products.map(item => ({ ...item, group: group.title }))
  ), [currentCatalog]);
  const matches = useMemo(() => allItems.filter(item =>
    (filter === 'All products' || filter === item.group) &&
    [item.name, item.cas || '', item.group].some(text => text.toLowerCase().includes(search.trim().toLowerCase()))
  ), [allItems, filter, search]);
  const visible = expanded ? matches : matches.slice(0, 12);

  const selectCategory = (id: string) =>
  {
    if (!isCatalogKey(id)) return;
    setSelected(id);
    setSearch('');
    setFilter('All products');
    setExpanded(false);
  };

  return (
    <section className={styles.section} id="trading-products" aria-labelledby="trading-heading">
      <div className={styles.container}>
        <header className={styles.heading}>
          <div>
            <p className={`section-eyebrow ${styles.eyebrow}`}><span className={styles.dot} />{cms.trading.eyebrow}</p>
            <h2 id="trading-heading" className="section-heading">{cms.trading.headline}<span>{cms.trading.highlight}</span></h2>
          </div>
          <p className={styles.headingIntro}>{cms.trading.description}</p>
        </header>

        <div className={styles.categoryGrid} aria-label="Three core trading product categories">
          {categories.filter(category => isCatalogKey(category.id)).map(category =>
          {
            const key = category.id as CatalogKey;
            return <article key={key} className={`${styles.categoryCard} ${styles[key]}`} onPointerMove={trackSpotlight}>
              <div className={styles.cardTop}>
                <span className={styles.cardOverline}>CORE TRADING CATEGORY</span>
                <span className={styles.cardMarker} aria-hidden="true">↗</span>
              </div>
              <div className={styles.visual}><ProductArtwork kind={key}/></div>
              <div className={styles.cardContent}>
                <p className={styles.cardTagline}>{category.tagline}</p>
                <h3>{category.name}</h3>
                <p className={styles.cardSummary}>{category.description}</p>
                <ul className={styles.highlights}>{category.highlights.map(item => <li key={item}>{item}</li>)}</ul>
                <div className={styles.cardActions}>
                  <a href="#trading-catalog" onClick={() => selectCategory(key)} className={styles.explore}>Explore products <span aria-hidden="true">↗</span></a>
                  <Link href="/contact/" className={styles.quoteLink}>Request product quote</Link>
                </div>
              </div>
            </article>;
          })}
        </div>

        <div className={styles.catalog} id="trading-catalog">
          <div className={styles.catalogHeading}>
            <div>
              <p className={styles.eyebrow}>PRODUCT PORTFOLIO</p>
              <h3>Explore our product range</h3>
              <p>Browse product families covered in the SHL catalogs. Final specifications and availability are confirmed for each enquiry.</p>
            </div>
          </div>
          <div className={styles.tabs} role="tablist" aria-label="Trading product categories">
            {keys.map(key => <button key={key} type="button" role="tab" aria-selected={selected === key} aria-controls="trading-products-panel" className={selected === key ? styles.tabSelected : styles.tab} onClick={() => selectCategory(key)}>{categories.find(c => c.id === key)?.name || key}<span>{productCount(key)}</span></button>)}
          </div>
          <div className={styles.catalogPanel} id="trading-products-panel" role="tabpanel">
            <div className={styles.catalogControls}>
              <div className={styles.catalogTitle}>
                <h4>{current?.name}</h4>
                <p>{productCount(selected)} catalog entries across {groupNames.length} product groups</p>
              </div>
              <label className={styles.searchField}>
                <span className={styles.srOnly}>Search products by name, product group or CAS number</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none"><circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8"/><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
                <input type="search" placeholder={selected === 'chemicals' ? 'Search name or CAS number…' : 'Search products…'} value={search} onChange={event =>
                { setSearch(event.target.value); setExpanded(false); }}/>
              </label>
            </div>
            <div className={styles.filters} aria-label="Filter product groups">
              {['All products',...groupNames].map(group => <button key={group} type="button" aria-pressed={filter === group} className={filter === group ? styles.filterActive : styles.filter} onClick={() =>
              {setFilter(group);setExpanded(false);}}>{group}</button>)}
            </div>
            <div className={styles.productGrid}>
              {visible.map(item => <div key={item.name+item.group} className={styles.productItem}>
                <div><strong>{item.name}</strong><small>{item.group}</small></div>
                {item.cas && <span className={styles.cas}>CAS {item.cas}</span>}
              </div>)}
            </div>
            {!matches.length && <div className={styles.emptyState}>No matching products. Try another product name or category.</div>}
            {!expanded && matches.length > visible.length && <button className={styles.moreButton} type="button" onClick={() => setExpanded(true)}>Show all {matches.length} products <span aria-hidden="true">↓</span></button>}
            {expanded && matches.length > 12 && <button className={styles.moreButton} type="button" onClick={() =>
            {setExpanded(false); document.getElementById('trading-catalog')?.scrollIntoView({behavior:'smooth',block:'start'});}}>Show fewer products ↑</button>}
            <p className={styles.catalogNote}>{selected === 'chemicals' ? 'CAS numbers and product categories are reproduced from the SHL chemical portfolio. Request current technical documents, handling classification and applicable shipping requirements before ordering.' : 'Listed product families reflect the supplied company catalog. Product models, technical specifications, certifications and lead times are available upon enquiry.'}</p>
          </div>
        </div>

        <div className={styles.bottomCta}>
          <div><p>PRODUCT SOURCING · INSPECTION · INTERNATIONAL DELIVERY</p><h3>Have a product specification or procurement requirement?</h3><span>Tell us your quantity, specification and destination. Our team can review the request with the relevant supplier.</span></div>
          <Link href="/contact/">Request a product quotation <span aria-hidden="true">↗</span></Link>
        </div>
      </div>
    </section>
  );
}
