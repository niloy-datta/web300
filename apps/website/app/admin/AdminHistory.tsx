'use client';

import { useEffect, useState } from 'react';
import type { CMSFull } from './page';
import { isCurrentFormat } from './changes';
import { Panel } from './AdminContent';
import { request } from './AdminContent';
import styles from './admin.module.css';

type Commit =
{ id: number; revision: string; createdAt: string };
type Props =
{
  onRestore: (content: CMSFull, label: string) => void;
  setError: (message: string) => void;
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminHistory({ onRestore, setError }: Props)
{
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [loadingSha, setLoadingSha] = useState('');

  useEffect(() =>
  {
    let cancelled = false;
    (async () =>
    {
      try
      {
        const list = await request('history') as Commit[];
        if (!cancelled) setCommits(list);
      } catch (cause)
      {
        if (!cancelled)
        { setCommits([]); setError(cause instanceof Error ? cause.message : 'Could not load version history.'); }
      }
    })();
    return () =>
    { cancelled = true; };
  }, [setError]);

  async function load(commit: Commit)
  {
    setLoadingSha(commit.revision); setError('');
    try
    {
      const file = await request('history/'+commit.id) as
      {content:Partial<CMSFull>};
      const content = file.content;
      if (!isCurrentFormat(content)) throw new Error('That version was saved in an older format and cannot be loaded safely.');
      onRestore(content, when(commit.createdAt));
    } catch (cause)
    { setError(cause instanceof Error ? cause.message : 'Could not load that version.'); }
    finally
    { setLoadingSha(''); }
  }

  return <div className={styles.content}>
    <Panel title="Version history" description="Every publish is saved automatically. Load an earlier version into the editor, review it, then publish to make it live. Nothing changes on the website until you publish.">
      {commits === null ? <p>Loading versions…</p> : commits.length === 0 ? <p>No earlier versions found.</p> : (
        <div className={styles.editorList}>{commits.map((commit, index) => <article key={commit.revision} className={styles.itemEditor}>
          <div className={styles.itemNumber}>{index === 0 ? '●' : index + 1}</div>
          <div className={styles.itemBody}>
            <strong>Published from Website Manager</strong>
            <p className={styles.small}>{when(commit.createdAt)}{index === 0 ? ' · current version' : ''}</p>
            <div className={styles.inlineActions}>
              {index > 0 && <button type="button" disabled={!!loadingSha} onClick={() => void load(commit)}>{loadingSha === commit.revision ? 'Loading…' : 'Load this version'}</button>}
            </div>
          </div>
        </article>)}</div>
      )}
    </Panel>
  </div>;
}
