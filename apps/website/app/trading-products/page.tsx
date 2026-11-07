import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PageShell from '@/components/PageShell';
import TradingProducts from '@/components/TradingProducts';
import cms from '@/content/site-content.json';

export const metadata: Metadata = {
  title: 'Trading Products | Steel, Chemicals & Specialty Trucks',
  description: 'Steel products, industrial chemicals and commercial vehicles sourced and delivered internationally by SHL International.',
};

export default function TradingProductsPage()
{
  if (cms.sections.trading === false) notFound();
  return (
    <PageShell eyebrow="Core trading" title="Trading Products" description="Steel, chemicals and specialty vehicles, with sourcing, inspection and international delivery handled by one team.">
      <TradingProducts />
    </PageShell>
  );
}
