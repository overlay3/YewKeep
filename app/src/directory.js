// Cemetery directory: a page for every cemetery in Michigan, built from public data (USGS GNIS names and
// coordinates, Census township and city boundaries). Each page helps a family find the cemetery and its records,
// and turns "I can't find this grave" into a request we can take to the cemetery office.
import { page, crumbs, crumbLd, ld, esc, ipKey, limited } from './public.js';
import { notify } from './chat.js';

const SITE = 'https://yewkeep.com';
const STATE_SLUG = { michigan: { code: 'MI', name: 'Michigan' } };
const mi = (a, b, c, d) => { const p = Math.PI / 180, x = (d - b) * p * Math.cos(((a + c) / 2) * p), y = (c - a) * p; return Math.hypot(x, y) * 3958.8; };
const dist = (m) => (m < 0.1 ? 'right here' : m < 10 ? `${m.toFixed(1)} miles` : `${Math.round(m)} miles`);
const nearText = (d) => (d.near ? (d.near_mi === 0 ? `in ${d.near}` : `about ${dist(d.near_mi)} from ${d.near}`) : '');
const url = (d) => `/cemeteries/michigan/${d.county_slug}/${d.slug}`;
const countyUrl = (slug) => `/cemeteries/michigan/${slug}`;
const office = (t) => (!t ? 'the cemetery office' : /^City of /.test(t) ? `the ${t.replace('City of ', '')} city clerk` : /^Village of /.test(t) ? `the ${t.replace('Village of ', '')} village office` : `the ${t} clerk`);
const searchBox = (q = '') => `<form class="gv-search" action="/cemeteries/search" method="get" role="search"><label class="gv-sr" for="cq">Cemetery, town or township</label><input id="cq" name="q" value="${esc(q)}" placeholder="Cemetery name, town or township" minlength="2" maxlength="80" required autocomplete="off"><button class="btn pri" type="submit">Find</button></form>`;
const cta = `<aside class="gv-forcem"><div><b>Run a cemetery in Michigan?</b><p>Put your burial records online free, so families can find a grave without calling the office.</p></div><a class="btn line" href="/features/public-grave-search">Publish your records</a></aside>`;
const card = (d, extra = '') => `<li><a href="${url(d)}"><b>${esc(d.name)}</b><span>${esc([d.township, extra].filter(Boolean).join(' · '))}</span></a></li>`;

async function online(db, ids) {
  if (!ids.length) return new Map();
  const rows = (await db.prepare(`SELECT gnis_id, slug, name FROM cemeteries WHERE public = 1 AND demo = 0 AND gnis_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  return new Map(rows.map((r) => [r.gnis_id, r]));
}

async function hub(db) {
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM directory WHERE state = 'MI'").first()).n;
  const body = `<section class="ph gv-hero"><div class="wrap"><h1 class="serif">Cemetery directory</h1><p class="sub">Find any cemetery: where it is, who to ask about burial records, and whether its records are online.</p>${searchBox()}</div></section>
  <section class="band gv-band"><div class="wrap"><h2 class="serif">States</h2><ul class="gv-cems"><li><a href="/cemeteries/michigan"><b>Michigan</b><span>${n.toLocaleString('en-US')} cemeteries in 83 counties</span></a></li></ul><p class="gv-hint">More states are on the way.</p>${cta}</div></section>`;
  return page({ title: 'Cemetery Directory: Find a Cemetery and Its Burial Records | Yewkeep', description: `Find a cemetery by name, town or township. ${n.toLocaleString('en-US')} Michigan cemeteries with locations, nearby cemeteries and how to find burial records.`, canonical: SITE + '/cemeteries', body });
}

async function statePage(db) {
  const counties = (await db.prepare("SELECT county, county_slug, COUNT(*) AS n FROM directory WHERE state = 'MI' GROUP BY county_slug ORDER BY county").all()).results;
  const total = counties.reduce((a, c) => a + c.n, 0);
  const live = (await db.prepare("SELECT c.slug, c.name, c.city FROM cemeteries c WHERE c.public = 1 AND c.demo = 0 AND c.state = 'MI' ORDER BY c.name LIMIT 60").all()).results;
  const body = `<section class="ph gv-hero"><div class="wrap">${crumbs([['/cemeteries', 'Cemeteries'], ['', 'Michigan']])}<h1 class="serif">Michigan cemeteries</h1><p class="sub">${total.toLocaleString('en-US')} cemeteries across all 83 counties: township and city cemeteries, church and family burial grounds, and memorial parks.</p>${searchBox()}</div></section>
  <section class="band gv-band"><div class="wrap">
    ${live.length ? `<h2 class="serif">Burial records online</h2><ul class="gv-cems">${live.map((c) => `<li><a href="/graves/${c.slug}"><b>${esc(c.name)}</b><span>${esc(c.city || '')}</span><small>Search the records</small></a></li>`).join('')}</ul>` : ''}
    <h2 class="serif">Browse by county</h2><ul class="dir-counties">${counties.map((c) => `<li><a href="${countyUrl(c.county_slug)}"><b>${esc(c.county)}</b><span>${c.n}</span></a></li>`).join('')}</ul>
    <div class="dir-note"><h2 class="serif">Finding burial records in Michigan</h2><p>Most cemeteries in Michigan are run by a township or city, usually through the clerk's office or a sexton. Church, family and association cemeteries keep their own records. Death certificates are kept by the clerk of the county where the death happened, and by the state's vital records office in Lansing.</p><p>When a cemetery publishes its records on Yewkeep, you can search them here by name and see the grave on the cemetery's map.</p></div>
    ${cta}
  </div></section>`;
  return page({ title: `Michigan Cemeteries: All ${total.toLocaleString('en-US')} by County, With Locations and Records | Yewkeep`, description: `Browse ${total.toLocaleString('en-US')} Michigan cemeteries in 83 counties. Find a cemetery's location, nearby cemeteries, and who keeps its burial records.`, canonical: SITE + '/cemeteries/michigan',
    head: ld([crumbLd([['/cemeteries', 'Cemeteries'], ['/cemeteries/michigan', 'Michigan']])]), body });
}

async function countyPage(db, slug) {
  const rows = (await db.prepare("SELECT * FROM directory WHERE state = 'MI' AND county_slug = ? ORDER BY township, name").bind(slug).all()).results;
  if (!rows.length) return null;
  const county = rows[0].county, groups = new Map(), on = await online(db, rows.map((r) => r.gnis_id));
  for (const r of rows) { const k = r.township || 'Other'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const tw = [...groups.keys()].length;
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/cemeteries', 'Cemeteries'], ['/cemeteries/michigan', 'Michigan'], ['', `${county} County`]])}<h1 class="serif">Cemeteries in ${esc(county)} County, Michigan</h1><p class="sub">${rows.length} cemeteries in ${tw} ${tw === 1 ? 'township or city' : 'townships and cities'}.${on.size ? ` ${on.size} with burial records online.` : ''}</p>${searchBox()}</div></section>
  <section class="band gv-band"><div class="wrap">
    <nav class="dir-jump" aria-label="Townships and cities">${[...groups.keys()].map((k) => `<a href="#${esc(k.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}">${esc(k)}</a>`).join('')}</nav>
    ${[...groups.entries()].map(([k, list]) => `<div class="gv-state" id="${esc(k.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}"><h3>${esc(k)}</h3><ul class="gv-cems">${list.map((d) => `<li><a href="${url(d)}"><b>${esc(d.name)}</b><span>${esc(nearText(d))}</span>${on.has(d.gnis_id) ? '<small class="dir-live">Records online</small>' : ''}</a></li>`).join('')}</ul></div>`).join('')}
    <div class="dir-note"><h2 class="serif">Burial and death records in ${esc(county)} County</h2><p>For a township or city cemetery, start with that township or city clerk, who usually keeps the burial register and sells graves. Death certificates for deaths in the county are kept by the ${esc(county)} County Clerk.</p></div>
    ${cta}
  </div></section>`;
  return page({ title: `${county} County, MI Cemeteries: All ${rows.length}, by Township | Yewkeep`, description: `All ${rows.length} cemeteries in ${county} County, Michigan, grouped by township and city, with locations, nearby cemeteries and how to find burial records.`, canonical: SITE + countyUrl(slug),
    head: ld([crumbLd([['/cemeteries', 'Cemeteries'], ['/cemeteries/michigan', 'Michigan'], [countyUrl(slug), `${county} County`]])]), body });
}

async function cemeteryPage(db, countySlug, slug, reqUrl) {
  const d = await db.prepare("SELECT * FROM directory WHERE state = 'MI' AND county_slug = ? AND slug = ?").bind(countySlug, slug).first();
  if (!d) return null;
  let box = 0.12, near = [];
  while (near.length < 6 && box < 1) {
    near = (await db.prepare("SELECT gnis_id, name, slug, county_slug, township, lat, lng FROM directory WHERE state = 'MI' AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND gnis_id != ?").bind(d.lat - box, d.lat + box, d.lng - box * 1.4, d.lng + box * 1.4, d.gnis_id).all()).results;
    box *= 2;
  }
  near = near.map((n) => ({ ...n, mi: mi(d.lat, d.lng, n.lat, n.lng) })).sort((a, b) => a.mi - b.mi).slice(0, 8);
  const same = d.township ? (await db.prepare("SELECT gnis_id, name, slug, county_slug, township FROM directory WHERE state = 'MI' AND township = ? AND county_slug = ? AND gnis_id != ? ORDER BY name LIMIT 40").bind(d.township, d.county_slug, d.gnis_id).all()).results : [];
  const countyN = (await db.prepare("SELECT COUNT(*) AS n FROM directory WHERE state = 'MI' AND county_slug = ?").bind(d.county_slug).first()).n;
  const live = (await online(db, [d.gnis_id])).get(d.gnis_id);
  const asked = reqUrl.searchParams.get('asked') === '1';
  const where = [d.township, `${d.county} County`, 'Michigan'].filter(Boolean).join(', ');
  const lat = d.lat.toFixed(5), lng = d.lng.toFixed(5), dirs = `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}`;
  const who = office(d.township);
  const faq = [
    [`Where is ${d.name}?`, `${d.name} is in ${where}${d.near ? `, ${nearText(d)}` : ''}. Its coordinates are ${lat}, ${lng}${d.elev_ft ? `, at about ${d.elev_ft.toLocaleString('en-US')} feet above sea level` : ''}.`],
    [`Who keeps the burial records for ${d.name}?`, `Many cemeteries in ${d.township || `${d.county} County`} are run by the local government, so ${who} is a good place to start. Church, family and association cemeteries keep their own records. If the office isn't sure, the ${d.county} County Clerk keeps death certificates for deaths in the county.`],
    [`How do I find a grave at ${d.name}?`, live ? `Its burial records are online. Search them on Yewkeep by name to see the grave on the cemetery map.` : `Its records aren't online yet. Contact ${who} with the person's full name and year of death, and they can usually tell you the section and grave. You can also ask the cemetery to publish its records on Yewkeep.`],
  ];
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/cemeteries', 'Cemeteries'], ['/cemeteries/michigan', 'Michigan'], [countyUrl(d.county_slug), `${d.county} County`], ['', d.name]])}
    <h1 class="serif">${esc(d.name)}</h1><p class="sub">A cemetery in ${esc(where)}${d.near ? `, ${esc(nearText(d))}` : ''}.</p>
    <div class="ctas act"><a class="btn pri" href="${dirs}" target="_blank" rel="noopener">Directions</a>${live ? `<a class="btn ghost" href="/graves/${live.slug}">Search burial records</a>` : ''}</div></div></section>
  <section class="band gv-band"><div class="wrap">
    <div class="dir-top">
      <div class="dir-main">
        ${live ? `<div class="dir-records on"><h2 class="serif">Burial records are online</h2><p>${esc(live.name)} publishes its records on Yewkeep. Search by name to see the grave on the cemetery map.</p>
          <form class="gv-search" action="/graves/search" method="get"><input name="q" placeholder="Name, like Ruth Ellison" minlength="2" required aria-label="Name"><input type="hidden" name="c" value="${esc(live.slug)}"><button class="btn pri" type="submit">Search</button></form></div>`
        : `<div class="dir-records" id="records"><h2 class="serif">Looking for someone buried here?</h2><p>${esc(d.name)}'s burial records aren't online yet. Here's how to find a grave:</p>
          <ol><li><b>Ask the office that keeps the records.</b> ${d.township ? `For a cemetery in ${esc(d.township)}, start with ${esc(who)}.` : 'Start with the local township or city clerk.'} Give the person's full name and the year they died.</li><li><b>Check death records.</b> The ${esc(d.county)} County Clerk keeps death certificates for deaths in the county, which often name the place of burial.</li><li><b>Ask the cemetery to publish its records.</b> Tell us below and we'll ask them to put the records online, then email you when they're live.</li></ol>
          <form class="gv-ask" method="post" action="/cemeteries/request">${asked ? '<p class="gv-ok" role="status">Thanks. We\'ll ask the cemetery and email you when its records are online.</p>' : ''}
            <div class="gv-2"><label>Who are you looking for? (optional)<input name="person" maxlength="120" placeholder="Name and year of death"></label><label>Your email<input name="email" type="email" required maxlength="160"></label></div>
            <input type="hidden" name="gnis" value="${d.gnis_id}"><input class="gv-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="btn pri" type="submit">Ask them to put records online</button></form></div>`}
        <div class="gv-mapcard dir-map"><iframe title="Map of ${esc(d.name)}" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=${d.lng - 0.012},${d.lat - 0.007},${d.lng + 0.012},${d.lat + 0.007}&amp;layer=mapnik&amp;marker=${d.lat},${d.lng}"></iframe><p class="gv-hint"><a href="https://www.openstreetmap.org/?mlat=${d.lat}&amp;mlon=${d.lng}#map=16/${d.lat}/${d.lng}" target="_blank" rel="noopener">Larger map</a> · <a href="${dirs}" target="_blank" rel="noopener">Driving directions</a></p></div>
      </div>
      <aside class="gv-facts dir-facts"><h2 class="serif">About this cemetery</h2><dl>
        <dt>County</dt><dd><a href="${countyUrl(d.county_slug)}">${esc(d.county)} County</a>, one of its ${countyN} cemeteries</dd>
        ${d.township ? `<dt>${/^(City|Village) of/.test(d.township) ? 'In' : 'Township'}</dt><dd>${esc(d.township)}</dd>` : ''}
        ${d.near ? `<dt>Nearest town</dt><dd>${esc(d.near)}${d.near_mi ? `, ${esc(dist(d.near_mi))} away` : ''}</dd>` : ''}
        <dt>Coordinates</dt><dd>${lat}, ${lng}</dd>
        ${d.elev_ft ? `<dt>Elevation</dt><dd>${d.elev_ft.toLocaleString('en-US')} feet</dd>` : ''}
        ${d.quad ? `<dt>USGS map</dt><dd>${esc(d.quad)} quadrangle</dd>` : ''}
        <dt>Records</dt><dd>${live ? `<a href="/graves/${live.slug}">Online on Yewkeep</a>` : 'Not online yet'}</dd></dl>
        <p class="gv-src">Location from the U.S. Geological Survey's names database and Census boundaries. <a href="/contact">Report a mistake</a>.</p></aside>
    </div>
    ${near.length ? `<h2 class="serif">Cemeteries near ${esc(d.name)}</h2><ul class="gv-cems">${near.map((n) => card(n, dist(n.mi) + ' away')).join('')}</ul>` : ''}
    ${same.length ? `<h2 class="serif">Other cemeteries in ${esc(d.township)}</h2><ul class="dir-inline">${same.map((n) => `<li><a href="${url(n)}">${esc(n.name)}</a></li>`).join('')}</ul>` : ''}
    <h2 class="serif">Questions about ${esc(d.name)}</h2><div class="dir-faq">${faq.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
    <aside class="gv-forcem"><div><b>Run ${esc(d.name)}?</b><p>Put its burial records online free. Families find graves themselves, and this page links straight to your records.</p></div><a class="btn line" href="/features/public-grave-search">Publish your records</a></aside>
  </div></section>${asked ? `<script>window.gtag&&gtag('event','generate_lead',{method:'directory request'})</script>` : ''}`;
  const lds = [crumbLd([['/cemeteries', 'Cemeteries'], ['/cemeteries/michigan', 'Michigan'], [countyUrl(d.county_slug), `${d.county} County`], [url(d), d.name]]),
    { '@context': 'https://schema.org', '@type': 'Cemetery', name: d.name, url: SITE + url(d), geo: { '@type': 'GeoCoordinates', latitude: d.lat, longitude: d.lng, elevation: d.elev_ft ? `${d.elev_ft} ft` : undefined },
      address: { '@type': 'PostalAddress', addressLocality: d.near_mi === 0 ? d.near : (d.township || d.near || undefined)?.replace(/^(City|Village) of /, ''), addressRegion: 'MI', addressCountry: 'US' }, containedInPlace: { '@type': 'AdministrativeArea', name: `${d.county} County, Michigan` } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  const tw = d.township ? `, ${d.township.replace(/^(City|Village) of /, '')}` : '';
  return page({ title: `${d.name}${tw}, MI: Location, Directions and Burial Records | Yewkeep`, description: `${d.name} is a cemetery in ${where}${d.near ? `, ${nearText(d)}` : ''}. Get directions, see nearby cemeteries, and find out who keeps its burial records.`, canonical: SITE + url(d), head: ld(lds), body });
}

async function search(db, u) {
  const q = String(u.searchParams.get('q') || '').trim().slice(0, 80), tokens = q.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4);
  let rows = [];
  if (q.length >= 2 && tokens.length) {
    const cond = tokens.map(() => "(lower(name) LIKE ? OR lower(COALESCE(township, '')) LIKE ? OR lower(county) LIKE ? OR lower(COALESCE(near, '')) LIKE ?)").join(' AND ');
    rows = (await db.prepare(`SELECT * FROM directory WHERE state = 'MI' AND ${cond} ORDER BY CASE WHEN lower(name) LIKE ? THEN 0 WHEN lower(name) LIKE ? THEN 1 WHEN lower(COALESCE(township, '')) LIKE ? THEN 2 WHEN lower(name) LIKE ? THEN 3 ELSE 4 END, name LIMIT 101`).bind(...tokens.flatMap((t) => Array(4).fill(`%${t}%`)), `${tokens[0]}%`, `% ${tokens[0]}%`, `${tokens[0]}%`, `%${tokens[0]}%`).all()).results;
  }
  const more = rows.length > 100; rows = rows.slice(0, 100);
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/cemeteries', 'Cemeteries'], ['', 'Search']])}<h1 class="serif">${q ? `Cemeteries matching “${esc(q)}”` : 'Find a cemetery'}</h1>${searchBox(q)}</div></section>
  <section class="band gv-band"><div class="wrap">${q.length < 2 ? '<p class="gv-empty">Type at least two letters.</p>' : rows.length ? `<p class="gv-count">${rows.length}${more ? '+' : ''} ${rows.length === 1 ? 'cemetery' : 'cemeteries'}${more ? '. Add a town or county to narrow it down.' : ''}</p><ul class="gv-cems">${rows.map((d) => `<li><a href="${url(d)}"><b>${esc(d.name)}</b><span>${esc([d.township, d.county + ' County'].filter(Boolean).join(', '))}</span></a></li>`).join('')}</ul>` : `<p class="gv-empty">No Michigan cemeteries match “${esc(q)}”. Try fewer words, or just the town.</p>`}
  <p class="gv-hint">Looking for a person rather than a cemetery? <a href="/graves">Search burial records</a>.</p></div></section><script>window.gtag&&gtag('event','search',{search_term:${JSON.stringify(q)},results:${rows.length},search_type:'cemetery'})</script>`;
  return page({ title: `${q ? q + ': ' : ''}Cemetery search | Yewkeep`, description: 'Find a Michigan cemetery by name, town or township.', canonical: SITE + '/cemeteries/search', robots: 'noindex,follow', body });
}

async function sitemap(db) {
  const rows = (await db.prepare("SELECT slug, county_slug FROM directory WHERE state = 'MI'").all()).results;
  const urls = [`${SITE}/cemeteries`, `${SITE}/cemeteries/michigan`, ...[...new Set(rows.map((r) => r.county_slug))].map((c) => SITE + countyUrl(c)), ...rows.map((r) => SITE + url(r))];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

async function request(req, env) {
  const db = env.DB, f = Object.fromEntries((await req.formData()).entries());
  const d = await db.prepare('SELECT * FROM directory WHERE gnis_id = ?').bind(+f.gnis || 0).first();
  if (!d) return Response.redirect(`${SITE}/cemeteries`, 303);
  const back = Response.redirect(`${SITE}${url(d)}?asked=1#records`, 303);
  if (f.website) return back;
  const email = String(f.email || '').trim().toLowerCase().slice(0, 160), person = String(f.person || '').trim().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.redirect(`${SITE}${url(d)}`, 303);
  if (await limited(db, await ipKey(req, 'dir:'), 6)) return back;
  await db.prepare('INSERT INTO leads (id, email, name, question, transcript, page) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), email, '', `[directory request] ${d.name}, ${d.township || ''}, ${d.county} County, MI (GNIS ${d.gnis_id})${person ? ` | looking for: ${person}` : ''}`, '', SITE + url(d)).run();
  await notify(env, `Records request: ${d.name}, ${d.township || d.county + ' County'}`, `${email} wants burial records for ${d.name} (${[d.township, d.county + ' County'].filter(Boolean).join(', ')}, Michigan)${person ? ` and is looking for ${person}` : ''}.\n\nPage: ${SITE}${url(d)}\n\nThat's a warm lead for ${d.township || 'the cemetery'}: families are looking for these records. Reply to this email to reach the family.`, email);
  return back;
}

export async function directorySite(req, env, u) {
  const db = env.DB, path = u.pathname.replace(/\/+$/, '') || '/cemeteries';
  if (u.pathname !== '/cemeteries' && u.pathname.endsWith('/') && req.method === 'GET') return Response.redirect(SITE + path + u.search, 301);
  if (path === '/cemeteries') return hub(db);
  if (path === '/cemeteries/search') return search(db, u);
  if (path === '/cemeteries/sitemap.xml') return sitemap(db);
  if (path === '/cemeteries/request' && req.method === 'POST') return request(req, env);
  const m = path.match(/^\/cemeteries\/([a-z-]+)(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?$/);
  let r = null;
  if (m && STATE_SLUG[m[1]]) r = !m[2] ? await statePage(db) : !m[3] ? await countyPage(db, m[2]) : await cemeteryPage(db, m[2], m[3], u);
  return r || page({ status: 404, title: 'Cemetery not found | Yewkeep', description: '', robots: 'noindex', canonical: SITE + '/cemeteries/michigan', body: `<section class="ph gv-hero sm"><div class="wrap"><h1 class="serif">We couldn't find that cemetery</h1><p class="sub">Search by name, town or township instead.</p>${searchBox()}</div></section>` });
}

// Office side: find this cemetery in the directory so the directory page links to its published records.
export async function directoryLookup(db, q) {
  const tokens = String(q || '').toLowerCase().replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4);
  if (!tokens.length) return [];
  const cond = tokens.map(() => "(lower(name) LIKE ? OR lower(COALESCE(township, '')) LIKE ? OR lower(county) LIKE ?)").join(' AND ');
  const t0 = tokens[0];
  return (await db.prepare(`SELECT gnis_id, name, township, county, near, near_mi FROM directory WHERE state = 'MI' AND ${cond}
    ORDER BY CASE WHEN lower(name) LIKE ? THEN 0 WHEN lower(name) LIKE ? THEN 1 WHEN lower(COALESCE(township, '')) LIKE ? THEN 2 ELSE 3 END, name LIMIT 12`).bind(...tokens.flatMap((t) => Array(3).fill(`%${t}%`)), `${t0}%`, `% ${t0}%`, `${t0}%`).all()).results;
}
