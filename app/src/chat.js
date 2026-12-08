// Public support chat for yewkeep.com: answers from a fixed fact sheet, then hands off to a person by email.
import { EmailMessage } from 'cloudflare:email';

const FACTS = `Yewkeep is cemetery management software for clerks and grounds crews, made in Michigan. Website yewkeep.com, app at app.yewkeep.com, email hello@yewkeep.com.
What it does: a searchable register of every grave, rights holder and burial; a cemetery map drawn from the register; burial requests from funeral homes checked six ways before booking (space, occupancy, capacity, rights holder, permit, crew calendar); work orders the crew opens on a phone, with a printable route sheet; an activity log of every change; CSV export of everything at any time. Staff, crew, volunteer and funeral director accounts are free and unlimited.
Prices: Volunteer plan is free for one cemetery up to 1,000 spaces, every feature. Cemetery plan is $39 a month billed yearly ($468 a year) or $49 month to month, for one cemetery of any size. Township plan is $79 a month billed yearly ($948 a year) or $99 month to month, for up to five cemeteries, with invoice and purchase order billing. On the Township plan an admin adds cemeteries from the menu at the top of the app's sidebar; each cemetery has its own register, map, burial requests and work orders, and the same menu switches between them. Yearly billing saves 20%. Paid plans start with a 30-day free trial, no card needed. After a trial, cemeteries under 1,000 spaces move to the free plan; larger ones become read-only until a plan is chosen, and export always works.
Getting records in: instant import reads Excel or CSV files, matches columns and shows every change before saving, free. Custom import: send any file and the team cleans it up and loads it within two business days, free. Typing up paper ledgers costs $0.50 a record and the first 100 are free.
Services: drone mapping in Southern Michigan is $750 a site up to 5 acres plus $60 for each extra acre; linking every space on a plat to the register is $0.35 a space; marker photos are $0.40 each; a small-cemetery setup package is $899 flat for up to 1,000 spaces (drone map, every space linked, ledger typed).
There is no App Store app: the office and crew use the web app at app.yewkeep.com in any phone or computer browser. Records are encrypted, backed up with 30-day point-in-time recovery, and every change is logged; two-step sign-in with an authenticator app is available to everyone (with ten one-time recovery codes), and an admin can require it for the whole account; details at yewkeep.com/security, plus yewkeep.com/privacy and yewkeep.com/terms. Funeral homes: free accounts for any number of directors at app.yewkeep.com/#funeral-home (details at yewkeep.com/solutions/funeral-homes); a funeral home can send a burial request to any Yewkeep cemetery that takes them online, add the permit later, and gets an email with a calendar invite when the office approves, or the office's reason if it declines; funeral homes never see a cemetery's register; a cemetery chooses whether any funeral home, only ones it added, or nobody can send requests, and can invite funeral homes by email. Burial scheduling details: yewkeep.com/features/burial-scheduling. Plot sales: the office sends an invoice from its price list, the family pays by card to the cemetery's own Stripe account (Yewkeep keeps 1.5% of online payments; Stripe card fees apply; no Yewkeep fee on checks or cash), and the buyer is recorded as rights holder when it's paid; from the grave's record the office can issue a numbered certificate of burial rights (numbered per cemetery, or using the number of an existing paper certificate) and print it on one letter page, with wording an admin sets; details at yewkeep.com/features/plot-sales-and-deeds. Guide to cemetery deeds, transfers and inheritances: yewkeep.com/guides/interment-rights-and-deed-transfers. For cemetery associations: yewkeep.com/solutions/cemetery-associations. For townships: yewkeep.com/solutions/township-cemeteries. For cities and villages: yewkeep.com/solutions/municipal-cemeteries. For church cemeteries: yewkeep.com/solutions/church-cemeteries. The crew's view (work orders and the map on a phone, free crew logins): yewkeep.com/features/crew-app. Free cemetery deed transfer form (PDF and Word): yewkeep.com/resources/cemetery-deed-transfer-form. Free download: a one-page grave opening request form (fillable PDF and editable Word file) at yewkeep.com/resources/grave-opening-request-form, and a guide to scheduling burials with funeral homes, with Michigan notice rules, at yewkeep.com/guides/burial-scheduling-with-funeral-homes. Public grave search: free on every plan, a cemetery can publish its burial records at yewkeep.com/graves with a search box, a page for every burial and the grave marked on its map; only burials are shown (never owners, contact details or prices); recent burials or any record can be hidden; a search box can be embedded on the cemetery's own website; families can search at yewkeep.com/graves. Cemetery directory: yewkeep.com/cemeteries/michigan lists every Michigan cemetery (about 3,600, by county and township) with its location, directions, nearby cemeteries and who keeps its records; families can ask for a cemetery's records to be put online. Online payments: cemeteries can send invoices for plots, openings and other fees that families pay by card online; the money goes to the cemetery's own Stripe account, Yewkeep keeps 1.5% of each online payment and Stripe charges its card processing fee; checks recorded in Yewkeep are free; this works on every plan, including the free one. Customers own their data and can export it any time. Payments are by card or, for townships, by invoice. A person answers email at hello@yewkeep.com and replies within a few hours.`;
const SYSTEM = `You are the support assistant on yewkeep.com. Answer only from these facts:\n${FACTS}\nRules: Reply in plain text, at most three short sentences, friendly and direct. Never invent prices, features, dates or promises that are not in the facts. If the question needs a person (a quote, a demo, a contract, a specific cemetery's records, a billing problem, anything not covered), say a person can help and ask them to leave their email in the chat. If asked about other companies, say only what the facts say about Yewkeep.`;

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
const out = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors } });
const oneLine = (v, n) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);
async function hashIp(ip) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('yk:' + ip)); return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join(''); }

export async function notify(env, subject, text, replyTo) {
  if (!env.MAIL) return false;
  const to = env.NOTIFY_TO || 'contact@erikleavell.com', from = 'notify@yewkeep.com';
  const raw = [`From: Yewkeep <${from}>`, `To: ${to}`, replyTo ? `Reply-To: ${oneLine(replyTo, 200)}` : '', `Subject: ${oneLine(subject, 160)}`, `Message-ID: <${crypto.randomUUID()}@yewkeep.com>`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', text].filter((l, i) => l !== '' || i > 6).join('\r\n');
  try { await env.MAIL.send(new EmailMessage(from, to, raw)); return true; } catch (e) { console.log('notify failed', e.message); return false; }
}

export async function chatApi(req, env, url) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return out({ error: 'Not found' }, 404);
  const db = env.DB, ip = await hashIp(req.headers.get('cf-connecting-ip') || 'local'), now = Date.now();
  const recent = (await db.prepare('SELECT COUNT(*) AS n FROM chat_hits WHERE ip = ? AND at > ?').bind(ip, now - 36e5).first()).n;
  if (recent > 40) return out({ reply: 'You\'ve sent a lot of messages. Leave your email and a person will pick this up.', ask_email: true });
  await db.prepare('INSERT INTO chat_hits (ip, at) VALUES (?, ?)').bind(ip, now).run();
  let body = {}; try { body = await req.json(); } catch (e) { return out({ error: 'Send JSON.' }, 400); }
  if (url.pathname === '/api/chat/lead') {
    const email = oneLine(body.email, 160).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return out({ error: 'That email doesn\'t look right.' }, 400);
    const transcript = (Array.isArray(body.messages) ? body.messages : []).slice(-20).map((m) => `${m.role === 'user' ? 'Visitor' : 'Bot'}: ${String(m.content || '').slice(0, 800)}`).join('\n');
    const question = oneLine(body.question || (body.messages || []).filter((m) => m.role === 'user').map((m) => m.content).pop(), 500);
    await db.prepare('INSERT INTO leads (id, email, name, question, transcript, page) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), email, oneLine([body.name, body.org].filter(Boolean).join(', '), 200), body.source === 'contact' ? `[${oneLine(body.topic, 60) || 'contact'}] ` + String(body.question || '').slice(0, 4000) : question, transcript, oneLine(body.page, 300)).run();
    const form = body.source === 'contact', who = [oneLine(body.name, 80), oneLine(body.org, 120)].filter(Boolean).join(', ');
    const topic = oneLine(body.topic, 80);
    await notify(env, form ? `Contact form${topic ? ' (' + topic + ')' : ''}: ${who || email}` : `Website question from ${email}`,
      form ? `${who ? who + ' <' + email + '>' : email} wrote from the contact page${topic ? ' about: ' + topic : ''}:\n\n${String(body.question || '').slice(0, 4000) || '(no message)'}\n\nReply to this email to answer them directly.`
        : `${email} asked on ${oneLine(body.page, 300) || 'yewkeep.com'}:\n\n${question || '(no question typed)'}\n\nFull chat:\n${transcript || '(none)'}\n\nReply to this email to answer them directly.`, email);
    return out({ ok: true });
  }
  const msgs = (Array.isArray(body.messages) ? body.messages : []).filter((m) => ['user', 'assistant'].includes(m.role)).slice(-10).map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 600) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return out({ error: 'Ask a question.' }, 400);
  const turns = msgs.filter((m) => m.role === 'user').length;
  let reply = '';
  if (env.AI) {
    for (const model of ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fast']) {
      try { const r = await env.AI.run(model, { messages: [{ role: 'system', content: SYSTEM }, ...msgs], max_tokens: 220, temperature: 0.2 }); reply = String(r.response || '').trim(); if (reply) break; } catch (e) { console.log('ai', model, e.message); }
    }
  }
  if (!reply) reply = 'I can\'t answer that one right now. Leave your email and a person will reply within a few hours.';
  const handoff = /\b(email|person|someone|human|reach out)\b/i.test(reply) || turns >= 3;
  return out({ reply, ask_email: handoff });
}
