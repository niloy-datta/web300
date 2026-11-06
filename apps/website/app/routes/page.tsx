import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { majorTradeRoutes } from '@/config/routes';

export const metadata = {
  title: 'Global Shipping Corridors & Trade Lanes | SHL International',
  description: 'International freight options and route-specific logistics support for businesses worldwide.',
};

export default function RoutesIndexPage()
{
  return (
    <div style={{ background: '#060b16', minHeight: '100vh', color: '#ffffff' }}>
      <Header />
      <main style={{ maxWidth: '1100px', margin: '0 auto', padding: '140px 20px 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: '50px' }}>
          <p style={{ color: '#d4af37', textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, fontSize: '0.9rem' }}>
            International Trade Lanes
          </p>
          <h1 style={{ fontSize: 'clamp(2rem, 3.5vw, 3rem)', fontWeight: 800, marginTop: '8px' }}>
            Global Shipping Corridors
          </h1>
          <p style={{ color: '#94a3b8', maxWidth: '650px', margin: '10px auto 0' }}>
            Discover example trade lanes. Routing, transit windows, carrier space and service availability must be confirmed for each shipment.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px' }}>
          {majorTradeRoutes.map((route) => (
            <Link
              key={route.slug}
              href={`/routes/${route.slug}`}
              style={{
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(212, 175, 55, 0.2)',
                borderRadius: '14px',
                padding: '24px',
                textDecoration: 'none',
                display: 'block',
                transition: 'all 0.3s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ color: '#ffd700', fontSize: '0.85rem', fontWeight: 600 }}>⏱️ {route.transitDays}</span>
                <span style={{ color: '#d4af37', fontSize: '1rem' }}>→</span>
              </div>
              <h2 style={{ fontSize: '1.25rem', color: '#ffffff', margin: '0 0 10px', fontWeight: 700 }}>
                {route.origin.split(' ')[0]} to {route.destination.split(' ')[0]}
              </h2>
              <p style={{ color: '#94a3b8', fontSize: '0.9rem', lineHeight: 1.5, margin: '0 0 16px' }}>
                {route.description}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {route.modes.map((m) => (
                  <span key={m} style={{ background: 'rgba(255, 255, 255, 0.06)', color: '#cbd5e1', fontSize: '0.75rem', padding: '4px 8px', borderRadius: '4px' }}>
                    {m}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
