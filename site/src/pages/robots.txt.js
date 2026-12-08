import { SITE_URL } from '../lib/links.js';
export function GET() {
  const base = SITE_URL || 'https://yewkeep.com';
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\nSitemap: ${base}/graves/sitemap.xml\nSitemap: ${base}/cemeteries/sitemap.xml\n`, { headers: { 'content-type': 'text/plain' } });
}
