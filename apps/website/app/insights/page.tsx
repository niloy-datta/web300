import type { Metadata } from 'next';
import Link from 'next/link';
import cms from '@/content/site-content.json';
import { siteConfig } from '@/config/site';
import styles from './insights.module.css';

type Post=
{id:string;slug:string;title:string;excerpt:string;body:string;cover:string;published:boolean;date:string};
const basePath=process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const posts=(cms.articles as Post[]).filter((post)=>post.published&&post.title.trim()&&post.body.trim()).sort((a,b)=>b.date.localeCompare(a.date));
export const metadata:Metadata={
  title:'Insights & Updates',
  description:'Updates and practical insights from SHL International about worldwide freight, international trade and supply chain logistics.',
  alternates:{canonical:new URL('insights/',siteConfig.website).toString()}
};

export default function InsightsPage()
{
  return <main className={styles.page}>
    <nav className={styles.top}><Link href="/">← Back to SHL International</Link><span>SHL / GLOBAL INSIGHTS</span></nav>
    <header className={styles.hero}><span className={styles.overline}>WORLDWIDE LOGISTICS / EXPERT PERSPECTIVES</span><h1>Global trade.<br/><em>Fresh perspectives.</em></h1>
    <p>Company updates, practical freight knowledge and ideas for stronger international supply chains.</p></header>
    <div className={styles.content}>
      <div className={styles.bar}><strong>Latest articles</strong><span>{posts.length} published</span></div>
      {posts.length===0?<div className={styles.empty}><h2>Insights are on the way.</h2><p>New articles will appear here when approved and published by SHL.</p><Link href="/">Explore our services →</Link></div>:
      <div className={styles.grid}>{posts.map((post)=><article key={post.id} className={styles.article}>
        {post.cover&&(/^https:\/\//.test(post.cover)||post.cover.startsWith('/'))&&<div className={styles.cover} role="img" aria-label={post.title} style={{backgroundImage:`url("${post.cover.startsWith('/')?basePath+post.cover:post.cover}")`}}/>}
        <div className={styles.articleBody}><h2>{post.title}</h2><p>{post.excerpt}</p>
          <details className={styles.details}><summary>Read full article <span aria-hidden="true">↗</span></summary>
            <div className={styles.fullText}>{post.body.split(/\n\s*\n/g).filter(Boolean).map((paragraph,index)=><p key={index}>{paragraph}</p>)}</div>
          </details>
        </div>
      </article>)}</div>}
    </div><footer className={styles.footer}><Link href="/">SHL International</Link><span>Worldwide logistics & supply chain solutions</span></footer>
  </main>;
}
