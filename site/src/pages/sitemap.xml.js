import { PAGES, BUILT } from '../data/pages.js';
import { SITE_URL } from '../lib/links.js';
// Only finished pages go in the XML sitemap; planned pages stay out (they're noindex).
export function GET() {
  const base = SITE_URL || 'https://yewkeep.com';
  const urls = PAGES.map((p) => p[1]).filter((u) => BUILT.has(u) && !u.endsWith('.txt'));
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Set(['/', ...urls])].map((u) => `  <url><loc>${base}${u === '/' ? '/' : u.replace(/\/$/, '')}</loc><lastmod>2026-12-07</lastmod></url>`).join('\n')}\n</urlset>\n`;
  return new Response(body, { headers: { 'content-type': 'application/xml' } });
}
