import Header from '@/components/Header';
import Team from '@/components/Team';
import Footer from '@/components/Footer';

export const metadata = {
  title: 'Meet Our Experts | SHL International Leadership & Operations',
  description: 'Our multinational team across Shanghai, Hong Kong, and regional ports orchestrating end-to-end supply chain execution.',
};

export default function TeamPage()
{
  return (
    <div style={{ background: '#060b16', minHeight: '100vh' }}>
      <Header />
      <div style={{ paddingTop: '80px' }}>
        <Team />
      </div>
      <Footer />
    </div>
  );
}
