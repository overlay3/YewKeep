// Payments: cemeteries take card payments for plots, openings and other fees through their own Stripe
// account (Stripe Connect, Accounts v2, direct charges). Yewkeep keeps 1.5% of each online payment as an
// application fee; Stripe bills its processing fee to the cemetery's account. Families pay a Stripe-hosted invoice.
import { verifySig } from './billing.js';

export const FEE_BPS = 150; // 1.5%
const VERSION = '2026-11-18.endive';
const KINDS = ['plot', 'opening', 'foundation', 'care', 'other'];
const feeOf = (cents) => Math.round((cents * FEE_BPS) / 10000);

const formEncode = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) => {
  if (v === undefined || v === null || v === '') return [];
  const key = prefix ? `${prefix}[${k}]` : k;
  if (Array.isArray(v)) return v.flatMap((x, i) => (typeof x === 'object' ? formEncode(x, `${key}[${i}]`) : [`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(x)}`]));
  if (typeof v === 'object') return formEncode(v, key);
  return [`${encodeURIComponent(key)}=${encodeURIComponent(v)}`];
});
// v1 call, optionally on a connected account.
async function s1(env, method, path, params, account) {
  const qs = params ? formEncode(params).join('&') : '';
  const r = await fetch('https://api.stripe.com/v1' + path + (method === 'GET' && qs ? '?' + qs : ''), {
    method, body: method === 'GET' ? undefined : qs,
    headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded', 'stripe-version': VERSION, ...(account ? { 'stripe-account': account } : {}) },
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error?.message || 'Stripe request failed'), { stripe: true });
  return data;
}
// v2 call (JSON).
async function s2(env, method, path, body) {
  const r = await fetch('https://api.stripe.com/v2' + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/json', 'stripe-version': VERSION },
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error?.message || 'Stripe request failed'), { stripe: true, code: data.error?.code });
  return data;
}

// Reads the account and turns it into one word the app can show: active, needs_info or pending.
async function accountStatus(env, db, org) {
  if (!org.connect_account) return { status: 'none' };
  const a = await s2(env, 'GET', `/core/accounts/${org.connect_account}?include=configuration.merchant&include=requirements`);
  const card = a.configuration?.merchant?.capabilities?.card_payments?.status;
  const due = (a.requirements?.entries || []).filter((e) => e.minimum_deadline?.status === 'currently_due' || e.minimum_deadline?.status === 'past_due');
  const status = card === 'active' ? 'active' : due.length ? 'needs_info' : 'pending';
  if (status !== org.connect_status) await db.prepare('UPDATE orgs SET connect_status = ? WHERE id = ?').bind(status, org.id).run();
  return { status, card, due: due.length, name: a.display_name };
}

// Applies a Stripe invoice's state to our sale row; records the buyer as rights holder once paid.
async function applyInvoice(db, sale, inv, log) {
  const status = inv.status === 'paid' ? 'paid' : inv.status === 'void' ? 'void' : inv.status === 'uncollectible' ? 'uncollectible' : 'open';
  if (status === sale.status) return sale;
  const paidAt = status === 'paid' ? new Date((inv.status_transitions?.paid_at || Date.now() / 1000) * 1000).toISOString() : null;
  const method = status === 'paid' ? (inv.paid_out_of_band ? 'check or cash' : 'online') : sale.method;
  await db.prepare('UPDATE sales SET status = ?, paid_at = COALESCE(?, paid_at), method = ?, number = COALESCE(?, number), invoice_url = COALESCE(?, invoice_url), invoice_pdf = COALESCE(?, invoice_pdf), fee = ? WHERE id = ?')
    .bind(status, paidAt, method, inv.number || null, inv.hosted_invoice_url || null, inv.invoice_pdf || null, status === 'paid' && !inv.paid_out_of_band ? (inv.application_fee_amount ?? sale.fee) : status === 'paid' ? 0 : sale.fee, sale.id).run();
  if (status === 'paid' && sale.status !== 'paid') {
    await log('sale', sale.id, 'paid', `${inv.number || 'Invoice'} paid ${inv.paid_out_of_band ? 'by check or cash' : 'online'}: ${'$' + (sale.total / 100).toFixed(2)} from ${sale.buyer_name}`);
    if (sale.add_holder && sale.space_id) {
      const has = await db.prepare('SELECT 1 FROM holders WHERE space_id = ? AND lower(name) = lower(?) AND ended IS NULL').bind(sale.space_id, sale.buyer_name).first();
      if (!has) await db.prepare('INSERT INTO holders (id, org_id, space_id, name, since, source) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), sale.org_id, sale.space_id, sale.buyer_name, paidAt.slice(0, 10), `Plot sale ${inv.number || ''}`.trim()).run();
      await db.prepare("UPDATE spaces SET status = 'rights', updated_at = datetime('now') WHERE id = ? AND status = 'available'").bind(sale.space_id).run();
      await log('space', sale.space_id, 'rights sold', `Rights recorded for ${sale.buyer_name} after ${inv.number || 'the invoice'} was paid`);
    }
  } else if (status !== sale.status && status !== 'open') await log('sale', sale.id, status, `${inv.number || 'Invoice'} for ${sale.buyer_name} marked ${status === 'void' ? 'void' : 'uncollectible'}`);
  return { ...sale, status };
}

export async function paymentsApi(p, m, body, ctx) {
  if (!/^\/(payments|fees|sales)/.test(p)) return null;
  const { db, env, u, org, J, err, log, origin, findSpace } = ctx;
  if (u.role === 'crew') return err('Only the office can see payments.', 403);
  if (!env.STRIPE_SECRET_KEY) return err('Payments are not switched on yet.', 503);
  try {
    if (p === '/payments' && m === 'GET') {
      const st = await accountStatus(env, db, org).catch(() => ({ status: org.connect_status || 'none' }));
      const year = new Date().getUTCFullYear() + '-01-01';
      const sums = await db.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'paid' AND paid_at >= ? THEN total END), 0) AS collected, COALESCE(SUM(CASE WHEN status = 'paid' AND paid_at >= ? THEN fee END), 0) AS fees, COALESCE(SUM(CASE WHEN status = 'open' THEN total END), 0) AS open, COUNT(CASE WHEN status = 'open' THEN 1 END) AS open_n FROM sales WHERE org_id = ?").bind(year, year, u.org_id).first();
      return J({ ...st, fee_pct: FEE_BPS / 100, admin: u.role === 'admin', ...sums });
    }
    if (p === '/payments/connect' && m === 'POST') {
      if (u.role !== 'admin') return err('Ask your account owner to set up payments.', 403);
      let acct = org.connect_account;
      if (!acct) {
        const a = await s2(env, 'POST', '/core/accounts', {
          display_name: org.name, contact_email: u.email, dashboard: 'full',
          identity: { country: 'us' },
          configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
          defaults: { currency: 'usd', responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' }, locales: ['en-US'] },
          metadata: { org_id: org.id },
        });
        acct = a.id;
        await db.prepare("UPDATE orgs SET connect_account = ?, connect_status = 'pending' WHERE id = ?").bind(acct, org.id).run();
        await log('payments', org.id, 'connect started', 'Started setting up online payments with Stripe');
      }
      const link = await s2(env, 'POST', '/core/account_links', { account: acct, use_case: { type: 'account_onboarding', account_onboarding: { return_url: `${origin}/#payments?connected=1`, refresh_url: `${origin}/#payments?resume=1` } } });
      return J({ url: link.url });
    }

    if (p === '/fees' && m === 'GET') return J({ fees: (await db.prepare('SELECT id, name, amount, kind FROM fees WHERE org_id = ? ORDER BY sort, name').bind(u.org_id).all()).results });
    if (p === '/fees' && m === 'POST') {
      const name = String(body.name || '').trim().slice(0, 80), amount = Math.round(+body.amount * 100);
      if (body.delete && body.id) { await db.prepare('DELETE FROM fees WHERE id = ? AND org_id = ?').bind(body.id, u.org_id).run(); return J({ ok: true }); }
      if (!name || !(amount > 0) || amount > 5e6) return err('Give the fee a name and a price between $0.01 and $50,000.');
      const kind = KINDS.includes(body.kind) ? body.kind : 'other';
      if (body.id) await db.prepare('UPDATE fees SET name = ?, amount = ?, kind = ? WHERE id = ? AND org_id = ?').bind(name, amount, kind, body.id, u.org_id).run();
      else await db.prepare('INSERT INTO fees (id, org_id, name, amount, kind, sort) VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM fees WHERE org_id = ?))').bind(crypto.randomUUID(), u.org_id, name, amount, kind, u.org_id).run();
      await log('fees', u.org_id, 'price list', `Price list: ${name} ${'$' + (amount / 100).toFixed(2)}`);
      return J({ ok: true });
    }

    if (p === '/sales' && m === 'GET') {
      let rows = (await db.prepare(`SELECT s.*, sp.label AS space, sp.cemetery_id, c.name AS cemetery FROM sales s LEFT JOIN spaces sp ON sp.id = s.space_id LEFT JOIN cemeteries c ON c.id = sp.cemetery_id WHERE s.org_id = ? ORDER BY s.created_at DESC LIMIT 200`).bind(u.org_id).all()).results;
      // Catch up on anything a webhook missed: refresh up to 8 open invoices.
      if (org.connect_account) for (const s of rows.filter((r) => r.status === 'open' && r.stripe_invoice).slice(0, 8)) {
        try { const inv = await s1(env, 'GET', '/invoices/' + s.stripe_invoice, null, org.connect_account); Object.assign(s, await applyInvoice(db, s, inv, log)); } catch (e) { /* keep showing the last known state */ }
      }
      rows = rows.map((r) => ({ ...r, items: JSON.parse(r.items || '[]') }));
      return J({ sales: rows });
    }
    if (p === '/sales' && m === 'POST') {
      if (!org.connect_account || org.connect_status !== 'active') {
        const st = await accountStatus(env, db, org).catch(() => ({ status: 'none' }));
        if (st.status !== 'active') return err('Finish setting up payments before sending invoices.', 409);
      }
      const name = String(body.buyer_name || '').trim().slice(0, 120), email = String(body.buyer_email || '').trim().toLowerCase().slice(0, 160);
      if (!name) return err('Enter who is paying.');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter the buyer\'s email so Stripe can send the invoice.');
      const items = (Array.isArray(body.items) ? body.items : []).map((i) => ({ name: String(i.name || '').trim().slice(0, 120), amount: Math.round(+i.amount * 100), kind: KINDS.includes(i.kind) ? i.kind : 'other' })).filter((i) => i.name && i.amount > 0);
      if (!items.length) return err('Add at least one charge with a price.');
      const total = items.reduce((a, i) => a + i.amount, 0);
      if (total < 100 || total > 10e6) return err('Invoices can be between $1 and $100,000.');
      let space = null;
      if (body.space) {
        // The grave is looked up in the cemetery the office is working in.
        space = await findSpace(body.space);
        if (!space) return err(`There's no grave ${body.space} in this cemetery's register.`);
      }
      const addHolder = !!body.add_holder && !!space;
      if (addHolder && space.status === 'interred') return err(`${space.label} is already occupied. Untick "record the buyer as rights holder" to bill for it anyway.`);
      if (addHolder && space.status === 'unknown') return err(`Nobody knows yet what's in ${space.label}. Resolve it in the register before you sell it, or untick "record the buyer as rights holder" to bill for something else.`);
      const days = Math.max(1, Math.min(90, Math.round(+body.due_days || 30))), fee = feeOf(total), id = crypto.randomUUID(), acct = org.connect_account;
      const prior = await db.prepare('SELECT stripe_customer FROM sales WHERE org_id = ? AND buyer_email = ? AND stripe_customer IS NOT NULL LIMIT 1').bind(u.org_id, email).first();
      const customer = prior?.stripe_customer || (await s1(env, 'POST', '/customers', { name, email, metadata: { yewkeep_org: org.id } }, acct)).id;
      const memo = String(body.memo || '').trim().slice(0, 500);
      const inv = await s1(env, 'POST', '/invoices', {
        customer, collection_method: 'send_invoice', days_until_due: days, application_fee_amount: fee, auto_advance: 'false', pending_invoice_items_behavior: 'exclude',
        description: memo || (space ? `${space.label}` : undefined), footer: 'Questions about this invoice? Reply to the cemetery office.',
        custom_fields: space ? [{ name: 'Grave', value: space.label }] : undefined,
        metadata: { yewkeep_sale: id, yewkeep_org: org.id, space: space?.label },
      }, acct);
      for (const i of items) await s1(env, 'POST', '/invoiceitems', { customer, invoice: inv.id, amount: i.amount, currency: 'usd', description: i.name }, acct);
      const fin = await s1(env, 'POST', `/invoices/${inv.id}/finalize`, { auto_advance: 'false' }, acct);
      await s1(env, 'POST', `/invoices/${inv.id}/send`, {}, acct).catch(() => {});
      await db.prepare('INSERT INTO sales (id, org_id, space_id, buyer_name, buyer_email, items, total, fee, memo, add_holder, status, stripe_customer, stripe_invoice, number, invoice_url, invoice_pdf, due_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, u.org_id, space?.id || null, name, email, JSON.stringify(items), total, fee, memo || null, addHolder ? 1 : 0, 'open', customer, fin.id, fin.number, fin.hosted_invoice_url, fin.invoice_pdf, fin.due_date ? new Date(fin.due_date * 1000).toISOString() : null, u.name).run();
      await log('sale', id, 'invoiced', `Invoice ${fin.number} for ${'$' + (total / 100).toFixed(2)} sent to ${name}${space ? ` for ${space.label}` : ''}`);
      return J({ ok: true, id, number: fin.number, url: fin.hosted_invoice_url, total, fee });
    }
    let mm;
    if ((mm = p.match(/^\/sales\/([\w-]+)\/(void|remind|paid)$/)) && m === 'POST') {
      const sale = await db.prepare('SELECT * FROM sales WHERE id = ? AND org_id = ?').bind(mm[1], u.org_id).first();
      if (!sale) return err('That invoice wasn\'t found.', 404);
      if (sale.status !== 'open') return err('Only open invoices can be changed.');
      const acct = org.connect_account, action = mm[2];
      if (action === 'remind') { await s1(env, 'POST', `/invoices/${sale.stripe_invoice}/send`, {}, acct); await log('sale', sale.id, 'reminded', `Invoice ${sale.number} sent again to ${sale.buyer_email}`); return J({ ok: true }); }
      const inv = action === 'void' ? await s1(env, 'POST', `/invoices/${sale.stripe_invoice}/void`, {}, acct) : await s1(env, 'POST', `/invoices/${sale.stripe_invoice}/pay`, { paid_out_of_band: 'true' }, acct);
      await applyInvoice(db, sale, inv, log);
      return J({ ok: true });
    }
  } catch (e) {
    if (e.stripe) return err(`Stripe said: ${e.message}`, 502);
    throw e;
  }
  return null;
}

// Connect webhook: events from cemeteries' own Stripe accounts (invoice paid, account updated, refunds, disputes).
export async function connectWebhook(req, env) {
  const payload = await req.text(), db = env.DB;
  const secret = (await db.prepare("SELECT value FROM settings WHERE key = 'connect_whsec'").first())?.value;
  if (!(await verifySig(secret, payload, req.headers.get('stripe-signature')))) return new Response('Bad signature', { status: 400 });
  const ev = JSON.parse(payload), o = ev.data.object;
  if (await db.prepare('SELECT 1 FROM stripe_events WHERE id = ?').bind(ev.id).first()) return new Response('ok');
  const org = ev.account ? await db.prepare('SELECT * FROM orgs WHERE connect_account = ?').bind(ev.account).first() : null;
  if (org) {
    const log = (entity, id, action, detail) => db.prepare('INSERT INTO events (org_id, actor, entity, entity_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(org.id, 'Payments', entity, id, action, detail).run();
    if (ev.type.startsWith('invoice.')) {
      const sale = await db.prepare('SELECT * FROM sales WHERE stripe_invoice = ? AND org_id = ?').bind(o.id, org.id).first();
      if (sale) {
        if (ev.type === 'invoice.payment_failed') await log('sale', sale.id, 'failed', `A payment attempt on ${o.number} didn't go through`);
        else await applyInvoice(db, sale, o, log);
      }
    }
    if (ev.type === 'account.updated') await accountStatus(env, db, org).catch(() => {});
    if (ev.type === 'charge.refunded' || ev.type === 'charge.dispute.created') {
      const invId = o.invoice || null, sale = invId ? await db.prepare('SELECT * FROM sales WHERE stripe_invoice = ?').bind(invId).first() : null;
      const amt = '$' + ((o.amount_refunded || o.amount || 0) / 100).toFixed(2);
      if (sale && ev.type === 'charge.refunded' && o.refunded) await db.prepare("UPDATE sales SET status = 'refunded' WHERE id = ?").bind(sale.id).run();
      await log('sale', sale?.id || org.id, ev.type === 'charge.refunded' ? 'refunded' : 'disputed', ev.type === 'charge.refunded' ? `Refunded ${amt}${sale ? ' on ' + sale.number : ''}` : `A card holder disputed ${amt}${sale ? ' on ' + sale.number : ''}. Respond in your Stripe dashboard.`);
    }
  }
  await db.prepare('INSERT OR IGNORE INTO stripe_events (id, type) VALUES (?, ?)').bind(ev.id, ev.type).run();
  return new Response('ok');
}
