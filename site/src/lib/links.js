// Turns a site path like "/pricing/" into the right href for this build.
// prod: clean absolute URLs for Cloudflare Pages. artifact: relative .html links.
export const MODE = process.env.SITE_MODE || 'artifact';
export const SITE_URL = process.env.SITE_URL || '';
export const GA_ID = process.env.GA_ID || 'G-CG4ZRH3JV0';
// Google Ads tag and the conversion that counts a lead (sign-up or contact form).
export const ADS_ID = process.env.ADS_ID || 'AW-18603097007';
export const ADS_LEAD = process.env.ADS_LEAD || 'AW-18603097007/NU74CJSupMgdEK_30qZF';
export const APP_URL = process.env.APP_URL || 'https://yewkeep-app.cool-morning-7213.workers.dev';
export function linker(pathname = '/') {
  const segs = pathname.replace(/\.html$/, '').split('/').filter(Boolean);
  const prefix = '../'.repeat(Math.max(0, segs.length - 1));
  return (u) => {
    if (!u || u.startsWith('#') || /^(https?:|mailto:|tel:)/.test(u)) return u;
    const [p, hash] = u.split('#');
    const [path, query] = p.split('?');
    const tail = (query ? '?' + query : '') + (hash ? '#' + hash : '');
    if (path === '/login/') return APP_URL + '/#login';
    if (path === '/signup/' && MODE === 'prod') return APP_URL + '/#signup' + (query ? '?' + query : '');
    if (MODE === 'prod') return (path === '/' ? '/' : path.replace(/\/$/, '')) + tail;
    if (/\.[a-z0-9]+$/i.test(path)) return prefix + path.replace(/^\//, '') + tail;
    return prefix + (path === '/' ? 'index.html' : path.replace(/^\//, '').replace(/\/$/, '') + '.html') + tail;
  };
}
