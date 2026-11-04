import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import Coverage from '@/components/Coverage';
import cms from '@/content/site-content.json';

export const metadata: Metadata = {
  title: 'Global Coverage | International Freight Network',
  description: 'How SHL International supports international shipments across air, ocean, road and rail corridors.',
};

export default function CoveragePage()
{
  if (cms.sections.coverage === false) notFound();
  return (
    <PageShell eyebrow="International coverage" title="Global Coverage" description="Where we ship, and how we support each international movement.">
      <Coverage />
    </PageShell>
  );
}
