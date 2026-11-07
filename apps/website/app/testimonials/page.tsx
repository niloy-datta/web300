import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import Testimonials from '@/components/Testimonials';
import cms from '@/content/site-content.json';

export const metadata: Metadata = {
  title: 'Client Testimonials | What Customers Say',
  description: 'Feedback from businesses that ship and source with SHL International.',
};

export default function TestimonialsPage()
{
  if (cms.sections.testimonials === false) notFound();
  return (
    <PageShell eyebrow="Client stories" title="Testimonials" description="Feedback from the businesses we work with.">
      <Testimonials />
    </PageShell>
  );
}
