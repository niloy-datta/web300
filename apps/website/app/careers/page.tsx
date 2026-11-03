import Header from '@/components/Header';
import Careers from '@/components/Careers';
import Footer from '@/components/Footer';

export const metadata = {
  title: 'Careers & Talent Network | SHL International',
  description:
    'Explore global career opportunities in supply chain management, international freight forwarding, and trade operations at SHL International.',
};

export default function CareersPage()
{
  return (
    <div style={{ background: '#0a0f1c', minHeight: '100vh' }}>
      <Header />
      <div style={{ paddingTop: '80px' }}>
        <Careers />
      </div>
      <Footer />
    </div>
  );
}
