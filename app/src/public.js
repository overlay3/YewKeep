// Public grave search: cemeteries publish their burial records at yewkeep.com/graves.
// The yewkeep.com site worker forwards /graves requests here (as host public.internal) and wraps the
// returned page in the marketing site's own layout. Only burials are ever shown: never rights holders,
// contact details, prices, notes or available graves. Sample data is never published (except demo cemeteries).
import { sendMail } from './mail.js';
import { notify } from './chat.js';
import { directoryLookup } from './directory.js';

const SITE = 'https://yewkeep.com';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
export const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fmtDate = (v) => { const s = String(v || '').trim(); let m; if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}`; if ((m = s.match(/^(\d{4})-(\d{2})$/))) return `${MONTHS[+m[2] - 1]} ${m[1]}`; return s; };
const isoDate = (v) => (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(v || '').trim()) ? String(v).trim() : undefined);
const yearOf = (v) => (String(v || '').match(/\b(1[5-9]\d\d|20\d\d)\b/) || [])[1] || '';
const span = (i) => { const b = yearOf(i.born), d = yearOf(i.died); return b && d ? `${b}–${d}` : d ? `died ${d}` : b ? `born ${b}` : ''; };
const surnameOf = (name) => { const n = String(name || '').trim(); if (n.includes(',')) return n.split(',')[0].trim(); const parts = n.replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, '').split(/\s+/); return parts[parts.length - 1] || n; };
const personSlug = (i) => [slugify(i.name), yearOf(i.born), yearOf(i.died)].filter(Boolean).join('-') + '-' + String(i.id).slice(0, 8);
// Row and grave number from the record, or from a map-built ID like B-03-07.
const rowOf = (r) => { const parts = String(r.label || '').split('-'), v = r.lot || (parts.length > 2 ? parts[1] : ''); return /^\d+$/.test(v) ? String(+v) : v; };
const graveOf = (r) => { const parts = String(r.label || '').split('-'), v = r.space || (parts.length > 1 ? parts[parts.length - 1] : ''); return /^\d+$/.test(v) ? String(+v) : v; };
const place = (c) => [c.city, c.county ? `${c.county} County` : '', STATES[c.state] || c.state].filter(Boolean).join(', ');
const cemUrl = (c) => `/graves/${c.slug}`;
const secName = (code, display) => display || (String(code).length <= 3 ? `Section ${code}` : code);

// Which burials may be shown publicly, as a SQL condition on interments i joined to cemeteries c.
const VISIBLE = `i.hidden = 0 AND (c.demo = 1 OR COALESCE(i.source, '') != 'Sample data')
  AND (c.hide_recent_days = 0 OR COALESCE(i.interred_on, i.died, '0000') < date('now', '-' || c.hide_recent_days || ' days'))`;

/* ---------- map geometry, same as the app's map so the public map matches what the office drew ---------- */
const CELL = { w: 13, h: 17, g: 4, pad: 14, top: 40 };
const sizeFor = (rows, cols) => ({ w: CELL.pad * 2 + cols * (CELL.w + CELL.g) - CELL.g, h: CELL.top + CELL.pad + rows * (CELL.h + CELL.g) - CELL.g });
function layoutFor(spaces, layout) {
  const names = new Map(layout.map((l) => [l.name, l.display_name])), secs = new Map();
  for (const s of spaces) {
    const parts = s.label.split('-'), sec = (s.section || parts[0] || '?').toUpperCase(), lot = s.lot || (parts.length > 2 ? parts[1] : '01');
    if (!secs.has(sec)) secs.set(sec, new Map());
    const rows = secs.get(sec); if (!rows.has(lot)) rows.set(lot, []); rows.get(lot).push({ ...s, num: parseInt(s.space || parts[parts.length - 1], 10) || 0 });
  }
  const out = [...secs.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([code, rows]) => {
    const lots = [...rows.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([lot, list]) => ({ lot, list: list.sort((a, b) => a.num - b.num) }));
    const numeric = lots.every((l) => l.list.every((c) => c.num > 0));
    lots.forEach((l, r) => l.list.forEach((c, i) => { c.col = numeric ? c.num - 1 : i; c.row = r; }));
    const cols = Math.max(...lots.map((l) => Math.max(...l.list.map((c) => c.col + 1)))), dims = sizeFor(lots.length, cols);
    return { code, name: secName(code, names.get(code)), lots, rows: lots.length, cols, ...dims };
  });
  const saved = new Map(layout.map((l) => [l.name, l])); let x = 40, y = 40, rowH = 0;
  for (const s of out) {
    if (saved.has(s.code) && saved.get(s.code).x != null) { s.x = saved.get(s.code).x; s.y = saved.get(s.code).y; continue; }
    if (x + s.w > 1100 && x > 40) { x = 40; y += rowH + 56; rowH = 0; }
    s.x = x; s.y = y; x += s.w + 56; rowH = Math.max(rowH, s.h);
  }
  return out;
}
const cellXY = (s, c) => ({ x: s.x + CELL.pad + c.col * (CELL.w + CELL.g), y: s.y + CELL.top + c.row * (CELL.h + CELL.g) });
function bbox(secs, pad = 30) {
  const x0 = Math.min(...secs.map((s) => s.x)) - pad, y0 = Math.min(...secs.map((s) => s.y)) - pad;
  return { x0, y0, w: Math.max(...secs.map((s) => s.x + s.w)) + pad - x0, h: Math.max(...secs.map((s) => s.y + s.h)) + pad - y0 };
}
// Whole-cemetery map: sections with their graves; burials shaded; optional highlighted grave.
function cemeterySvg(secs, { occupied, target, linkBase, cells = true }) {
  if (!secs.length) return '';
  const b = bbox(secs);
  const body = secs.map((s) => {
    const hit = target && target.sec === s.code;
    const grid = cells ? s.lots.flatMap((l) => l.list.map((c) => { const p = cellXY(s, c), on = occupied.has(c.id), me = target && target.id === c.id;
      return `<rect x="${p.x}" y="${p.y}" width="${CELL.w}" height="${CELL.h}" rx="3" class="${me ? 'g-me' : on ? 'g-on' : 'g-off'}"/>`; })).join('') : '';
    const inner = `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="10" class="g-sec${hit ? ' g-hit' : ''}"/><text x="${s.x + CELL.pad}" y="${s.y + 25}" class="g-lbl">${esc(s.name)}</text>${grid}`;
    return linkBase ? `<a href="${linkBase}/section/${encodeURIComponent(s.code.toLowerCase())}" aria-label="${esc(s.name)}">${inner}</a>` : `<g>${inner}</g>`;
  }).join('');
  const pin = target ? (() => { const s = secs.find((x) => x.code === target.sec), c = s && s.lots.flatMap((l) => l.list).find((x) => x.id === target.id); if (!c) return ''; const p = cellXY(s, c); const cx = p.x + CELL.w / 2, cy = p.y + CELL.h / 2; return `<circle cx="${cx}" cy="${cy}" r="16" class="g-ring"/>${cells ? '' : `<circle cx="${cx}" cy="${cy}" r="9" class="g-pin"/>`}`; })() : '';
  return `<svg class="gv-map" viewBox="${b.x0} ${b.y0} ${b.w} ${b.h}" role="img" aria-label="Cemetery map${target ? ' with the grave marked' : ''}">${body}${pin}</svg>`;
}

/* ---------- small helpers ---------- */
async function hit(db, cemId, kind) {
  const day = new Date().toISOString().slice(0, 10);
  await db.prepare('INSERT INTO public_hits (cemetery_id, kind, day, n) VALUES (?, ?, ?, 1) ON CONFLICT (cemetery_id, kind, day) DO UPDATE SET n = n + 1').bind(cemId, kind, day).run().catch(() => {});
}
export async function ipKey(req, prefix) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('yk:' + (req.headers.get('cf-connecting-ip') || 'local'))); return prefix + [...new Uint8Array(d)].slice(0, 10).map((b) => b.toString(16).padStart(2, '0')).join(''); }
export async function limited(db, key, max) {
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM chat_hits WHERE ip = ? AND at > ?').bind(key, Date.now() - 36e5).first()).n;
  if (n >= max) return true; await db.prepare('INSERT INTO chat_hits (ip, at) VALUES (?, ?)').bind(key, Date.now()).run(); return false;
}
export const page = (p) => new Response(JSON.stringify({ status: 200, robots: 'index,follow', ...p }), { headers: { 'content-type': 'application/json', 'x-yk-page': '1' } });
export const crumbs = (items) => `<nav class="gv-crumbs" aria-label="Breadcrumb">${items.map(([u, t], n) => (n < items.length - 1 ? `<a href="${u}">${esc(t)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(t)}</span>`)).join('')}</nav>`;
export const crumbLd = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([u, t], n) => ({ '@type': 'ListItem', position: n + 1, name: t, item: SITE + u })) });
export const ld = (objs) => objs.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('');
const searchForm = (q = '', c = null, big = false) => `<form class="gv-search${big ? ' big' : ''}" action="/graves/search" method="get" role="search">
  <label class="gv-sr" for="gq">Name to search for</label><input id="gq" name="q" value="${esc(q)}" placeholder="${c ? `Search ${esc(c.name)}` : 'Name, like Ruth Ellison'}" minlength="2" maxlength="80" required autocomplete="off">
  ${c ? `<input type="hidden" name="c" value="${esc(c.slug)}">` : ''}<button class="btn pri" type="submit">Search</button></form>`;
const resultRow = (r) => `<li class="gv-row"><a href="/graves/${r.slug}/${personSlug(r)}"><b>${esc(r.name)}</b><span>${esc(span(r))}</span></a><small>${esc(r.cem_name)}${r.city ? ', ' + esc(r.city) : ''}${r.state ? ', ' + esc(r.state) : ''} · ${esc(secName(r.section_code, r.section_display))}</small></li>`;
const demoNote = (c) => (c.demo ? '<p class="gv-demo">Example cemetery. These records are made up to show what a public page looks like. They are not real people.</p>' : '');
const forCemeteries = `<aside class="gv-forcem"><div><b>Keep a cemetery's records?</b><p>Put your burial records online free, so families can find graves without calling the office.</p></div><a class="btn line" href="/features/public-grave-search">How it works</a></aside>`;

async function loadCemetery(db, slug) {
  return db.prepare(`SELECT c.*, o.name AS org_name FROM cemeteries c JOIN orgs o ON o.id = c.org_id WHERE c.slug = ? AND c.public = 1`).bind(slug).first();
}
async function burials(db, c, where = '', binds = [], limit = 20000) {
  return (await db.prepare(`SELECT i.id, i.name, i.born, i.died, i.interred_on, i.space_id, s.label, s.section, s.lot, s.space, UPPER(COALESCE(s.section, substr(s.label, 1, instr(s.label || '-', '-') - 1))) AS section_code
    FROM interments i JOIN spaces s ON s.id = i.space_id JOIN cemeteries c ON c.id = s.cemetery_id WHERE c.id = ? AND ${VISIBLE} ${where} ORDER BY i.name LIMIT ${limit}`).bind(c.id, ...binds).all()).results;
}
async function mapData(db, c) {
  const [sp, lay] = await Promise.all([
    db.prepare('SELECT id, label, section, lot, space FROM spaces WHERE cemetery_id = ? ORDER BY label LIMIT 20000').bind(c.id).all(),
    db.prepare('SELECT name, x, y, display_name FROM sections WHERE cemetery_id = ?').bind(c.id).all(),
  ]);
  return { spaces: sp.results, layout: lay.results };
}

/* ---------- pages ---------- */
async function hub(db, url) {
  const cems = (await db.prepare(`SELECT c.slug, c.name, c.city, c.county, c.state, (SELECT COUNT(*) FROM interments i JOIN spaces s ON s.id = i.space_id WHERE s.cemetery_id = c.id AND ${VISIBLE}) AS n
    FROM cemeteries c WHERE c.public = 1 AND c.demo = 0 ORDER BY c.state, c.name`).all()).results;
  const byState = cems.reduce((a, c) => ((a[c.state || '?'] ||= []).push(c), a), {});
  const asked = url.searchParams.get('asked') === '1';
  const list = cems.length ? Object.entries(byState).map(([st, list]) => `<div class="gv-state"><h3>${esc(STATES[st] || st)}</h3><ul class="gv-cems">${list.map((c) => `<li><a href="${cemUrl(c)}"><b>${esc(c.name)}</b><span>${esc([c.city, c.county ? c.county + ' County' : ''].filter(Boolean).join(', '))}</span><small>${c.n.toLocaleString('en-US')} burial records</small></a></li>`).join('')}</ul></div>`).join('')
    : '<p class="gv-empty">The first cemeteries are publishing their records now. Search above, or tell us which cemetery you\'re looking for below. Want to see what a cemetery\'s page looks like? <a href="/graves/juniper-hill-cemetery-example">Open the example cemetery</a>.</p>';
  const body = `<section class="ph gv-hero"><div class="wrap"><h1 class="serif">Find a grave</h1><p class="sub">Search burial records published by the cemeteries that keep them: names, dates and the exact grave on a map.</p>${searchForm('', null, true)}</div></section>
  <section class="band gv-band"><div class="wrap">
    <h2 class="serif">Cemeteries with records online</h2>${list}
    <p class="gv-hint" style="margin-top:14px">Looking for a cemetery itself? <a href="/cemeteries/michigan">Browse all Michigan cemeteries</a> by county, with locations and who keeps the records.</p>
    <div class="gv-split">
      <form class="gv-ask" method="post" action="/graves/request" id="ask"><h3 class="serif">Can't find the cemetery?</h3><p>Tell us which one and we'll ask the office to put its records online. We'll email you when it's live.</p>
        ${asked ? '<p class="gv-ok" role="status">Thanks. We\'ll let you know when that cemetery is online.</p>' : ''}
        <label>Cemetery name<input name="cemetery" required maxlength="120"></label><div class="gv-2"><label>Town<input name="town" maxlength="80"></label><label>State<select name="state">${Object.entries(STATES).map(([k, v]) => `<option value="${k}"${k === 'MI' ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
        <label>Your email<input name="email" type="email" required maxlength="160"></label><input class="gv-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="btn pri" type="submit">Ask them to join</button></form>
      ${forCemeteries}
    </div>
  </div></section>${asked ? `<script>window.gtag&&gtag('event','generate_lead',{method:'cemetery request'})</script>` : ''}`;
  return page({ title: 'Find a Grave: Search Official Cemetery Burial Records | Yewkeep', description: 'Search official burial records from cemeteries that publish on Yewkeep. Find a grave by name and see its exact location on the cemetery map.', canonical: SITE + '/graves', body,
    head: ld([{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Yewkeep grave search', url: SITE + '/graves', potentialAction: { '@type': 'SearchAction', target: SITE + '/graves/search?q={search_term_string}', 'query-input': 'required name=search_term_string' } }]) });
}

async function search(db, url) {
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 80), slug = url.searchParams.get('c');
  const c = slug ? await loadCemetery(db, slug) : null;
  const tokens = q.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter((t) => t.length > 0).slice(0, 4);
  let rows = [];
  if (q.length >= 2 && tokens.length) {
    const like = tokens.map(() => 'lower(i.name) LIKE ?').join(' AND ');
    rows = (await db.prepare(`SELECT i.id, i.name, i.born, i.died, c.slug, c.name AS cem_name, c.city, c.state, UPPER(COALESCE(s.section, substr(s.label, 1, instr(s.label || '-', '-') - 1))) AS section_code,
      (SELECT display_name FROM sections x WHERE x.cemetery_id = c.id AND x.name = UPPER(COALESCE(s.section, substr(s.label, 1, instr(s.label || '-', '-') - 1)))) AS section_display
      FROM interments i JOIN spaces s ON s.id = i.space_id JOIN cemeteries c ON c.id = s.cemetery_id
      WHERE c.public = 1 ${c ? 'AND c.id = ?' : 'AND c.demo = 0'} AND ${VISIBLE} AND ${like} ORDER BY i.name LIMIT 101`).bind(...(c ? [c.id] : []), ...tokens.map((t) => `%${t}%`)).all()).results;
    if (c) await hit(db, c.id, 'search');
  }
  const more = rows.length > 100; rows = rows.slice(0, 100);
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/graves', 'Find a grave'], ...(c ? [[cemUrl(c), c.name]] : []), ['', 'Search']])}<h1 class="serif">${q ? `Results for “${esc(q)}”` : 'Search burial records'}</h1>${searchForm(q, c)}</div></section>
  <section class="band gv-band"><div class="wrap">${demoNote(c || {})}
    ${q.length < 2 ? '<p class="gv-empty">Type at least two letters of a name.</p>' : rows.length ? `<p class="gv-count">${rows.length}${more ? '+' : ''} ${rows.length === 1 ? 'record' : 'records'}${c ? ` at ${esc(c.name)}` : ''}${more ? '. Add a first name to narrow it down.' : ''}</p><ul class="gv-list">${rows.map(resultRow).join('')}</ul>`
      : `<p class="gv-empty">No records match “${esc(q)}”${c ? ` at ${esc(c.name)}` : ''}. Try just the last name, or check the spelling.${c ? '' : ' If the cemetery isn\'t online yet, <a href="/graves#ask">ask them to join</a>.'}</p>`}
  </div></section><script>window.gtag&&gtag('event','search',{search_term:${JSON.stringify(q)},results:${rows.length}${c ? `,cemetery:${JSON.stringify(c.slug)}` : ''}})</script>`;
  return page({ title: `${q ? `${q}: ` : ''}Grave search${c ? ` at ${c.name}` : ''} | Yewkeep`, description: 'Search official burial records published on Yewkeep.', canonical: SITE + '/graves/search', robots: 'noindex,follow', body });
}

async function cemeteryPage(db, c, url) {
  const [rows, md, dir] = await Promise.all([burials(db, c), c.show_map ? mapData(db, c) : { spaces: [], layout: [] }, c.gnis_id ? db.prepare('SELECT slug, county_slug, county FROM directory WHERE gnis_id = ?').bind(c.gnis_id).first() : null]);
  await hit(db, c.id, 'view');
  const letters = new Map(); for (const r of rows) { const L = (surnameOf(r.name)[0] || '?').toUpperCase(); letters.set(L, (letters.get(L) || 0) + 1); }
  const secs = md.spaces.length ? layoutFor(md.spaces, md.layout) : [];
  const occupied = new Set(rows.map((r) => r.space_id));
  const secCounts = rows.reduce((a, r) => ((a[r.section_code] = (a[r.section_code] || 0) + 1), a), {});
  const names = new Map(md.layout.map((l) => [l.name, l.display_name]));
  const sent = url.searchParams.get('sent') === '1', topic = url.searchParams.get('topic') || '', ref = url.searchParams.get('ref') || '';
  const where = place(c), title = `${c.name}${c.city ? `, ${c.city}` : ''}${c.state ? `, ${c.state}` : ''}`;
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/graves', 'Find a grave'], ['', c.name]])}
    <h1 class="serif">${esc(c.name)}</h1><p class="sub">${esc(where)}${where ? '. ' : ''}${rows.length.toLocaleString('en-US')} burial records, published by ${esc(c.org_name)}.</p>
    <p class="gv-badge"><span aria-hidden="true">✓</span> Official records from the cemetery office</p>${searchForm('', c)}</div></section>
  <section class="band gv-band"><div class="wrap">${demoNote(c)}
    ${c.about ? `<p class="gv-about">${esc(c.about)}</p>` : ''}
    ${secs.length ? `<div class="gv-mapcard"><div class="gv-maphd"><h2 class="serif">Cemetery map</h2><span class="gv-key"><i class="k-on"></i>Burial on record <i class="k-off"></i>No burial listed</span></div>${cemeterySvg(secs, { occupied, linkBase: cemUrl(c), cells: md.spaces.length <= 8000 })}<p class="gv-hint">Select a section to see who's buried there.</p></div>` : ''}
    <div class="gv-cols">
      <div><h2 class="serif">Browse by last name</h2><nav class="gv-az" aria-label="Last names by letter">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((L) => (letters.has(L) ? `<a href="${cemUrl(c)}/browse/${L.toLowerCase()}">${L}</a>` : `<span>${L}</span>`)).join('')}</nav>
        ${Object.keys(secCounts).length ? `<h2 class="serif">Sections</h2><ul class="gv-secs">${Object.entries(secCounts).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([code, n]) => `<li><a href="${cemUrl(c)}/section/${encodeURIComponent(code.toLowerCase())}"><b>${esc(secName(code, names.get(code)))}</b><span>${n} ${n === 1 ? 'burial' : 'burials'}</span></a></li>`).join('')}</ul>` : ''}</div>
      <div>${c.address ? `<div class="gv-visit"><h2 class="serif">Visiting</h2><p>${esc(c.address)}</p><a class="btn line" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name + ', ' + c.address)}" rel="noopener" target="_blank">Directions</a></div>` : ''}
        ${dir ? `<p class="gv-src" style="margin:0 0 18px"><a href="/cemeteries/michigan/${dir.county_slug}/${dir.slug}">Location, directions and nearby cemeteries</a> · <a href="/cemeteries/michigan/${dir.county_slug}">All ${esc(dir.county)} County cemeteries</a></p>` : ''}
        ${c.inquiries ? `<form class="gv-ask" id="contact" method="post" action="${cemUrl(c)}/contact"><h2 class="serif">Contact the cemetery office</h2>
          ${sent ? '<p class="gv-ok" role="status">Sent. The office will reply by email.</p>' : '<p>Questions about a burial record, or about buying a grave? Your message goes straight to the office.</p>'}
          <label>What's it about?<select name="topic">${[['plot', 'Buying a grave or niche'], ['record', 'A burial record'], ['correction', 'A correction to a record'], ['other', 'Something else']].map(([v, t]) => `<option value="${v}"${v === topic ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
          <div class="gv-2"><label>Your name<input name="name" required maxlength="80" autocomplete="name"></label><label>Email<input name="email" type="email" required maxlength="160" autocomplete="email"></label></div>
          <label>Phone (optional)<input name="phone" maxlength="30" autocomplete="tel"></label>
          <label>Message<textarea name="message" rows="4" required maxlength="3000">${ref ? esc(`About the record for ${ref}: `) : ''}</textarea></label>
          <input class="gv-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><input type="hidden" name="ref" value="${esc(ref)}"><button class="btn pri" type="submit">Send to the office</button></form>` : ''}
      </div>
    </div>
    ${forCemeteries}
  </div></section>${sent ? `<script>window.gtag&&gtag('event','generate_lead',{method:'cemetery contact',cemetery:${JSON.stringify(c.slug)}})</script>` : ''}`;
  const lds = [crumbLd([['/graves', 'Find a grave'], [cemUrl(c), c.name]]), { '@context': 'https://schema.org', '@type': 'Cemetery', name: c.name, url: SITE + cemUrl(c), address: { '@type': 'PostalAddress', streetAddress: c.address || undefined, addressLocality: c.city || undefined, addressRegion: c.state || undefined, addressCountry: 'US' } }];
  return page({ title: `${title}: Burial Records and Grave Locator | Yewkeep`, description: `Search ${rows.length.toLocaleString('en-US')} burial records at ${c.name}${where ? ` in ${where}` : ''}. Find a grave by name and see where it is on the cemetery map.`, canonical: SITE + cemUrl(c), robots: c.demo ? 'noindex,follow' : 'index,follow', head: ld(lds), body });
}

async function listPage(db, c, { kind, key }) {
  const all = await burials(db, c);
  const names = new Map((await db.prepare('SELECT name, display_name FROM sections WHERE cemetery_id = ?').bind(c.id).all()).results.map((l) => [l.name, l.display_name]));
  let rows, heading, crumb, desc;
  if (kind === 'letter') {
    const L = key.toUpperCase(); rows = all.filter((r) => (surnameOf(r.name)[0] || '').toUpperCase() === L).sort((a, b) => surnameOf(a.name).localeCompare(surnameOf(b.name)) || a.name.localeCompare(b.name));
    heading = `Last names starting with ${L}`; crumb = `Last names: ${L}`; desc = `Burial records at ${c.name} for last names starting with ${L}: names, dates and grave locations.`;
  } else {
    const code = key.toUpperCase(); rows = all.filter((r) => r.section_code === code).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const nm = secName(code, names.get(code)); heading = nm; crumb = nm; desc = `Burials in ${nm} at ${c.name}: names, dates and the grave for each one.`;
  }
  if (!rows.length) return null;
  await hit(db, c.id, 'view');
  let map = '';
  if (kind === 'section' && c.show_map) {
    const md = await mapData(db, c), secs = layoutFor(md.spaces.filter((s) => (s.section || s.label.split('-')[0]).toUpperCase() === key.toUpperCase()), md.layout);
    const occupied = new Set(rows.map((r) => r.space_id)); map = secs.length ? `<div class="gv-mapcard">${cemeterySvg(secs, { occupied })}</div>` : '';
  }
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/graves', 'Find a grave'], [cemUrl(c), c.name], ['', crumb]])}<h1 class="serif">${esc(heading)}</h1><p class="sub">${rows.length} ${rows.length === 1 ? 'burial' : 'burials'} at ${esc(c.name)}.</p>${searchForm('', c)}</div></section>
  <section class="band gv-band"><div class="wrap">${demoNote(c)}${map}
    ${kind === 'letter' ? `<nav class="gv-az sm" aria-label="Other letters">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((x) => (x === key.toUpperCase() ? `<b>${x}</b>` : `<a href="${cemUrl(c)}/browse/${x.toLowerCase()}">${x}</a>`)).join('')}</nav>` : ''}
    <ul class="gv-list">${rows.map((r) => `<li class="gv-row"><a href="${cemUrl(c)}/${personSlug(r)}"><b>${esc(r.name)}</b><span>${esc(span(r))}</span></a><small>${esc(secName(r.section_code, names.get(r.section_code)))}${rowOf(r) ? `, row ${esc(rowOf(r))}` : ''}${graveOf(r) ? `, grave ${esc(graveOf(r))}` : ''}</small></li>`).join('')}</ul>
  </div></section>`;
  const path = kind === 'letter' ? `${cemUrl(c)}/browse/${key.toLowerCase()}` : `${cemUrl(c)}/section/${encodeURIComponent(key.toLowerCase())}`;
  return page({ title: `${heading}: ${c.name} Burial Records | Yewkeep`, description: desc, canonical: SITE + path, robots: c.demo ? 'noindex,follow' : 'index,follow', head: ld([crumbLd([['/graves', 'Find a grave'], [cemUrl(c), c.name], [path, crumb]])]), body });
}

async function personPage(db, c, slugPart) {
  const id8 = (slugPart.match(/([0-9a-f]{8})$/) || [])[1]; if (!id8) return null;
  const rows = await burials(db, c, 'AND i.id LIKE ?', [id8 + '%'], 2);
  const p = rows[0]; if (!p) return null;
  const canonical = `${cemUrl(c)}/${personSlug(p)}`;
  if (slugPart !== personSlug(p)) return Response.redirect(SITE + canonical, 301);
  await hit(db, c.id, 'view');
  const [md, same, kin, occ] = await Promise.all([c.show_map ? mapData(db, c) : null, burials(db, c, 'AND i.space_id = ? AND i.id != ?', [p.space_id, p.id], 10), burials(db, c, 'AND lower(i.name) LIKE ? AND i.id != ?', ['%' + surnameOf(p.name).toLowerCase(), p.id], 13),
    db.prepare(`SELECT DISTINCT i.space_id FROM interments i JOIN spaces s ON s.id = i.space_id JOIN cemeteries c ON c.id = s.cemetery_id WHERE c.id = ? AND ${VISIBLE}`).bind(c.id).all()]);
  const secDisplay = md ? (md.layout.find((l) => l.name === p.section_code) || {}).display_name : null;
  const sec = secName(p.section_code, secDisplay);
  const loc = [sec, rowOf(p) ? `Row ${rowOf(p)}` : '', graveOf(p) ? `Grave ${graveOf(p)}` : ''].filter(Boolean).join(', ');
  let maps = '';
  if (md && md.spaces.length) {
    const secs = layoutFor(md.spaces, md.layout), mine = secs.filter((s) => s.code === p.section_code), occupied = new Set(occ.results.map((r) => r.space_id));
    maps = `<div class="gv-maps"><figure class="gv-mapcard"><figcaption>Where ${esc(sec)} is in the cemetery</figcaption>${cemeterySvg(secs, { occupied: new Set(), target: { sec: p.section_code, id: p.space_id }, cells: false })}</figure>
      ${mine.length ? `<figure class="gv-mapcard zoom"><figcaption>The grave in ${esc(sec)} <span class="gv-key"><i class="k-me"></i>This grave <i class="k-on"></i>Other burials</span></figcaption>${cemeterySvg(mine.map((s) => ({ ...s, x: 40, y: 40 })), { occupied, target: { sec: p.section_code, id: p.space_id } })}</figure>` : ''}</div>`;
  }
  const facts = [['Born', fmtDate(p.born)], ['Died', fmtDate(p.died)], ['Buried', fmtDate(p.interred_on)], ['Cemetery', `<a href="${cemUrl(c)}">${esc(c.name)}</a>${c.city ? `, ${esc(c.city)}` : ''}${c.state ? `, ${esc(c.state)}` : ''}`, true], ['Location', loc], ['Grave ID', p.label]].filter(([, v]) => v);
  const kinList = kin.filter((k) => surnameOf(k.name).toLowerCase() === surnameOf(p.name).toLowerCase()).slice(0, 12);
  const body = `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/graves', 'Find a grave'], [cemUrl(c), c.name], [`${cemUrl(c)}/section/${encodeURIComponent(p.section_code.toLowerCase())}`, sec], ['', p.name]])}
    <h1 class="serif">${esc(p.name)}</h1><p class="sub">${esc(span(p) ? span(p) + '. ' : '')}Buried at ${esc(c.name)}${c.city ? `, ${esc(c.city)}` : ''}${c.state ? `, ${esc(STATES[c.state] || c.state)}` : ''}.</p></div></section>
  <section class="band gv-band"><div class="wrap">${demoNote(c)}
    <div class="gv-person">
      <div class="gv-facts"><dl>${facts.map(([k, v, raw]) => `<dt>${k}</dt><dd>${raw ? v : esc(v)}</dd>`).join('')}</dl>
        <div class="gv-acts">${c.address ? `<a class="btn pri" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name + ', ' + c.address)}" target="_blank" rel="noopener">Directions to the cemetery</a>` : ''}<button class="btn line" type="button" onclick="navigator.clipboard&&navigator.clipboard.writeText(location.href).then(()=>{this.textContent='Link copied'})">Copy link</button></div>
        <p class="gv-src">Record published by ${esc(c.org_name)}.${c.inquiries ? ` Something wrong? <a href="${cemUrl(c)}?topic=correction&amp;ref=${encodeURIComponent(p.name + ' (' + p.label + ')')}#contact">Ask the office to correct it</a>.` : ''}</p></div>
      ${maps}
    </div>
    ${same.length ? `<h2 class="serif">Also in this grave</h2><ul class="gv-list">${same.map((r) => `<li class="gv-row"><a href="${cemUrl(c)}/${personSlug(r)}"><b>${esc(r.name)}</b><span>${esc(span(r))}</span></a></li>`).join('')}</ul>` : ''}
    ${kinList.length ? `<h2 class="serif">Others named ${esc(surnameOf(p.name))} at ${esc(c.name)}</h2><ul class="gv-list">${kinList.map((r) => `<li class="gv-row"><a href="${cemUrl(c)}/${personSlug(r)}"><b>${esc(r.name)}</b><span>${esc(span(r))}</span></a><small>${esc(r.label)}</small></li>`).join('')}</ul>` : ''}
    ${forCemeteries}
  </div></section><script>window.gtag&&gtag('event','grave_view',{cemetery:${JSON.stringify(c.slug)}})</script>`;
  const person = { '@context': 'https://schema.org', '@type': 'Person', name: p.name, birthDate: isoDate(p.born), deathDate: isoDate(p.died), url: SITE + canonical, description: `Buried at ${c.name}${c.city ? ', ' + c.city : ''}${c.state ? ', ' + c.state : ''}. ${loc}.` };
  return page({ title: `${p.name}${span(p) ? ` (${span(p)})` : ''}: Grave at ${c.name}${c.city ? `, ${c.city}` : ''} | Yewkeep`, description: `${p.name}${span(p) ? `, ${span(p)}` : ''}, is buried at ${c.name}${c.city ? ` in ${c.city}` : ''}${c.state ? `, ${STATES[c.state] || c.state}` : ''}: ${loc}. See the grave on the cemetery map.`,
    canonical: SITE + canonical, robots: c.demo ? 'noindex,follow' : 'index,follow', head: ld([crumbLd([['/graves', 'Find a grave'], [cemUrl(c), c.name], [canonical, p.name]]), person]), body });
}

function embedPage(c, q, rows) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Search ${esc(c.name)} burial records</title><meta name="robots" content="noindex">
<style>*{box-sizing:border-box}body{margin:0;font:15px/1.45 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#14241D;background:#fff}form{display:flex;gap:8px;padding:12px}input{flex:1;min-height:44px;border:1.5px solid #E7DDCC;border-radius:10px;padding:0 12px;font:inherit}button{min-height:44px;border:0;border-radius:10px;background:#A43A30;color:#fff;font-weight:700;padding:0 16px;cursor:pointer}ul{list-style:none;margin:0;padding:0 12px}li{border-top:1px solid #EFE8DA;padding:10px 0}a{color:#0B3A2C;text-decoration:none}li a b{display:block}li small{color:#56635A}p{margin:8px 12px;color:#56635A}.by{font-size:12.5px;padding:8px 12px 12px}.by a{color:#56635A;text-decoration:underline}</style></head>
<body><form method="get"><input name="q" value="${esc(q)}" placeholder="Search ${esc(c.name)} by name" aria-label="Name" minlength="2" required><button>Search</button></form>
${q ? (rows.length ? `<ul>${rows.map((r) => `<li><a href="${SITE}${cemUrl(c)}/${personSlug(r)}" target="_blank" rel="noopener"><b>${esc(r.name)}</b></a><small>${esc(span(r))} · Grave ${esc(r.label)}</small></li>`).join('')}</ul>` : `<p>No records match “${esc(q)}”.</p>`) : `<p>Search ${esc(c.name)}'s burial records by name.</p>`}
<p class="by"><a href="${SITE}${cemUrl(c)}" target="_blank" rel="noopener">All ${esc(c.name)} records and map</a> · Grave search by <a href="${SITE}/features/public-grave-search" target="_blank" rel="noopener">Yewkeep</a></p></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

async function sitemap(db) {
  const cems = (await db.prepare('SELECT id, slug, public_since FROM cemeteries WHERE public = 1 AND demo = 0').all()).results;
  const urls = [`${SITE}/graves`];
  for (const c of cems) {
    urls.push(SITE + cemUrl(c));
    const vis = (await db.prepare(`SELECT i.id, i.name, i.born, i.died, UPPER(COALESCE(s.section, substr(s.label, 1, instr(s.label || '-', '-') - 1))) AS section_code FROM interments i JOIN spaces s ON s.id = i.space_id JOIN cemeteries c ON c.id = s.cemetery_id WHERE c.id = ? AND ${VISIBLE} LIMIT 45000`).bind(c.id).all()).results;
    const letters = new Set(vis.map((r) => (surnameOf(r.name)[0] || '').toLowerCase()).filter((l) => /[a-z]/.test(l)));
    letters.forEach((l) => urls.push(`${SITE}${cemUrl(c)}/browse/${l}`));
    new Set(vis.map((r) => r.section_code)).forEach((s) => urls.push(`${SITE}${cemUrl(c)}/section/${encodeURIComponent(s.toLowerCase())}`));
    vis.forEach((r) => urls.push(`${SITE}${cemUrl(c)}/${personSlug(r)}`));
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.slice(0, 50000).map((u) => `<url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

async function contact(req, env, c) {
  const db = env.DB, f = Object.fromEntries((await req.formData()).entries()), back = (q) => Response.redirect(`${SITE}${cemUrl(c)}?${q}#contact`, 303);
  if (f.website) return back('sent=1'); // honeypot: pretend it worked
  if (c.demo) return back('sent=1'); // example cemetery: nothing to deliver
  const email = String(f.email || '').trim().toLowerCase().slice(0, 160), name = String(f.name || '').trim().slice(0, 80), msg = String(f.message || '').trim().slice(0, 3000);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !msg || !c.inquiries) return back('error=1');
  if (await limited(db, await ipKey(req, 'inq:'), 5)) return back('sent=1');
  const topics = { plot: 'Buying a grave or niche', record: 'A burial record', correction: 'A correction to a record', other: 'Something else' }, topic = topics[f.topic] || topics.other;
  await db.prepare('INSERT INTO inquiries (id, org_id, cemetery_id, name, email, phone, topic, message, page) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), c.org_id, c.id, name, email, String(f.phone || '').slice(0, 30), topic, msg, req.headers.get('referer') || '').run();
  await db.prepare('INSERT INTO events (org_id, actor, entity, entity_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(c.org_id, 'Website visitor', 'inquiry', c.id, 'received', `${name || email} asked about ${topic.toLowerCase()} from the public grave search page`).run();
  const admins = (await db.prepare("SELECT email, name FROM users WHERE org_id = ? AND role = 'admin'").bind(c.org_id).all()).results;
  for (const a of admins) await sendMail(env, { to: { email: a.email, name: a.name }, replyTo: { email, name: name || email }, fromName: 'Yewkeep grave search',
    subject: `${topic}: message from ${name || email}`, heading: `A visitor wrote to ${c.name}`,
    paras: [`${name || 'Someone'} sent this from your public grave search page.`, `Topic: ${topic}`, msg, ...(f.phone ? [`Phone: ${String(f.phone).slice(0, 30)}`] : [])],
    small: ['Reply to this email to answer them directly.'], reason: `Sent because ${c.name} accepts messages on its Yewkeep grave search page. You can turn this off in Yewkeep under Grave search.` });
  return back('sent=1');
}

async function requestCemetery(req, env) {
  const db = env.DB, f = Object.fromEntries((await req.formData()).entries()), back = Response.redirect(`${SITE}/graves?asked=1#ask`, 303);
  if (f.website) return back;
  const email = String(f.email || '').trim().toLowerCase().slice(0, 160), cem = String(f.cemetery || '').trim().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !cem) return Response.redirect(`${SITE}/graves#ask`, 303);
  if (await limited(db, await ipKey(req, 'req:'), 5)) return back;
  const where = [String(f.town || '').slice(0, 80), String(f.state || '').slice(0, 2)].filter(Boolean).join(', ');
  await db.prepare('INSERT INTO leads (id, email, name, question, transcript, page) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), email, '', `[cemetery request] ${cem}${where ? ', ' + where : ''}`, '', `${SITE}/graves`).run();
  await notify(env, `Grave search request: ${cem}${where ? ', ' + where : ''}`, `${email} is looking for graves at ${cem}${where ? ' (' + where + ')' : ''} and asked us to get that cemetery online.\n\nThat's a warm lead: the family is waiting, and the cemetery office may be getting calls about it.\n\nReply to this email to reach the family.`, email);
  return back;
}

export async function publicSite(req, env, url) {
  const db = env.DB, path = url.pathname.replace(/\/+$/, '') || '/graves';
  if (url.pathname !== '/graves' && url.pathname.endsWith('/') && req.method === 'GET') return Response.redirect(SITE + path + url.search, 301);
  if (path === '/graves' && req.method === 'GET') return hub(db, url);
  if (path === '/graves/search') return search(db, url);
  if (path === '/graves/sitemap.xml') return sitemap(db);
  if (path === '/graves/request' && req.method === 'POST') return requestCemetery(req, env);
  const m = path.match(/^\/graves\/([a-z0-9-]+)(?:\/(.+))?$/);
  const c = m ? await loadCemetery(db, m[1]) : null;
  if (!c) return page({ status: 404, title: 'Cemetery not found | Yewkeep', description: '', robots: 'noindex', canonical: SITE + '/graves', body: `<section class="ph gv-hero sm"><div class="wrap"><h1 class="serif">We couldn't find that page</h1><p class="sub">The cemetery may have taken its records offline, or the link is wrong.</p>${searchForm('', null, true)}</div></section>` });
  const rest = m[2] || '';
  if (!rest) return cemeteryPage(db, c, url);
  if (rest === 'contact' && req.method === 'POST') return contact(req, env, c);
  if (rest === 'embed') {
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 80), tokens = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4);
    const rows = q.length >= 2 ? await burials(db, c, 'AND ' + tokens.map(() => 'lower(i.name) LIKE ?').join(' AND '), tokens.map((t) => `%${t}%`), 50) : [];
    if (q) await hit(db, c.id, 'search');
    return embedPage(c, q, rows);
  }
  let r = null, mm;
  if ((mm = rest.match(/^browse\/([a-z])$/))) r = await listPage(db, c, { kind: 'letter', key: mm[1] });
  else if ((mm = rest.match(/^section\/([^/]+)$/))) r = await listPage(db, c, { kind: 'section', key: decodeURIComponent(mm[1]) });
  else if (/^[a-z0-9-]+$/.test(rest)) r = await personPage(db, c, rest);
  return r || page({ status: 404, title: 'Record not found | Yewkeep', description: '', robots: 'noindex', canonical: SITE + cemUrl(c), body: `<section class="ph gv-hero sm"><div class="wrap">${crumbs([['/graves', 'Find a grave'], [cemUrl(c), c.name], ['', 'Not found']])}<h1 class="serif">That record isn't available</h1><p class="sub">The office may have hidden it or moved it. Search ${esc(c.name)} instead.</p>${searchForm('', c)}</div></section>` });
}

/* ---------- office settings (app API) ---------- */
export async function publicAdminApi(p, m, body, ctx) {
  if (!/^\/(public|interments)/.test(p)) return null;
  const { db, u, J, err, log } = ctx;
  if (u.role === 'crew') return err('Only the office can change grave search.', 403);
  let mm;
  if ((mm = p.match(/^\/interments\/([\w-]+)\/hidden$/)) && m === 'POST') {
    const r = await db.prepare('UPDATE interments SET hidden = ? WHERE id = ? AND org_id = ?').bind(body.hidden ? 1 : 0, mm[1], u.org_id).run();
    if (!r.meta.changes) return err('That burial wasn\'t found.', 404);
    const row = await db.prepare('SELECT name FROM interments WHERE id = ?').bind(mm[1]).first();
    await log('interment', mm[1], body.hidden ? 'hidden' : 'shown', `${row?.name || 'A burial'} ${body.hidden ? 'hidden from' : 'shown in'} public grave search`);
    return J({ ok: true });
  }
  if (p === '/public/directory' && m === 'POST') return J({ matches: await directoryLookup(db, body.q) });
  if (p === '/public' && m === 'GET') {
    const cems = (await db.prepare('SELECT id, name, slug, city, county, state, address, about, public, public_since, hide_recent_days, show_map, inquiries, gnis_id FROM cemeteries WHERE org_id = ? ORDER BY created_at').bind(u.org_id).all()).results;
    for (const c of cems) {
      const counts = await db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN i.hidden = 1 THEN 1 ELSE 0 END) AS hidden, SUM(CASE WHEN COALESCE(i.source, '') = 'Sample data' THEN 1 ELSE 0 END) AS sample,
        SUM(CASE WHEN ${VISIBLE} THEN 1 ELSE 0 END) AS visible FROM interments i JOIN spaces s ON s.id = i.space_id JOIN cemeteries c ON c.id = s.cemetery_id WHERE c.id = ?`).bind(c.id).first();
      const hits = (await db.prepare("SELECT kind, SUM(n) AS n FROM public_hits WHERE cemetery_id = ? AND day >= date('now', '-30 days') GROUP BY kind").bind(c.id).all()).results;
      const inq = (await db.prepare("SELECT COUNT(*) AS n FROM inquiries WHERE cemetery_id = ? AND created_at >= datetime('now', '-30 days')").bind(c.id).first()).n;
      const dir = c.gnis_id ? await db.prepare('SELECT gnis_id, name, township, county, slug, county_slug FROM directory WHERE gnis_id = ?').bind(c.gnis_id).first() : null;
      Object.assign(c, { dir: dir ? { ...dir, url: `${SITE}/cemeteries/michigan/${dir.county_slug}/${dir.slug}` } : null, counts, views: hits.find((h) => h.kind === 'view')?.n || 0, searches: hits.find((h) => h.kind === 'search')?.n || 0, inquiries30: inq, url: c.slug ? `${SITE}/graves/${c.slug}` : null });
    }
    return J({ cemeteries: cems, states: STATES });
  }
  if (p === '/public' && m === 'POST') {
    const c = await db.prepare('SELECT * FROM cemeteries WHERE id = ? AND org_id = ?').bind(body.id, u.org_id).first();
    if (!c) return err('That cemetery wasn\'t found.', 404);
    const t = (v, n) => String(v ?? '').trim().slice(0, n);
    const name = t(body.name, 120) || c.name, city = t(body.city, 80), state = STATES[String(body.state || '').toUpperCase()] ? String(body.state).toUpperCase() : '', county = t(body.county, 80).replace(/\s+county$/i, '');
    const turningOn = !!body.public && !c.public;
    if (body.public && (!city || !state)) return err('Add the town and state so families can tell which cemetery this is.');
    let slug = c.slug;
    if (!slug || body.reslug) {
      const base = slugify([name, city, state].filter(Boolean).join(' ')) || 'cemetery'; slug = base; let n = 2;
      while (await db.prepare('SELECT 1 FROM cemeteries WHERE slug = ? AND id != ?').bind(slug, c.id).first()) slug = `${base}-${n++}`;
    }
    const hide = [0, 30, 90, 365].includes(+body.hide_recent_days) ? +body.hide_recent_days : 0;
    let gnis = c.gnis_id;
    if (body.gnis_id !== undefined) gnis = body.gnis_id ? ((await db.prepare('SELECT gnis_id FROM directory WHERE gnis_id = ?').bind(+body.gnis_id).first())?.gnis_id ?? c.gnis_id) : null;
    await db.prepare(`UPDATE cemeteries SET name = ?, city = ?, county = ?, state = ?, address = ?, about = ?, slug = ?, public = ?, public_since = CASE WHEN ? THEN datetime('now') ELSE public_since END, hide_recent_days = ?, show_map = ?, inquiries = ?, gnis_id = ? WHERE id = ?`)
      .bind(name, city || null, county || null, state || null, t(body.address, 160) || null, t(body.about, 600) || null, slug, body.public ? 1 : 0, turningOn ? 1 : 0, hide, body.show_map === false ? 0 : 1, body.inquiries === false ? 0 : 1, gnis, c.id).run();
    await log('public', c.id, body.public ? (turningOn ? 'published' : 'updated') : (c.public ? 'unpublished' : 'updated'), body.public ? (turningOn ? `${name} burial records published at yewkeep.com/graves/${slug}` : `Grave search settings updated for ${name}`) : c.public ? `${name} taken off public grave search` : `Grave search settings saved for ${name}`);
    return J({ ok: true, slug, url: `${SITE}/graves/${slug}`, published: !!body.public, turned_on: turningOn });
  }
  return null;
}
