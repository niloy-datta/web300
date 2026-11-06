import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';

export const metadata = {
  title: 'Air Freight & Express Cargo | SHL International',
  description: 'Time-critical air freight charters, scheduled airline consolidations, and priority customs clearance out of Shanghai Pudong (PVG), Guangzhou (CAN), and Hong Kong (HKG).',
};

export default function ServicePage()
{
  return (
    <div style={{ background: '#060b16', minHeight: '100vh', color: '#ffffff' }}>
      <Header />
      <main style={{ maxWidth: '900px', margin: '0 auto', padding: '140px 20px 80px' }}>
        <Link href="/services" style={{ color: '#d4af37', textDecoration: 'none', marginBottom: '20px', display: 'inline-block' }}>
          ← Back to All Services
        </Link>
        <span style={{ display: 'block', color: '#d4af37', textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, fontSize: '0.85rem' }}>
          SHL Core Logistics Division
        </span>
        <h1 style={{ fontSize: 'clamp(2.2rem, 4vw, 3.2rem)', fontWeight: 800, margin: '8px 0 20px' }}>
          Air Freight & Express Cargo
        </h1>
        <p style={{ color: '#94a3b8', fontSize: '1.15rem', lineHeight: 1.7, marginBottom: '40px' }}>
          Time-critical air freight charters, scheduled airline consolidations, and priority customs clearance out of Shanghai Pudong (PVG), Guangzhou (CAN), and Hong Kong (HKG).
        </p>

        <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(212, 175, 55, 0.2)', borderRadius: '14px', padding: '30px', marginBottom: '40px' }}>
          <h2 style={{ fontSize: '1.3rem', color: '#ffffff', margin: '0 0 15px' }}>Key Operational Capabilities</h2>
          <ul style={{ color: '#cbd5e1', lineHeight: 1.8, paddingLeft: '20px', margin: 0 }}>
            <li>Direct coordination with Chinese port authorities and carrier alliances</li>
            <li>Real-time telemetry and milestone alerts via SHL Live Tracking</li>
            <li>Professional cargo survey, pre-shipment inspections (PSI), and photos</li>
            <li>Cargo transit insurance coverage with Lloyd&apos;&apos;s and PICC underwriters</li>
          </ul>
        </div>

        <div style={{ background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.1) 0%, rgba(10, 16, 29, 0.8) 100%)', border: '1px solid rgba(212, 175, 55, 0.3)', borderRadius: '14px', padding: '30px', textAlign: 'center' }}>
          <h3 style={{ fontSize: '1.3rem', color: '#ffffff', margin: '0 0 10px' }}>Book Air Freight & Express Cargo with SHL</h3>
          <p style={{ color: '#94a3b8', margin: '0 0 20px' }}>Get transparent rates with no hidden fees and dedicated trade coordination.</p>
          <Link href="/#quote" style={{ background: 'linear-gradient(135deg, #d4af37 0%, #aa820a 100%)', color: '#0a101d', padding: '12px 28px', borderRadius: '8px', fontWeight: 700, textDecoration: 'none', display: 'inline-block' }}>
            Request Quotation →
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
