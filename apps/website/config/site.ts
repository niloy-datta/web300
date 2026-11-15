import cms from '@/content/site-content.json';


const useEmailApp = process.env.NEXT_PUBLIC_LEAD_DELIVERY === 'mailto';

export const siteConfig = {
  companyName: 'SHL International',
  logo: '/shl-logo.png',
  legalName: 'SHL International Co. Limited',
  tagline: cms.settings.tagline,
  description: cms.settings.metaDescription,
  address: cms.settings.contactAddress,
  phone: cms.settings.contactPhone,
  phoneHref: 'tel:' + cms.settings.contactPhone.replace(/[^+\d]/g, ''),
  email: cms.settings.contactEmail,

  whatsapp: cms.settings.whatsapp,
  businessHours: cms.settings.officeHours,
  timezone: cms.settings.timezone,
  website: process.env.NEXT_PUBLIC_SITE_URL ?? 'https://niloy-datta.github.io/shl-global/',
  mapLocation: {
    title: 'East China Normal University Science Park Building No.1',
    address: 'Building E1, 938 Jinshajiang Road, Putuo District, Shanghai, China',
    lat: 31.232463,
    lng: 121.395352,
  },
  social: {
    facebook: cms.settings.facebook,
    linkedin: cms.settings.linkedin,
    instagram: cms.settings.instagram,
  },

  // Only a plain link is rendered: no workspace API or credential is reachable from the public site.
  staffPortalUrl: process.env.NEXT_PUBLIC_STAFF_PORTAL_URL ?? 'https://ops.shlshl.com/login',
  forms: {
    contactEndpoint: useEmailApp ? '' : process.env.NEXT_PUBLIC_CONTACT_FORM_ENDPOINT || process.env.NEXT_PUBLIC_LEAD_API || '',
    quoteEndpoint: useEmailApp ? '' : process.env.NEXT_PUBLIC_QUOTE_FORM_ENDPOINT || process.env.NEXT_PUBLIC_LEAD_API || '',
  },
} as const;


export const subsidiaries = [
  {
    name: 'SHL INTERNATIONAL CO., LIMITED',
    location: 'Shanghai (Headquarters)',
    role: 'Global Supply Chain Management, Procurement & Headquarters',
  },
  {
    name: 'SHL LOGISTICS CO., LTD',
    location: 'China & Global Ports',
    role: 'International Freight Forwarding, Multimodal Transport & Warehousing',
  },
  {
    name: 'NINGBO TOP STYLE SUPPLY CHAIN MANAGEMENT CO., LTD',
    location: 'Ningbo Port, China',
    role: 'Ocean Freight Consolidation, SCM Operations & Port Logistics',
  },
  {
    name: 'HONG KONG SHL LIMITED',
    location: 'Hong Kong SAR',
    role: 'International Trading, Finance & Cross-Border Logistics Hub',
  },
] as const;

export const careerBenefits = [
  {
    icon: '🌍',
    title: 'Global Trade Exposure',
    description:
      'Work alongside international partners across China, Hong Kong, Southeast Asia, Middle East, and Europe in cross-border supply chains.',
  },
  {
    icon: '📈',
    title: 'Merit-Driven Growth',
    description:
      'Fast-track promotion paths, leadership development, professional certification support, and clear performance reward structures.',
  },
  {
    icon: '💎',
    title: 'Competitive Compensation',
    description:
      'Market-leading salary packages, annual performance bonuses, project incentives, and comprehensive health & wellness benefits.',
  },
  {
    icon: '🤝',
    title: 'Inclusive & Dynamic Culture',
    description:
      'Multicultural teamwork built on transparency, integrity, respect, and mutual empowerment across all regional offices.',
  },
] as const;
