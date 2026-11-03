import Header from '@/components/Header';
import Contact from '@/components/Contact';
import Footer from '@/components/Footer';

export const metadata = {
  title: 'Contact SHL International | Headquarters & Global Desks',
  description: 'Reach our Shanghai headquarters, regional desks, and dedicated logistics coordinators for 24/7 shipment advisory.',
};

export default function ContactPage()
{
  return (
    <div style={{ background: '#060b16', minHeight: '100vh' }}>
      <Header />
      <div style={{ paddingTop: '80px' }}>
        <Contact />
      </div>
      <Footer />
    </div>
  );
}
