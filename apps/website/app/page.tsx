import type { Metadata } from 'next';
import Header from '@/components/Header';
import Hero from '@/components/Hero';
import Brands from '@/components/Brands';
import Memberships from '@/components/Memberships';
import NexusControlTower from '@/components/NexusControlTower';
import About from '@/components/About';
import Services from '@/components/Services';
import ValueAddedServices from '@/components/ValueAddedServices';
import TradingProducts from '@/components/TradingProducts';
import Coverage from '@/components/Coverage';
import ShipmentJourney from '@/components/ShipmentJourney';
import Responsibility from '@/components/Responsibility';
import Testimonials from '@/components/Testimonials';
import Team from '@/components/Team';
import Careers from '@/components/Careers';
import QuoteCalculator from '@/components/QuoteCalculator';
import Contact from '@/components/Contact';
import Footer from '@/components/Footer';
import ScrollExperience from '@/components/ScrollExperience';
import { siteConfig } from '@/config/site';
import cms from '@/content/site-content.json';

export const metadata: Metadata = { alternates: { canonical: siteConfig.website } };

export default function Home()
{
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', name: siteConfig.legalName, url: siteConfig.website, email: siteConfig.email, telephone: siteConfig.phone, address: { '@type': 'PostalAddress', streetAddress: siteConfig.address } },
      { '@type': 'WebSite', name: siteConfig.companyName, url: siteConfig.website, description: siteConfig.description },
      { '@type': 'ItemList', name: 'Logistics services', itemListElement: cms.services.filter((item) => item.enabled).map((item, index) => ({ '@type': 'ListItem', position: index + 1, item: { '@type': 'Service', name: item.title, provider: { '@type': 'Organization', name: siteConfig.legalName } } })) },
    ],
  };

  return (
    <div className="main-wrapper">
      <a className="skipLink" href="#main-content">Skip to main content</a>
      <Header />
      <ScrollExperience />
      <main id="main-content">
        <Hero />
        {cms.sections.brands && <Brands />}
        {cms.sections.memberships && <Memberships />}
        {cms.sections.nexus && <NexusControlTower />}
        {cms.sections.about && <About />}
        {cms.sections.services && <Services />}
        {cms.sections.valueAdded && <ValueAddedServices />}
        {cms.sections.trading && <TradingProducts />}
        {cms.sections.coverage && <Coverage />}
        {cms.sections.journey && <ShipmentJourney />}
        {cms.sections.responsibility && <Responsibility />}
        {cms.sections.testimonials && <Testimonials />}
        {cms.sections.team && <Team />}
        {cms.sections.careers && <Careers />}
        {cms.sections.calculator && <QuoteCalculator />}
        {cms.sections.contact && <Contact />}
      </main>
      <Footer />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }} />
    </div>
  );
}
