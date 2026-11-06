import { notFound } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { majorTradeRoutes } from '@/config/routes';

export function generateStaticParams()
{
  return majorTradeRoutes.map((route) => ({
    slug: route.slug,
  }));
}

export default async function RouteDetailPage({
  params,
}:
{
  params: Promise<
  { slug: string }>;
})
{
  const { slug } = await params;
  const route = majorTradeRoutes.find((r) => r.slug === slug);

  if (!route)
  {
    notFound();
  }

  return (
    <div style={{ background: '#060b16', minHeight: '100vh', color: '#ffffff' }}>
      <Header />
      <main style={{ maxWidth: '900px', margin: '0 auto', padding: '140px 20px 80px' }}>
        <Link href="/routes" style={{ color: '#d4af37', textDecoration: 'none', marginBottom: '20px', display: 'inline-block' }}>
          ← Back to All Corridors
        </Link>
        <span style={{ display: 'block', color: '#d4af37', textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, fontSize: '0.85rem' }}>
          Dedicated Shipping Lane
        </span>
        <h1 style={{ fontSize: 'clamp(2.2rem, 4vw, 3.2rem)', fontWeight: 800, margin: '8px 0 20px' }}>
          {route.origin.split(' ')[0]} to {route.destination.split(' ')[0]} Freight Services
        </h1>
        <p style={{ color: '#94a3b8', fontSize: '1.1rem', lineHeight: 1.7, marginBottom: '40px' }}>
          {route.description}
        </p>

        {                      }
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '20px', marginBottom: '40px', background: 'rgba(255, 255, 255, 0.03)', padding: '24px', borderRadius: '12px', border: '1px solid rgba(212, 175, 55, 0.2)' }}>
          <div>
            <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Origin Loading Ports</span>
            <p style={{ margin: '6px 0 0', fontWeight: 700, color: '#ffffff' }}>{route.origin}</p>
          </div>
          <div>
            <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Destination Discharge Ports</span>
            <p style={{ margin: '6px 0 0', fontWeight: 700, color: '#ffffff' }}>{route.destination}</p>
          </div>
          <div>
            <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Average Transit Window</span>
            <p style={{ margin: '6px 0 0', fontWeight: 700, color: '#ffd700' }}>{route.transitDays}</p>
          </div>
        </div>

        {                     }
        <h2 style={{ fontSize: '1.4rem', color: '#ffffff', marginBottom: '15px' }}>Supported Freight Solutions</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '40px' }}>
          {route.modes.map((mode) => (
            <span key={mode} style={{ background: 'rgba(212, 175, 55, 0.1)', border: '1px solid #d4af37', color: '#ffffff', padding: '8px 16px', borderRadius: '6px', fontWeight: 600 }}>
              {mode}
            </span>
          ))}
        </div>

        {                   }
        <div style={{ background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.1) 0%, rgba(10, 16, 29, 0.8) 100%)', border: '1px solid rgba(212, 175, 55, 0.3)', borderRadius: '14px', padding: '30px', textAlign: 'center' }}>
          <h3 style={{ fontSize: '1.3rem', color: '#ffffff', margin: '0 0 10px' }}>Looking for rates on this corridor?</h3>
          <p style={{ color: '#94a3b8', margin: '0 0 20px' }}>Contact SHL to confirm routing, rates and space availability for your cargo.</p>
          <Link href="/#quote" style={{ background: 'linear-gradient(135deg, #d4af37 0%, #aa820a 100%)', color: '#0a101d', padding: '12px 28px', borderRadius: '8px', fontWeight: 700, textDecoration: 'none', display: 'inline-block' }}>
            Get Quote for {route.destination.split(' ')[0]} →
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
