import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import ShipmentJourney from '@/components/ShipmentJourney';
import cms from '@/content/site-content.json';

export const metadata: Metadata = {
  title: 'How It Works | Shipment Coordination Process',
  description: 'The step-by-step process SHL International follows from the first enquiry to delivery documentation.',
};

export default function HowItWorksPage()
{
  if (cms.sections.journey === false) notFound();
  return (
    <PageShell eyebrow="Our process" title="How It Works" description="A clear path from your first enquiry to delivery documentation.">
      <ShipmentJourney />
    </PageShell>
  );
}
