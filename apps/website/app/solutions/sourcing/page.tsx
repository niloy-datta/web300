import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';

export const metadata = {
  title: 'Authentic Factory Sourcing | SHL International',
  description: 'Connecting multinational buyers with verified, authentic Chinese manufacturing plants. Rigorous supplier background audits and direct manufacturer price negotiations.',
};

export default function SolutionPage()
{
  return (
    <div style={{ background: '#060b16', minHeight: '100vh', color: '#ffffff' }}>
      <Header />
      <main style={{ maxWidth: '900px', margin: '0 auto', padding: '140px 20px 80px' }}>
        <Link href="/services" style={{ color: '#d4af37', textDecoration: 'none', marginBottom: '20px', display: 'inline-block' }}>
          ← Back to Solutions & Services
        </Link>
        <span style={{ display: 'block', color: '#d4af37', textTransform: 'uppercase', letterSpacing: '2px', fontWeight: 600, fontSize: '0.85rem' }}>
          SHL Value-Added Solutions
        </span>
        <h1 style={{ fontSize: 'clamp(2.2rem, 4vw, 3.2rem)', fontWeight: 800, margin: '8px 0 20px' }}>
          Authentic Factory Sourcing
        </h1>
        <p style={{ color: '#94a3b8', fontSize: '1.15rem', lineHeight: 1.7, marginBottom: '40px' }}>
          Connecting multinational buyers with verified, authentic Chinese manufacturing plants. Rigorous supplier background audits and direct manufacturer price negotiations.
        </p>

        <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(212, 175, 55, 0.2)', borderRadius: '14px', padding: '30px', marginBottom: '40px' }}>
          <h2 style={{ fontSize: '1.3rem', color: '#ffffff', margin: '0 0 15px' }}>Why Work With SHL in China?</h2>
          <ul style={{ color: '#cbd5e1', lineHeight: 1.8, paddingLeft: '20px', margin: 0 }}>
            <li>Native Chinese and multilingual operations teams based directly in Shanghai & Yiwu</li>
            <li>Zero hidden vendor margins with complete transparency</li>
            <li>On-site inspector visits with photo & video evidence before factory dispatch</li>
            <li>Direct coordination with shipping lines to ensure smooth export customs clearance</li>
          </ul>
        </div>

        <div style={{ background: 'linear-gradient(135deg, rgba(212, 175, 55, 0.1) 0%, rgba(10, 16, 29, 0.8) 100%)', border: '1px solid rgba(212, 175, 55, 0.3)', borderRadius: '14px', padding: '30px', textAlign: 'center' }}>
          <h3 style={{ fontSize: '1.3rem', color: '#ffffff', margin: '0 0 10px' }}>Need assistance with Authentic Factory Sourcing?</h3>
          <p style={{ color: '#94a3b8', margin: '0 0 20px' }}>Speak with our China SCM specialists today.</p>
          <Link href="/contact" style={{ background: 'linear-gradient(135deg, #d4af37 0%, #aa820a 100%)', color: '#0a101d', padding: '12px 28px', borderRadius: '8px', fontWeight: 700, textDecoration: 'none', display: 'inline-block' }}>
            Consult Our Specialists →
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
