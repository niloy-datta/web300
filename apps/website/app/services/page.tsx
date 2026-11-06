import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import Services from '@/components/Services';
import ValueAddedServices from '@/components/ValueAddedServices';
import cms from '@/content/site-content.json';

export const metadata: Metadata = {
  title: 'Logistics Services | Air, Ocean, Rail, Road & SCM',
  description: 'Multimodal freight forwarding and supply chain solutions tailored for international trade with China.',
};

export default function ServicesPage()
{
  if (cms.sections.services === false) notFound();
  return (
    <PageShell eyebrow="What we do" title="Our Services" description="Freight and supply-chain support built around the details of each shipment.">
      <Services />
      {cms.sections.valueAdded !== false && <ValueAddedServices />}
    </PageShell>
  );
}
