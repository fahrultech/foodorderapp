import type { MetadataRoute } from 'next';
import { absoluteSiteUrl, siteUrl } from '@/lib/site';
// Single source with next.config.mjs's headers() rules (Phase 33 #1): the
// robots Disallow set and the served X-Robots-Tag route groups cannot drift.
import { PRIVATE_ROUTE_PREFIXES } from '@/lib/private-routes.mjs';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [...PRIVATE_ROUTE_PREFIXES],
    },
    sitemap: absoluteSiteUrl('/sitemap.xml'),
    host: siteUrl(),
  };
}