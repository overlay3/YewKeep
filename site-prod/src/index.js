// yewkeep.com: serves the static site, and the public grave search pages (/graves) rendered by the app worker
// and wrapped in the site's own layout.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let shellCache = null, shellAt = 0;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // The planned /search page is the grave search; send old and guessed links there.
    if (/^\/search\/?$/.test(url.pathname)) return Response.redirect(new URL('/graves' + url.search, url), 301);
    if (url.pathname.startsWith('/graves-shell')) return env.ASSETS.fetch(new Request(new URL('/404', url), req));
    if (/^\/(graves|cemeteries)(\/|$)/.test(url.pathname)) {
      const inner = new URL(url.pathname + url.search, 'https://public.internal');
      const r = await env.APP.fetch(new Request(inner, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body, redirect: 'manual' }));
      if (r.headers.get('x-yk-page') !== '1') return r;
      const p = await r.json();
      if (!shellCache || Date.now() - shellAt > 300000) { shellCache = await (await env.ASSETS.fetch(new Request(new URL('/graves-shell', url)))).text(); shellAt = Date.now(); }
      const html = shellCache
        .replaceAll('YKTITLE', esc(p.title)).replaceAll('YKDESC', esc(p.description))
        .replace(/<link rel="canonical" href="[^"]*">/, p.canonical ? `<link rel="canonical" href="${esc(p.canonical)}">` : '')
        .replace(/<meta name="robots"[^>]*>/, '')
        .replace('</head>', `<meta name="robots" content="${esc(p.robots || 'index,follow')}">${p.head || ''}</head>`)
        .replace('<div id="yk-body"></div>', p.body || '');
      return new Response(html, { status: p.status || 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=120' } });
    }
    return env.ASSETS.fetch(req);
  },
};
