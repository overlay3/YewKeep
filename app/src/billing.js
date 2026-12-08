// Billing: plans, limits, Stripe Checkout, pay-by-invoice, customer portal and webhooks.
// Stripe is called over plain fetch so the Worker needs no SDK. Set STRIPE_SECRET_KEY and
// STRIPE_WEBHOOK_SECRET as Worker secrets; without them the billing page still shows plans.
export const PLANS = {
  volunteer: { name: 'Volunteer', year: 0, month: 0, limit: 1000, cemeteries: 1 },
  cemetery: { name: 'Cemetery', year: 46800, month: 4900, limit: null, cemeteries: 1 },
  township: { name: 'Township', year: 94800, month: 9900, limit: null, cemeteries: 5 },
};
// How many cemeteries an account can hold. Quoted plans (city and multi-site) aren't in PLANS and get a high cap.
export const cemeteryLimit = (org) => PLANS[org.plan]?.cemeteries ?? 50;
export const VOLUNTEER_LIMIT = 1000;
const PAID = ['active', 'trialing', 'past_due'];

export function access(org, spaces) {
  const now = Date.now(), trialLeft = org.trial_ends ? Math.ceil((new Date(org.trial_ends) - now) / 864e5) : null;
  const paid = PAID.includes(org.sub_status);
  const inTrial = !paid && trialLeft != null && trialLeft > 0 && org.plan !== 'volunteer';
  let state = 'free';
  if (paid) state = org.sub_status === 'past_due' ? 'past_due' : 'paid';
  else if (inTrial) state = 'trial';
  else if (org.plan !== 'volunteer') state = spaces <= VOLUNTEER_LIMIT ? 'downgrade' : 'locked';
  const limit = state === 'free' || state === 'downgrade' ? VOLUNTEER_LIMIT : null;
  return { state, trial_days: inTrial ? trialLeft : null, limit, spaces, read_only: state === 'locked' };
}

const formEncode = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) => {
  if (v === undefined || v === null || v === '') return [];
  const key = prefix ? `${prefix}[${k}]` : k;
  if (Array.isArray(v)) return v.flatMap((x, i) => (typeof x === 'object' ? formEncode(x, `${key}[${i}]`) : [`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(x)}`]));
  if (typeof v === 'object') return formEncode(v, key);
  return [`${encodeURIComponent(key)}=${encodeURIComponent(v)}`];
});
export async function stripe(env, method, path, params) {
  const base = env.STRIPE_API || 'https://api.stripe.com';
  const qs = params ? formEncode(params).join('&') : '';
  const r = await fetch(base + '/v1' + path + (method === 'GET' && qs ? '?' + qs : ''), {
    method, body: method === 'GET' ? undefined : qs,
    headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded', 'stripe-version': '2026-11-18.endive' },
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error?.message || 'Stripe request failed'), { stripe: true });
  return data;
}
// Stripe Tax only works once Tax Settings are active (head office set). Until then, don't send automatic_tax.
let taxCache = { at: 0, on: false };
async function taxOn(env) {
  if (Date.now() - taxCache.at < 6e5) return taxCache.on;
  try { const t = await stripe(env, 'GET', '/tax/settings'); taxCache = { at: Date.now(), on: t.status === 'active' }; } catch (e) { taxCache = { at: Date.now(), on: false }; }
  return taxCache.on;
}
async function priceFor(env, plan, interval) {
  const key = `yewkeep_${plan}_${interval}`;
  const found = await stripe(env, 'GET', '/prices', { lookup_keys: [key], active: 'true' });
  if (found.data?.length) return found.data[0].id;
  const p = PLANS[plan];
  const made = await stripe(env, 'POST', '/prices', { currency: 'usd', unit_amount: interval === 'year' ? p.year : p.month, recurring: { interval }, tax_behavior: 'exclusive', lookup_key: key, product_data: { name: `Yewkeep ${p.name}`, tax_code: 'txcd_10103001' } });
  return made.id;
}
async function customerFor(env, db, org, u, email) {
  if (org.stripe_customer) {
    if (email) await stripe(env, 'POST', '/customers/' + org.stripe_customer, { email });
    return org.stripe_customer;
  }
  const c = await stripe(env, 'POST', '/customers', { name: org.name, email: email || u.email, metadata: { org_id: org.id } });
  await db.prepare('UPDATE orgs SET stripe_customer = ? WHERE id = ?').bind(c.id, org.id).run();
  return c.id;
}
// Stripe needs trial_end at least 48 hours ahead; a shorter remainder is billed now.
const trialEnd = (org) => (org.trial_ends && new Date(org.trial_ends) - Date.now() > 49 * 36e5 ? Math.floor(new Date(org.trial_ends) / 1000) : undefined);

export async function billingApi(p, m, body, ctx) {
  if (!p.startsWith('/billing')) return null;
  const { db, env, u, org, spaces, origin, J, err, log } = ctx;
  const ready = !!env.STRIPE_SECRET_KEY;
  const plan = PLANS[body.plan] && body.plan !== 'volunteer' ? body.plan : null, interval = body.interval === 'month' ? 'month' : 'year';
  // Don't sell a plan that covers fewer cemeteries than the account already keeps.
  if (plan && ['/billing/trial', '/billing/checkout', '/billing/invoice'].includes(p) && m === 'POST') {
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM cemeteries WHERE org_id = ? AND demo = 0').bind(org.id).first()).n;
    if (n > PLANS[plan].cemeteries) return err(`You keep ${n} cemeteries in Yewkeep, and the ${PLANS[plan].name} plan covers ${PLANS[plan].cemeteries === 1 ? 'one' : PLANS[plan].cemeteries}. Choose the Township plan, or remove the cemeteries you don't need first.`, 409);
  }
  if (p === '/billing' && m === 'GET') {
    let invoices = [];
    if (ready && org.stripe_customer) {
      try { invoices = (await stripe(env, 'GET', '/invoices', { customer: org.stripe_customer, limit: 12 })).data.map((i) => ({ number: i.number, total: i.total, status: i.status, due: i.due_date, created: i.created, url: i.hosted_invoice_url, pdf: i.invoice_pdf })); } catch (e) { /* show the page without invoices */ }
    }
    return J({ ready, plan: org.plan, interval: org.billing_interval || 'year', pay_method: org.pay_method, sub_status: org.sub_status, period_end: org.period_end, billing_email: org.billing_email || u.email, had_trial: !!org.had_trial, has_customer: !!org.stripe_customer, access: access(org, spaces), plans: PLANS, invoices });
  }
  if (u.role !== 'admin') return err('Only an admin can change billing.', 403);
  if (p === '/billing/trial' && m === 'POST') {
    if (org.had_trial) return err('Your free trial has been used. Choose a plan to upgrade.');
    if (!plan) return err('Pick the Cemetery or Township plan.');
    const ends = new Date(Date.now() + 30 * 864e5).toISOString();
    await db.prepare('UPDATE orgs SET plan = ?, trial_ends = ?, had_trial = 1 WHERE id = ?').bind(plan, ends, org.id).run();
    await log('billing', org.id, 'trial', `Started a 30-day ${PLANS[plan].name} trial`);
    return J({ ok: true });
  }
  if (!ready) return err('Payments are not switched on yet. Your trial and data are not affected.', 503);
  if (p === '/billing/checkout' && m === 'POST') {
    if (!plan) return err('Pick the Cemetery or Township plan.');
    const customer = await customerFor(env, db, org, u);
    const tax = await taxOn(env);
    const s = await stripe(env, 'POST', '/checkout/sessions', {
      mode: 'subscription', customer, client_reference_id: org.id, allow_promotion_codes: 'true',
      billing_address_collection: 'required', customer_update: { address: 'auto', name: 'auto' }, tax_id_collection: { enabled: 'true' },
      automatic_tax: tax ? { enabled: 'true' } : undefined,
      line_items: [{ price: await priceFor(env, plan, interval), quantity: 1 }],
      subscription_data: { trial_end: trialEnd(org), metadata: { org_id: org.id, plan } },
      success_url: origin + '/#billing?paid=1', cancel_url: origin + '/#billing',
    });
    return J({ url: s.url });
  }
  if (p === '/billing/invoice' && m === 'POST') {
    if (!plan) return err('Pick the Cemetery or Township plan.');
    const email = String(body.billing_email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Enter the email that should receive invoices.');
    if (PLANS[org.plan] && ['active', 'trialing', 'past_due'].includes(org.sub_status)) return err('You already have a plan. Use Manage billing to change it.');
    const a = body.address || {}, addr = { line1: String(a.line1 || '').slice(0, 120), city: String(a.city || '').slice(0, 60), state: String(a.state || '').slice(0, 30), postal_code: String(a.postal_code || '').slice(0, 12), country: 'US' };
    if (!addr.line1 || !addr.city || !addr.state || !addr.postal_code) return err('Enter the billing address that should appear on the invoice.');
    const customer = await customerFor(env, db, org, u, email);
    await stripe(env, 'POST', '/customers/' + customer, { address: addr, name: String(body.legal_name || org.name).slice(0, 120) });
    const po = String(body.po || '').trim().slice(0, 30);
    if (po) await stripe(env, 'POST', '/customers/' + customer, { invoice_settings: { custom_fields: [{ name: 'PO number', value: po }] } });
    const sub = await stripe(env, 'POST', '/subscriptions', {
      customer, collection_method: 'send_invoice', days_until_due: 30, items: [{ price: await priceFor(env, plan, interval) }],
      automatic_tax: (await taxOn(env)) ? { enabled: 'true' } : undefined,
      trial_end: trialEnd(org), metadata: { org_id: org.id, plan },
    });
    await db.prepare('UPDATE orgs SET plan = ?, stripe_subscription = ?, sub_status = ?, billing_interval = ?, pay_method = ?, billing_email = ? WHERE id = ?').bind(plan, sub.id, sub.status, interval, 'invoice', email, org.id).run();
    await log('billing', org.id, 'invoice', `${PLANS[plan].name} plan, billed by invoice to ${email}${po ? ', PO ' + po : ''}`);
    return J({ ok: true, status: sub.status });
  }
  if (p === '/billing/portal' && m === 'POST') {
    if (!org.stripe_customer) return err('There is no billing account yet. Choose a plan first.');
    const s = await stripe(env, 'POST', '/billing_portal/sessions', { customer: org.stripe_customer, return_url: origin + '/#billing', configuration: env.STRIPE_PORTAL_CONFIG || undefined });
    return J({ url: s.url });
  }
  return null;
}

const verify = (env, payload, header) => verifySig(env.STRIPE_WEBHOOK_SECRET, payload, header);
export async function verifySig(secret, payload, header) {
  const parts = Object.fromEntries((header || '').split(',').map((x) => x.split('=')));
  if (!secret || !parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - +parts.t) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${parts.t}.${payload}`));
  const hexSig = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const vs = header.split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
  return vs.some((v) => v.length === hexSig.length && [...v].reduce((a, c, i) => a | (c.charCodeAt(0) ^ hexSig.charCodeAt(i)), 0) === 0);
}
export async function webhook(req, env) {
  const payload = await req.text();
  if (!env.STRIPE_WEBHOOK_SECRET || !(await verify(env, payload, req.headers.get('stripe-signature')))) return new Response('Bad signature', { status: 400 });
  const ev = JSON.parse(payload), db = env.DB, o = ev.data.object;
  if (await db.prepare('SELECT 1 FROM stripe_events WHERE id = ?').bind(ev.id).first()) return new Response('ok');
  const logAs = (org, action, detail) => db.prepare('INSERT INTO events (org_id, actor, entity, entity_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(org, 'Billing', 'billing', org, action, detail).run();
  if (ev.type === 'checkout.session.completed' && o.client_reference_id) {
    await db.prepare("UPDATE orgs SET stripe_customer = ?, stripe_subscription = ?, pay_method = 'card' WHERE id = ?").bind(o.customer, o.subscription, o.client_reference_id).run();
  }
  if (ev.type.startsWith('customer.subscription.')) {
    const org = o.metadata?.org_id;
    if (org) {
      const plan = PLANS[o.metadata.plan] ? o.metadata.plan : null;
      const item = o.items?.data?.[0], end = o.current_period_end || item?.current_period_end;
      const status = ev.type === 'customer.subscription.deleted' ? 'canceled' : o.status;
      await db.prepare('UPDATE orgs SET stripe_subscription = ?, sub_status = ?, billing_interval = ?, period_end = ?, plan = COALESCE(?, plan) WHERE id = ?')
        .bind(o.id, status, item?.price?.recurring?.interval || null, end ? new Date(end * 1000).toISOString() : null, status === 'canceled' ? null : plan, org).run();
      if (status === 'canceled') await db.prepare("UPDATE orgs SET trial_ends = NULL WHERE id = ?").bind(org).run();
      await logAs(org, status, `Subscription ${status}${plan ? ' on the ' + PLANS[plan].name + ' plan' : ''}`);
    }
  }
  if (ev.type === 'checkout.session.async_payment_failed' && o.client_reference_id) await logAs(o.client_reference_id, 'failed', 'Bank payment from checkout did not go through');
  if (ev.type === 'customer.updated' && o.email) await db.prepare('UPDATE orgs SET billing_email = ? WHERE stripe_customer = ? AND pay_method = ?').bind(o.email, o.id, 'invoice').run();
  if (['charge.refunded', 'charge.dispute.created', 'radar.early_fraud_warning.created'].includes(ev.type)) {
    const cust = o.customer || o.charge?.customer, org = cust ? await db.prepare('SELECT id FROM orgs WHERE stripe_customer = ?').bind(cust).first() : null;
    const what = { 'charge.refunded': 'Payment refunded', 'charge.dispute.created': 'Payment disputed by the card holder', 'radar.early_fraud_warning.created': 'Card issuer flagged a payment as possible fraud' }[ev.type];
    if (org) await logAs(org.id, ev.type.split('.').pop(), `${what}${o.amount ? ': $' + (o.amount / 100).toFixed(2) : ''}`);
  }
  if (ev.type === 'invoice.paid' || ev.type === 'invoice.payment_failed') {
    const org = await db.prepare('SELECT id FROM orgs WHERE stripe_customer = ?').bind(o.customer).first();
    if (org) await logAs(org.id, ev.type === 'invoice.paid' ? 'paid' : 'failed', `Invoice ${o.number || ''} ${ev.type === 'invoice.paid' ? 'paid' : 'payment failed'}: $${(o.total / 100).toFixed(2)}`);
  }
  await db.prepare('INSERT INTO stripe_events (id, type) VALUES (?, ?)').bind(ev.id, ev.type).run();
  return new Response('ok');
}
