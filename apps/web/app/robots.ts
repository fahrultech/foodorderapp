import type { MetadataRoute } from 'next';
import { absoluteSiteUrl, siteUrl } from '@/lib/site';
// Single source with next.config.mjs's headers() rules (Phase 33 #1): the
// robots Disallow set and the served X-Robots-Tag route groups cannot drift.
import { PRIVATE_ROUTE_PREFIXES } from '@/lib/private-routes.mjs';

// Phase 34 #1 (session 234): request-time derivation, the sitemap.ts
// precedent. Without this the route is a STATIC metadata route (build
// output `○`): Host:/Sitemap: bake the BUILD-time NEXT_PUBLIC_SITE_URL
// while sitemap.xml and page canonical/og:url re-derive per request, so a
// runtime-only env override serves split-brained crawl surfaces (live-
// proven, session 233). force-dynamic unifies the derivation MOMENT.
export const dynamic = 'force-dynamic';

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