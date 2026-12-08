// Funeral homes: free accounts that send burial requests to any Yewkeep cemetery that accepts them, and get
// confirmations back by email with a calendar invite. A funeral home is its own org (type 'funeral_home'); it never
// sees a cemetery's register, only the requests it sent and what the cemetery decided.
import { sendMail, makeToken } from './mail.js';

const APP = 'https://app.yewkeep.com';
const clean = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const uid = () => crypto.randomUUID();
const when = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/); if (!m) return String(v || ''); const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0)));
  const date = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); return m[4] ? `${date} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })}` : date; };
export const SERVICES = ['Graveside service', 'Chapel, then graveside', 'Burial only, no service', 'Cremation burial', 'Columbarium or niche placement'];

// Calendar invite (floating local time, one hour) so the burial lands on the funeral home's calendar.
function ics(r, cemName, place) {
  const m = String(r.requested_for || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); if (!m) return null;
  const start = `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}00`, endH = String((+m[4] + 1) % 24).padStart(2, '0'), end = `${m[1]}${m[2]}${m[3]}T${endH}${m[5]}00`;
  const e = (s) => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yewkeep//Burial confirmation//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${r.id}@yewkeep.com`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${start}`, `DTEND:${end}`, `SUMMARY:${e(`Burial: ${r.deceased || 'service'} at ${cemName}`)}`, `LOCATION:${e(place)}`, `DESCRIPTION:${e(`Confirmed by ${cemName}. Grave ${r.label || ''}.`)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return { content: btoa(unescape(encodeURIComponent(body))), filename: 'burial.ics', type: 'text/calendar', disposition: 'attachment' };
}

async function staffEmails(db, orgId, roles = ['admin', 'clerk']) {
  return (await db.prepare(`SELECT email, name FROM users WHERE org_id = ? AND role IN (${roles.map(() => '?').join(',')}) AND invite_pending = 0`).bind(orgId, ...roles).all()).results;
}

// Tell the funeral home what the cemetery decided. Called by the cemetery's approve and decline routes.
export async function notifyDecision(env, db, requestId, decision, actor) {
  const r = await db.prepare(`SELECT r.*, s.label, c.name AS cem_name, c.address, c.city, c.state, o.name AS cem_org FROM requests r LEFT JOIN spaces s ON s.id = r.space_id JOIN cemeteries c ON c.id = r.cemetery_id JOIN orgs o ON o.id = r.org_id WHERE r.id = ?`).bind(requestId).first();
  if (!r || !r.partner_org_id) return;
  await db.prepare("UPDATE requests SET decided_at = datetime('now'), decided_by = ? WHERE id = ?").bind(actor.name, r.id).run();
  const to = new Map();
  const sub = r.submitted_by ? await db.prepare('SELECT email, name FROM users WHERE id = ?').bind(r.submitted_by).first() : null;
  if (sub) to.set(sub.email, sub);
  for (const a of await staffEmails(db, r.partner_org_id, ['admin'])) to.set(a.email, a);
  const place = [r.cem_name, r.address || [r.city, r.state].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const approved = decision === 'approved';
  for (const u of to.values()) {
    await sendMail(env, { to: { email: u.email, name: u.name }, replyTo: { email: actor.email, name: `${actor.name}, ${r.cem_name}` }, fromName: `${r.cem_name} via Yewkeep`,
      subject: approved ? `Confirmed: ${r.deceased || 'burial'}, ${when(r.requested_for)}` : `Not booked: ${r.deceased || 'burial'} at ${r.cem_name}`,
      heading: approved ? 'The burial is confirmed' : 'The cemetery couldn\'t book this request',
      paras: approved ? [`${r.cem_name} confirmed the burial of ${r.deceased || 'your family'} on ${when(r.requested_for)}.`, `Grave: ${r.label || r.space_text || 'as arranged with the office'}.${r.address ? ` Address: ${r.address}.` : ''}`, 'The crew has the work order. A calendar invite is attached.']
        : [`${r.cem_name} declined the request for ${r.deceased || 'this burial'} on ${when(r.requested_for)}.`, `Their reason: ${r.decline_reason || 'No reason given.'}`, 'You can send a new request with a different time, or reply to this email to reach the office.'],
      button: { label: 'Open your requests', url: `${APP}/#requests?r=${r.id}` },
      small: [`Reply to this email to reach ${actor.name} at ${r.cem_name}.`], reason: `Sent because your funeral home sent this request through Yewkeep.`,
      attachments: approved ? [ics(r, r.cem_name, place)].filter(Boolean) : undefined });
  }
}

async function cemeteriesFor(db, partnerOrg, q) {
  const terms = clean(q, 80).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 3);
  const like = terms.map(() => "(lower(c.name) LIKE ? OR lower(COALESCE(c.city, '')) LIKE ? OR lower(o.name) LIKE ?)").join(' AND ');
  return (await db.prepare(`SELECT c.id, c.name, c.city, c.state, o.name AS org_name, o.accept_requests, p.status AS partner
    FROM cemeteries c JOIN orgs o ON o.id = c.org_id LEFT JOIN partners p ON p.cemetery_org_id = o.id AND p.partner_org_id = ?
    WHERE o.type = 'cemetery' AND c.demo = 0 AND o.accept_requests != 'off' AND COALESCE(p.status, '') != 'removed'
      AND (p.status = 'active' OR o.accept_requests = 'anyone') ${terms.length ? `AND ${like}` : 'AND p.status = \'active\''}
    ORDER BY CASE WHEN p.status = 'active' THEN 0 ELSE 1 END, c.name LIMIT 40`).bind(partnerOrg, ...terms.flatMap((t) => [`%${t}%`, `%${t}%`, `%${t}%`])).all()).results;
}

// Everything a funeral home user can do. Returns a Response for every path: nothing else is reachable.
export async function partnerApi(p, m, body, { db, env, u, J, err, origin, makeUser }) {
  const org = await db.prepare('SELECT * FROM orgs WHERE id = ?').bind(u.org_id).first();
  if (p === '/me') return J({ user: { name: u.name, email: u.email, role: u.role }, org: { name: org.name, type: 'funeral_home', phone: org.phone, city: org.city, state: org.state } });
  if (p === '/partner/cemeteries' && m === 'POST') return J({ cemeteries: await cemeteriesFor(db, org.id, body.q), services: SERVICES });
  if (p === '/partner/requests' && m === 'GET') {
    const rows = (await db.prepare(`SELECT r.id, r.deceased, r.requested_for, r.status, r.decline_reason, r.created_at, r.decided_at, r.service, r.permit, r.space_text, s.label, c.name AS cem_name, c.city, c.state
      FROM requests r JOIN cemeteries c ON c.id = r.cemetery_id LEFT JOIN spaces s ON s.id = r.space_id WHERE r.partner_org_id = ? ORDER BY r.created_at DESC LIMIT 300`).bind(org.id).all()).results;
    return J({ requests: rows });
  }
  if (p === '/partner/requests' && m === 'POST') {
    const cem = await db.prepare(`SELECT c.id, c.name, c.org_id, o.accept_requests, p.status AS partner FROM cemeteries c JOIN orgs o ON o.id = c.org_id LEFT JOIN partners p ON p.cemetery_org_id = o.id AND p.partner_org_id = ? WHERE c.id = ? AND o.type = 'cemetery' AND c.demo = 0`).bind(org.id, clean(body.cemetery_id, 60)).first();
    if (!cem) return err('Pick a cemetery from the list.');
    if (cem.accept_requests === 'off' || cem.partner === 'removed' || (cem.accept_requests === 'partners' && cem.partner !== 'active')) return err(`${cem.name} isn't taking online requests from your funeral home. Call the office instead.`, 403);
    const deceased = clean(body.deceased, 120), at = clean(body.requested_for, 16);
    if (!deceased) return err('Enter the name of the person being buried.');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) return err('Pick the date and time you\'d like.');
    if (new Date(at + ':00Z') < new Date(Date.now() - 864e5)) return err('That date has already passed.');
    const spaceText = clean(body.space_text, 80);
    const sp = spaceText ? await db.prepare('SELECT id, label FROM spaces WHERE cemetery_id = ? AND upper(label) = upper(?)').bind(cem.id, spaceText).first() : null;
    const id = uid(), service = SERVICES.includes(body.service) ? body.service : clean(body.service, 60);
    await db.prepare(`INSERT INTO requests (id, org_id, cemetery_id, space_id, from_name, deceased, kind, requested_for, permit, notes, partner_org_id, submitted_by, space_text, rights_holder, died_on, service, container, contact_phone)
      VALUES (?, ?, ?, ?, ?, ?, 'opening', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, cem.org_id, cem.id, sp?.id || null, org.name, deceased, at, clean(body.permit, 40), clean(body.notes, 800), org.id, u.id, spaceText || null,
      clean(body.rights_holder, 120) || null, clean(body.died_on, 10) || null, service || null, clean(body.container, 80) || null, clean(body.contact_phone, 30) || org.phone || null).run();
    await db.prepare("INSERT OR IGNORE INTO partners (cemetery_org_id, partner_org_id, status, created_by) VALUES (?, ?, 'active', 'first request')").bind(cem.org_id, org.id).run();
    await db.prepare('INSERT INTO events (org_id, actor, entity, entity_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(cem.org_id, `${u.name}, ${org.name}`, 'request', id, 'received', `${org.name} asked to bury ${deceased} on ${at.replace('T', ' ')}${sp ? ` in ${sp.label}` : spaceText ? ` (grave given as "${spaceText}")` : ''}`).run();
    for (const s of await staffEmails(db, cem.org_id)) await sendMail(env, { to: { email: s.email, name: s.name }, replyTo: { email: u.email, name: `${u.name}, ${org.name}` }, fromName: `${org.name} via Yewkeep`,
      subject: `Burial request: ${deceased}, ${when(at)}`, heading: `${org.name} sent a burial request`,
      paras: [`${deceased}${body.died_on ? `, died ${clean(body.died_on, 10)}` : ''}.`, `Requested: ${when(at)}${service ? `, ${service.toLowerCase()}` : ''}.`, `Grave: ${sp ? sp.label : spaceText || 'not given'}${body.rights_holder ? `. Rights holder named by the family: ${clean(body.rights_holder, 120)}` : ''}.`, `Permit: ${clean(body.permit, 40) || 'not yet'}.`],
      button: { label: 'Check and book it', url: `${APP}/#requests?r=${id}` }, small: [`Reply to this email to reach ${u.name} at ${org.name}${org.phone ? `, or call ${org.phone}` : ''}.`], reason: `Sent to the office staff of ${cem.name} on Yewkeep. You can change who can send requests under Burial requests, Funeral homes.` });
    return J({ ok: true, id, matched: !!sp });
  }
  let mm;
  if ((mm = p.match(/^\/partner\/requests\/([\w-]+)(?:\/(permit))?$/))) {
    const r = await db.prepare(`SELECT r.*, s.label, c.name AS cem_name, c.address, c.city, c.state FROM requests r JOIN cemeteries c ON c.id = r.cemetery_id LEFT JOIN spaces s ON s.id = r.space_id WHERE r.id = ? AND r.partner_org_id = ?`).bind(mm[1], org.id).first();
    if (!r) return err('That request wasn\'t found.', 404);
    if (mm[2] === 'permit' && m === 'POST') {
      if (r.status !== 'new') return err('The cemetery has already decided this request.');
      await db.prepare('UPDATE requests SET permit = ? WHERE id = ?').bind(clean(body.permit, 40), r.id).run();
      await db.prepare('INSERT INTO events (org_id, actor, entity, entity_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(r.org_id, `${u.name}, ${org.name}`, 'request', r.id, 'permit recorded', `${org.name} added burial permit ${clean(body.permit, 40)} for ${r.deceased}`).run();
      return J({ ok: true });
    }
    return J({ request: r });
  }
  if (p === '/partner/team' && m === 'GET') return J({ users: (await db.prepare('SELECT name, email, role, invite_pending FROM users WHERE org_id = ? ORDER BY created_at').bind(org.id).all()).results });
  if (p === '/partner/team' && m === 'POST') {
    const email = clean(body.email, 160).toLowerCase(), name = clean(body.name, 80);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) return err('Enter their name and email.');
    if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return err('That email already has a Yewkeep account.', 409);
    const t = await makeUser(org.id, email, name, 'admin');
    await sendMail(env, { to: { email, name }, replyTo: { email: u.email, name: u.name }, fromName: `${u.name} via Yewkeep`, subject: `${u.name} added you to ${org.name} on Yewkeep`, heading: `You're on the ${org.name} team`,
      paras: [`${u.name} added you to ${org.name} on Yewkeep, so you can send burial requests to cemeteries and see their confirmations.`, 'Choose a password to sign in. The link works for 7 days.'],
      button: { label: 'Set my password', url: `${origin}/#reset?t=${t}&invite=1` }, image: 'banner', reason: `Sent because ${u.name} added this email to ${org.name} on Yewkeep.` });
    return J({ ok: true });
  }
  if (p === '/partner/profile' && m === 'POST' && u.role === 'admin') {
    await db.prepare('UPDATE orgs SET name = ?, phone = ?, city = ?, state = ? WHERE id = ?').bind(clean(body.name, 120) || org.name, clean(body.phone, 30) || null, clean(body.city, 80) || null, clean(body.state, 2).toUpperCase() || null, org.id).run();
    return J({ ok: true });
  }
  return err('Funeral home accounts can send and track burial requests. This part of Yewkeep is for cemetery offices.', 403);
}

// Cemetery side: which funeral homes can send requests, and inviting new ones.
export async function cemeteryPartnersApi(p, m, body, { db, env, u, org, J, err, log, origin, makeUser }) {
  if (!/^\/partners/.test(p)) return null;
  if (u.role === 'crew') return err('Only the office can manage funeral homes.', 403);
  if (p === '/partners' && m === 'GET') {
    const rows = (await db.prepare(`SELECT o.id, o.name, o.phone, o.city, o.state, p.status, p.created_at, (SELECT COUNT(*) FROM requests r WHERE r.partner_org_id = o.id AND r.org_id = ?) AS requests,
      (SELECT email FROM users x WHERE x.org_id = o.id ORDER BY x.created_at LIMIT 1) AS email FROM partners p JOIN orgs o ON o.id = p.partner_org_id WHERE p.cemetery_org_id = ? ORDER BY o.name`).bind(org.id, org.id).all()).results;
    return J({ partners: rows, accept: org.accept_requests });
  }
  if (p === '/partners/settings' && m === 'POST') {
    if (u.role !== 'admin') return err('Only an admin can change this.', 403);
    const v = ['anyone', 'partners', 'off'].includes(body.accept) ? body.accept : 'anyone';
    await db.prepare('UPDATE orgs SET accept_requests = ? WHERE id = ?').bind(v, org.id).run();
    await log('partners', org.id, 'settings', v === 'anyone' ? 'Any funeral home on Yewkeep can send burial requests' : v === 'partners' ? 'Only listed funeral homes can send burial requests' : 'Online burial requests turned off');
    return J({ ok: true });
  }
  if (p === '/partners/invite' && m === 'POST') {
    const email = clean(body.email, 160).toLowerCase(), firm = clean(body.firm, 120), name = clean(body.name, 80) || firm;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !firm) return err('Enter the funeral home\'s name and an email address there.');
    const existing = await db.prepare('SELECT u.id, u.name, o.id AS org_id, o.type, o.name AS org_name FROM users u JOIN orgs o ON o.id = u.org_id WHERE u.email = ?').bind(email).first();
    let partnerOrg, link = `${origin}/#requests`, firstTime = false;
    if (existing) {
      if (existing.type !== 'funeral_home') return err('That email belongs to a cemetery account, not a funeral home.');
      partnerOrg = existing.org_id;
    } else {
      partnerOrg = uid(); firstTime = true;
      await db.prepare("INSERT INTO orgs (id, name, plan, type) VALUES (?, ?, 'partner', 'funeral_home')").bind(partnerOrg, firm).run();
      link = `${origin}/#reset?t=${await makeUser(partnerOrg, email, name, 'admin')}&invite=1`;
    }
    await db.prepare("INSERT INTO partners (cemetery_org_id, partner_org_id, status, created_by) VALUES (?, ?, 'active', ?) ON CONFLICT (cemetery_org_id, partner_org_id) DO UPDATE SET status = 'active'").bind(org.id, partnerOrg, u.name).run();
    const sent = await sendMail(env, { to: { email, name: existing?.name || name }, replyTo: { email: u.email, name: `${u.name}, ${org.name}` }, fromName: `${org.name} via Yewkeep`,
      subject: `${org.name} invited ${existing?.org_name || firm} to send burial requests online`, heading: 'Send burial requests online',
      paras: [`${u.name} at ${org.name} added ${existing?.org_name || firm} as a funeral home partner on Yewkeep.`, 'Send a burial request in about two minutes. The office checks the grave, the permit and the crew\'s calendar, then you get a confirmation by email with a calendar invite.', firstTime ? 'Your account is free. Choose a password to get started.' : 'Sign in to send your next request.'],
      button: { label: firstTime ? 'Set up my free account' : 'Send a request', url: link }, image: 'banner', reason: `Sent because ${org.name} added this email as a funeral home partner on Yewkeep.` });
    await log('partners', partnerOrg, 'invited', `${existing?.org_name || firm} invited to send burial requests${sent.ok ? '' : ' (the email didn\'t send)'}`);
    return J({ ok: true, existing: !!existing, email_sent: sent.ok });
  }
  let mm;
  if ((mm = p.match(/^\/partners\/([\w-]+)\/(remove|restore)$/)) && m === 'POST') {
    const row = await db.prepare('SELECT o.name FROM partners p JOIN orgs o ON o.id = p.partner_org_id WHERE p.cemetery_org_id = ? AND p.partner_org_id = ?').bind(org.id, mm[1]).first();
    if (!row) return err('That funeral home isn\'t on your list.', 404);
    await db.prepare('UPDATE partners SET status = ? WHERE cemetery_org_id = ? AND partner_org_id = ?').bind(mm[2] === 'remove' ? 'removed' : 'active', org.id, mm[1]).run();
    await log('partners', mm[1], mm[2] === 'remove' ? 'removed' : 'restored', `${row.name} ${mm[2] === 'remove' ? 'can no longer send' : 'can send'} burial requests`);
    return J({ ok: true });
  }
  return null;
}
