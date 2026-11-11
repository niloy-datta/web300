import Link from 'next/link';
import Header from './Header';
import Footer from './Footer';
import styles from './PageShell.module.css';

type PageShellProps =
{
  eyebrow?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
};

export default function PageShell({ eyebrow, title, description, children }: PageShellProps)
{
  return (
    <div className="main-wrapper">
      <Header />
      <main id="main-content" className={styles.main}>
        <header className={styles.hero}>
          <div className={styles.heroInner}>
            <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
              <Link href="/">Home</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{title}</span>
            </nav>
            {eyebrow && <p className={`section-eyebrow ${styles.eyebrow}`}>{eyebrow}</p>}
            <h1 className={`section-heading ${styles.title}`}>{title}</h1>
            {description && <p className={styles.description}>{description}</p>}
          </div>
        </header>
        {children}
      </main>
      <Footer />
    </div>
  );
}
