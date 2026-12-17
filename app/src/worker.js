// Cemetery operations app: JSON API on Cloudflare Workers + D1. Static UI is served from ./public.
import { billingApi, webhook, access, VOLUNTEER_LIMIT, PLANS, cemeteryLimit } from './billing.js';
import { chatApi, notify } from './chat.js';
import { paymentsApi, connectWebhook } from './payments.js';
import { sendMail, makeToken, useToken, tokenHash } from './mail.js';
import { startChallenge, finishChallenge, twoStepApi } from './twostep.js';
import { publicSite, publicAdminApi } from './public.js';
import { directorySite } from './directory.js';
import { partnerApi, cemeteryPartnersApi, notifyDecision, SERVICES } from './partners.js';
const J = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
const err = (msg, status = 400) => J({ error: msg }, status);
const uid = () => crypto.randomUUID();
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const clean = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const STATUSES = ['available', 'rights', 'interred', 'unknown'];

async function hashPw(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256));
}
function cookie(token, maxAge = 2592000) {
  return `sid=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
async function newSession(db, userId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const exp = new Date(Date.now() + 30 * 864e5).toISOString();
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, userId, exp).run();
  return token;
}
async function currentUser(req, db) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)sid=([a-f0-9]{64})/);
  if (!m) return null;
  return db.prepare(`SELECT u.id, u.org_id, u.name, u.email, u.role, u.pw_set, u.last_seen_at, s.token AS sid, (u.totp_secret IS NOT NULL) AS two_step, o.name AS org_name, o.plan, o.trial_ends, o.type AS org_type
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN orgs o ON o.id = u.org_id
    WHERE s.token = ? AND s.expires_at > ?`).bind(m[1], new Date().toISOString()).first();
}
const log = (db, u, entity, id, action, detail = '') =>
  db.prepare('INSERT INTO events (org_id, actor, entity, entity_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(u.org_id, u.name, entity, id, action, detail).run();
// A sample grave someone edits becomes their own record: it keeps their changes when the sample is removed.
// The guard on source makes this a no-op for graves that aren't (or are no longer) sample data.
const adoptSample = (db, u, id) =>
  db.prepare("UPDATE spaces SET source = ?, from_sample = 1 WHERE id = ? AND source = 'Sample data'").bind(`Edited by ${u.name}, started as sample data`, id);

// A new user who sets their own password from an emailed link. Returns the link token.
async function makeInvitedUser(db, orgId, email, name, role) {
  const id = uid(), salt = uid();
  await db.prepare('INSERT INTO users (id, org_id, email, name, role, pw_hash, pw_salt, invite_pending, pw_set) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)').bind(id, orgId, email, name, role, await hashPw(uid() + uid(), salt), salt).run();
  return makeToken(db, id, 'invite', 24 * 7);
}

// True when a funeral home named someone who shares no name with the register's rights holder.
const namesDiffer = (given, onFile) => { if (!given) return false; const w = (x) => String(x).toLowerCase().match(/[a-z]{3,}/g) || []; const f = new Set(w(onFile).filter((x) => !['family', 'the', 'and', 'estate'].includes(x))); return !w(given).some((x) => f.has(x)); };

async function firstCemetery(db, u) {
  return db.prepare('SELECT id, name FROM cemeteries WHERE org_id = ? ORDER BY created_at LIMIT 1').bind(u.org_id).first();
}
// Every cemetery in the account, oldest first, with what the office needs to pick between them.
async function cemeteriesOf(db, orgId) {
  return (await db.prepare(`SELECT c.id, c.name, c.city, c.state, c.public, c.cert_next, c.cert_terms,
      (SELECT COUNT(*) FROM spaces s WHERE s.cemetery_id = c.id) AS spaces,
      (SELECT COUNT(*) FROM requests r WHERE r.cemetery_id = c.id AND r.status = 'new') AS new_requests
    FROM cemeteries c WHERE c.org_id = ? AND c.demo = 0 ORDER BY c.created_at, c.rowid`).bind(orgId).all()).results;
}
// "b 5 10", "B/5/10" and "B-05-10" are the same space: split, pad numbers, join with dashes.
function normLabel(v) {
  return clean(v, 40).toUpperCase().split(/[\s\-\/.,_#:]+/).filter(Boolean).map((x) => (/^\d+$/.test(x) ? x.padStart(2, '0') : x)).join('-');
}
async function spaceByLabel(db, u, cem, label) {
  return db.prepare('SELECT * FROM spaces WHERE org_id = ? AND cemetery_id = ? AND label = ?').bind(u.org_id, cem, normLabel(label)).first();
}
function labelOf(r) {
  if (r.label) return normLabel(r.label);
  const parts = [r.section, r.lot, r.space].map((x) => clean(x, 12)).filter(Boolean);
  return parts.length >= 2 ? normLabel(parts.join('-')) : '';
}
const KINDS = ['church', 'township', 'city', 'association', 'private', 'other'];
const SOURCES = ['spreadsheet', 'paper', 'software', 'fresh'];
const KIND_LABEL = { church: 'Church cemetery', township: 'Township or village', city: 'City or county', association: 'Cemetery association', private: 'Family or private', other: 'Something else' };
const SOURCE_LABEL = { spreadsheet: 'A spreadsheet', paper: 'Paper ledgers or cards', software: 'Another program', fresh: 'Starting from scratch' };

// Tells the Yewkeep team about every new account, with reply-to set to the new user.
async function notifySignup(env, s) {
  if (s.stage === 'started') return notify(env, `New sign-up: ${s.email} (${PLANS[s.plan].name}${s.trial ? ' trial' : ', free'})`,
    [`${s.email} just started a Yewkeep account with their email.`, '',
      `Plan: ${PLANS[s.plan].name}${s.trial ? `, 30-day free trial to ${longDate(s.trial)}` : ' (free)'}`, 'They\'re answering the setup questions next. A second email follows when they finish or skip them.',
      '', 'Reply to this email to write to them directly.'].join('\n'), s.email);
  const lines = s.funeralHome
    ? [`${s.name} <${s.email}> just created a free funeral home account.`, '',
      `Funeral home: ${s.firm}`, `Where: ${[s.city, s.state].filter(Boolean).join(', ') || '(not given)'}`, `Phone: ${s.phone || '(not given)'}`]
    : [`${s.name} <${s.email}> just created a Yewkeep account.`, '',
      `Organization: ${s.org}`, `Cemetery: ${s.cemetery}`, `Kind: ${KIND_LABEL[s.kind] || '(not given)'}`,
      `Plan: ${PLANS[s.plan].name}${s.trial ? `, 30-day free trial to ${longDate(s.trial)}, ${s.interval === 'month' ? 'monthly' : 'yearly'} billing picked` : ' (free)'}`,
      `Size: ${s.size ? `about ${s.size.toLocaleString('en-US')} spaces` : '(not given)'}`, `Records today: ${SOURCE_LABEL[s.records] || '(not given)'}`,
      `Sample data: ${s.sample ? 'added' : 'not added'}`];
  if (s.stage === 'setup') lines[0] = `${s.name} <${s.email}> ${s.skipped ? `skipped the setup questions at "${s.skippedAt || 'start'}"` : 'finished the setup questions'}.`;
  const subject = s.funeralHome ? `New funeral home sign-up: ${s.firm}` : `${s.stage === 'setup' ? 'Set up' : 'New sign-up'}: ${s.org} (${PLANS[s.plan].name}${s.trial ? ' trial' : ', free'})`;
  return notify(env, subject, [...lines, '', 'Reply to this email to write to them directly.'].join('\n'), s.email);
}

const codeHash = (userId, code) => tokenHash(`${userId}:${String(code ?? '').replace(/\D/g, '')}`);
async function sendSignInLink(env, db, origin, user, { welcome = false } = {}) {
  const recent = (await db.prepare("SELECT COUNT(*) AS n FROM tokens WHERE user_id = ? AND kind = 'login' AND created_at > datetime('now', '-1 hour')").bind(user.id).first()).n;
  if (recent >= 5) return { ok: false, limited: true };
  const t = await makeToken(db, user.id, 'login', welcome ? 72 : 0.25);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
  await db.prepare('UPDATE tokens SET code_hash = ? WHERE token_hash = ?').bind(await codeHash(user.id, code), await tokenHash(t)).run();
  const url = `${origin}/#signin?t=${t}`;
  if (welcome) return sendMail(env, { to: { email: user.email, name: user.name }, subject: 'Welcome to Yewkeep: your sign-in link',
    heading: 'Welcome to Yewkeep', image: 'banner', preheader: 'Your account is ready. Here is how to get back in.',
    paras: ['Your account is ready, with a sample cemetery so you can try everything first.', 'There\'s no password to remember. The button below signs you back in once, any time in the next three days. After that, enter your email on the sign-in page and we\'ll send you a code.'],
    button: { label: 'Open Yewkeep', url },
    steps: [{ title: 'Bring in your records', text: 'Drop in a spreadsheet and Yewkeep matches the columns, or send us any file and we\'ll load it for you.' }, { title: 'Draw your sections on the map', text: 'Drag out each section and every grave gets an ID you can find in seconds.' }, { title: 'Invite your crew', text: 'Crew accounts are free and work on any phone.' }],
    small: ['Need a hand moving your records over? Reply to this email and a person will help, usually within a few hours.'], reason: 'You\'re getting this because you created a Yewkeep account with this email.' });
  return sendMail(env, { to: { email: user.email, name: user.name }, subject: `Your Yewkeep sign-in code: ${code}`, heading: 'Sign in to Yewkeep',
    paras: [`Your sign-in code is ${code.slice(0, 3)} ${code.slice(3)}. Enter it on the sign-in page, or use the button. Both work once, for 15 minutes.`],
    button: { label: 'Sign in to Yewkeep', url }, preheader: `Your code is ${code}`,
    small: ["If you didn't ask to sign in, you can ignore this email. Nobody can get in without it."], reason: 'Sent because someone asked to sign in to Yewkeep with this email.' });
}
// Spends a sign-in link, or a code typed with an email address. Returns the user id, or an error.
async function useSignIn(db, body) {
  if (body.token) { const t = await useToken(db, body.token, ['login']); return t ? { userId: t.user_id } : { error: 'That link has expired or was already used. Ask for a new one.', status: 410 }; }
  const user = await db.prepare('SELECT id FROM users WHERE email = ?').bind(clean(body.email, 120).toLowerCase()).first();
  const row = user && await db.prepare("SELECT token_hash, code_hash, tries FROM tokens WHERE user_id = ? AND kind = 'login' AND used_at IS NULL AND expires_at > datetime('now') AND code_hash IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
  if (!row) return { error: 'That code has expired. Ask for a new one.', status: 410 };
  if (row.tries >= 5) return { error: 'Too many tries. Ask for a new code.', status: 429 };
  if (row.code_hash !== await codeHash(user.id, body.code)) { await db.prepare('UPDATE tokens SET tries = tries + 1 WHERE token_hash = ?').bind(row.token_hash).run(); return { error: 'That code isn\'t right. Check the latest email from Yewkeep.', status: 401 }; }
  await db.prepare("UPDATE tokens SET used_at = datetime('now') WHERE token_hash = ?").bind(row.token_hash).run();
  return { userId: user.id };
}

async function seedSample(db, u, cem) {
  const first = ['Ruth', 'Walter', 'Harold', 'Edna', 'Frank', 'Marion', 'Lloyd', 'Irene', 'Clarence', 'Doris', 'Arthur', 'Hazel'];
  const last = ['Novak', 'Kowalski', 'Hartman', 'Brennan', 'Schultz', 'Fenwick', 'Marsh', 'Haas', 'Bauer', 'Dykstra'];
  const stmts = [];
  let n = 0;
  for (let lot = 1; lot <= 6; lot++) for (let sp = 1; sp <= 10; sp++) {
    n++;
    const id = uid(), label = `B-${String(lot).padStart(2, '0')}-${String(sp).padStart(2, '0')}`;
    const r = (n * 37 + 11) % 23, status = r < 11 ? 'interred' : r < 16 ? 'rights' : r < 20 ? 'available' : 'unknown';
    const fam = last[n % last.length];
    stmts.push(db.prepare('INSERT INTO spaces (id, org_id, cemetery_id, label, section, lot, space, status, capacity, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, u.org_id, cem, label, 'B', String(lot).padStart(2, '0'), String(sp).padStart(2, '0'), status, n % 5 === 0 ? 2 : 1, 'Sample data'));
    if (status === 'interred' || status === 'rights') stmts.push(db.prepare('INSERT INTO holders (id, org_id, space_id, name, since, source) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), u.org_id, id, `${first[(n + 3) % first.length]} ${fam}`, '1988-05-01', 'Sample data'));
    if (status === 'interred') stmts.push(db.prepare('INSERT INTO interments (id, org_id, space_id, name, born, died, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)').bind(uid(), u.org_id, id, `${first[n % first.length]} ${fam}`, String(1900 + (n * 7) % 60), String(1960 + (n * 5) % 60), `${1960 + (n * 5) % 60}-06-0${1 + (n % 8)}`, 'Sample data'));
  }
  // two more sections so the map has a shape: A west of B, C east of it
  for (const [sec, lots, per] of [['A', 5, 12], ['C', 4, 14]]) for (let lot = 1; lot <= lots; lot++) for (let sp = 1; sp <= per; sp++) {
    n++;
    const id = uid(), label = `${sec}-${String(lot).padStart(2, '0')}-${String(sp).padStart(2, '0')}`;
    const r = (n * 29 + 7) % 23, status = r < 10 ? 'interred' : r < 15 ? 'rights' : r < 21 ? 'available' : 'unknown';
    const fam = last[(n * 3) % last.length];
    stmts.push(db.prepare('INSERT INTO spaces (id, org_id, cemetery_id, label, section, lot, space, status, capacity, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, u.org_id, cem, label, sec, String(lot).padStart(2, '0'), String(sp).padStart(2, '0'), status, 1, 'Sample data'));
    if (status !== 'available' && status !== 'unknown') stmts.push(db.prepare('INSERT INTO holders (id, org_id, space_id, name, since, source) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), u.org_id, id, `${first[(n + 5) % first.length]} ${fam}`, '1975-04-01', 'Sample data'));
    if (status === 'interred') stmts.push(db.prepare('INSERT INTO interments (id, org_id, space_id, name, born, died, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)').bind(uid(), u.org_id, id, `${first[(n * 5) % first.length]} ${fam}`, String(1890 + (n * 7) % 50), String(1950 + (n * 3) % 70), `${1950 + (n * 3) % 70}-05-1${n % 9}`, 'Sample data'));
  }
  // one double-depth space with a holder and one burial, and a pending request for it
  stmts.push(db.prepare("UPDATE spaces SET status = 'interred', capacity = 2 WHERE cemetery_id = ? AND label = 'B-05-10'").bind(cem));
  await db.batch(stmts);
  const target = await spaceByLabel(db, u, cem, 'B-05-10');
  await db.batch([
    db.prepare('DELETE FROM holders WHERE space_id = ?').bind(target.id),
    db.prepare('DELETE FROM interments WHERE space_id = ?').bind(target.id),
    db.prepare('INSERT INTO holders (id, org_id, space_id, name, since, source) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), u.org_id, target.id, 'Margaret Ellison', '2011-03-02', 'Sample data'),
    db.prepare('INSERT INTO interments (id, org_id, space_id, name, born, died, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)').bind(uid(), u.org_id, target.id, 'Ruth A. Ellison', '1938', '2011', '2011-03-09', 'Sample data'),
    db.prepare('INSERT INTO requests (id, org_id, cemetery_id, space_id, from_name, deceased, requested_for, permit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(uid(), u.org_id, cem, target.id, 'Hartwell Funeral Home (sample)', 'Walter J. Ellison', new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) + 'T11:00', '', 'Family tent on the lane side.'),
  ]);
}

async function checks(db, u, r) {
  const sp = r.space_id ? await db.prepare('SELECT * FROM spaces WHERE id = ? AND org_id = ?').bind(r.space_id, u.org_id).first() : null;
  const used = sp ? (await db.prepare('SELECT COUNT(*) AS n FROM interments WHERE space_id = ?').bind(sp.id).first()).n : 0;
  const holder = sp ? await db.prepare('SELECT name FROM holders WHERE space_id = ? AND ended IS NULL ORDER BY since DESC LIMIT 1').bind(sp.id).first() : null;
  const clash = await db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE org_id = ? AND status = 'approved' AND id != ? AND substr(requested_for, 1, 13) = substr(?, 1, 13)`).bind(u.org_id, r.id, r.requested_for).first();
  return [
    { key: 'space', ok: !!sp, text: sp ? `${sp.label} found in the register` : 'Space not found in the register' },
    { key: 'known', ok: !!sp && sp.status !== 'unknown', text: sp && sp.status === 'unknown' ? 'Occupancy is unknown; resolve it before scheduling' : 'Occupancy is known' },
    { key: 'capacity', ok: !!sp && used < sp.capacity, text: sp ? `${used} of ${sp.capacity} levels used` : 'Capacity unknown' },
    { key: 'rights', ok: !!holder, text: holder ? `Rights holder on file: ${holder.name}${namesDiffer(r.rights_holder, holder.name) ? `. The funeral home wrote “${r.rights_holder}”, so confirm the family has the holder's permission` : ''}` : 'No rights holder on file' },
    { key: 'permit', ok: !!clean(r.permit), text: clean(r.permit) ? `Burial permit ${r.permit} recorded` : 'Burial permit not recorded yet' },
    { key: 'conflict', ok: clash.n === 0, text: clash.n === 0 ? 'Crew is free at that time' : 'Another approved burial is booked in the same hour' },
  ];
}

// List, add, rename and remove cemeteries in the account. Adding is limited by the plan: one cemetery on
// Volunteer and Cemetery, five on Township. Removing is only for a cemetery with nothing in it.
async function cemeteriesApi(p, m, body, { db, u, org, cems, J, err, log }) {
  const limit = cemeteryLimit(org);
  if (p === '/cemeteries' && m === 'GET') return J({ cemeteries: cems, limit });
  if (u.role !== 'admin') return err('Only an admin can add or change cemeteries.', 403);
  if (p === '/cemeteries' && m === 'POST') {
    const name = clean(body.name, 120);
    if (!name) return err('Enter the cemetery\'s name.');
    if (cems.length >= limit) return err(limit === 1 ? `Your ${PLANS[org.plan]?.name || ''} plan covers one cemetery. The Township plan covers up to five.`.replace('  ', ' ') : `Your plan covers up to ${limit} cemeteries. For more, ask us about the City and multi-site plan.`, 402);
    if (cems.some((c) => c.name.toLowerCase() === name.toLowerCase())) return err(`You already have a cemetery called ${name}.`, 409);
    const id = uid();
    await db.prepare('INSERT INTO cemeteries (id, org_id, name, city, state) VALUES (?, ?, ?, ?, ?)').bind(id, org.id, name, clean(body.city, 80) || null, clean(body.state, 2).toUpperCase() || null).run();
    await log('cemetery', id, 'added', `${name} added to ${org.name}`);
    return J({ cemetery: { id, name }, count: cems.length + 1, limit });
  }
  const mm = p.match(/^\/cemeteries\/([\w-]+)$/), c = mm && cems.find((x) => x.id === mm[1]);
  if (!c) return err('That cemetery wasn\'t found.', 404);
  if (m === 'PATCH') {
    const name = clean(body.name, 120);
    if (!name) return err('Enter the cemetery\'s name.');
    await db.prepare('UPDATE cemeteries SET name = ? WHERE id = ? AND org_id = ?').bind(name, c.id, org.id).run();
    await log('cemetery', c.id, 'renamed', `${c.name} renamed to ${name}`);
    return J({ ok: true });
  }
  if (m === 'DELETE') {
    if (cems.length < 2) return err('An account needs at least one cemetery.');
    const used = await db.prepare('SELECT (SELECT COUNT(*) FROM spaces WHERE cemetery_id = ?) + (SELECT COUNT(*) FROM requests WHERE cemetery_id = ?) + (SELECT COUNT(*) FROM work_orders WHERE cemetery_id = ?) AS n').bind(c.id, c.id, c.id).first();
    if (used.n) return err(`${c.name} has records in it, so it can\'t be removed. Export them first, or ask us to help.`, 409);
    await db.batch([db.prepare('DELETE FROM sections WHERE cemetery_id = ?').bind(c.id), db.prepare('DELETE FROM cemeteries WHERE id = ? AND org_id = ?').bind(c.id, org.id)]);
    await log('cemetery', c.id, 'removed', `${c.name} removed from ${org.name}`);
    return J({ ok: true });
  }
  return err('Not found.', 404);
}

// Certificates of burial rights. POST issues one to the grave's current rights holders (the next number in
// that cemetery's sequence, or a number from a paper certificate already issued); GET .html prints it.
const CERT_TERMS = 'This certificate grants the right of interment only. It does not convey title to the land. The right is subject to the rules and regulations of the cemetery, as they are now or as they may be amended. A transfer is valid only when the cemetery office records it.';
const he = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const longDate = (d) => (d ? new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const andList = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
async function certificate(spaceId, html, { db, u, m, body, isCrew, J, err }) {
  if (isCrew) return err('Only office staff can issue certificates.', 403);
  const sp = await db.prepare('SELECT s.*, c.name AS cemetery, c.city, c.state, c.cert_next, c.cert_terms, o.name AS org FROM spaces s JOIN cemeteries c ON c.id = s.cemetery_id JOIN orgs o ON o.id = s.org_id WHERE s.id = ? AND s.org_id = ?').bind(spaceId, u.org_id).first();
  if (!sp) return err('Space not found.', 404);
  const holders = (await db.prepare('SELECT id, name, since, certificate, certificate_on FROM holders WHERE space_id = ? AND ended IS NULL ORDER BY since, rowid').bind(sp.id).all()).results;
  if (!holders.length) return err(`${sp.label} has no current rights holder, so there's nothing to certify. Record the rights holder first.`);
  if (html && m === 'GET') {
    const cert = holders.find((h) => h.certificate);
    if (!cert) return err('Issue the certificate before printing it.', 404);
    const names = holders.filter((h) => h.certificate === cert.certificate).map((h) => h.name);
    const since = holders.map((h) => h.since).filter(Boolean).sort()[0];
    const place = [sp.city, sp.state].filter(Boolean).join(', ');
    const cell = (k, v) => (v ? `<div><span>${k}</span><b>${he(v)}</b></div>` : '');
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Certificate ${he(cert.certificate)}, ${he(sp.label)}, ${he(sp.cemetery)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&display=swap">
<style>@page{size:letter portrait;margin:0.5in}*{box-sizing:border-box}body{margin:0;background:#E9E6DF;font-family:'EB Garamond',Georgia,serif;color:#1C2420}
.bar{display:flex;gap:14px;align-items:center;justify-content:center;padding:14px;font:15px system-ui,sans-serif;color:#3E4A44}.bar button{font:600 15px system-ui,sans-serif;background:#0B3B2E;color:#fff;border:0;border-radius:8px;padding:10px 18px;cursor:pointer}
.sheet{width:7.5in;min-height:10in;margin:0 auto 40px;background:#fff;padding:0.32in;box-shadow:0 10px 40px rgba(0,0,0,.12)}
.frame{border:2px solid #2D3B34;outline:1px solid #2D3B34;outline-offset:-8px;min-height:9.36in;padding:0.55in 0.6in;display:flex;flex-direction:column;text-align:center}
.org{font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:#56615B}.cem{font-size:34px;font-weight:600;line-height:1.1;margin:8px 0 2px}.place{font-size:16px;color:#56615B;font-style:italic}
.rule{width:120px;height:1px;background:#2D3B34;margin:26px auto}.title{font-size:27px;letter-spacing:.14em;text-transform:uppercase;font-weight:500}.no{font-size:17px;margin-top:6px;color:#56615B}
.lead{font-size:19px;margin-top:30px;font-style:italic}.who{font-size:31px;font-weight:600;margin:10px 0 8px;line-height:1.2}.what{font-size:19px;line-height:1.45}
.grid{display:flex;justify-content:center;gap:0;margin:26px auto 0;border:1px solid #B9BFB9}.grid div{padding:10px 22px;border-left:1px solid #B9BFB9;min-width:96px}.grid div:first-child{border-left:0}.grid span{display:block;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#56615B}.grid b{font-size:21px;font-weight:600}
.terms{font-size:15.5px;line-height:1.5;color:#2E3833;margin:28px auto 0;max-width:5.6in;text-align:left}
.sign{display:flex;gap:36px;margin-top:auto;padding-top:40px;text-align:left}.sign div{flex:1}.sign i{display:block;border-bottom:1px solid #1C2420;height:34px}.sign span{display:block;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#56615B;margin-top:6px}
.foot{font-size:12.5px;color:#6A746E;margin-top:22px}
@media print{body{background:#fff}.bar{display:none}.sheet{box-shadow:none;margin:0;width:auto;min-height:0;padding:0}.frame{min-height:9.9in}}</style></head><body>
<div class="bar">Letter size, portrait. Sign it after printing.<button onclick="print()">Print</button></div>
<div class="sheet"><div class="frame">
${sp.org && sp.org !== sp.cemetery ? `<div class="org">${he(sp.org)}</div>` : ''}<div class="cem">${he(sp.cemetery)}</div>${place ? `<div class="place">${he(place)}</div>` : ''}
<div class="rule"></div><div class="title">Certificate of burial rights</div><div class="no">No. ${he(cert.certificate)}</div>
<p class="lead">This certifies that</p><div class="who">${he(andList(names))}</div>
<p class="what">${names.length > 1 ? 'jointly hold' : 'holds'} the right of interment in the grave described below${since ? `, recorded ${he(longDate(since))}` : ''}.</p>
<div class="grid">${cell('Grave', sp.label)}${cell('Section', sp.section)}${cell('Lot', sp.lot)}${cell('Space', sp.space)}${cell('Interments', String(sp.capacity || 1))}</div>
<p class="terms">${he(sp.cert_terms || CERT_TERMS)}</p>
<div class="sign"><div><i></i><span>Signed for ${he(sp.cemetery)}</span></div><div><i></i><span>Title</span></div><div style="flex:.6"><i></i><span>Date</span></div></div>
<div class="foot">Issued ${he(longDate(cert.certificate_on))}. Kept in the ${he(sp.cemetery)} register as grave ${he(sp.label)}.</div>
</div></div></body></html>`;
    return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
  }
  if (m !== 'POST') return err('Not found.', 404);
  if (body.terms != null && u.role === 'admin') {
    const t = clean(body.terms, 1200);
    await db.prepare('UPDATE cemeteries SET cert_terms = ? WHERE id = ? AND org_id = ?').bind(t && t !== CERT_TERMS ? t : null, sp.cemetery_id, u.org_id).run();
  }
  const typed = clean(body.number, 24), current = holders.find((h) => h.certificate);
  if (current && !typed && !body.reissue) return J({ certificate: current.certificate, existing: true });
  const number = typed || String(sp.cert_next).padStart(4, '0');
  const clash = await db.prepare('SELECT s.label FROM holders h JOIN spaces s ON s.id = h.space_id WHERE s.cemetery_id = ? AND h.certificate = ? AND h.space_id != ? LIMIT 1').bind(sp.cemetery_id, number, sp.id).first();
  if (clash) return err(`Certificate ${number} is already on grave ${clash.label}. Use another number, or leave it blank for the next one.`, 409);
  const n = /^\d+$/.test(number) ? +number : 0;
  await db.batch([
    db.prepare("UPDATE holders SET certificate = ?, certificate_on = date('now') WHERE space_id = ? AND ended IS NULL").bind(number, sp.id),
    db.prepare('UPDATE cemeteries SET cert_next = MAX(cert_next, ?) WHERE id = ?').bind(typed ? n + 1 : sp.cert_next + 1, sp.cemetery_id),
  ]);
  await log(db, u, 'space', sp.id, 'certificate', `${sp.label}: certificate ${number} issued to ${andList(holders.map((h) => h.name))}`);
  return J({ certificate: number });
}

async function api(req, env, url) {
  const db = env.DB, p = url.pathname.replace(/^\/api/, ''), m = req.method, origin = url.origin;
  const body = m === 'GET' ? {} : await req.json().catch(() => ({}));

  if (p === '/signup' && m === 'POST') {
    // Email first: the account exists as soon as there's an email. Name, cemetery and plan come in the setup questions.
    const email = clean(body.email, 120).toLowerCase(), pw = String(body.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter a valid email address.');
    if (pw && pw.length < 8) return err('Use a password of at least 8 characters.');
    const existing = await db.prepare('SELECT id, email, name FROM users WHERE email = ?').bind(email).first();
    // Someone who already has an account gets a sign-in link, never a session from this form.
    if (existing) { await sendSignInLink(env, db, origin, existing); return J({ exists: true }); }
    const org = uid(), user = uid(), cem = uid(), salt = uid();
    const plan = ['volunteer', 'cemetery', 'township'].includes(body.plan) ? body.plan : 'volunteer';
    const trial = plan === 'volunteer' ? null : new Date(Date.now() + 30 * 864e5).toISOString();
    const local = email.split('@')[0].split(/[._+-]/)[0] || 'there', name = clean(body.name, 80) || local.charAt(0).toUpperCase() + local.slice(1);
    const full = !!(clean(body.org) && clean(body.name)); // the older all-in-one form still works while cached copies age out
    const size = Math.max(0, Math.min(1e6, Math.round(+body.size || 0))) || null;
    await db.batch([
      db.prepare('INSERT INTO orgs (id, name, plan, trial_ends, had_trial, kind, size_estimate, records_source, billing_interval, onboarding) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(org, clean(body.org, 120) || 'New account', plan, trial, trial ? 1 : 0,
        KINDS.includes(body.kind) ? body.kind : null, size, SOURCES.includes(body.records) ? body.records : null, body.interval === 'month' ? 'month' : 'year', JSON.stringify(full ? {} : { setup: 'pending' })),
      db.prepare('INSERT INTO users (id, org_id, email, name, role, pw_hash, pw_salt, pw_set) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(user, org, email, name, 'admin', await hashPw(pw || uid() + uid(), salt), salt, pw ? 1 : 0),
      db.prepare('INSERT INTO cemeteries (id, org_id, name) VALUES (?, ?, ?)').bind(cem, org, clean(body.cemetery, 120) || clean(body.org, 120) || 'My cemetery'),
    ]);
    const u = { org_id: org, name };
    if (body.sample !== false) await seedSample(db, u, cem);
    await log(db, u, 'org', org, 'created', `Account created on the ${plan} plan`);
    await sendSignInLink(env, db, origin, { id: user, email, name }, { welcome: true });
    await notifySignup(env, full ? { email, name, org: clean(body.org, 120), cemetery: clean(body.cemetery, 120) || clean(body.org, 120), plan, trial, kind: body.kind, records: body.records, size: size || 0, interval: body.interval, sample: body.sample !== false }
      : { stage: 'started', email, plan, trial });
    return J({ ok: true, setup: !full }, 200, { 'set-cookie': cookie(await newSession(db, user)) });
  }
  if (p === '/partner/signup' && m === 'POST') {
    const email = clean(body.email, 120).toLowerCase(), pw = String(body.password || ''), firm = clean(body.firm, 120), name = clean(body.name, 80);
    if (!firm || !name) return err('Enter your funeral home and your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter a valid email address.');
    if (pw.length < 8) return err('Use a password of at least 8 characters.');
    if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return err('That email already has an account. Sign in instead.', 409);
    const org = uid(), user = uid(), salt = uid();
    await db.batch([
      db.prepare("INSERT INTO orgs (id, name, plan, type, phone, city, state) VALUES (?, ?, 'partner', 'funeral_home', ?, ?, ?)").bind(org, firm, clean(body.phone, 30) || null, clean(body.city, 80) || null, clean(body.state, 2).toUpperCase() || null),
      db.prepare('INSERT INTO users (id, org_id, email, name, role, pw_hash, pw_salt) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(user, org, email, name, 'admin', await hashPw(pw, salt), salt),
    ]);
    await log(db, { org_id: org, name }, 'org', org, 'created', 'Funeral home account created');
    const vt = await makeToken(db, user, 'verify', 24 * 7);
    await sendMail(env, { to: { email, name }, subject: 'Welcome to Yewkeep for funeral homes', heading: `Welcome, ${name.split(' ')[0]}`,
      paras: [`${firm} can now send burial requests to any cemetery on Yewkeep that takes them online. It's free, for as many directors as you like.`, 'Confirm this email so cemeteries can reach you about your requests.'],
      button: { label: 'Confirm my email', url: `${origin}/#verify?t=${vt}` }, image: 'banner', preheader: 'Send a burial request in two minutes and get the confirmation by email.',
      steps: [{ title: 'Find the cemetery', text: 'Search by name or town. Cemeteries you\'ve worked with stay at the top.' }, { title: 'Send the request', text: 'The deceased, the date and time, the grave or the family\'s rights holder, and the permit if you have it.' }, { title: 'Get the confirmation', text: 'When the office books it, you get an email with the grave and a calendar invite.' }],
      reason: 'You\'re getting this because you created a Yewkeep funeral home account.' });
    await notifySignup(env, { funeralHome: true, email, name, firm, phone: clean(body.phone, 30), city: clean(body.city, 80), state: clean(body.state, 2).toUpperCase() });
    return J({ ok: true }, 200, { 'set-cookie': cookie(await newSession(db, user)) });
  }
  if (p === '/login' && m === 'POST') {
    const row = await db.prepare('SELECT id, email, name, pw_hash, pw_salt, pw_set, totp_secret FROM users WHERE email = ?').bind(clean(body.email, 120).toLowerCase()).first();
    if (row && !row.pw_set) { await sendSignInLink(env, db, origin, row); return J({ link_sent: true }); }
    if (!row || (await hashPw(String(body.password || ''), row.pw_salt)) !== row.pw_hash) return err('That email and password don\'t match.', 401);
    // With two-step sign-in on, the password only earns a challenge; the session comes after the code.
    if (row.totp_secret) return J({ two_step: true, challenge: await startChallenge(db, row.id) });
    return J({ ok: true }, 200, { 'set-cookie': cookie(await newSession(db, row.id)) });
  }
  if (p === '/login/two-step' && m === 'POST') {
    const r = await finishChallenge(db, body.challenge, body.code);
    if (r.error) return err(r.error, r.status);
    if (r.usedRecovery) await log(db, await db.prepare('SELECT id, org_id, name FROM users WHERE id = ?').bind(r.userId).first(), 'user', r.userId, 'recovery code used', `Signed in with a recovery code; ${r.recoveryLeft} left`);
    return J({ ok: true, recovery_left: r.recoveryLeft }, 200, { 'set-cookie': cookie(await newSession(db, r.userId)) });
  }
  if (p === '/login/link' && m === 'POST') {
    const email = clean(body.email, 120).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter a valid email address.');
    const row = await db.prepare('SELECT id, email, name FROM users WHERE email = ?').bind(email).first();
    if (row) await sendSignInLink(env, db, origin, row);
    return J({ ok: true }); // Same answer either way, so the form can't be used to find out who has an account.
  }
  if (p === '/login/link/verify' && m === 'POST') {
    const r = await useSignIn(db, body);
    if (r.error) return err(r.error, r.status);
    const urow = await db.prepare('SELECT id, org_id, name, totp_secret, invite_pending FROM users WHERE id = ?').bind(r.userId).first();
    if (!urow) return err('That account no longer exists.', 404);
    // The email is proven now: confirm it, retire other open links, and finish a pending invite.
    await db.batch([
      db.prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, datetime('now')), invite_pending = 0 WHERE id = ?").bind(urow.id),
      db.prepare("UPDATE tokens SET used_at = datetime('now') WHERE user_id = ? AND kind IN ('login', 'invite') AND used_at IS NULL").bind(urow.id),
    ]);
    if (urow.invite_pending) await log(db, urow, 'user', urow.id, 'joined', `${urow.name} joined with an emailed sign-in link`);
    // An emailed link doesn't skip the second step.
    if (urow.totp_secret) return J({ two_step: true, challenge: await startChallenge(db, urow.id) });
    return J({ ok: true }, 200, { 'set-cookie': cookie(await newSession(db, urow.id)) });
  }
  if (p === '/logout' && m === 'POST') {
    const sid = (req.headers.get('cookie') || '').match(/sid=([a-f0-9]+)/)?.[1];
    if (sid) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(sid).run();
    return J({ ok: true }, 200, { 'set-cookie': cookie('x', 0) });
  }
  if (p === '/password/forgot' && m === 'POST') {
    const email = clean(body.email, 120).toLowerCase();
    const row = email ? await db.prepare('SELECT id, name FROM users WHERE email = ?').bind(email).first() : null;
    if (row) {
      const recent = (await db.prepare("SELECT COUNT(*) AS n FROM tokens WHERE user_id = ? AND kind = 'reset' AND created_at > datetime('now', '-1 hour')").bind(row.id).first()).n;
      if (recent < 3) {
        const t = await makeToken(db, row.id, 'reset', 1);
        await sendMail(env, { to: { email, name: row.name }, subject: 'Reset your Yewkeep password', heading: 'Reset your password',
          paras: ['Someone asked to reset the password for this Yewkeep account. If it was you, choose a new password with the button below. The link works once and expires in an hour.'],
          button: { label: 'Choose a new password', url: `${origin}/#reset?t=${t}` },
          small: ["If you didn't ask for this, you can ignore this email. Your password won't change."], reason: 'Sent because a password reset was requested for this email on Yewkeep.' });
      }
    }
    return J({ ok: true }); // Same answer either way, so the form can't be used to find out who has an account.
  }
  if (p === '/password/reset' && m === 'POST') {
    const pw = String(body.password || '');
    if (pw.length < 8) return err('Use a password of at least 8 characters.');
    const tok = await useToken(db, body.token, ['reset', 'invite']);
    if (!tok) return err('That link has expired or was already used. Ask for a new one.', 410);
    const salt = uid(), urow = await db.prepare('SELECT id, org_id, name, totp_secret FROM users WHERE id = ?').bind(tok.user_id).first();
    if (!urow) return err('That account no longer exists.', 404);
    await db.batch([
      db.prepare("UPDATE users SET pw_hash = ?, pw_salt = ?, pw_set = 1, invite_pending = 0, email_verified_at = COALESCE(email_verified_at, datetime('now')) WHERE id = ?").bind(await hashPw(pw, salt), salt, urow.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(urow.id),
      db.prepare("UPDATE tokens SET used_at = datetime('now') WHERE user_id = ? AND kind IN ('reset', 'invite') AND used_at IS NULL").bind(urow.id),
    ]);
    await log(db, urow, 'user', urow.id, tok.kind === 'invite' ? 'joined' : 'password reset', tok.kind === 'invite' ? `${urow.name} set a password and joined` : `${urow.name} reset their password`);
    // A new password doesn't skip the second step.
    if (urow.totp_secret) return J({ two_step: true, challenge: await startChallenge(db, urow.id) });
    return J({ ok: true }, 200, { 'set-cookie': cookie(await newSession(db, urow.id)) });
  }
  if (p === '/email/verify' && m === 'POST') {
    const tok = await useToken(db, body.token, ['verify']);
    if (!tok) return err('That link has expired or was already used.', 410);
    await db.prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").bind(tok.user_id).run();
    return J({ ok: true });
  }

  const u = await currentUser(req, db);
  if (!u) return err('Sign in to continue.', 401);
  // Remember when each person last used the app, at most every five minutes.
  const seenCutoff = new Date(Date.now() - 3e5).toISOString().replace('T', ' ').slice(0, 19);
  if (!u.last_seen_at || u.last_seen_at < seenCutoff) await db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").bind(u.id).run().catch(() => {});
  const makeUser = (orgId, email, name, role) => makeInvitedUser(db, orgId, email, name, role);
  if (p.startsWith('/account/two-step')) {
    return twoStepApi(p, m, body, { db, u, J, err, org: await db.prepare('SELECT id, require_two_step FROM orgs WHERE id = ?').bind(u.org_id).first(), log: (e, id, a, d) => log(db, u, e, id, a, d),
      checkPassword: async (pw) => { const r = await db.prepare('SELECT pw_hash, pw_salt FROM users WHERE id = ?').bind(u.id).first(); return (await hashPw(String(pw || ''), r.pw_salt)) === r.pw_hash; } });
  }
  if (p === '/account/password' && m === 'POST') {
    const pw = String(body.password || '');
    if (pw.length < 8) return err('Use a password of at least 8 characters.');
    const r = await db.prepare('SELECT pw_hash, pw_salt, pw_set FROM users WHERE id = ?').bind(u.id).first();
    if (r.pw_set && (await hashPw(String(body.current || ''), r.pw_salt)) !== r.pw_hash) return err('Your current password isn\'t right.', 401);
    const salt = uid();
    await db.batch([
      db.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, pw_set = 1 WHERE id = ?').bind(await hashPw(pw, salt), salt, u.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(u.id, u.sid),
    ]);
    await log(db, u, 'user', u.id, r.pw_set ? 'password changed' : 'password set', `${u.name} ${r.pw_set ? 'changed their password' : 'set a password'}`);
    return J({ ok: true });
  }
  if (u.org_type === 'funeral_home') return partnerApi(p, m, body, { db, env, u, J, err, origin, makeUser });
  // The app sends the cemetery the user is working in; anything else falls back to the account's first cemetery.
  const cems = await cemeteriesOf(db, u.org_id), want = req.headers.get('x-cemetery');
  const cem = cems.find((c) => c.id === want) || cems[0] || await firstCemetery(db, u);
  const isCrew = u.role === 'crew';
  let org = await db.prepare('SELECT * FROM orgs WHERE id = ?').bind(u.org_id).first();
  // An admin can require two-step sign-in; until it's on, only the profile and its setup work.
  const mustSetUp = !!org.require_two_step && !u.two_step;
  if (mustSetUp && p !== '/me') return err(`${org.name} requires two-step sign-in. Turn it on to continue.`, 403);
  const spaceCount = (await db.prepare('SELECT COUNT(*) AS n FROM spaces WHERE org_id = ?').bind(u.org_id).first()).n;
  let acc = access(org, spaceCount);
  if (acc.state === 'downgrade') {
    // Trial over, no plan chosen, small enough for Volunteer: keep working for free instead of locking anyone out.
    await db.prepare("UPDATE orgs SET plan = 'volunteer' WHERE id = ?").bind(org.id).run();
    await log(db, { org_id: org.id, name: 'Billing' }, 'billing', org.id, 'downgraded', 'Free trial ended; moved to the free Volunteer plan (under 1,000 spaces)');
    org = { ...org, plan: 'volunteer' }; acc = access(org, spaceCount);
  }
  const OPEN_WHEN_LOCKED = /^\/(billing|onboarding|logout)/;
  if (acc.read_only && m !== 'GET' && !OPEN_WHEN_LOCKED.test(p)) return err('Your free trial has ended. Choose a plan to keep editing. You can still view and export everything.', 402);
  const overLimit = (adding) => acc.limit != null && spaceCount + adding > acc.limit;
  const limitMsg = `The free Volunteer plan covers ${VOLUNTEER_LIMIT.toLocaleString('en-US')} spaces. Start the Cemetery plan (30 days free) to add more.`;
  const billing = await billingApi(p, m, body, { db, env, u, org, spaces: spaceCount, origin: url.origin, J, err, log: (e, id, a, d) => log(db, u, e, id, a, d) });
  if (billing) return billing;
  const pay = await paymentsApi(p, m, body, { db, env, u, org, J, err, origin: url.origin, log: (e, id, a, d) => log(db, u, e, id, a, d), findSpace: (label) => spaceByLabel(db, u, cem.id, label) });
  if (pay) return pay;
  const pub = await publicAdminApi(p, m, body, { db, u, J, err, log: (e, id, a, d) => log(db, u, e, id, a, d) });
  if (pub) return pub;
  const partners = await cemeteryPartnersApi(p, m, body, { db, env, u, org, J, err, origin, makeUser, log: (e, id, a, d) => log(db, u, e, id, a, d) });
  if (partners) return partners;

  if (p === '/me') {
    let obm = {}; try { obm = JSON.parse(org.onboarding || '{}'); } catch (e) { obm = {}; }
    return J({ setup_pending: obm.setup === 'pending' && u.role === 'admin', user: { name: u.name, email: u.email, role: u.role, pw_set: u.pw_set, two_step: !!u.two_step, two_step_required: mustSetUp }, services: SERVICES, org: { type: 'cemetery', accept_requests: org.accept_requests, name: org.name, plan: org.plan, kind: org.kind, records: org.records_source, trial_days: acc.trial_days, access: acc, plan_name: PLANS[org.plan]?.name || org.plan, cemetery_limit: cemeteryLimit(org) }, cemetery: cem, cemeteries: cems });
  }
  if (p === '/setup' && m === 'POST') {
    if (u.role !== 'admin') return err('Only an admin can set up the account.', 403);
    let ob = {}; try { ob = JSON.parse(org.onboarding || '{}'); } catch (e) { ob = {}; }
    if (ob.setup !== 'pending') return J({ ok: true, already: true });
    const name = clean(body.name, 80), orgName = clean(body.org, 120), cemName = clean(body.cemetery, 120), first = cems[0];
    const plan = ['volunteer', 'cemetery', 'township'].includes(body.plan) ? body.plan : org.plan;
    const paid = plan !== 'volunteer', trial = paid ? org.trial_ends || new Date(Date.now() + 30 * 864e5).toISOString() : null;
    const size = Math.max(0, Math.min(1e6, Math.round(+body.size || 0))) || null;
    ob.setup = body.skip ? 'skipped' : 'done';
    await db.batch([
      db.prepare('UPDATE orgs SET name = ?, kind = COALESCE(?, kind), size_estimate = COALESCE(?, size_estimate), records_source = COALESCE(?, records_source), plan = ?, trial_ends = ?, had_trial = ?, billing_interval = ?, onboarding = ? WHERE id = ?')
        .bind(orgName || (org.name === 'New account' && cemName) || org.name, KINDS.includes(body.kind) ? body.kind : null, size, SOURCES.includes(body.records) ? body.records : null, plan, trial, paid ? 1 : 0,
          body.interval === 'month' ? 'month' : body.interval === 'year' ? 'year' : org.billing_interval || 'year', JSON.stringify(ob), org.id),
      ...(first && cemName ? [db.prepare('UPDATE cemeteries SET name = ? WHERE id = ? AND org_id = ?').bind(cemName, first.id, org.id)] : []),
      ...(name ? [db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, u.id)] : []),
    ]);
    const who = { org_id: org.id, name: name || u.name };
    await log(db, who, 'org', org.id, body.skip ? 'setup skipped' : 'set up', `Setup ${body.skip ? 'skipped' : 'finished'} on the ${PLANS[plan].name} plan`);
    await notifySignup(env, { stage: 'setup', skipped: !!body.skip, email: u.email, name: who.name, org: orgName || cemName || org.name, cemetery: cemName || first?.name, plan, trial,
      kind: body.kind, records: body.records, size: size || 0, interval: body.interval, sample: true, skippedAt: clean(body.skipped_at, 20) });
    return J({ ok: true });
  }
  if (p === '/cemeteries' || p.startsWith('/cemeteries/')) {
    return cemeteriesApi(p, m, body, { db, u, org, cems, J, err, log: (e, id, a, d) => log(db, u, e, id, a, d) });
  }
  if (p === '/onboarding') {
    let ob = {}; try { ob = JSON.parse(org.onboarding || '{}'); } catch (e) { ob = {}; }
    if (m === 'POST') {
      if (['search', 'approve', 'crew', 'post', 'records', 'team'].includes(body.done)) ob[body.done] = true;
      for (const k of ['dismissed', 'welcomed', 'finished']) if (typeof body[k] === 'boolean') ob[k] = body[k];
      await db.prepare('UPDATE orgs SET onboarding = ? WHERE id = ?').bind(JSON.stringify(ob), org.id).run();
    }
    const one = (sql) => db.prepare(sql).bind(u.org_id).first().then((r) => !!r);
    const [approve, crew, post, imported, team, sample] = await Promise.all([
      one("SELECT 1 FROM requests WHERE org_id = ? AND status != 'new' LIMIT 1"),
      one("SELECT 1 FROM work_orders WHERE org_id = ? AND status IN ('opened', 'closed', 'posted') LIMIT 1"),
      one("SELECT 1 FROM work_orders WHERE org_id = ? AND status = 'posted' LIMIT 1"),
      one("SELECT 1 FROM spaces WHERE org_id = ? AND source != 'Sample data' AND from_sample = 0 LIMIT 1"),
      db.prepare('SELECT COUNT(*) AS n FROM users WHERE org_id = ?').bind(u.org_id).first().then((r) => r.n > 1),
      db.prepare("SELECT COUNT(*) AS n FROM spaces WHERE org_id = ? AND source = 'Sample data'").bind(u.org_id).first().then((r) => r.n),
    ]);
    const steps = [['search', false], ['approve', approve], ['crew', crew], ['post', post], ['records', imported], ['team', team]].map(([key, done]) => ({ key, done: done || !!ob[key] }));
    return J({ steps, dismissed: !!ob.dismissed, welcomed: !!ob.welcomed, sample, records: org.records_source });
  }
  if (p === '/sample/clear' && m === 'POST' && u.role === 'admin') {
    const ids = (await db.prepare("SELECT id FROM spaces WHERE org_id = ? AND source = 'Sample data'").bind(u.org_id).all()).results.map((r) => r.id);
    const kept = (await db.prepare('SELECT COUNT(*) AS n FROM spaces WHERE org_id = ? AND from_sample = 1').bind(u.org_id).first()).n;
    const SAMPLE_REQ = "SELECT id FROM requests WHERE org_id = ? AND (from_name LIKE '%(sample)' OR space_id IN (SELECT id FROM spaces WHERE source = 'Sample data' AND org_id = ?))";
    const ADOPTED = 'SELECT id FROM spaces WHERE org_id = ? AND from_sample = 1';
    const st = [
      // Graves someone edited stay as their records; only the sample names on them go,
      // including a burial posted from the sample request's work order.
      db.prepare(`DELETE FROM interments WHERE org_id = ? AND space_id IN (${ADOPTED}) AND (source = 'Sample data'
        OR source IN (SELECT 'WO-' || w.number FROM work_orders w WHERE w.org_id = ? AND w.request_id IN (${SAMPLE_REQ})))`).bind(u.org_id, u.org_id, u.org_id, u.org_id, u.org_id),
      db.prepare(`DELETE FROM holders WHERE org_id = ? AND space_id IN (${ADOPTED}) AND source = 'Sample data'`).bind(u.org_id, u.org_id),
      // Work orders before requests: a work order points at the request it came from.
      db.prepare(`DELETE FROM work_orders WHERE org_id = ? AND (request_id IN (${SAMPLE_REQ}) OR space_id IN (SELECT id FROM spaces WHERE source = 'Sample data' AND org_id = ?))`).bind(u.org_id, u.org_id, u.org_id, u.org_id),
      db.prepare(`DELETE FROM requests WHERE id IN (${SAMPLE_REQ})`).bind(u.org_id, u.org_id),
    ];
    for (const id of ids) st.push(db.prepare('DELETE FROM holders WHERE space_id = ?').bind(id), db.prepare('DELETE FROM interments WHERE space_id = ?').bind(id), db.prepare('DELETE FROM spaces WHERE id = ?').bind(id));
    for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90));
    await log(db, u, 'org', org.id, 'sample cleared', `Removed ${ids.length} sample spaces and their sample requests and work orders${kept ? `; kept ${kept} edited ${kept === 1 ? 'grave' : 'graves'} as your records, without the sample names` : ''}`);
    return J({ removed: ids.length, kept });
  }
  if (p === '/uploads' && !isCrew) {
    if (m === 'POST') {
      const data = String(body.data || ''), size = Math.round(data.length * 0.75);
      if (!data) return err('Choose a file to send.');
      if (size > 1.4e6) return err('That file is over 1.4 MB. Send the first part now and we will email you a link for the rest.');
      const id = uid();
      await db.prepare('INSERT INTO uploads (id, org_id, filename, type, size, data, note, contact) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, u.org_id, clean(body.filename, 160), clean(body.type, 80), size, data, clean(body.note, 1000), clean(body.contact, 120) || u.email).run();
      await log(db, u, 'import', id, 'custom import requested', `${clean(body.filename, 160)} sent for a custom import`);
      await notify(env, `Custom import from ${org.name}: ${clean(body.filename, 120)}`, `${u.name} (${u.email}) at ${org.name} sent ${clean(body.filename, 160)} (${Math.round(size / 1024)} KB) for a custom import.\n\nNote: ${clean(body.note, 1000) || '(none)'}\n\nThe file is stored in the uploads table, id ${id}. We promised it loaded within two business days.`, u.email);
      return J({ id });
    }
    return J({ uploads: (await db.prepare('SELECT id, filename, size, note, status, created_at FROM uploads WHERE org_id = ? ORDER BY created_at DESC').bind(u.org_id).all()).results });
  }
  if (p === '/spaces' && m === 'GET') {
    const q = '%' + clean(url.searchParams.get('q'), 60) + '%', st = url.searchParams.get('status');
    const rows = await db.prepare(`SELECT s.id, s.label, s.status, s.capacity,
        (SELECT name FROM holders h WHERE h.space_id = s.id AND h.ended IS NULL ORDER BY since DESC LIMIT 1) AS holder,
        (SELECT group_concat(name, '; ') FROM interments i WHERE i.space_id = s.id) AS interred,
        (SELECT COUNT(*) FROM interments i WHERE i.space_id = s.id) AS used
      FROM spaces s WHERE s.org_id = ? AND s.cemetery_id = ? AND (? IS NULL OR s.status = ?)
        AND (s.label LIKE ? OR EXISTS (SELECT 1 FROM interments i WHERE i.space_id = s.id AND i.name LIKE ?) OR EXISTS (SELECT 1 FROM holders h WHERE h.space_id = s.id AND h.name LIKE ?))
      ORDER BY s.label LIMIT 1000`).bind(u.org_id, cem.id, STATUSES.includes(st) ? st : null, STATUSES.includes(st) ? st : null, q, q, q).all();
    const counts = await db.prepare('SELECT status, COUNT(*) AS n FROM spaces WHERE org_id = ? AND cemetery_id = ? GROUP BY status').bind(u.org_id, cem.id).all();
    return J({ spaces: rows.results, counts: Object.fromEntries(counts.results.map((c) => [c.status, c.n])) });
  }
  if (p === '/spaces' && m === 'POST' && !isCrew) {
    const label = labelOf(body);
    if (!label) return err('Give the space a section, lot and space number.');
    if (overLimit(1)) return err(limitMsg, 402);
    if (await spaceByLabel(db, u, cem.id, label)) return err(`${label} already exists.`, 409);
    const id = uid();
    await db.prepare('INSERT INTO spaces (id, org_id, cemetery_id, label, section, lot, space, status, capacity, notes, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, u.org_id, cem.id, label, clean(body.section, 12), clean(body.lot, 12), clean(body.space, 12), STATUSES.includes(body.status) ? body.status : 'unknown', Math.max(1, Math.min(4, +body.capacity || 1)), clean(body.notes, 500), 'Added by ' + u.name).run();
    await log(db, u, 'space', id, 'added', label);
    return J({ id });
  }
  let mm;
  if ((mm = p.match(/^\/spaces\/([\w-]+)\/certificate(\.html)?$/))) return certificate(mm[1], !!mm[2], { db, u, m, body, isCrew, cems, J, err });
  if ((mm = p.match(/^\/spaces\/([\w-]+)$/))) {
    const sp = await db.prepare('SELECT * FROM spaces WHERE id = ? AND org_id = ?').bind(mm[1], u.org_id).first();
    if (!sp) return err('Space not found.', 404);
    if (m === 'PATCH' && !isCrew) {
      const sets = [], vals = [], what = [];
      if (STATUSES.includes(body.status) && body.status !== sp.status) { sets.push('status = ?'); vals.push(body.status); what.push(`status ${sp.status} to ${body.status}`); }
      if (body.capacity && +body.capacity !== sp.capacity) { sets.push('capacity = ?'); vals.push(Math.max(1, Math.min(4, +body.capacity))); what.push(`capacity to ${body.capacity}`); }
      if (body.notes != null && clean(body.notes, 500) !== (sp.notes || '')) { sets.push('notes = ?'); vals.push(clean(body.notes, 500)); what.push('notes'); }
      if (sets.length) await db.prepare(`UPDATE spaces SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...vals, sp.id).run();
      if (clean(body.holder)) {
        await db.batch([db.prepare("UPDATE holders SET ended = date('now') WHERE space_id = ? AND ended IS NULL").bind(sp.id),
          db.prepare("INSERT INTO holders (id, org_id, space_id, name, since, source) VALUES (?, ?, ?, ?, date('now'), ?)").bind(uid(), u.org_id, sp.id, clean(body.holder), 'Entered by ' + u.name)]);
        what.push(`rights transferred to ${clean(body.holder)}`);
        if (sp.status === 'available') await db.prepare("UPDATE spaces SET status = 'rights', updated_at = datetime('now') WHERE id = ?").bind(sp.id).run();
      }
      if (what.length && sp.source === 'Sample data') { await adoptSample(db, u, sp.id).run(); what.push('now kept as your record'); }
      if (what.length) await log(db, u, 'space', sp.id, 'updated', `${sp.label}: ${what.join(', ')}`);
    }
    const [h, i, w, e, sl] = await Promise.all([
      db.prepare('SELECT id, name, since, ended, source, certificate, certificate_on FROM holders WHERE space_id = ? ORDER BY since').bind(sp.id).all(),
      db.prepare('SELECT id, name, born, died, interred_on, level, source, hidden FROM interments WHERE space_id = ? ORDER BY interred_on').bind(sp.id).all(),
      db.prepare('SELECT id, number, kind, status, scheduled_for FROM work_orders WHERE space_id = ? ORDER BY number DESC').bind(sp.id).all(),
      db.prepare('SELECT at, actor, action, detail FROM events WHERE org_id = ? AND entity_id = ? ORDER BY id DESC LIMIT 20').bind(u.org_id, sp.id).all(),
      db.prepare('SELECT id, number, total, status, buyer_name, invoice_url, created_at FROM sales WHERE space_id = ? AND org_id = ? ORDER BY created_at DESC').bind(sp.id, u.org_id).all(),
    ]);
    const fresh = await db.prepare('SELECT * FROM spaces WHERE id = ?').bind(sp.id).first();
    return J({ space: fresh, holders: isCrew ? [] : h.results, interments: i.results, work_orders: w.results, events: isCrew ? [] : e.results, sales: isCrew ? [] : sl.results });
  }

  // ---- spreadsheet import: dry run, commit, undo ----
  if (p === '/import/dry' && m === 'POST' && !isCrew) {
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : [];
    if (!rows.length) return err('The file has no rows we can read.');
    const seen = new Map(), out = [];
    for (const [n, r] of rows.entries()) { const l = labelOf(r); seen.set(l, (seen.get(l) || 0) + 1); }
    const existing = new Map((await db.prepare(`SELECT label, status, capacity, (SELECT group_concat(name, '|') FROM interments i WHERE i.space_id = s.id) AS names
      FROM spaces s WHERE cemetery_id = ?`).bind(cem.id).all()).results.map((x) => [x.label, x]));
    const firstRow = new Map();
    for (const [n, r] of rows.entries()) {
      const l = labelOf(r);
      let outcome = 'new', why = '';
      if (!l) { outcome = 'unclear'; why = 'No section, lot and space'; }
      else if (seen.get(l) > 1 && firstRow.has(l)) {
        outcome = 'merged'; why = `Same space as row ${firstRow.get(l)}`;
        const ex = existing.get(l), dec = clean(r.deceased), names = ex?.names ? ex.names.split('|') : [];
        if (ex && dec && !names.includes(dec) && names.length >= ex.capacity) { outcome = 'unclear'; why = `Register already lists ${names.join(' and ')}`; }
      }
      else if (existing.has(l)) {
        const ex = existing.get(l), names = ex.names ? ex.names.split('|') : [], dec = clean(r.deceased);
        outcome = 'matched';
        if (dec && !names.includes(dec) && ex.status === 'available') { outcome = 'unclear'; why = 'Register says this space is available, but the file lists a burial'; }
        else if (dec && !names.includes(dec) && names.length >= ex.capacity) { outcome = 'unclear'; why = `Register already lists ${names.join(' and ')}`; }
      }
      if (l && !firstRow.has(l) && outcome !== 'merged') firstRow.set(l, +(r._row || n + 2));
      out.push({ row: +(r._row || n + 2), label: l, outcome, why, data: { status: clean(r.status, 20).toLowerCase(), holder: clean(r.holder), deceased: clean(r.deceased), born: clean(r.born, 20), died: clean(r.died, 20), interred_on: clean(r.interred_on, 20), notes: clean(r.notes, 300), section: clean(r.section, 12), lot: clean(r.lot, 12), space: clean(r.space, 12) } });
    }
    const summary = { total: out.length, new: out.filter((r) => r.outcome === 'new').length, matched: out.filter((r) => r.outcome === 'matched').length, unclear: out.filter((r) => r.outcome === 'unclear').length, merged: out.filter((r) => r.outcome === 'merged').length };
    const id = uid();
    await db.prepare('INSERT INTO imports (id, org_id, cemetery_id, filename, summary, rows) VALUES (?, ?, ?, ?, ?, ?)').bind(id, u.org_id, cem.id, clean(body.filename, 120), JSON.stringify(summary), JSON.stringify(out)).run();
    return J({ id, summary, rows: out.slice(0, 300), over_limit: overLimit(summary.new) ? limitMsg : null });
  }
  if ((mm = p.match(/^\/import\/([\w-]+)\/(commit|undo)$/)) && m === 'POST' && !isCrew) {
    const imp = await db.prepare('SELECT * FROM imports WHERE id = ? AND org_id = ?').bind(mm[1], u.org_id).first();
    if (!imp) return err('Import not found.', 404);
    const src = `Import ${imp.filename || ''} (${imp.id.slice(0, 8)})`.trim();
    if (mm[2] === 'undo') {
      if (imp.status !== 'committed') return err('Only a committed import can be undone.');
      const made = await db.prepare("SELECT id FROM spaces WHERE source = ? AND updated_at = created_at AND NOT EXISTS (SELECT 1 FROM work_orders w WHERE w.space_id = spaces.id)").bind(src).all();
      const ids = made.results.map((r) => r.id);
      const st = [];
      for (const id of ids) st.push(db.prepare('DELETE FROM holders WHERE space_id = ?').bind(id), db.prepare('DELETE FROM interments WHERE space_id = ?').bind(id), db.prepare('DELETE FROM spaces WHERE id = ?').bind(id));
      st.push(db.prepare("UPDATE imports SET status = 'undone' WHERE id = ?").bind(imp.id));
      await db.batch(st);
      await log(db, u, 'import', imp.id, 'undone', `Removed ${ids.length} spaces created by ${imp.filename || 'the import'}; spaces edited since were kept`);
      return J({ removed: ids.length });
    }
    if (imp.status !== 'dry') return J({ ok: true, already: true });
    const rows = JSON.parse(imp.rows), st = [], made = new Map();
    if (overLimit(rows.filter((r) => r.outcome === 'new').length)) return err(limitMsg, 402);
    let added = 0, filled = 0;
    for (const r of rows) {
      if (r.outcome === 'merged') {
        const sp = made.get(r.label), d = r.data;
        if (!sp) {
          const ex = await spaceByLabel(db, u, cem.id, r.label);
          if (ex) made.set(r.label, { id: ex.id, holder: !!(await db.prepare('SELECT 1 FROM holders WHERE space_id = ?').bind(ex.id).first()), levels: (await db.prepare('SELECT COUNT(*) AS n FROM interments WHERE space_id = ?').bind(ex.id).first()).n, existing: true });
        }
        const t = made.get(r.label); if (!t) continue;
        if (d.deceased && t.existing && (await db.prepare('SELECT 1 FROM interments WHERE space_id = ? AND name = ?').bind(t.id, d.deceased).first())) continue;
        if (d.deceased) { t.levels = (t.levels || 1) + 1; st.push(db.prepare('INSERT INTO interments (id, org_id, space_id, name, born, died, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(uid(), u.org_id, t.id, d.deceased, d.born, d.died, d.interred_on, Math.min(t.levels, 4), `${src}, row ${r.row}`)); if (t.levels <= 4) st.push(db.prepare("UPDATE spaces SET capacity = MAX(capacity, ?), status = 'interred' WHERE id = ?").bind(Math.min(t.levels, 4), t.id)); filled++; }
        if (d.holder && !t.holder) { t.holder = true; st.push(db.prepare('INSERT INTO holders (id, org_id, space_id, name, source) VALUES (?, ?, ?, ?, ?)').bind(uid(), u.org_id, t.id, d.holder, `${src}, row ${r.row}`)); }
        if (t.existing && (d.deceased || d.holder)) st.push(adoptSample(db, u, t.id));
        continue;
      }
      const d = r.data, status = STATUSES.includes(d.status) ? d.status : d.deceased ? 'interred' : d.holder ? 'rights' : 'unknown';
      if (r.outcome === 'new') {
        const id = uid(); added++; made.set(r.label, { id, holder: !!d.holder, levels: d.deceased ? 1 : 0 });
        st.push(db.prepare('INSERT INTO spaces (id, org_id, cemetery_id, label, section, lot, space, status, notes, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, u.org_id, cem.id, r.label, d.section, d.lot, d.space, status, d.notes, src));
        if (d.holder) st.push(db.prepare('INSERT INTO holders (id, org_id, space_id, name, source) VALUES (?, ?, ?, ?, ?)').bind(uid(), u.org_id, id, d.holder, `${src}, row ${r.row}`));
        if (d.deceased) st.push(db.prepare('INSERT INTO interments (id, org_id, space_id, name, born, died, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)').bind(uid(), u.org_id, id, d.deceased, d.born, d.died, d.interred_on, `${src}, row ${r.row}`));
      } else if (r.outcome === 'matched') {
        // Fill gaps only: never overwrite what a clerk already recorded.
        const sp = await spaceByLabel(db, u, cem.id, r.label);
        if (d.holder && !(await db.prepare('SELECT 1 FROM holders WHERE space_id = ?').bind(sp.id).first())) { st.push(db.prepare('INSERT INTO holders (id, org_id, space_id, name, source) VALUES (?, ?, ?, ?, ?)').bind(uid(), u.org_id, sp.id, d.holder, `${src}, row ${r.row}`)); filled++; }
        if (d.deceased && !(await db.prepare('SELECT 1 FROM interments WHERE space_id = ? AND name = ?').bind(sp.id, d.deceased).first())) {
          st.push(db.prepare('INSERT INTO interments (id, org_id, space_id, name, born, died, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)').bind(uid(), u.org_id, sp.id, d.deceased, d.born, d.died, d.interred_on, `${src}, row ${r.row}`));
          if (['unknown', 'rights'].includes(sp.status)) st.push(db.prepare("UPDATE spaces SET status = 'interred', updated_at = datetime('now') WHERE id = ?").bind(sp.id));
          filled++;
        }
        if (d.holder || d.deceased) st.push(adoptSample(db, u, sp.id));
      }
    }
    st.push(db.prepare("UPDATE imports SET status = 'committed' WHERE id = ?").bind(imp.id));
    for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90));
    const sum = JSON.parse(imp.summary);
    await log(db, u, 'import', imp.id, 'committed', `${imp.filename || 'Spreadsheet'}: ${added} spaces added, ${filled} gaps filled on matched spaces, ${sum.unclear} unclear rows left for review`);
    return J({ added, filled, unclear: sum.unclear });
  }

  // ---- map: sections laid out on a canvas, spaces drawn from the register ----
  if (p === '/map' && m === 'GET') {
    const [sp, lay] = await Promise.all([
      db.prepare(`SELECT s.id, s.label, s.section, s.lot, s.space, s.status, s.capacity,
          (SELECT name FROM holders h WHERE h.space_id = s.id AND h.ended IS NULL ORDER BY since DESC LIMIT 1) AS holder,
          (SELECT group_concat(name, '; ') FROM interments i WHERE i.space_id = s.id) AS interred
        FROM spaces s WHERE s.org_id = ? AND s.cemetery_id = ? ORDER BY s.label LIMIT 20000`).bind(u.org_id, cem.id).all(),
      db.prepare('SELECT name, x, y, display_name FROM sections WHERE org_id = ? AND cemetery_id = ?').bind(u.org_id, cem.id).all(),
    ]);
    return J({ spaces: sp.results, layout: lay.results });
  }
  if (p === '/sections' && m === 'POST' && !isCrew) {
    const key = normLabel(body.code || body.name).replace(/-/g, '').slice(0, 6), rows = Math.max(1, Math.min(60, +body.rows || 0)), per = Math.max(1, Math.min(80, +body.per_row || 0));
    const display = clean(body.display_name || body.name, 60);
    if (!key) return err('Give the section a name, like D or Garden of Peace.');
    if (overLimit(rows * per)) return err(limitMsg, 402);
    const st = [], status = STATUSES.includes(body.status) ? body.status : 'available';
    const have = new Set((await db.prepare('SELECT label FROM spaces WHERE cemetery_id = ? AND label LIKE ?').bind(cem.id, key + '-%').all()).results.map((r) => r.label));
    let made = 0;
    for (let r = 1; r <= rows; r++) for (let c = 1; c <= per; c++) {
      const label = normLabel(`${key}-${r}-${c}`); if (have.has(label)) continue;
      st.push(db.prepare('INSERT INTO spaces (id, org_id, cemetery_id, label, section, lot, space, status, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(uid(), u.org_id, cem.id, label, key, String(r).padStart(2, '0'), String(c).padStart(2, '0'), status, 'Map builder, ' + u.name)); made++;
    }
    st.push(db.prepare('INSERT INTO sections (id, org_id, cemetery_id, name, x, y, display_name) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (cemetery_id, name) DO UPDATE SET x = excluded.x, y = excluded.y, display_name = excluded.display_name')
      .bind(uid(), u.org_id, cem.id, key, Math.round(+body.x || 0), Math.round(+body.y || 0), display && display.toUpperCase() !== key ? display : null));
    for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90));
    await log(db, u, 'section', key, 'added', `${display || key} drawn on the map: ${rows} rows of ${per}, ${made} new graves numbered ${key}-01-01 on`);
    return J({ made, code: key });
  }
  if ((mm = p.match(/^\/sections\/([\w-]+)$/)) && m === 'PATCH' && !isCrew) {
    const key = mm[1].toUpperCase().slice(0, 12);
    const row = await db.prepare('SELECT * FROM sections WHERE cemetery_id = ? AND name = ?').bind(cem.id, key).first();
    const x = body.x != null ? Math.round(+body.x) : row?.x || 0, y = body.y != null ? Math.round(+body.y) : row?.y || 0;
    const display = body.display_name !== undefined ? clean(body.display_name, 60) || null : row?.display_name || null;
    await db.prepare("INSERT INTO sections (id, org_id, cemetery_id, name, x, y, display_name) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (cemetery_id, name) DO UPDATE SET x = excluded.x, y = excluded.y, display_name = excluded.display_name, updated_at = datetime('now')")
      .bind(uid(), u.org_id, cem.id, key, x, y, display && display.toUpperCase() !== key ? display : null).run();
    if (body.display_name !== undefined && (row?.display_name || null) !== display) await log(db, u, 'section', key, 'renamed', `Section ${key} renamed to ${display || key}`);
    if (body.rows || body.cols) {
      // Resize: add missing graves inside the new grid; remove graves outside it only if nothing is recorded on them.
      const R = Math.max(1, Math.min(60, +body.rows || 1)), C = Math.max(1, Math.min(80, +body.cols || 1));
      const all = (await db.prepare(`SELECT s.id, s.label, s.lot, s.space, s.status,
          EXISTS (SELECT 1 FROM holders h WHERE h.space_id = s.id) OR EXISTS (SELECT 1 FROM interments i WHERE i.space_id = s.id)
          OR EXISTS (SELECT 1 FROM work_orders w WHERE w.space_id = s.id) OR EXISTS (SELECT 1 FROM requests q WHERE q.space_id = s.id) AS used
        FROM spaces s WHERE s.cemetery_id = ? AND s.org_id = ? AND s.label LIKE ?`).bind(cem.id, u.org_id, key + '-%').all()).results;
      const grid = all.map((s) => { const [, lot, sp] = s.label.split('-'); return { ...s, r: parseInt(lot, 10), c: parseInt(sp, 10) }; }).filter((s) => s.r > 0 && s.c > 0);
      const out = grid.filter((s) => s.r > R || s.c > C), keep = out.filter((s) => s.used || !['available', 'unknown'].includes(s.status));
      if (keep.length) return err(`Can't shrink ${display || key} that far: ${keep.length} grave${keep.length === 1 ? ' has' : 's have'} records on ${keep.length === 1 ? 'it' : 'them'}, starting with ${keep.slice(0, 3).map((s) => s.label).join(', ')}.`, 409);
      const have = new Set(grid.map((s) => s.r + ':' + s.c)), add = [];
      for (let r = 1; r <= R; r++) for (let c = 1; c <= C; c++) if (!have.has(r + ':' + c)) add.push([r, c]);
      if (overLimit(add.length - out.length)) return err(limitMsg, 402);
      const st = out.map((s) => db.prepare('DELETE FROM spaces WHERE id = ?').bind(s.id));
      for (const [r, c] of add) st.push(db.prepare('INSERT INTO spaces (id, org_id, cemetery_id, label, section, lot, space, status, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(uid(), u.org_id, cem.id, normLabel(`${key}-${r}-${c}`), key, String(r).padStart(2, '0'), String(c).padStart(2, '0'), 'available', 'Map builder, ' + u.name));
      for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90));
      if (add.length || out.length) await log(db, u, 'section', key, 'resized', `${display || key} resized to ${R} rows of ${C}: ${add.length} graves added, ${out.length} empty graves removed`);
      return J({ ok: true, added: add.length, removed: out.length });
    }
    return J({ ok: true });
  }

  // ---- burial requests ----
  if (p === '/requests' && m === 'GET' && !isCrew) {
    const rows = await db.prepare(`SELECT r.*, s.label, po.phone AS partner_phone FROM requests r LEFT JOIN spaces s ON s.id = r.space_id LEFT JOIN orgs po ON po.id = r.partner_org_id WHERE r.org_id = ? AND r.cemetery_id = ? ORDER BY CASE r.status WHEN 'new' THEN 0 ELSE 1 END, r.requested_for`).bind(u.org_id, cem.id).all();
    return J({ requests: rows.results });
  }
  if (p === '/requests' && m === 'POST' && !isCrew) {
    const sp = await spaceByLabel(db, u, cem.id, body.space);
    if (!clean(body.from_name) || !clean(body.requested_for)) return err('Enter who is asking and the date and time.');
    const id = uid();
    await db.prepare('INSERT INTO requests (id, org_id, cemetery_id, space_id, from_name, deceased, requested_for, permit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, u.org_id, cem.id, sp ? sp.id : null, clean(body.from_name), clean(body.deceased), clean(body.requested_for, 20), clean(body.permit, 40), clean(body.notes, 500)).run();
    await log(db, u, 'request', id, 'received', `${clean(body.from_name)} asked to open ${sp ? sp.label : clean(body.space, 20) + ' (not in register)'}`);
    return J({ id });
  }
  if ((mm = p.match(/^\/requests\/([\w-]+)(?:\/(approve|decline|permit|space))?$/)) && !isCrew) {
    const r = await db.prepare('SELECT r.*, s.label, po.phone AS partner_phone FROM requests r LEFT JOIN spaces s ON s.id = r.space_id LEFT JOIN orgs po ON po.id = r.partner_org_id WHERE r.id = ? AND r.org_id = ?').bind(mm[1], u.org_id).first();
    if (!r) return err('Request not found.', 404);
    if (mm[2] === 'space' && m === 'POST') {
      const sp = await db.prepare('SELECT id, label FROM spaces WHERE cemetery_id = ? AND upper(label) = upper(?)').bind(r.cemetery_id, clean(body.space, 40)).first();
      if (!sp) return err(`There's no grave ${clean(body.space, 40)} in the register.`);
      await db.prepare('UPDATE requests SET space_id = ? WHERE id = ?').bind(sp.id, r.id).run();
      await log(db, u, 'request', r.id, 'grave set', `Grave ${sp.label} set for ${r.deceased || r.from_name}`);
      r.space_id = sp.id; r.label = sp.label;
    }
    if (mm[2] === 'permit' && m === 'POST') {
      await db.prepare('UPDATE requests SET permit = ? WHERE id = ?').bind(clean(body.permit, 40), r.id).run();
      await log(db, u, 'request', r.id, 'permit recorded', `Permit ${clean(body.permit, 40)} for ${r.label || 'request'}`);
      r.permit = clean(body.permit, 40);
    }
    if (mm[2] === 'decline' && m === 'POST') {
      await db.prepare("UPDATE requests SET status = 'declined', decline_reason = ? WHERE id = ?").bind(clean(body.reason, 300), r.id).run();
      await log(db, u, 'request', r.id, 'declined', `${r.from_name}: ${clean(body.reason, 300)}`);
      await notifyDecision(env, db, r.id, 'declined', u);
      return J({ ok: true, notified: !!r.partner_org_id });
    }
    if (mm[2] === 'approve' && m === 'POST') {
      const existing = await db.prepare('SELECT id, number FROM work_orders WHERE request_id = ?').bind(r.id).first();
      if (existing) return J({ work_order: existing, already: true });
      const cs = await checks(db, u, r);
      if (cs.some((c) => !c.ok)) return J({ error: 'Some checks have not passed.', checks: cs }, 409);
      const num = ((await db.prepare('SELECT MAX(number) AS n FROM work_orders WHERE org_id = ?').bind(u.org_id).first()).n || 1000) + 1, id = uid();
      await db.batch([
        db.prepare('INSERT INTO work_orders (id, org_id, cemetery_id, number, request_id, space_id, kind, scheduled_for, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, u.org_id, r.cemetery_id, num, r.id, r.space_id, 'Grave opening', r.requested_for, clean(r.notes, 500)),
        db.prepare("UPDATE requests SET status = 'approved' WHERE id = ?").bind(r.id),
      ]);
      await log(db, u, 'request', r.id, 'approved', `Approved ${r.from_name} for ${r.label}; work order WO-${num} sent to the crew`);
      await log(db, u, 'space', r.space_id, 'work order', `WO-${num} grave opening scheduled ${r.requested_for.replace('T', ' ')}`);
      await notifyDecision(env, db, r.id, 'approved', u);
      return J({ work_order: { id, number: num }, notified: !!r.partner_org_id });
    }
    return J({ request: r, checks: await checks(db, u, r) });
  }

  // ---- work orders ----
  if (p === '/work-orders' && m === 'GET') {
    const rows = await db.prepare(`SELECT w.id, w.number, w.kind, w.status, w.scheduled_for, w.instructions, w.crew_note, s.label, s.id AS space_id, r.deceased, r.from_name
      FROM work_orders w LEFT JOIN spaces s ON s.id = w.space_id LEFT JOIN requests r ON r.id = w.request_id
      WHERE w.org_id = ? AND w.cemetery_id = ? ORDER BY CASE w.status WHEN 'scheduled' THEN 0 WHEN 'opened' THEN 0 WHEN 'flagged' THEN 1 WHEN 'closed' THEN 2 ELSE 3 END, w.scheduled_for LIMIT 300`).bind(u.org_id, cem.id).all();
    if (isCrew) rows.results.forEach((r) => { delete r.from_name; });
    return J({ work_orders: rows.results });
  }
  if (p === '/work-orders' && m === 'POST' && !isCrew) {
    const sp = await spaceByLabel(db, u, cem.id, body.space);
    const num = ((await db.prepare('SELECT MAX(number) AS n FROM work_orders WHERE org_id = ?').bind(u.org_id).first()).n || 1000) + 1, id = uid();
    await db.prepare('INSERT INTO work_orders (id, org_id, cemetery_id, number, space_id, kind, scheduled_for, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, u.org_id, cem.id, num, sp ? sp.id : null, clean(body.kind, 60) || 'Grounds work', clean(body.scheduled_for, 20), clean(body.instructions, 500)).run();
    await log(db, u, 'space', sp ? sp.id : id, 'work order', `WO-${num} ${clean(body.kind, 60) || 'Grounds work'}${sp ? ' at ' + sp.label : ''}`);
    return J({ id, number: num });
  }
  if ((mm = p.match(/^\/work-orders\/([\w-]+)\/(open|close|flag|post)$/)) && m === 'POST') {
    const w = await db.prepare('SELECT w.*, s.label, r.deceased FROM work_orders w LEFT JOIN spaces s ON s.id = w.space_id LEFT JOIN requests r ON r.id = w.request_id WHERE w.id = ? AND w.org_id = ?').bind(mm[1], u.org_id).first();
    if (!w) return err('Work order not found.', 404);
    const act = mm[2], note = clean(body.note, 500);
    if (act === 'post') {
      if (isCrew) return err('Only the office can post a burial.', 403);
      if (w.status !== 'closed') return err('The crew has to close the job before the burial is posted.');
      if (!w.deceased) return err('This work order has no burial to post.');
      const lvl = (await db.prepare('SELECT COUNT(*) AS n FROM interments WHERE space_id = ?').bind(w.space_id).first()).n + 1;
      await db.batch([
        db.prepare("INSERT INTO interments (id, org_id, space_id, name, interred_on, level, source) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(uid(), u.org_id, w.space_id, w.deceased, (w.scheduled_for || '').slice(0, 10), lvl, `WO-${w.number}`),
        db.prepare("UPDATE spaces SET status = 'interred', updated_at = datetime('now') WHERE id = ?").bind(w.space_id),
        db.prepare("UPDATE work_orders SET status = 'posted' WHERE id = ?").bind(w.id),
      ]);
      await log(db, u, 'space', w.space_id, 'burial posted', `${w.deceased} posted to ${w.label}, level ${lvl}, from WO-${w.number}`);
      return J({ ok: true });
    }
    const next = { open: 'opened', close: 'closed', flag: 'flagged' }[act];
    if (w.status === 'posted' || (w.status === 'closed' && act !== 'flag')) return err('This work order is already closed.');
    await db.prepare(`UPDATE work_orders SET status = ?, crew_note = COALESCE(NULLIF(?, ''), crew_note)${next === 'closed' ? ", closed_at = datetime('now')" : ''} WHERE id = ?`).bind(next, note, w.id).run();
    await log(db, u, 'space', w.space_id || w.id, next, `WO-${w.number}${w.label ? ' at ' + w.label : ''} ${next}${note ? ': ' + note : ''}`);
    return J({ ok: true });
  }

  if (p === '/events') {
    const rows = await db.prepare('SELECT at, actor, entity, action, detail FROM events WHERE org_id = ? ORDER BY id DESC LIMIT 200').bind(u.org_id).all();
    return J({ events: isCrew ? [] : rows.results });
  }
  if (p === '/users' && !isCrew) {
    if (m === 'POST') {
      if (u.role !== 'admin') return err('Only an admin can add people.', 403);
      const email = clean(body.email, 120).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !clean(body.name)) return err('Enter their name and a valid email.');
      if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return err('That email already has an account.', 409);
      const salt = uid(), id = uid(), role = ['admin', 'clerk', 'crew'].includes(body.role) ? body.role : 'crew';
      // No password yet: an unguessable placeholder until they set their own from the invite email.
      await db.prepare('INSERT INTO users (id, org_id, email, name, role, pw_hash, pw_salt, invite_pending, pw_set) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)').bind(id, u.org_id, email, clean(body.name), role, await hashPw(uid() + uid(), salt), salt).run();
      const t = await makeToken(db, id, 'invite', 24 * 7), orgRow = await db.prepare('SELECT name FROM orgs WHERE id = ?').bind(u.org_id).first();
      const what = role === 'crew' ? 'see work orders and the cemetery map on your phone' : role === 'clerk' ? 'keep the cemetery register, burial requests and work orders' : 'manage the cemetery register, team and billing';
      const sent = await sendMail(env, { to: { email, name: clean(body.name) }, replyTo: { email: u.email, name: u.name }, fromName: `${u.name} via Yewkeep`,
        subject: `${u.name} added you to ${orgRow.name} on Yewkeep`, heading: `You're on the ${orgRow.name} team`,
        paras: [`${u.name} added you to ${orgRow.name} on Yewkeep, so you can ${what}.`, 'Choose a password to sign in. The link works for 7 days.'],
        button: { label: 'Set my password', url: `${url.origin}/#reset?t=${t}&invite=1` },
        small: [`Questions about why you were added? Reply to this email to reach ${u.name}.`], image: 'banner', reason: `Sent because ${u.name} added this email to ${orgRow.name} on Yewkeep.` });
      await log(db, u, 'user', email, 'added', `${clean(body.name)} invited as ${role}${sent.ok ? '' : ' (invite email failed to send)'}`);
      body.invite_failed = !sent.ok;
    }
    const rows = await db.prepare('SELECT name, email, role, created_at, invite_pending FROM users WHERE org_id = ? ORDER BY created_at').bind(u.org_id).all();
    return J({ users: rows.results, invite_failed: !!body.invite_failed });
  }
  if (p === '/users/resend' && m === 'POST' && u.role === 'admin') {
    const row = await db.prepare('SELECT id, name, email, role FROM users WHERE org_id = ? AND email = ? AND invite_pending = 1').bind(u.org_id, clean(body.email, 120).toLowerCase()).first();
    if (!row) return err('That person has already joined.');
    const t = await makeToken(db, row.id, 'invite', 24 * 7), orgRow = await db.prepare('SELECT name FROM orgs WHERE id = ?').bind(u.org_id).first();
    const sent = await sendMail(env, { to: { email: row.email, name: row.name }, replyTo: { email: u.email, name: u.name }, fromName: `${u.name} via Yewkeep`,
      subject: `Reminder: join ${orgRow.name} on Yewkeep`, heading: `You're on the ${orgRow.name} team`,
      paras: [`${u.name} added you to ${orgRow.name} on Yewkeep. Choose a password to sign in. The link works for 7 days.`],
      button: { label: 'Set my password', url: `${origin}/#reset?t=${t}&invite=1` }, image: 'banner', reason: `Sent because ${u.name} added this email to ${orgRow.name} on Yewkeep.` });
    if (!sent.ok) return err('The email didn\'t send. Try again in a minute.', 502);
    await log(db, u, 'user', row.email, 'invite resent', `Invite sent again to ${row.name}`);
    return J({ ok: true });
  }
  if (p === '/export.csv' && !isCrew) {
    const rows = await db.prepare(`SELECT c.name AS cemetery, s.label, s.section, s.lot, s.space, s.status, s.capacity,
      (SELECT name FROM holders h WHERE h.space_id = s.id AND h.ended IS NULL ORDER BY since DESC LIMIT 1) AS holder,
      (SELECT group_concat(name || ' (' || COALESCE(interred_on, '') || ')', '; ') FROM interments i WHERE i.space_id = s.id) AS interments, s.notes, s.source
      FROM spaces s JOIN cemeteries c ON c.id = s.cemetery_id WHERE s.org_id = ? ORDER BY c.created_at, s.label`).bind(u.org_id).all();
    const cols = [...(cems.length > 1 ? ['cemetery'] : []), 'label', 'section', 'lot', 'space', 'status', 'capacity', 'holder', 'interments', 'notes', 'source'];
    const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
    const csv = [cols.join(','), ...rows.results.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n');
    await log(db, u, 'export', null, 'exported', `Register exported, ${rows.results.length} spaces`);
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="register.csv"' } });
  }
  return err('Not found.', 404);
}

// Daily: remind trial accounts before and when their trial ends. Each notice goes out once per org.
async function dailyNotices(env) {
  const db = env.DB, app = 'https://app.yewkeep.com';
  const due = async (kind, from, to) => (await db.prepare(`SELECT o.id, o.name, o.plan FROM orgs o WHERE o.plan IN ('cemetery', 'township') AND o.trial_ends IS NOT NULL
    AND (o.sub_status IS NULL OR o.sub_status NOT IN ('active', 'trialing', 'past_due')) AND o.trial_ends > datetime('now', ?) AND o.trial_ends <= datetime('now', ?)
    AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.org_id = o.id AND n.kind = ?)`).bind(from, to, kind).all()).results;
  const send = async (o, kind, subject, heading, paras) => {
    const spaces = (await db.prepare('SELECT COUNT(*) AS n FROM spaces WHERE org_id = ?').bind(o.id).first()).n;
    const after = spaces <= VOLUNTEER_LIMIT ? `Because ${o.name} has ${spaces} spaces, it will move to the free Volunteer plan if you don't choose one. Nothing is lost.` : `With ${spaces.toLocaleString('en-US')} spaces, ${o.name} will become read-only until you choose a plan. You can still export everything.`;
    const admins = (await db.prepare("SELECT email, name FROM users WHERE org_id = ? AND role = 'admin'").bind(o.id).all()).results;
    await db.prepare('INSERT OR IGNORE INTO notices (org_id, kind) VALUES (?, ?)').bind(o.id, kind).run();
    for (const a of admins) await sendMail(env, { to: { email: a.email, name: a.name }, subject, heading, paras: [...paras, after], button: { label: 'Choose a plan', url: `${app}/#billing` },
      image: kind === 'trial_3d' ? 'aerial' : undefined, reason: `Sent to account admins of ${o.name} on Yewkeep.`,
      small: ['Cemetery plan: $39 a month billed yearly ($468), or $49 month to month. Township plan: $79 a month billed yearly, up to five cemeteries, with invoice or purchase order billing. Questions? Just reply.'] });
  };
  for (const o of await due('trial_3d', '+1 day', '+3 days')) await send(o, 'trial_3d', `Your Yewkeep trial ends in 3 days`, 'Your free trial ends in 3 days', [`${o.name} has been on a free trial of the ${o.plan === 'township' ? 'Township' : 'Cemetery'} plan. Choose a plan to keep every feature without a break.`]);
  for (const o of await due('trial_ended', '-1 day', '+0 days')) await send(o, 'trial_ended', `Your Yewkeep trial has ended`, 'Your free trial has ended', [`Thanks for trying Yewkeep. ${o.name}'s 30-day trial is over.`]);
  await db.prepare("DELETE FROM chat_hits WHERE at < ?").bind(Date.now() - 864e5).run().catch(() => {});
  await db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(new Date().toISOString()).run().catch(() => {});
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(dailyNotices(env)); },
  async fetch(req, env) {
    const url = new URL(req.url);
    // Public grave search pages arrive from the yewkeep.com site worker through a service binding.
    if (url.hostname === 'public.internal') { try { return url.pathname === '/cemeteries' || url.pathname.startsWith('/cemeteries/') ? await directorySite(req, env, url) : await publicSite(req, env, url); } catch (e) { console.error(e); return new Response('Something went wrong', { status: 500 }); } }
    if (/^\/(graves|cemeteries)(\/|$)/.test(url.pathname)) return Response.redirect('https://yewkeep.com' + url.pathname + url.search, 301);
    if (url.pathname === '/api/stripe/webhook' && req.method === 'POST') return webhook(req, env);
    if (url.pathname === '/api/stripe/connect' && req.method === 'POST') return connectWebhook(req, env);
    if (url.pathname === '/api/chat' || url.pathname === '/api/chat/lead') return chatApi(req, env, url);
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && !(req.headers.get('content-type') || '').includes('application/json')) return err('Send JSON.', 415);
      try { return await api(req, env, url); } catch (e) { console.error(e); return err('Something went wrong on our side. Try again.', 500); }
    }
    return env.ASSETS.fetch(req);
  },
};
