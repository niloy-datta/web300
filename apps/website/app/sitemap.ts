import type { MetadataRoute } from 'next';
import { siteConfig } from '@/config/site';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap
{
  return ['', 'privacy/', 'terms/'].map((path) => ({ url: new URL(path, siteConfig.website).toString(), changeFrequency: path ? 'yearly' : 'monthly', priority: path ? 0.3 : 1 }));
}
