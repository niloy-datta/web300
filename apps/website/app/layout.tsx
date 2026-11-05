import type { Metadata } from 'next';
import { Inter, Poppins } from 'next/font/google';
import { siteConfig } from '@/config/site';
import { ThemeProvider } from '@/contexts/ThemeContext';
import WhatsAppButton from '@/components/WhatsAppButton';
import AnalyticsTracker from '@/components/AnalyticsTracker';
import ScrollReveal from '@/components/ScrollReveal';
import './globals.css';


const poppins = Poppins({ variable: '--font-poppins', subsets: ['latin'], weight: ['400', '500', '600', '700', '800', '900'], display: 'swap' });
const inter = Inter({ variable: '--font-inter', subsets: ['latin'], display: 'swap', preload: false });
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const ogImage = new URL('og-image.jpg', siteConfig.website).toString();

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.website),
  title: { default: 'SHL International | Global Supply Chain & Logistics', template: '%s | SHL International' },
  description: siteConfig.description,
  keywords: ['international freight forwarding', 'global logistics', 'ocean freight', 'air freight', 'supply chain management', 'customs brokerage', 'SHL International'],
  openGraph: { type: 'website', url: siteConfig.website, siteName: siteConfig.companyName, title: 'SHL International | Global Supply Chain & Logistics', description: siteConfig.description, images: [{ url: ogImage, width: 1200, height: 630, alt: 'SHL International global supply chain solutions' }] },
  twitter: { card: 'summary_large_image', title: 'SHL International | Global Supply Chain & Logistics', description: siteConfig.description, images: [ogImage] },
  icons: { icon: `${basePath}/favicon.ico`, apple: `${basePath}/apple-touch-icon.png` },
};

export default function RootLayout({ children }: Readonly<
{ children: React.ReactNode }>)
{
  return <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: "document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark';" }} /></head><body className={`${poppins.variable} ${inter.variable}`}><ThemeProvider>{children}<WhatsAppButton /><AnalyticsTracker /><ScrollReveal /></ThemeProvider></body></html>;
}
