'use client';

import type { CMSFull, TeamMember, Testimonial } from './page';
import { Field, Panel, preview, uploadMedia, uid } from './AdminContent';
import styles from './admin.module.css';

type Props =
{
  tab: 'team' | 'testimonials';
  draft: CMSFull;
  updateDraft: (change: (data: CMSFull) => void) => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
  setError: (message: string) => void;
  setNotice: (message: string) => void;
};

const newMember = (): TeamMember => ({ id: 'member-' + uid(), name: 'NEW MEMBER', role: 'Role', email: '', whatsapp: '', image: '', linkedin: '', facebook: '', isExecutive: false, visible: false });
const newTestimonial = (): Testimonial => ({ id: 'story-' + uid(), client: '', role: '', project: '', image: '', quote: '', visible: false });

function move<T>(list: T[], index: number, direction: number)
{
  const to = index + direction;
  if (to < 0 || to >= list.length) return;
  [list[index], list[to]] = [list[to], list[index]];
}

export default function AdminPeople({ tab, draft, updateDraft, busy, setBusy, setError, setNotice }: Props)
{
  async function uploadImage(file: File | undefined, apply: (path: string) => void)
  {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024)
    { setError('Use a JPEG, PNG or WebP photo under 3 MB.'); return; }
    setBusy(true); setError('');
    try
    {
      const path = await uploadMedia(file);
      apply(path);
      setNotice('Photo uploaded. Click Publish changes to show it on the website.');
    } catch (cause)
    { setError(cause instanceof Error ? cause.message : 'Photo upload failed.'); }
    finally
    { setBusy(false); }
  }

  if (tab === 'team')
  {
    const members = draft.team;
    const visibleCount = members.filter((member) => member.visible).length;
    return <div className={styles.content}>
      <Panel
        title="Leadership & team"
        description={`${members.length} profiles · ${visibleCount} visible on the website. Mark up to two people as Executive; they appear in the large leadership cards.`}
        action={<button type="button" className={styles.outline} onClick={() => updateDraft((d) =>
        { d.team.push(newMember()); })}>+ Add team member</button>}
      >
        <div className={styles.editorList}>{members.map((member, index) => <article className={styles.itemEditor} key={member.id}>
          <div className={styles.thumbnail} style={{ flexBasis: 120, minHeight: 120, backgroundImage: member.image ? `url("${preview(member.image)}")` : undefined }}><span>{String(index + 1).padStart(2, '0')}</span></div>
          <div className={styles.itemBody}>
            <div className={styles.fieldGrid}>
              <Field label="Name" value={member.name} onChange={(v) => updateDraft((d) =>
              { d.team[index].name = v; })} />
              <Field label="Role" value={member.role} onChange={(v) => updateDraft((d) =>
              { d.team[index].role = v; })} />
              <Field label="Email" value={member.email} onChange={(v) => updateDraft((d) =>
              { d.team[index].email = v; })} />
              <Field label="WhatsApp (optional)" value={member.whatsapp} onChange={(v) => updateDraft((d) =>
              { d.team[index].whatsapp = v; })} />
              <Field label="LinkedIn URL (optional)" value={member.linkedin} onChange={(v) => updateDraft((d) =>
              { d.team[index].linkedin = v; })} />
              <Field label="Facebook URL (optional)" value={member.facebook} onChange={(v) => updateDraft((d) =>
              { d.team[index].facebook = v; })} />
            </div>
            <Field label="Photo path or HTTPS URL" value={member.image} onChange={(v) => updateDraft((d) =>
            { d.team[index].image = v; })} />
            <div className={styles.inlineActions}>
              <label className={styles.upload}>Upload photo<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) =>
              { void uploadImage(e.target.files?.[0], (path) => updateDraft((d) =>
              { d.team[index].image = path; })); e.target.value = ''; }} /></label>
              <label className={styles.checkline}><input type="checkbox" checked={member.visible} onChange={(e) => updateDraft((d) =>
              { d.team[index].visible = e.target.checked; })} /> Visible</label>
              <label className={styles.checkline}><input type="checkbox" checked={member.isExecutive} onChange={(e) => updateDraft((d) =>
              { d.team[index].isExecutive = e.target.checked; })} /> Executive</label>
              <button type="button" onClick={() => updateDraft((d) =>
              { move(d.team, index, -1); })} disabled={index === 0} aria-label="Move up">↑</button>
              <button type="button" onClick={() => updateDraft((d) =>
              { move(d.team, index, 1); })} disabled={index === members.length - 1} aria-label="Move down">↓</button>
              <button type="button" className={styles.delete} onClick={() =>
              { if (window.confirm(`Remove ${member.name || 'this member'} from the team list?`)) updateDraft((d) =>
              { d.team.splice(index, 1); }); }}>Remove</button>
            </div>
          </div>
        </article>)}</div>
        <p className={styles.small}>New members start hidden. Add a photo and email, then tick Visible. Removing a profile only takes effect after you publish.</p>
      </Panel>
    </div>;
  }

  const stories = draft.testimonials;
  return <div className={styles.content}>
    <Panel
      title="Customer testimonials"
      description="Publish only quotations the client has approved. Never invent a testimonial."
      action={<button type="button" className={styles.outline} onClick={() => updateDraft((d) =>
      { d.testimonials.push(newTestimonial()); })}>+ Add testimonial</button>}
    >
      <div className={styles.editorList}>{stories.map((story, index) => <article className={styles.itemEditor} key={story.id}>
        <div className={styles.thumbnail} style={{ flexBasis: 120, minHeight: 120, backgroundImage: story.image ? `url("${preview(story.image)}")` : undefined }}><span>{String(index + 1).padStart(2, '0')}</span></div>
        <div className={styles.itemBody}>
          <div className={styles.fieldGrid}>
            <Field label="Client name" value={story.client} onChange={(v) => updateDraft((d) =>
            { d.testimonials[index].client = v; })} />
            <Field label="Client role" value={story.role} onChange={(v) => updateDraft((d) =>
            { d.testimonials[index].role = v; })} />
          </div>
          <Field label="Project or shipment" value={story.project} onChange={(v) => updateDraft((d) =>
          { d.testimonials[index].project = v; })} />
          <Field label="Quotation" value={story.quote} multiline onChange={(v) => updateDraft((d) =>
          { d.testimonials[index].quote = v; })} />
          <Field label="Photo path or HTTPS URL" value={story.image} onChange={(v) => updateDraft((d) =>
          { d.testimonials[index].image = v; })} />
          <div className={styles.inlineActions}>
            <label className={styles.upload}>Upload photo<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) =>
            { void uploadImage(e.target.files?.[0], (path) => updateDraft((d) =>
            { d.testimonials[index].image = path; })); e.target.value = ''; }} /></label>
            <label className={styles.checkline}><input type="checkbox" checked={story.visible} onChange={(e) => updateDraft((d) =>
            { d.testimonials[index].visible = e.target.checked; })} /> Visible</label>
            <button type="button" onClick={() => updateDraft((d) =>
            { move(d.testimonials, index, -1); })} disabled={index === 0} aria-label="Move up">↑</button>
            <button type="button" onClick={() => updateDraft((d) =>
            { move(d.testimonials, index, 1); })} disabled={index === stories.length - 1} aria-label="Move down">↓</button>
            <button type="button" className={styles.delete} onClick={() =>
            { if (window.confirm(`Remove the testimonial from ${story.client || 'this client'}?`)) updateDraft((d) =>
            { d.testimonials.splice(index, 1); }); }}>Remove</button>
          </div>
        </div>
      </article>)}</div>
      <p className={styles.small}>New testimonials start hidden. A story appears only when it is Visible and has a quotation.</p>
    </Panel>
  </div>;
}
