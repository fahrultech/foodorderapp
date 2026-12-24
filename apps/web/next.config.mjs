import createNextIntlPlugin from 'next-intl/plugin';
// Same single source app/robots.ts uses for its Disallow set (Phase 33 #1) —
// the advisory robots.txt and the enforced X-Robots-Tag stay structurally
// aligned; e2e/tests/seo.spec.ts pins both against the SERVED responses.
import { PRIVATE_ROUTE_PREFIXES } from './lib/private-routes.mjs';

const withNextIntl = createNextIntlPlugin();

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'images.unsplash.com' }],
  },
  // robots.txt is only a request; crawlers can ignore it. This header is the
  // server-enforced half of the crawl guard for every private route group:
  // even a crawler that never reads robots.txt (or a stray link into an
  // authenticated surface) gets noindex,nofollow on the actual response.
  // `:path*` matches the bare prefix AND every sub-path (/driver/<uuid>).
  async headers() {
    return PRIVATE_ROUTE_PREFIXES.map((prefix) => ({
      source: `${prefix}/:path*`,
      headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
    }));
  },
};

export default withNextIntl(nextConfig);
