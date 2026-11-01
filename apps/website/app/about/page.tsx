import Header from '@/components/Header';
import About from '@/components/About';
import Responsibility from '@/components/Responsibility';
import Brands from '@/components/Brands';
import Footer from '@/components/Footer';

export const metadata = {
  title: 'About SHL International | Corporate Profile & Network',
  description: 'SHL International operates comprehensive supply chain management and multi-modal logistics connecting China to global trade corridors.',
};

export default function AboutPage()
{
  return (
    <div style={{ background: '#060b16', minHeight: '100vh' }}>
      <Header />
      <div style={{ paddingTop: '80px' }}>
        <About />
        <Responsibility />
        <Brands />
      </div>
      <Footer />
    </div>
  );
}
