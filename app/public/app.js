{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ST = { available: 'Available', rights: 'Rights held', interred: 'Interred', unknown: 'Unknown', new: 'New', approved: 'Approved', declined: 'Declined', scheduled: 'Scheduled', opened: 'Opened', closed: 'Closed', flagged: 'Flagged', posted: 'Posted' };
const chip = (s) => `<span class="st st-${esc(s)}">${ST[s] || esc(s)}</span>`;
const shortWhen = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); if (!m) return when(s); const h = +m[4]; return `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m[2] - 1]} ${+m[3]}, ${h % 12 || 12}:${m[5]}${h < 12 ? 'am' : 'pm'}`; };
const when = (s) => (s ? esc(String(s).replace('T', ' at ').slice(0, 19)) : 'No date');
const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0 });
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let me = null, ob = null, view = {}, current = '', lastDone = -1;
// The cemetery the user is working in. Sent with every API call; remembered on this device.
const CEM_KEY = 'yk.cemetery';
try { view.cem = localStorage.getItem(CEM_KEY) || ''; } catch (e) { view.cem = ''; }
// Analytics: GA4 events (gtag loads only on app.yewkeep.com). Never sends names, emails or record details.
const track = (event, p = {}) => { if (window.gtag) window.gtag('event', event, p); };
// Google Ads conversion for a new lead (a cemetery account). Funeral home accounts are free and don't count.
const ADS_LEAD = 'AW-18603097007/NU74CJSupMgdEK_30qZF';
const adsLead = () => { if (window.gtag) window.gtag('event', 'conversion', { send_to: ADS_LEAD }); };
const planItem = (plan, interval) => [{ item_id: `${plan}-${interval}`, item_name: `${plan === 'township' ? 'Township' : 'Cemetery'} plan, ${interval === 'month' ? 'monthly' : 'yearly'}`, price: PRICE_C[plan]?.[interval], quantity: 1 }];
const sizeBand = (n) => (!n ? 'unknown' : n < 1000 ? 'under 1,000' : n < 5000 ? '1,000 to 5,000' : n < 20000 ? '5,000 to 20,000' : '20,000+');
const PRICE_C = { cemetery: { year: 468, month: 49 }, township: { year: 948, month: 99 } };
function trackApi(path, method, body, data) {
  const plan = body?.plan, interval = body?.interval;
  if (path === '/signup') { if (data?.exists) return track('sign_up_existing'); adsLead(); return track('sign_up', { method: 'email', plan: plan || 'volunteer' }); }
  if (path === '/login') return track(data?.link_sent ? 'login_link_requested' : 'login', { method: 'password' });
  if (path === '/login/link') return track('login_link_requested');
  if (path === '/login/link/verify') return track('login', { method: body?.token ? 'email_link' : 'email_code' });
  if (path === '/setup') return track(body?.skip ? 'setup_skipped' : 'setup_done', { plan: body?.plan || 'unchanged', cemetery_kind: body?.kind || 'none', size_band: sizeBand(+body?.size), records_source: body?.records || 'none' });
  if (path === '/account/password') return track('password_set');
  if (path === '/billing/trial') return track('trial_start', { plan });
  if (path === '/billing/checkout') return track('begin_checkout', { plan, interval, value: PRICE_C[plan]?.[interval], currency: 'USD', payment_type: 'card', items: planItem(plan, interval) });
  if (path === '/billing/invoice') return track('begin_checkout', { plan: body.plan, interval: body.interval, value: PRICE_C[body.plan]?.[body.interval], currency: 'USD', payment_type: 'invoice', items: planItem(body.plan, body.interval) });
  if (path === '/onboarding' && body?.done) return track('setup_step', { step: body.done });
  if (/^\/import\/[\w-]+\/commit$/.test(path)) return track('records_imported', { records: data?.added ?? data?.count });
  if (path === '/import/dry') return track('import_preview');
  if (path === '/uploads') return track('custom_import_sent');
  if (path === '/sample/clear') return track('sample_cleared');
  if (path === '/sections' && method === 'POST') return track('section_created', { graves: data?.made });
  if (/^\/sections\//.test(path) && (body?.rows || body?.display_name)) return track('section_edited', { change: body.rows ? 'size' : 'name' });
  if (/^\/requests\/[\w-]+\/approve$/.test(path)) return track('burial_request_approved');
  if (/^\/requests\/[\w-]+\/decline$/.test(path)) return track('burial_request_declined');
  if (path === '/work-orders' && method === 'POST') return track('work_order_created', { kind: body?.kind });
  if (/^\/work-orders\/[\w-]+/.test(path)) return track('work_order_updated', { status: body?.status });
  if (path === '/spaces' && method === 'POST') return track('space_added');
  if (path === '/users') return track('team_member_invited', { role: body?.role });
  if (path === '/payments/connect') return track('payments_setup_start');
  if (path === '/fees') return track(body?.delete ? 'price_removed' : 'price_saved');
  if (path === '/sales') return track('invoice_sent', { value: (data?.total || 0) / 100, currency: 'USD', platform_fee: (data?.fee || 0) / 100, has_grave: !!body?.space });
  if (/^\/sales\/[\w-]+\/paid$/.test(path)) return track('invoice_marked_paid');
  if (/^\/sales\/[\w-]+\/void$/.test(path)) return track('invoice_voided');
  if (/^\/sales\/[\w-]+\/remind$/.test(path)) return track('invoice_reminder_sent');
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3200); }
async function api(path, opts = {}) {
  const r = await fetch('/api' + path, { method: opts.method || 'GET', headers: { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(view.cem ? { 'x-cemetery': view.cem } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && !path.match(/login|signup/)) { me = null; location.hash = '#login'; throw new Error('signed out'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok && !data.checks) { track('app_error', { path: path.replace(/[0-9a-f-]{36}/g, ':id'), status: r.status }); throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: r.status }); }
  if (opts.method && opts.method !== 'GET') try { trackApi(path.split('?')[0].replace(/^(\/\w+\/)[0-9a-f-]{36}/, '$1x'), opts.method, opts.body, data); } catch (e) { /* analytics never breaks the app */ }
  return data;
}
const post = (path, body = {}) => api(path, { method: 'POST', body });
const formData = (f) => Object.fromEntries(new FormData(f).entries());
async function guard(btn, fn) { if (btn) btn.disabled = true; try { await fn(); } catch (e) { if (e.message !== 'signed out') toast(e.message); } finally { if (btn && btn.isConnected) btn.disabled = false; } }

/* ---------- the sprig: progress that grows from the trunk up ---------- */
const VB = '189 130 886 993', H = 993, BOTTOM = 1123;
// The symbols carry the same frame, so each copy has to be placed on it, or its left and top edges are cut off.
const AT = 'x="189" y="130" width="886" height="993"';
const fracAt = (y) => (BOTTOM - y) / H;
const SETUP_Y = [990, 880, 745, 600, 440, 280, 125], WIZ_Y = [990, 880, 745, 560, 400, 125];
let sid = 0;
function sprig(frac, full = false, cls = '', light = false) {
  const id = 'g' + ++sid, c = light ? '#FFFFFF' : '#0B3A2C';
  return `<svg class="sprig ${full ? 'full' : ''} ${cls}" viewBox="${VB}" aria-hidden="true"><defs><clipPath id="${id}"><rect class="grow-r" x="150" y="100" width="980" height="1040" style="transform:translateY(${((1 - frac) * H).toFixed(0)}px)"/></clipPath></defs>
    <use ${AT} href="/brand/sprites.svg#leaf" fill="${c}" opacity="${light ? 0.16 : 0.1}"/><g clip-path="url(#${id})"><use ${AT} href="/brand/sprites.svg#leaf" fill="${c}"/></g><g class="b"><use ${AT} href="/brand/sprites.svg#berry" fill="#A43A30"/></g></svg>`;
}
function grow(el, frac, full) { if (!el) return; const r = el.querySelector('.grow-r'); requestAnimationFrame(() => { r.style.transform = `translateY(${((1 - frac) * H).toFixed(0)}px)`; el.classList.toggle('full', !!full); }); }

/* ---------- sign up: an email, then five questions you can skip ---------- */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ICON = {
  church: 'M12 2v4M10 4h4M6 21V12l6-5 6 5v9M3 21h18M10 21v-4h4v4', township: 'M3 21h18M4 10h16M12 3l8 5H4l8-5zM6 10v8M10 10v8M14 10v8M18 10v8', city: 'M3 21h18M5 21V7l6-3v17M11 21V9h8v12M14 12h2M14 16h2M7 9h2M7 13h2M7 17h2',
  association: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M13 15.5c1-.4 2-.5 3-.5 3 0 6 2 6 5', private: 'M6 21V9a6 6 0 0 1 12 0v12M4 21h16M10 12h4M12 10v5', other: 'M5 12h.01M12 12h.01M19 12h.01M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0',
  spreadsheet: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16', paper: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7M8 11h7', software: 'M3 4h18v12H3zM8 20h8M12 16v4', fresh: 'M12 21v-8M12 13c0-4 3-6 7-6 0 4-3 6-7 6zM12 15c0-3-2-5-6-5 0 3 2 5 6 5z',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;
const KINDS = [['church', 'Church cemetery', 'Run by a parish or congregation'], ['township', 'Township or village', 'Kept by the clerk and sexton'], ['city', 'City or county', 'A parks or public works department'], ['association', 'Cemetery association', 'A board of volunteers or trustees'], ['private', 'Family or private', 'A small or historic burial ground'], ['other', 'Something else', 'Columbarium, natural burial, pet']];
const RECORDS = [['spreadsheet', 'A spreadsheet', 'Excel, Google Sheets or a CSV'], ['paper', 'Paper ledgers or cards', 'Plat books, index cards, burial books'], ['software', 'Another program', 'An older system or a database'], ['fresh', 'Starting from scratch', 'A new section or a new cemetery']];
const NEXT = {
  spreadsheet: 'Right after sign-up, drop your file in. Instant import matches your columns and shows every change before anything is saved.',
  paper: 'Photograph or scan the ledger pages and send them as a custom import. We type them up at $0.50 a record, and the first 100 are free.',
  software: 'Export to CSV or Excel and drop it in. If the export is messy, send it as a custom import and we\'ll load it within two business days, free.',
  fresh: 'Add spaces as you go, or send us your plat map and we\'ll set up the register for you.',
};
const PLAN_LINE = { volunteer: ['Volunteer', 'Free for good, up to 1,000 spaces'], cemetery: ['Cemetery', '30 days free, then $39 a month, billed yearly'], township: ['Township', '30 days free, then $79 a month for up to five cemeteries'] };
const PRICE = { volunteer: { year: 0, month: 0 }, cemetery: { year: 39, month: 49, total: 468 }, township: { year: 79, month: 99, total: 948 } };
const PLAN_WHAT = { volunteer: 'One cemetery up to 1,000 spaces. Every feature, unlimited logins.', cemetery: 'One cemetery of any size. Every feature, unlimited logins, phone support.', township: 'Up to five cemeteries. Invoice and purchase order billing, onboarding call.' };
function planCards(sel, rec, iv) {
  return `<div class="seg" role="group" aria-label="Billing period"><button type="button" data-iv="year" aria-pressed="${iv === 'year'}">Yearly, save 20%</button><button type="button" data-iv="month" aria-pressed="${iv === 'month'}">Monthly</button></div>
  <div class="pplans" role="radiogroup" aria-label="Plan">${Object.keys(PLAN_LINE).map((k) => { const p = PRICE[k];
    return `<button type="button" class="pcard ${k === sel ? 'on' : ''}" role="radio" aria-checked="${k === sel}" data-plan="${k}">${k === rec ? '<span class="rec">Fits your size</span>' : ''}
      <span class="pc-n">${PLAN_LINE[k][0]}</span><span class="pc-p">$${p[iv]}<small>${k === 'volunteer' ? ' for good' : '/mo'}</small></span>
      <span class="pc-b">${k === 'volunteer' ? 'No card, ever' : iv === 'year' ? `Billed yearly: $${p.total}` : 'Billed monthly'}</span><span class="pc-w">${PLAN_WHAT[k]}</span>
      <span class="pc-t">${k === 'volunteer' ? 'Free plan' : '30 days free, no card'}</span><i class="pc-c" aria-hidden="true"></i></button>`; }).join('')}</div>`;
}
const sizeAt = (v) => { const n = 25 * Math.pow(2000, v / 100); return n < 200 ? Math.round(n / 10) * 10 : n < 2000 ? Math.round(n / 50) * 50 : n < 20000 ? Math.round(n / 250) * 250 : Math.round(n / 1000) * 1000; };
const W = { step: 0, dir: 1, kind: '', v: 52, sized: false, records: '', org: '', cemetery: '', name: '', plan: '', locked: false, iv: 'year' };
const suggest = () => (W.locked ? W.plan : sizeAt(W.v) < 1000 ? 'volunteer' : ['township', 'city'].includes(W.kind) ? 'township' : 'cemetery');

function stage(capB, capS, frac, full) {
  return `<aside class="stage"><img class="wm" src="/brand/wordmark.svg" alt="Yewkeep"><img class="atlas" src="/brand/yew-1280.webp" alt="">
    <div class="grow">${sprig(frac, full, 'sway')}<div class="cap"><b id="capB">${capB}</b><span id="capS">${capS}</span></div></div></aside>`;
}
function signupView() {
  const qp = hashParam('plan');
  if (qp && PLAN_LINE[qp] && !W.locked) { W.plan = qp; W.locked = true; }
  const planNote = W.locked && W.plan !== 'volunteer' ? `<p class="muted">${PLAN_LINE[W.plan][0]} plan: ${PLAN_LINE[W.plan][1].charAt(0).toLowerCase() + PLAN_LINE[W.plan][1].slice(1)}. No card today.</p>` : '';
  app.innerHTML = `<div class="auth">${stage('Start for $0', 'Just your email. No card, no password.', fracAt(WIZ_Y[0]))}<section class="panelR"><div class="wiz"><form id="f" class="enter" novalidate>
    <h1>Start your free account</h1><p class="sub">Enter your work email and you're in, with a sample cemetery to try. A few quick questions come next, and you can skip them.</p>
    <label>Work email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>${planNote}
    <p class="terms">By starting you agree to the <a href="https://yewkeep.com/terms/" target="_blank" rel="noopener">terms</a> and <a href="https://yewkeep.com/privacy/" target="_blank" rel="noopener">privacy policy</a>.</p>
    <p class="err" id="e" hidden></p><div class="nav"><a href="#login" class="muted">I already have an account</a><button class="pri" type="submit">Start for $0</button></div></form></div></section></div>`;
  const f = $('#f'); f.email.focus();
  f.addEventListener('submit', async (e) => { e.preventDefault(); const em = f.email.value.trim(), b = e.submitter, say = (m) => { $('#e').hidden = false; $('#e').textContent = m; };
    if (!EMAIL_RE.test(em)) return say('Enter a valid email address.');
    b.disabled = true;
    try { const r = await post('/signup', { email: em, plan: W.locked ? W.plan : undefined, interval: W.iv });
      if (r.exists) return linkSent(em, 'You already have an account, so we emailed you a sign-in code instead.');
      me = null; W.step = 0; W.dir = 1; location.hash = '#setup'; }
    catch (x) { say(x.message); b.disabled = false; } });
}
// The setup questions, asked once the account exists. Every answer is optional; skipping keeps what's set so far.
function setupView() {
  if (!W.plan && me.org.plan !== 'volunteer') { W.plan = me.org.plan; W.locked = true; }
  app.innerHTML = `<div class="auth">${stage('You\'re in', 'Five quick questions set things up. Skip any time.', fracAt(WIZ_Y[W.step]))}<section class="panelR"><div class="wiz" id="wiz"></div></section></div>`;
  wizStep();
}
const STEP_NAMES = ['kind', 'size', 'records', 'names', 'plan'];
const goHome = () => { me = null; W.step = 0; if (location.hash === '#register') route(); else location.hash = '#register'; };
const setupAnswers = () => ({ kind: W.kind || undefined, size: W.sized ? sizeAt(W.v) : undefined, records: W.records || undefined, cemetery: W.cemetery || undefined, org: W.org || undefined, name: W.name || undefined, interval: W.iv });
function wizStep() {
  const s = W.step, box = $('#wiz'), cls = reduce ? '' : W.dir > 0 ? 'enter' : 'back enter';
  grow($('.stage .sprig'), fracAt(WIZ_Y[s]));
  const caps = [['You\'re in', 'Five quick questions set things up. Skip any time.'], ['Every cemetery is different', 'Size sets your plan. You can change it any time.'], ['Your records, your way', 'Bring a file, a ledger or nothing at all.'], ['Name the gate', 'This is what your staff and families will see.'], ['Last step', 'Pick a plan. Nothing is charged today.']][s];
  $('#capB').textContent = caps[0]; $('#capS').textContent = caps[1];
  const bar = `<div class="steps" aria-label="Step ${s + 1} of 5">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < s ? 'on' : i === s ? 'now' : ''}"></i>`).join('')}</div>`;
  const nav = (next = 'Continue', disabled = false) => `<p class="forgot"><a href="#register" id="skip">Skip the questions for now</a></p><div class="nav">${s ? '<button type="button" class="quiet" id="bk">Back</button>' : '<span></span>'}<button class="pri" type="submit" ${disabled ? 'disabled' : ''}>${next}</button></div>`;
  let body = '';
  if (s === 0) body = `<h1>What do you look after?</h1><p class="sub">We'll set things up the way your kind of cemetery usually works.</p>
    <div class="choices">${KINDS.map(([k, t, d]) => `<button type="button" class="choice" data-k="${k}" aria-pressed="${W.kind === k}">${icon(k)}<span>${t}<small>${d}</small></span></button>`).join('')}</div>`;
  if (s === 1) body = `<h1>About how many graves?</h1><p class="sub">Count every space, used or not. A rough number is fine.</p>
    <div class="sizer"><div class="n" id="szN"></div><input type="range" id="sz" min="0" max="100" value="${W.v}" aria-label="Number of spaces"><div class="plots" id="plots">${'<i></i>'.repeat(125)}</div>
    <div class="suggest"><span class="dot"></span><div><b id="sgB"></b><div class="muted" id="sgS"></div></div></div></div>`;
  if (s === 2) body = `<h1>Where are your records today?</h1><p class="sub">Whatever shape they're in, there's a quick way in.</p>
    <div class="choices wide">${RECORDS.map(([k, t, d]) => `<button type="button" class="choice" data-r="${k}" aria-pressed="${W.records === k}">${icon(k)}<span>${t}<small>${d}</small></span></button>`).join('')}</div>
    <p class="next-note" id="nn" ${W.records ? '' : 'hidden'}>${esc(NEXT[W.records] || '')}</p>`;
  if (s === 3) body = `<h1>Name your cemetery</h1><p class="sub">Use the name on the gate. Add more cemeteries later on the Township plan.</p>
    <svg class="gate" viewBox="0 0 420 200" aria-hidden="true"><path id="arc" d="M58 150 Q210 18 362 150" fill="none"/><path d="M40 196V120h26v76M354 196V120h26v76M40 120q170-150 340 0" fill="none" stroke="#0B3A2C" stroke-width="7" stroke-linejoin="round"/>
      <text font-size="25" text-anchor="middle"><textPath href="#arc" startOffset="50%" id="gN">${esc(W.cemetery || 'Oak Hill Cemetery')}</textPath></text><text x="210" y="168" font-size="15" text-anchor="middle" style="font-family:var(--sans);font-weight:600;fill:#56635A" id="gO">${esc(W.org || 'Lima Township')}</text>
      <use href="/brand/sprites.svg#sprig" x="186" y="2" width="48" height="48" fill="#0B3A2C" style="--b:#A43A30"/></svg>
    <label>Cemetery name<input name="cemetery" id="iC" value="${esc(W.cemetery)}" placeholder="Oak Hill Cemetery" required autocomplete="off"></label>
    <label>Township, church or organization<input name="org" id="iO" value="${esc(W.org)}" placeholder="Lima Township" required autocomplete="organization"></label>
    <label>Your name<input name="name" id="iN" value="${esc(W.name)}" autocomplete="name"></label>`;
  if (s === 4) { const pl = W.plan || suggest(); W.plan = pl; body = `<h1>Pick a plan</h1><p class="sub">Nothing is charged today. Paid plans start with 30 days free, and you can switch any time.</p>
    <div id="pc">${planCards(pl, suggest(), W.iv)}</div><p class="err" id="e" hidden></p>`; }
  box.innerHTML = `${bar}<form id="wf" class="${cls}" novalidate>${body}${nav(s === 4 ? 'Finish setup' : 'Continue', (s === 0 && !W.kind) || (s === 2 && !W.records))}</form>`;
  const f = $('#wf'), go = (d) => { if (d > 0) { track('signup_step', { step: s + 1, step_name: STEP_NAMES[s] }); if (s === 1) W.sized = true; } W.dir = d; W.step = Math.max(0, Math.min(4, W.step + d)); wizStep(); };
  const bk = $('#bk'); if (bk) bk.onclick = () => go(-1);
  $('#skip').onclick = (e) => { e.preventDefault(); guard(null, async () => { await post('/setup', { ...setupAnswers(), plan: W.locked ? W.plan : undefined, skip: true, skipped_at: STEP_NAMES[s] }); goHome(); }); };
  if (s === 0) $$('[data-k]').forEach((b) => (b.onclick = () => { W.kind = b.dataset.k; $$('[data-k]').forEach((x) => x.setAttribute('aria-pressed', x === b)); setTimeout(() => go(1), reduce ? 0 : 220); }));
  if (s === 2) $$('[data-r]').forEach((b) => (b.onclick = () => { W.records = b.dataset.r; $$('[data-r]').forEach((x) => x.setAttribute('aria-pressed', x === b)); const nn = $('#nn'); nn.hidden = false; nn.textContent = NEXT[W.records]; f.querySelector('[type=submit]').disabled = false; }));
  if (s === 1) {
    const paint = () => { const n = sizeAt(W.v), cells = $$('#plots i'), lit = Math.max(1, Math.round((W.v / 100) * cells.length));
      $('#szN').innerHTML = `${n.toLocaleString('en-US')}<small>spaces</small>`; cells.forEach((c, i) => { c.classList.toggle('f', i < lit); c.classList.toggle('r', i < lit && i % 3 === 1); });
      const pl = suggest(); $('#sgB').textContent = `${PLAN_LINE[pl][0]} plan`; $('#sgS').textContent = PLAN_LINE[pl][1]; };
    $('#sz').addEventListener('input', (e) => { W.v = +e.target.value; W.sized = true; if (!W.locked) W.plan = ''; paint(); }); paint();
  }
  if (s === 4) { const wire = () => { $$('#pc [data-plan]').forEach((b) => (b.onclick = () => { W.plan = b.dataset.plan; W.locked = true; $('#pc').innerHTML = planCards(W.plan, suggest(), W.iv); wire(); })); $$('#pc [data-iv]').forEach((b) => (b.onclick = () => { W.iv = b.dataset.iv; $('#pc').innerHTML = planCards(W.plan, suggest(), W.iv); wire(); })); }; wire(); }
  if (s === 3) { $('#iC').addEventListener('input', (e) => { W.cemetery = e.target.value; $('#gN').textContent = W.cemetery || 'Oak Hill Cemetery'; }); $('#iO').addEventListener('input', (e) => { W.org = e.target.value; $('#gO').textContent = W.org || 'Lima Township'; }); $('#iN').addEventListener('input', (e) => { W.name = e.target.value; }); }
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (s === 3) { W.cemetery = $('#iC').value.trim(); W.org = $('#iO').value.trim(); W.name = $('#iN').value.trim(); if (!W.cemetery || !W.org) { (W.cemetery ? $('#iO') : $('#iC')).focus(); toast('Add both names to continue, or skip the questions for now.'); return; } }
    if (s < 4) return go(1);
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    try {
      track('signup_step', { step: 5, step_name: 'plan' });
      await post('/setup', { ...setupAnswers(), plan: W.plan || suggest() });
      grow($('.stage .sprig'), 1, true); $('#capB').textContent = `${W.cemetery || 'Your cemetery'} is ready`; $('#capS').textContent = 'Taking you in.';
      box.innerHTML = `<div class="done-burst enter"><h1>Welcome to Yewkeep</h1><p class="sub">${esc(W.cemetery || 'Your cemetery')} is set up. We'll walk you through your first burial on the sample section.</p></div>`;
      setTimeout(goHome, reduce ? 300 : 1500);
    } catch (x) { $('#e').hidden = false; $('#e').textContent = x.message; b.disabled = false; }
  });
  const first = f.querySelector('[aria-pressed=true], input, .choice'); if (first && s) first.focus({ preventScroll: true });
}
// Sign in with a code or link sent by email; a password still works for anyone who has one.
function loginView(pwMode = false) {
  app.innerHTML = `<div class="auth">${stage('Welcome back', 'Your register, requests and crew list are where you left them.', 1, true)}<section class="panelR"><div class="wiz"><form id="f" class="enter" novalidate><h1>Sign in</h1>
    ${pwMode ? '' : '<p class="sub">Enter your email and we\'ll send you a sign-in code. No password needed.</p>'}
    <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>${pwMode ? '<label>Password<input name="password" type="password" autocomplete="current-password" required></label>' : ''}
    <p class="forgot">${pwMode ? '<a href="#login" id="sw">Email me a code instead</a> · <a href="#forgot">Forgot your password?</a>' : '<a href="#login" id="sw">Use a password instead</a>'} · <a href="#funeral-home">Funeral home? Create a free account</a></p>
    <p class="err" id="e" hidden></p><div class="nav"><a href="#signup">Set up a new cemetery for $0</a><button class="pri" type="submit">${pwMode ? 'Sign in' : 'Email me a code'}</button></div></form></div></section></div>`;
  const f = $('#f'); f.email.focus();
  $('#sw').onclick = (e) => { e.preventDefault(); const em = f.email.value; loginView(!pwMode); $('#f').email.value = em; if (em) ($('#f').password || $('#f').email).focus(); };
  f.addEventListener('submit', async (e) => { e.preventDefault(); const b = e.submitter, em = f.email.value.trim(), say = (m) => { $('#e').hidden = false; $('#e').textContent = m; };
    if (!EMAIL_RE.test(em)) return say('Enter a valid email address.');
    b.disabled = true;
    try {
      if (!pwMode) { await post('/login/link', { email: em }); return linkSent(em); }
      const r = await post('/login', { email: em, password: f.password.value });
      if (r.link_sent) return linkSent(em, 'This account signs in with emailed codes, so we sent you one.');
      if (r.two_step) return codeStep(r.challenge, () => { location.hash = '#register'; route(); });
      me = null; location.hash = '#register'; route();
    } catch (x) { say(x.message); } finally { if (b.isConnected) b.disabled = false; } });
}
function linkSent(email, lead) {
  $('.wiz').innerHTML = `<form id="f3" class="enter" novalidate><h1>Check your email</h1><p>${lead ? esc(lead) + ' ' : ''}We sent a six-digit code and a sign-in button to <b>${esc(email)}</b>. Enter the code here, or use the button in the email.</p>
    <label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="123456"></label>
    <p class="forgot">Nothing after a minute or two? Check spam or promotions, or <a href="#login" id="again">send a new code</a>.</p>
    <p class="err" id="e" hidden></p><div class="nav"><a href="#login" id="other">Use a different email</a><button class="pri" type="submit">Sign in</button></div></form>`;
  const f = $('#f3'); f.code.focus();
  $('#again').onclick = (e) => { e.preventDefault(); guard(null, async () => { await post('/login/link', { email }); toast('A new code is on its way.'); }); };
  $('#other').onclick = (e) => { e.preventDefault(); history.replaceState(null, '', '#login'); loginView(); };
  f.addEventListener('submit', async (e) => { e.preventDefault(); const b = e.submitter; b.disabled = true;
    try { const r = await post('/login/link/verify', { email, code: f.code.value }); if (r.two_step) return codeStep(r.challenge, () => { location.hash = '#register'; route(); }); me = null; history.replaceState(null, '', '#register'); route(); }
    catch (x) { $('#e').hidden = false; $('#e').textContent = x.message; b.disabled = false; f.code.select(); } });
}
// The button in a sign-in email lands here.
async function signinView() {
  app.innerHTML = `<div class="auth">${stage('Welcome back', 'Signing you in.', 1, true)}<section class="panelR"><div class="wiz"><h1>Signing you in</h1><p class="muted">One moment.</p></div></section></div>`;
  try { const r = await post('/login/link/verify', { token: hashParam('t') }); if (r.two_step) return codeStep(r.challenge, () => { history.replaceState(null, '', '#register'); route(); }); me = null; history.replaceState(null, '', '#register'); route(); }
  catch (x) { history.replaceState(null, '', '#login'); loginView(); $('#e').hidden = false; $('#e').textContent = `${x.message} Enter your email and we'll send a new code.`; }
}
// The second step of sign-in: a code from the authenticator app, or a recovery code.
function codeStep(challenge, done) {
  $('.wiz').innerHTML = `<form id="f2" class="enter" novalidate><h1>Enter your code</h1><p class="muted">Open your authenticator app and enter the six-digit code for Yewkeep.</p>
    <label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required placeholder="123456"></label>
    <p class="forgot">Lost your phone? Enter one of your recovery codes instead, like <span class="mono">ab3d-7k2q</span>.</p>
    <p class="err" id="e" hidden></p><div class="nav"><a href="#login">Start over</a><button class="pri" type="submit">Sign in</button></div></form>`;
  const f = $('#f2'); f.code.focus();
  f.addEventListener('submit', async (e) => { e.preventDefault(); const b = e.submitter; b.disabled = true;
    try { const r = await post('/login/two-step', { challenge, code: f.code.value }); me = null; track('login_two_step', { recovery: r.recovery_left != null }); done(); if (r.recovery_left != null) toast(`Signed in with a recovery code. ${r.recovery_left} left. Make new ones under Your sign-in.`); }
    catch (x) { $('#e').hidden = false; $('#e').textContent = x.message; if (x.status === 410) setTimeout(() => { location.hash = '#login'; loginView(); }, 2500); b.disabled = false; f.code.select(); } });
}

const hashParam = (k) => new URLSearchParams(location.hash.split('?')[1] || '').get(k);
function forgotView() {
  app.innerHTML = `<div class="auth">${stage('Locked out?', 'It happens. We\'ll email you a link to choose a new password.', 1, true)}<section class="panelR"><div class="wiz"><form id="f" class="enter" novalidate><h1>Reset your password</h1>
    <p class="muted">Enter the email you sign in with.</p><label>Email<input name="email" type="email" autocomplete="email" required></label>
    <p class="err" id="e" hidden></p><div class="nav"><a href="#login">Back to sign in</a><button class="pri" type="submit">Email me a link</button></div></form></div></section></div>`;
  $('#f').addEventListener('submit', async (e) => { e.preventDefault(); const b = e.submitter, em = e.target.email.value.trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { $('#e').hidden = false; $('#e').textContent = 'Enter a valid email address.'; return; } b.disabled = true;
    try { await post('/password/forgot', { email: em }); track('password_reset_requested'); $('#f').innerHTML = `<h1>Check your email</h1><p>If there's a Yewkeep account for <b>${esc(em)}</b>, we've sent a link to choose a new password. It works for an hour.</p><p class="muted">Nothing after a few minutes? Check spam, or email hello@yewkeep.com.</p><div class="nav"><a href="#login">Back to sign in</a></div>`; }
    catch (x) { $('#e').hidden = false; $('#e').textContent = x.message; b.disabled = false; } });
}
function resetView() {
  const t = hashParam('t'), invite = hashParam('invite') === '1';
  app.innerHTML = `<div class="auth">${stage(invite ? 'Welcome to the team' : 'Almost back in', invite ? 'Choose a password and you\'re in.' : 'Pick something you\'ll remember.', 1, true)}<section class="panelR"><div class="wiz"><form id="f" class="enter" novalidate><h1>${invite ? 'Set your password' : 'Choose a new password'}</h1>
    <label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>Type it again<input name="again" type="password" autocomplete="new-password" required></label>
    <p class="muted">At least 8 characters.</p><p class="err" id="e" hidden></p><div class="nav"><a href="#login">Sign in instead</a><button class="pri" type="submit">${invite ? 'Join' : 'Save and sign in'}</button></div></form></div></section></div>`;
  $('#f').addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target, b = e.submitter, say = (m) => { $('#e').hidden = false; $('#e').textContent = m; };
    if (f.password.value.length < 8) return say('Use at least 8 characters.'); if (f.password.value !== f.again.value) return say('Those two passwords don\'t match.');
    b.disabled = true;
    try { const r = await post('/password/reset', { token: t, password: f.password.value }); track(invite ? 'invite_accepted' : 'password_reset'); if (r.two_step) return codeStep(r.challenge, () => { history.replaceState(null, '', '#register'); route(); toast('Password changed. You\'re signed in.'); }); me = null; history.replaceState(null, '', '#register'); route(); toast(invite ? 'You\'re in. Welcome!' : 'Password changed. You\'re signed in.'); }
    catch (x) { say(x.message); if (x.status === 410) $('#e').insertAdjacentHTML('beforeend', ' <a href="#forgot">Send a new link</a>'); b.disabled = false; } });
}
async function verifyView() {
  try { await post('/email/verify', { token: hashParam('t') }); track('email_verified'); toast('Email confirmed. Thanks!'); }
  catch (x) { toast(x.message); }
  history.replaceState(null, '', '#register'); route();
}

/* ---------- shell ---------- */
// Three groups, in the order a day runs: the record, the work on the grounds, then the office.
const NAV = [['register', 'Register', 'Records'], ['map', 'Map', 'Records'], ['public', 'Grave search', 'Records'], ['import', 'Import', 'Records'], ['requests', 'Burial requests', 'Work'], ['work', 'Work orders', 'Work'], ['payments', 'Payments', 'Work'], ['team', 'Team', 'Office'], ['activity', 'Activity', 'Office'], ['billing', 'Plan and billing', 'Office']];
function shell(active, body) {
  current = active;
  const crew = me.user.role === 'crew', admin = me.user.role === 'admin', a = me.org.access;
  const nav = (crew ? NAV.filter(([k]) => k === 'work' || k === 'map') : NAV.filter(([k]) => k !== 'billing' || admin))
    .map(([k, t, g], i, all) => `${!crew && g !== all[i - 1]?.[2] ? `<span class="ng">${g}</span>` : ''}<a class="nv" href="#${k}" ${active === k ? 'aria-current="page"' : ''}>${t}${k === 'requests' && view.newReq ? `<span class="ct">${view.newReq}</span>` : ''}</a>`).join('');
  const done = ob ? ob.steps.filter((s) => s.done).length : 0, showSetup = ob && !crew && done < 6;
  const trial = a.state === 'trial' ? `<a class="trial" href="#billing">${a.trial_days} day${a.trial_days === 1 ? '' : 's'} left in your free trial</a>` : a.state === 'locked' ? '<a class="trial" href="#billing">Trial ended. Choose a plan</a>' : a.state === 'past_due' ? '<a class="trial" href="#billing">Payment failed. Update billing</a>' : '';
  app.innerHTML = `<div class="shell"><nav class="side" aria-label="App"><img class="wm" src="/brand/wordmark-light.svg" alt="Yewkeep"><div class="org">${cemPicker(admin)}<span>${esc(me.org.name)}</span></div>${nav}
    ${showSetup ? `<button type="button" class="setup" id="setupBtn">${sprig(fracAt(SETUP_Y[lastDone < 0 ? done : lastDone]), false, '', true)}<span><b>Setup: ${done} of 6 done</b><small id="setupNext">Next: ${esc(STEPS[ob.steps.find((s) => !s.done)?.key]?.[0] || '')}</small></span></button>` : ''}
    <div class="bot">${trial}<span>${esc(me.user.name)}, ${esc(me.user.role)}</span><a class="bot-link" href="#account">Your sign-in${me.user.two_step ? '' : ' · two-step is off'}</a><button type="button" id="out">Sign out</button></div></nav>
    <main id="main">${a.read_only ? `<div class="banner"><span>Your free trial has ended, so ${esc(me.cemetery?.name || 'the register')} is read-only. Everything is still here, and export always works.</span>${admin ? '<a class="btn pri" href="#billing">Choose a plan</a>' : ''}</div>` : ''}${body}</main></div>`;
  $('#out').onclick = async () => { await post('/logout'); me = null; ob = null; location.hash = '#login'; };
  const cs = $('#cemSel'); if (cs) cs.onchange = () => { if (cs.value === '__add') { cs.value = me.cemetery.id; addCemetery(); } else switchCemetery(cs.value); };
  const ca = $('#cemAdd'); if (ca) ca.onclick = addCemetery;
  const sb = $('#setupBtn'); if (sb) sb.onclick = openChecklist;
  if (!crew) refreshOB();
}
const empty = (t) => `<div class="empty">${sprig(1, true)}${t}</div>`;

/* ---------- your sign-in: two-step ---------- */
const loadQr = () => (window.qrcode ? Promise.resolve() : new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = '/vendor/qrcode.js'; sc.onload = ok; sc.onerror = no; document.head.append(sc); }));
async function accountView(step) {
  const d = await api('/account/two-step'), req = me.user.two_step_required;
  const intro = '<p>After you sign in, Yewkeep asks for a six-digit code from an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password. Someone who gets into your email or learns your password still can\'t get in.</p>';
  const noPw = me.user.pw_set === 0;
  const pw = `<div class="card form"><div class="head"><h2>Password</h2>${chipText(noPw ? 'None' : 'Set', !noPw)}</div><p>${noPw ? 'You sign in with a code we email you, so you don\'t need a password. Set one if you\'d rather type a password on your own computer.' : 'You can also sign in with a code we email you.'}</p>
    <form class="form" id="pwF">${noPw ? '<label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label>' : '<div class="row2"><label>Current password<input name="current" type="password" autocomplete="current-password" required></label><label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" required placeholder="At least 8 characters"></label></div>'}
    <div class="acts"><button type="submit">${noPw ? 'Set a password' : 'Change password'}</button></div></form></div>`;
  const off = `<div class="card form" id="ts"><div class="head"><h2>Two-step sign-in</h2>${chipText('Off')}</div>${intro}<div class="acts"><button class="pri" type="button" id="tsOn">Turn on two-step sign-in</button></div></div>`;
  const on = `<div class="card form" id="ts"><div class="head"><h2>Two-step sign-in</h2>${chipText('On', true)}</div><p>You'll be asked for a code from your authenticator app each time you sign in on a new device. You have ${d.recovery_left} recovery code${d.recovery_left === 1 ? '' : 's'} left.</p>
    <div class="acts"><button type="button" id="tsNew">Make new recovery codes</button>${d.required ? '' : '<button type="button" class="quiet" id="tsOff">Turn it off</button>'}</div><div id="tsX"></div></div>`;
  const adm = d.admin ? `<div class="card form"><div class="head"><h2>Require it for everyone</h2>${chipText(d.required ? 'Required' : 'Optional', d.required)}</div>
    <p>${d.required ? `Everyone in ${esc(me.org.name)} has to use two-step sign-in. Anyone without it is asked to set it up the next time they open Yewkeep.` : `Make two-step sign-in required for everyone in ${esc(me.org.name)}, including crew logins. Anyone without it will be asked to set it up the next time they open Yewkeep.`}</p>
    <div class="acts"><button type="button" id="tsReq" ${!d.on && !d.required ? 'disabled title="Turn it on for yourself first"' : ''}>${d.required ? 'Make it optional' : 'Require two-step sign-in'}</button></div>${!d.on && !d.required ? '<p class="muted">Turn it on for yourself first, so you can\'t be locked out.</p>' : ''}</div>` : '';
  shell('account', `<div class="head"><div><h1>Your sign-in</h1><p>${esc(me.user.email)}</p></div></div>
    ${req ? `<div class="card" style="border-color:var(--berry)"><b>${esc(me.org.name)} requires two-step sign-in.</b> Turn it on below to keep using Yewkeep. It takes about a minute.</div>` : ''}
    <div class="stack" style="display:grid;gap:18px;max-width:720px">${d.on ? on : off}${adm}${pw}</div>`);
  $('#pwF').addEventListener('submit', (e) => { e.preventDefault(); const fd = formData(e.target); if ((fd.password || '').length < 8) return toast('Use at least 8 characters.');
    guard(e.submitter, async () => { await post('/account/password', fd); me = await api('/me'); toast(noPw ? 'Password set. You can still sign in with an emailed code.' : 'Password changed. Other devices were signed out.'); accountView(); }); });
  const ts = $('#ts');
  const showCodes = (codes, after) => {
    const txt = `Yewkeep recovery codes for ${me.user.email}\nEach code works once. Use one if you can't get a code from your app.\n\n${codes.join('\n')}\n`;
    ts.innerHTML = `<div class="head"><h2>Save your recovery codes</h2></div><p>If you lose your phone, each of these codes gets you in once. Keep them somewhere safe, away from your password. You won't see them again.</p>
      <ul class="codes">${codes.map((c) => `<li>${c}</li>`).join('')}</ul>
      <div class="acts"><a class="btn" id="tsDl" download="yewkeep-recovery-codes.txt" href="${URL.createObjectURL(new Blob([txt], { type: 'text/plain' }))}">Download as a text file</a><button type="button" id="tsCp">Copy</button><button class="pri" type="button" id="tsDone">I've saved them</button></div>`;
    $('#tsCp').onclick = () => navigator.clipboard?.writeText(txt).then(() => toast('Copied.'));
    $('#tsDone').onclick = after;
  };
  const askCode = (label, then) => { $('#tsX').innerHTML = `<form class="form" id="tsF"><label>${label}<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><div class="acts"><button class="pri" type="submit">Continue</button></div></form>`;
    $('#tsF').code.focus(); $('#tsF').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, () => then($('#tsF'))); }); };
  if ($('#tsOn')) $('#tsOn').onclick = () => guard($('#tsOn'), async () => {
    const r = await post('/account/two-step/start', {});
    let qr = '';
    try { await loadQr(); const q = window.qrcode(0, 'M'); q.addData(r.uri); q.make(); qr = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch (e) { qr = ''; }
    ts.innerHTML = `<div class="head"><h2>Set up your authenticator app</h2></div>
      <p>Open your authenticator app, add an account, and scan this code with the app's camera.</p>
      <div class="qr-row">${qr ? `<div class="qr" aria-label="QR code to add Yewkeep to your authenticator app">${qr}</div>` : ''}<div><p class="muted">Can't scan it? Enter this key in the app instead:</p><p class="mono key">${r.secret.match(/.{1,4}/g).join(' ')}</p><p><a href="${esc(r.uri)}">On this phone? Open it in your authenticator app</a></p></div></div>
      <form class="form" id="tsE"><label>Then enter the six-digit code the app shows<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label><div class="acts"><button class="pri" type="submit">Turn it on</button><button type="button" class="quiet" id="tsCancel">Cancel</button></div></form>`;
    $('#tsCancel').onclick = () => accountView();
    $('#tsE').code.focus();
    $('#tsE').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => {
      const x = await post('/account/two-step/enable', { code: $('#tsE').code.value }); track('two_step_on');
      showCodes(x.recovery, async () => { me = await api('/me'); toast('Two-step sign-in is on.'); location.hash = '#account'; accountView(); });
    }); });
  });
  if ($('#tsNew')) $('#tsNew').onclick = () => askCode('Enter the code your app shows now', async (f) => { const x = await post('/account/two-step/recovery', { code: f.code.value }); showCodes(x.recovery, () => { toast('New recovery codes saved. The old ones no longer work.'); accountView(); }); });
  if ($('#tsOff')) $('#tsOff').onclick = () => { $('#tsX').innerHTML = `<form class="form" id="tsF">${noPw ? '<label>Enter the code your app shows now to turn it off<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>' : '<label>Enter your password to turn it off<input name="password" type="password" autocomplete="current-password" required></label>'}<div class="acts"><button type="submit">Turn off two-step sign-in</button></div></form>`;
    const tf = $('#tsF'); (tf.code || tf.password).focus(); tf.addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post('/account/two-step/disable', noPw ? { code: tf.code.value } : { password: tf.password.value }); me = await api('/me'); toast('Two-step sign-in is off.'); accountView(); }); }); };
  if ($('#tsReq')) $('#tsReq').onclick = () => guard($('#tsReq'), async () => { await post('/account/two-step/require', { on: !d.required }); toast(d.required ? 'Two-step sign-in is now optional.' : 'Two-step sign-in is now required for everyone.'); accountView(); });
}
const chipText = (t, good) => `<span style="display:inline-block;padding:3px 11px;border-radius:3px;font-size:13px;font-weight:600;${good ? 'background:var(--moss-wash);color:var(--moss-ink)' : 'background:var(--granite-wash);color:var(--granite-ink)'}">${t}</span>`;

/* ---------- certificates of burial rights ---------- */
const CERT_TERMS = 'This certificate grants the right of interment only. It does not convey title to the land. The right is subject to the rules and regulations of the cemetery, as they are now or as they may be amended. A transfer is valid only when the cemetery office records it.';
function certActions(d) {
  if (me.user.role === 'crew') return '';
  const cur = d.holders.filter((h) => !h.ended), cert = cur.find((h) => h.certificate);
  if (!cur.length) return '';
  return `<div class="acts" style="margin-top:8px">${cert ? `<a class="btn" href="/api/spaces/${d.space.id}/certificate.html" target="_blank" rel="noopener">Print certificate ${esc(cert.certificate)}</a><button type="button" class="quiet" id="certIssue" data-again="1">Reissue</button>` : '<button type="button" id="certIssue">Issue a certificate</button>'}</div>`;
}
function issueCertificate(d, again) {
  const s = d.space, cur = d.holders.filter((h) => !h.ended), admin = me.user.role === 'admin';
  const next = String(me.cemetery?.cert_next || 1).padStart(4, '0');
  const m = document.createElement('div'); m.className = 'modal'; m.id = 'certModal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="certT"><h2 id="certT">${again ? 'Reissue the certificate' : 'Issue a certificate'} for ${esc(s.label)}</h2>
    <p>A certificate of burial rights for ${esc(cur.map((h) => h.name).join(', '))}. ${again ? 'The new number replaces the old one on the record; the history keeps both.' : 'It goes on the record and prints on one letter-size page.'}</p>
    <form class="form" id="certF"><label>Certificate number<input name="number" maxlength="24" placeholder="${next}" autocomplete="off"><small class="muted">Leave blank for the next number, ${next}. Or enter the number of a paper certificate you already issued.</small></label>
    ${admin ? `<label>Wording printed on ${esc(me.cemetery?.name || 'this cemetery')}'s certificates<textarea name="terms" rows="5">${esc(me.cemetery?.cert_terms || CERT_TERMS)}</textarea><small class="muted">Changes apply to every certificate you print from now on.</small></label>` : ''}
    <div class="acts"><button class="pri" type="submit">${again ? 'Reissue' : 'Issue'} the certificate</button><button type="button" class="quiet" data-x>Cancel</button></div></form></div>`;
  document.body.append(m);
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-x]')) m.remove(); });
  const f = $('#certF', m); f.number.focus();
  f.addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => {
    const r = await post(`/spaces/${s.id}/certificate`, { ...formData(f), reissue: again });
    track('certificate_issued', { reissue: again });
    me = await api('/me');
    $('.box', m).innerHTML = `<h2>Certificate ${esc(r.certificate)} is on the record</h2><p>Print it, sign it and give it to the rights holder. You can print it again from the grave any time.</p>
      <div class="acts"><a class="btn pri" href="/api/spaces/${s.id}/certificate.html" target="_blank" rel="noopener" data-x>Print certificate</a><button type="button" class="quiet" data-x>Done</button></div>`;
    spaceDetail(s.id);
  }); });
}

/* ---------- cemeteries in this account ---------- */
function cemPicker(admin) {
  const list = me.cemeteries || [], cur = me.cemetery || {};
  if (list.length < 2) return `<b>${esc(cur.name || me.org.name)}</b>${admin ? '<button type="button" class="cem-add" id="cemAdd">Add a cemetery</button>' : ''}`;
  const opt = (c) => `<option value="${c.id}"${c.id === cur.id ? ' selected' : ''}>${esc(c.name)}${c.new_requests && c.id !== cur.id ? ` (${c.new_requests} new)` : ''}</option>`;
  const others = list.filter((c) => c.id !== cur.id).reduce((a, c) => a + (c.new_requests || 0), 0);
  return `<label class="cem-pick"><b>${esc(cur.name)}</b><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5"/></svg><select id="cemSel" aria-label="Cemetery you're working in">${list.map(opt).join('')}${admin && list.length < (me.org.cemetery_limit || 1) ? '<option value="__add">Add a cemetery…</option>' : ''}</select></label>${others ? `<small class="cem-note">${others} new request${others === 1 ? '' : 's'} at your other cemeteries</small>` : ''}`;
}
async function switchCemetery(id, to) {
  view.cem = id; try { localStorage.setItem(CEM_KEY, id); } catch (e) { /* private mode */ }
  me = await api('/me'); view.newReq = null; view.open = null; view.mapSel = null; view.q = ''; view.status = ''; view.pubIdx = null;
  track('cemetery_switch', { cemeteries: me.cemeteries.length });
  if (to && location.hash !== '#' + to) location.hash = '#' + to; else route();
}
function addCemetery() {
  const list = me.cemeteries || [], limit = me.org.cemetery_limit || 1, full = list.length >= limit;
  const m = document.createElement('div'); m.className = 'modal'; m.id = 'cemModal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="cemT"><h2 id="cemT">Add a cemetery</h2>
    ${full ? `<p>Your ${esc(me.org.plan_name || '')} plan covers ${limit === 1 ? 'one cemetery' : `up to ${limit} cemeteries`}, and you have ${list.length}. ${limit === 1 ? 'The Township plan covers up to five, with one register, map and request list for each.' : 'For more, ask us about the City and multi-site plan.'}</p>
      <div class="acts">${limit === 1 && me.user.role === 'admin' ? '<a class="btn pri" href="#billing" data-x>See the Township plan</a>' : '<a class="btn pri" href="mailto:hello@yewkeep.com" data-x>Email us</a>'}<button type="button" class="quiet" data-x>Close</button></div>`
    : `<p>Each cemetery gets its own register, map, burial requests and work orders. Switch between them from the menu. Your plan covers up to ${limit}; you have ${list.length}.</p>
      <form class="form" id="cemF"><label>Cemetery name<input name="name" required maxlength="120" placeholder="Maple Grove Cemetery"></label>
      <div class="row2"><label>Town or city<input name="city" maxlength="80"></label><label>State<input name="state" maxlength="2" placeholder="MI"></label></div>
      <div class="acts"><button class="pri" type="submit">Add the cemetery</button><button type="button" class="quiet" data-x>Cancel</button></div></form>`}</div>`;
  document.body.append(m);
  const close = () => m.remove();
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-x]')) close(); });
  const f = $('#cemF', m); if (!f) return;
  f.name.focus();
  f.addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => {
    const r = await post('/cemeteries', formData(f)); close(); toast(`${r.cemetery.name} added. Import its records or draw its first section.`);
    await switchCemetery(r.cemetery.id, 'register');
  }); });
}

/* ---------- guided setup ---------- */
const STEPS = {
  search: ['Find a grave', 'Search a family name or a space number.', 'register'],
  approve: ['Approve a burial request', 'Run the six checks on the sample request and send it to the crew.', 'requests'],
  crew: ['Open the grave as the crew', 'See the work order the way your crew sees it on a phone.', 'work'],
  post: ['Post the burial', 'Close the job and post it to the register.', 'work'],
  records: ['Bring in your records', 'Drop in a spreadsheet, or send us your ledgers.', 'import'],
  team: ['Invite your team', 'Add your sexton, clerk or crew. Accounts are free.', 'team'],
};
async function refreshOB() {
  if (me?.user?.two_step_required) return;
  try { ob = await api('/onboarding'); } catch (e) { return; }
  const done = ob.steps.filter((s) => s.done).length;
  if (lastDone >= 0 && done > lastDone) {
    const newly = ob.steps.find((s, i) => s.done && !refreshOB.prev?.[i]);
    if (newly) toast(`${STEPS[newly.key][0]}: done. ${done < 6 ? `${6 - done} to go.` : ''}`);
  }
  refreshOB.prev = ob.steps.map((s) => s.done);
  const sb = $('#setupBtn'); if (sb) { grow($('.sprig', sb), fracAt(SETUP_Y[done]), done === 6); sb.querySelector('b').textContent = `Setup: ${done} of 6 done`; const nx = ob.steps.find((s) => !s.done); $('#setupNext').textContent = nx ? 'Next: ' + STEPS[nx.key][0] : 'All done'; }
  if (done === 6 && lastDone >= 0 && lastDone < 6) celebrate();
  lastDone = done;
  if (!ob.welcomed && me.user.role === 'admin') welcome();
  coach();
}
function welcome() {
  if ($('.modal')) return;
  const first = esc((me.user.name || '').split(' ')[0]);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="wt"><img class="atlas" src="/brand/yew-1280.webp" alt="">${sprig(fracAt(SETUP_Y[0]), false, 'sway')}
    <h2 id="wt">Welcome, ${first}. Let's grow ${esc(me.cemetery?.name || 'your cemetery')}.</h2>
    <p>Six short steps and you're ready for a real burial. ${ob.sample ? 'We added a sample cemetery with three sections, so nothing you try touches your own records.' : ''} Each step grows the sprig.</p>
    <div class="acts"><button class="pri" type="button" id="wGo">Show me around</button><button type="button" class="quiet" id="wSkip">I'll look around myself</button></div></div>`;
  document.body.append(m);
  const sp = $('.sprig', m); setTimeout(() => grow(sp, fracAt(SETUP_Y[1])), 400);
  const close = async (dismissed) => { m.remove(); ob = await post('/onboarding', { welcomed: true, dismissed }); coach(); };
  $('#wGo').onclick = () => close(false); $('#wSkip').onclick = () => close(true); $('#wGo').focus();
}
function openChecklist() {
  const done = ob.steps.filter((s) => s.done).length, next = ob.steps.find((s) => !s.done);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="ct">${sprig(fracAt(SETUP_Y[done]), done === 6)}<h2 id="ct">${done === 6 ? 'You\'re all set' : `${done} of 6 done`}</h2>
    <ul class="checklist">${ob.steps.map((s) => `<li class="${s.done ? 'done' : s === next ? 'next' : ''}"><i></i><span><b>${STEPS[s.key][0]}</b><br><small class="muted">${STEPS[s.key][1]}</small></span>${s.done ? '' : `<button type="button" data-go="${s.key}">Show me</button>`}</li>`).join('')}</ul>
    ${ob.sample && ob.steps.find((s) => s.key === 'records').done && me.user.role === 'admin' ? '<button type="button" id="clr">Remove the sample section</button>' : ''}
    <div class="acts"><button class="dark" type="button" id="cx">Close</button>${ob.dismissed ? '<button type="button" class="quiet" id="tipsOn">Turn tips back on</button>' : ''}</div></div>`;
  document.body.append(m);
  const close = () => m.remove();
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  $('#cx').onclick = close;
  $$('[data-go]', m).forEach((b) => (b.onclick = async () => { close(); if (ob.dismissed) ob = await post('/onboarding', { dismissed: false }); location.hash = '#' + STEPS[b.dataset.go][2]; coach(); }));
  const t = $('#tipsOn', m); if (t) t.onclick = async () => { ob = await post('/onboarding', { dismissed: false }); close(); coach(); };
  const c = $('#clr', m); if (c) c.onclick = () => guard(c, async () => { const r = await post('/sample/clear'); toast(`Removed ${r.removed} sample spaces.${r.kept ? ` Kept ${r.kept} you edited, without the sample names.` : ''}`); close(); route(); });
}
function celebrate() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="cl"><img class="atlas" src="/brand/yew-1280.webp" alt="">${sprig(fracAt(SETUP_Y[5]), false, 'sway')}<h2 id="cl">${esc(me.cemetery?.name || 'Your cemetery')} is set up</h2>
    <p>You've run a burial from request to register, brought in your records and added your team.${ob.sample ? ' When you\'re ready, remove the sample section from the setup list.' : ''}</p><div class="acts"><button class="pri" type="button" id="ok">Done</button></div></div>`;
  document.body.append(m); setTimeout(() => grow($('.sprig', m), 1, true), 300); $('#ok').onclick = () => m.remove();
}
function coachTarget(key) {
  const where = STEPS[key][2];
  if (current !== where) return { el: $(`a.nv[href="#${where}"]`), soft: true, t: STEPS[key][0], p: `Open ${NAV.find(([k]) => k === where)[1]} to start.` };
  if (key === 'search') return { el: $('#q'), t: 'Find any grave', p: 'Type Ellison. Every name and space number is searchable, including names from old ledgers.' };
  if (key === 'approve') {
    if ($('#pf')) return { el: $('#pf'), t: 'One check is failing', p: 'There\'s no burial permit yet. Type any number, like 2026-0418, and record it.' };
    if ($('#ap') && !$('#ap').disabled) return { el: $('#ap'), t: 'All six checks pass', p: 'Approve it, and the crew gets a work order on their list.' };
    return { el: $('tr[data-new]'), t: 'A funeral home is waiting', p: 'Open the Hartwell request. Yewkeep checks the space, capacity, rights, permit and crew calendar for you.' };
  }
  if (key === 'crew') return { el: $('[data-a=open]') || $('[data-a=close]'), t: 'This is the crew\'s view', p: 'On site, the crew taps Mark opened. Try it.' };
  if (key === 'post') return $('[data-a=close]') ? { el: $('[data-a=close]'), t: 'Close the job', p: 'When the grave is closed, the crew taps Close job.' } : { el: $('[data-a=post]'), t: 'Post the burial', p: 'It goes into the register, with this work order as its source.' };
  if (key === 'records') return { el: $('#drop'), t: 'Bring in your records', p: 'Drop a spreadsheet here. You\'ll see every change before anything is saved.' };
  if (key === 'team') return { el: $('#tf'), t: 'Add your team', p: 'Add your sexton or crew. Accounts are free and unlimited.' };
  return {};
}
let coachKey = '', coachEl = null;
function coach() {
  const hide = () => { $('#spot')?.remove(); $('#coach')?.remove(); coachEl = null; };
  if (!ob || ob.dismissed || !ob.welcomed || !me || me.user.role === 'crew' || $('.modal')) return hide();
  const next = ob.steps.find((s) => !s.done); if (!next) return hide();
  const { el, t, p, soft } = coachTarget(next.key);
  if (!el || !el.getClientRects().length) return hide();
  let spot = $('#spot'), card = $('#coach');
  if (!spot) { spot = document.createElement('div'); spot.id = 'spot'; document.body.append(spot); }
  const sig = next.key + t;
  if (!card || coachKey !== sig) {
    card?.remove(); card = document.createElement('div'); card.id = 'coach'; card.setAttribute('role', 'note');
    const done = ob.steps.filter((s) => s.done).length;
    card.innerHTML = `${sprig(fracAt(SETUP_Y[done]))}<b>${esc(t)}</b><p>${esc(p)}</p><div class="row"><small>Step ${done + 1} of 6</small><span><button type="button" class="link" id="cSkip">Skip step</button><button type="button" class="link" id="cOff">Hide tips</button></span></div>`;
    document.body.append(card);
    $('#cOff').onclick = async () => { ob = await post('/onboarding', { dismissed: true }); hide(); toast('Tips are off. Turn them back on from the setup list.'); };
    $('#cSkip').onclick = async () => { await post('/onboarding', { done: next.key }); refreshOB(); };
    coachKey = sig;
    if (coachEl !== el) { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }); }
  }
  spot.classList.toggle('soft', !!soft); coachEl = el; place();
}
function place() {
  const spot = $('#spot'), card = $('#coach'); if (!spot || !card || !coachEl?.isConnected) return;
  const r = coachEl.getBoundingClientRect(), pad = 6;
  Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let left = Math.min(Math.max(12, r.left), innerWidth - cw - 12), top = r.bottom + 16;
  if (top + ch > innerHeight - 12) top = r.top - ch - 16;
  if (top < 12) { top = Math.max(12, r.top); left = r.right + 16 + cw < innerWidth ? r.right + 16 : Math.max(12, r.left - cw - 16); }
  Object.assign(card.style, { left: left + 'px', top: top + 'px' });
}
addEventListener('resize', place); addEventListener('scroll', place, true);
new MutationObserver(() => { clearTimeout(coach.t); coach.t = setTimeout(coach, 120); }).observe(app, { childList: true, subtree: true });

/* ---------- register ---------- */
async function registerView(q = view.q || '', status = view.status || '') {
  view.q = q; view.status = status;
  const d = await api(`/spaces?q=${encodeURIComponent(q)}${status ? '&status=' + status : ''}`);
  const total = Object.values(d.counts).reduce((a, b) => a + b, 0);
  shell('register', `<div class="head"><div><h1>Register</h1><p>${total.toLocaleString('en-US')} spaces in ${esc(me.cemetery.name)}</p></div>
    <div class="acts"><button type="button" id="add">Add a space</button><a class="btn" href="/api/export.csv">Export CSV</a></div></div>
    <div class="toolbar"><input id="q" type="search" placeholder="Search a name or space, like Ellison or B-05-10" value="${esc(q)}" aria-label="Search the register">
    <div class="pills">${['', 'available', 'rights', 'interred', 'unknown'].map((s) => `<button class="pill" type="button" data-s="${s}" aria-pressed="${s === status}">${s ? ST[s] + ' ' + (d.counts[s] || 0) : 'All ' + total}</button>`).join('')}</div></div>
    <div class="split"><div class="tbl"><table><thead><tr><th>Space</th><th>Status</th><th>Rights holder</th><th>Interred</th></tr></thead><tbody>
    ${d.spaces.map((s) => `<tr data-id="${s.id}"><td><b>${esc(s.label)}</b></td><td>${chip(s.status)}</td><td>${esc(s.holder || '')}</td><td>${esc(s.interred || '')} <span class="muted">${s.used}/${s.capacity}</span></td></tr>`).join('') || `<tr><td colspan="4">${empty(total ? 'No spaces match. Try another search.' : 'No spaces yet. <a href="#import">Import a spreadsheet</a> or add a space.')}</td></tr>`}
    </tbody></table></div><div class="panel" id="detail"><div class="card">${empty('Pick a space to see its record, rights history and work.')}</div></div></div>`);
  if (q && d.spaces.length && ob && !ob.steps[0].done) post('/onboarding', { done: 'search' }).then(refreshOB).catch(() => {});
  let t; $('#q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => registerView(e.target.value, view.status).then(() => { const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }), 300); });
  $$('[data-s]').forEach((b) => (b.onclick = () => registerView(view.q, b.dataset.s)));
  $$('tr[data-id]').forEach((r) => (r.onclick = () => spaceDetail(r.dataset.id)));
  $('#add').onclick = addSpaceForm;
  if (view.open && d.spaces.some((s) => s.id === view.open)) spaceDetail(view.open);
}
async function spaceDetail(id) {
  view.open = id; $$('tr[data-id]').forEach((r) => r.classList.toggle('on', r.dataset.id === id));
  const d = await api('/spaces/' + id), s = d.space;
  $('#detail').innerHTML = `<div class="card form"><div class="head"><h2 class="serif" style="font-size:28px;color:var(--yew)">${esc(s.label)}</h2>${chip(s.status)}</div>
    <dl><dt>Capacity</dt><dd>${d.interments.length} of ${s.capacity} used</dd><dt>Source</dt><dd>${esc(s.source || '')}${s.source === 'Sample data' && me.user.role !== 'crew' ? '<small class="muted" style="display:block">A sample grave to practice on. If you edit it, it becomes your record and stays when you remove the sample.</small>' : ''}</dd>${s.notes ? `<dt>Notes</dt><dd>${esc(s.notes)}</dd>` : ''}</dl>
    <div><b>Rights holders</b><ul class="list">${d.holders.map((h) => `<li>${esc(h.name)}<small>${h.since ? 'Since ' + esc(h.since) : ''}${h.ended ? ', ended ' + esc(h.ended) : ''}${h.source ? ' · ' + esc(h.source) : ''}${h.certificate ? ` · Certificate ${esc(h.certificate)}${h.certificate_on ? ', issued ' + esc(h.certificate_on) : ''}` : ''}</small></li>`).join('') || '<li class="muted">None on record</li>'}</ul>${certActions(d)}</div>
    <div><b>Interments</b><ul class="list">${d.interments.map((i) => `<li>${esc(i.name)}<small>${[i.born && i.died ? `${esc(i.born)} to ${esc(i.died)}` : '', i.interred_on ? 'buried ' + esc(i.interred_on) : '', i.source ? esc(i.source) : ''].filter(Boolean).join(' · ')}</small>${me.user.role !== 'crew' && i.id ? `<button type="button" class="sm quiet hide-btn" data-hide="${i.id}" data-on="${i.hidden ? 1 : 0}">${i.hidden ? 'Hidden from grave search · Show' : 'Hide from grave search'}</button>` : ''}</li>`).join('') || '<li class="muted">None</li>'}</ul></div>
    <div><b>Work orders</b><ul class="list">${d.work_orders.map((w) => `<li>WO-${w.number} ${esc(w.kind)} ${chip(w.status)}<small>${when(w.scheduled_for)}</small></li>`).join('') || '<li class="muted">None</li>'}</ul></div>
    ${me.user.role === 'crew' ? '' : `<div><b>Invoices</b><ul class="list">${(d.sales || []).map((x) => `<li>${esc(x.number || 'Invoice')} · ${money(x.total)} to ${esc(x.buyer_name)} ${saleChip(x.status)}${x.invoice_url ? `<small><a href="${esc(x.invoice_url)}" target="_blank" rel="noopener">Open invoice</a></small>` : ''}</li>`).join('') || '<li class="muted">None</li>'}</ul></div>`}
    ${me.user.role === 'crew' ? '' : `<form id="ed" class="form"><b>Update this space</b><div class="row2"><label>Status<select name="status">${['available', 'rights', 'interred', 'unknown'].map((x) => `<option value="${x}" ${x === s.status ? 'selected' : ''}>${ST[x]}</option>`).join('')}</select></label>
    <label>Capacity<select name="capacity">${[1, 2, 3, 4].map((n) => `<option ${n === s.capacity ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <label>Transfer rights to<input name="holder" placeholder="New rights holder's name"></label><label>Notes<textarea name="notes">${esc(s.notes || '')}</textarea></label>
    <div class="acts"><button class="dark" type="submit">Save changes</button><button type="button" id="wo">New work order here</button><button type="button" id="bill">Send an invoice</button></div></form>`}
    <div><b>History</b><ul class="list">${d.events.map((e) => `<li>${esc(e.detail || e.action)}<small>${esc(e.actor)}, ${esc(e.at)} UTC</small></li>`).join('') || '<li class="muted">No changes yet</li>'}</ul></div></div>`;
  if (!$('#ed')) return;
  $('#ed').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await api('/spaces/' + id, { method: 'PATCH', body: formData($('#ed')) }); toast('Saved. The change is in the history.'); registerView(); }); });
  $('#wo').onclick = () => { view.woSpace = s.label; location.hash = '#work'; };
  const ci = $('#certIssue'); if (ci) ci.onclick = () => issueCertificate(d, ci.dataset.again === '1');
  $$('[data-hide]').forEach((b) => (b.onclick = () => guard(b, async () => { const on = b.dataset.on !== '1'; await post(`/interments/${b.dataset.hide}/hidden`, { hidden: on }); b.dataset.on = on ? '1' : '0'; b.textContent = on ? 'Hidden from grave search · Show' : 'Hide from grave search'; toast(on ? 'Hidden from public grave search.' : 'Shown in public grave search.'); })));
  $('#bill').onclick = () => { view.saleSpace = s.label; view.saleKind = s.status === 'available' ? 'plot' : 'opening'; location.hash = '#payments'; };
}
function addSpaceForm() {
  $('#detail').innerHTML = `<form class="card form" id="ns"><h2 class="serif" style="font-size:24px;color:var(--yew)">Add a space</h2><div class="row2"><label>Section<input name="section" required></label><label>Lot or row<input name="lot"></label><label>Space<input name="space" required></label></div>
    <div class="row2"><label>Status<select name="status"><option value="available">Available</option><option value="rights">Rights held</option><option value="interred">Interred</option><option value="unknown" selected>Unknown</option></select></label><label>Capacity<select name="capacity"><option>1</option><option>2</option><option>3</option><option>4</option></select></label></div>
    <label>Notes<textarea name="notes"></textarea></label><button class="pri" type="submit">Add space</button></form>`;
  $('#ns').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { const r = await post('/spaces', formData($('#ns'))); view.open = r.id; toast('Space added.'); registerView(); }); });
}

/* ---------- map: the register drawn as a cemetery ---------- */
// Draw a section by dragging on open ground. Click a section's name bar to rename or resize it; drag the bar to move it.
const CELL = { w: 13, h: 17, g: 4, pad: 14, top: 40 };
const cellsFor = (w, h) => ({ cols: Math.max(1, Math.floor((w - CELL.pad * 2 + CELL.g) / (CELL.w + CELL.g))), rows: Math.max(1, Math.floor((h - CELL.top - CELL.pad + CELL.g) / (CELL.h + CELL.g))) });
const sizeFor = (rows, cols) => ({ w: CELL.pad * 2 + cols * (CELL.w + CELL.g) - CELL.g, h: CELL.top + CELL.pad + rows * (CELL.h + CELL.g) - CELL.g });
function codeFor(name, taken) {
  const n = String(name || '').trim(); let c = /^[A-Za-z0-9]{1,4}$/.test(n) ? n.toUpperCase() : n.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 4);
  if (!c) c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !taken.has(l)) || 'S';
  let k = c, i = 2; while (taken.has(k)) k = c + i++; return k;
}
function groupSpaces(spaces, layout) {
  const names = new Map(layout.map((l) => [l.name, l.display_name])), secs = new Map();
  for (const s of spaces) {
    const parts = s.label.split('-'), sec = (s.section || parts[0] || '?').toUpperCase(), lot = s.lot || (parts.length > 2 ? parts[1] : '01');
    if (!secs.has(sec)) secs.set(sec, new Map());
    const rows = secs.get(sec); if (!rows.has(lot)) rows.set(lot, []); rows.get(lot).push({ ...s, num: parseInt(s.space || parts[parts.length - 1], 10) || 0 });
  }
  return [...secs.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([code, rows]) => {
    const lots = [...rows.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([lot, list]) => ({ lot, list: list.sort((a, b) => a.num - b.num) }));
    const numeric = lots.every((l) => l.list.every((c) => c.num > 0));
    lots.forEach((l) => l.list.forEach((c, i) => (c.col = numeric ? c.num - 1 : i)));
    const cols = Math.max(...lots.map((l) => Math.max(...l.list.map((c) => c.col + 1)))), dims = sizeFor(lots.length, cols);
    return { code, name: names.get(code) || code, lots, rows: lots.length, cols, ...dims, count: lots.reduce((a, l) => a + l.list.length, 0) };
  });
}
function placeSections(secs, layout) {
  const saved = new Map(layout.map((l) => [l.name, l])); let x = 40, y = 40, rowH = 0;
  for (const s of secs) {
    if (saved.has(s.code)) { s.x = saved.get(s.code).x; s.y = saved.get(s.code).y; continue; }
    if (x + s.w > 1100 && x > 40) { x = 40; y += rowH + 56; rowH = 0; }
    s.x = x; s.y = y; x += s.w + 56; rowH = Math.max(rowH, s.h);
  }
  return secs;
}
async function cemMapView() {
  const d = await api('/map'), q = new URLSearchParams(location.hash.split('?')[1] || '').get('find') || view.mapQ || '';
  const secs = placeSections(groupSpaces(d.spaces, d.layout), d.layout), crew = me.user.role === 'crew', byId = new Map(d.spaces.map((s) => [s.id, s]));
  const counts = d.spaces.reduce((a, s) => ((a[s.status] = (a[s.status] || 0) + 1), a), {});
  shell('map', `<div class="head"><div><h1>Map</h1><p>${d.spaces.length.toLocaleString('en-US')} graves in ${secs.length} section${secs.length === 1 ? '' : 's'}. ${crew ? 'Tap a grave to open its record.' : 'Click a grave to open its record, or a section\'s name to edit it.'}</p></div>
    ${crew ? '' : '<div class="acts"><button class="pri" type="button" id="drawBtn" aria-pressed="false">Draw a section</button></div>'}</div>
    <div class="toolbar"><input id="mq" type="search" placeholder="Find a name or grave on the map" value="${esc(q)}" aria-label="Find on the map"><span class="muted" id="mfound"></span>
    <div class="legend">${['interred', 'rights', 'available', 'unknown'].map((s) => `<span><i class="lg c-${s}"></i>${ST[s]} ${counts[s] || 0}</span>`).join('')}</div>
    <div class="zoom" role="group" aria-label="Zoom"><button type="button" data-z="-1" aria-label="Zoom out">−</button><button type="button" data-z="1" aria-label="Zoom in">+</button></div></div>
    <div class="mapwrap"><div class="canvas" id="canvas"><p class="drawhint" id="drawhint" hidden>Drag on open ground to draw a section. Press Esc to stop.</p></div><div class="panel" id="detail"><div class="card">${secs.length ? empty(crew ? 'Tap a grave to see its record.' : 'Pick a grave to see its record, or click a section\'s name to rename or resize it.') : empty('No graves yet. Click Draw a section and drag out your first one.')}</div></div></div>`);
  let zoom = view.zoom || 1, mode = 'select', sel = view.mapSel || null, act = null;
  const W = () => Math.max(1000, ...secs.map((s) => s.x + s.w + 160)), H = () => Math.max(520, ...secs.map((s) => s.y + s.h + 160));
  const svgPt = (e) => { const svg = $('#msvg'), p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const secSvg = (s) => `<g class="sec ${s.code === sel ? 'sel' : ''}" data-sec="${esc(s.code)}" transform="translate(${s.x},${s.y})"><rect class="sec-bg" width="${s.w}" height="${s.h}" rx="10"/>
      <g class="sec-hd"><rect class="hd" width="${s.w}" height="34" rx="10"/><text class="sec-t" x="${CELL.pad}" y="25">${esc(s.name)}</text>${s.name !== s.code ? `<text class="sec-c" x="${s.w - CELL.pad}" y="24" text-anchor="end">${esc(s.code)}</text>` : `<text class="sec-c" x="${s.w - CELL.pad}" y="24" text-anchor="end">${s.count}</text>`}</g>
      ${s.lots.map((l, r) => l.list.map((c) => `<rect class="cell c-${c.status}" data-id="${c.id}" x="${CELL.pad + c.col * (CELL.w + CELL.g)}" y="${CELL.top + r * (CELL.h + CELL.g)}" width="${CELL.w}" height="${CELL.h}" rx="2.5"><title>${esc(c.label)}${c.interred ? ' · ' + esc(c.interred) : c.holder ? ' · ' + esc(c.holder) : ''}</title></rect>`).join('')).join('')}
      ${!crew && s.code === sel ? `<g class="rz" transform="translate(${s.w},${s.h})"><circle r="9"/><path d="M-3 3l6-6M1 4l3-3" /></g>` : ''}</g>`;
  const draw = () => {
    const w = W(), h = H(), c = $('#canvas'), keep = c.querySelector('#drawhint');
    c.innerHTML = `<svg id="msvg" viewBox="0 0 ${w} ${h}" width="${w * zoom}" height="${h * zoom}" class="m-${mode}"><defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#FFFFFF"/><line x1="0" y1="0" x2="0" y2="5" stroke="#B9C8CB" stroke-width="2"/></pattern>
      <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#C3D3B4"/></pattern></defs><rect width="${w}" height="${h}" class="ground"/><rect width="${w}" height="${h}" fill="url(#dots)" class="ground"/>${secs.map(secSvg).join('')}<g id="ghost"></g></svg>`;
    c.prepend(keep); find($('#mq').value);
  };
  const find = (t) => {
    view.mapQ = t; const n = t.trim().toLowerCase(); let hits = 0, first = null;
    $$('#msvg .cell').forEach((el) => { const s = byId.get(el.dataset.id), on = n && [s.label, s.holder, s.interred].some((v) => (v || '').toLowerCase().includes(n)); el.classList.toggle('hit', !!on); if (on) { hits++; first = first || el; } });
    $('#mfound').textContent = n ? (hits ? `${hits} found` : 'Nothing found') : '';
    if (first && n) first.scrollIntoView({ block: 'center', inline: 'center', behavior: reduce ? 'auto' : 'smooth' });
  };
  const ghost = (x, y, rows, cols, label, bad) => { const g = $('#ghost'), dims = sizeFor(rows, cols);
    g.innerHTML = `<rect class="gh ${bad ? 'bad' : ''}" x="${x}" y="${y}" width="${dims.w}" height="${dims.h}" rx="10"/>${[...Array(Math.min(rows, 60))].map((_, r) => [...Array(Math.min(cols, 80))].map((_, c) => `<rect class="ghc" x="${x + CELL.pad + c * (CELL.w + CELL.g)}" y="${y + CELL.top + r * (CELL.h + CELL.g)}" width="${CELL.w}" height="${CELL.h}" rx="2.5"/>`).join('')).join('')}
      <g transform="translate(${x + dims.w / 2},${y - 14})"><rect class="ghl" x="-${label.length * 4 + 14}" y="-13" width="${label.length * 8 + 28}" height="24" rx="12"/><text class="ghlt" text-anchor="middle" y="4">${esc(label)}</text></g>`; };
  const editor = (s) => {
    if (!s || crew) return;
    const st = s.lots.flatMap((l) => l.list).reduce((a, c) => ((a[c.status] = (a[c.status] || 0) + 1), a), {});
    $('#detail').innerHTML = `<div class="card form sec-ed"><label class="tl">Name<input id="secName" value="${esc(s.name)}" maxlength="60" aria-label="Section name"></label>
      <p class="muted">Grave IDs in this section start with <b>${esc(s.code)}</b>, like ${esc(s.code)}-01-01. ${s.count} graves.</p>
      <div class="pills">${['interred', 'rights', 'available', 'unknown'].filter((k) => st[k]).map((k) => `<span class="st st-${k}">${ST[k]} ${st[k]}</span>`).join('')}</div>
      <div class="row2"><div><b>Rows</b><div class="step"><button type="button" data-d="r-1" aria-label="One less row">−</button><output id="eR">${s.rows}</output><button type="button" data-d="r1" aria-label="One more row">+</button></div></div>
      <div><b>Graves per row</b><div class="step"><button type="button" data-d="c-1" aria-label="One less per row">−</button><output id="eC">${s.cols}</output><button type="button" data-d="c1" aria-label="One more per row">+</button></div></div></div>
      <p class="muted">Or drag the round handle at the section's corner. Making it smaller only removes empty graves; anything with a record stays.</p>
      <div class="acts"><button class="dark" type="button" id="eApply" disabled>Resize section</button><button type="button" class="quiet" id="eDone">Done</button></div></div>`;
    let R = s.rows, C = s.cols;
    const upd = () => { $('#eR').textContent = R; $('#eC').textContent = C; $('#eApply').disabled = R === s.rows && C === s.cols; $('#eApply').textContent = R === s.rows && C === s.cols ? 'Resize section' : `Make it ${R} × ${C}`; if (R !== s.rows || C !== s.cols) ghost(s.x, s.y, R, C, `${R} rows × ${C} = ${R * C} graves`); else $('#ghost').innerHTML = ''; };
    $$('[data-d]', $('#detail')).forEach((b) => (b.onclick = () => { const v = b.dataset.d, n = +v.slice(1); if (v[0] === 'r') R = Math.max(1, Math.min(60, R + n)); else C = Math.max(1, Math.min(80, C + n)); upd(); }));
    $('#eApply').onclick = (e) => resize(s, R, C, e.target);
    $('#eDone').onclick = () => { sel = view.mapSel = null; draw(); $('#detail').innerHTML = `<div class="card">${empty('Pick a grave to see its record, or click a section\'s name to edit it.')}</div>`; };
    const nm = $('#secName'), save = async () => { const v = nm.value.trim() || s.code; if (v === s.name) return; try { await api('/sections/' + encodeURIComponent(s.code), { method: 'PATCH', body: { display_name: v } }); s.name = v; draw(); toast(`Renamed to ${v}.`); } catch (x) { toast(x.message); } };
    nm.addEventListener('change', save); nm.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nm.blur(); } });
  };
  const resize = (s, R, C, btn) => guard(btn, async () => { const r = await api('/sections/' + encodeURIComponent(s.code), { method: 'PATCH', body: { rows: R, cols: C } }); toast(`${s.name} is now ${R} rows of ${C}: ${r.added} added, ${r.removed} removed.`); view.mapSel = s.code; cemMapView(); });
  draw();
  if (sel) editor(secs.find((x) => x.code === sel));
  $('#mq').addEventListener('input', (e) => find(e.target.value));
  $$('[data-z]').forEach((b) => (b.onclick = () => { zoom = Math.max(0.5, Math.min(2.5, zoom + (+b.dataset.z) * 0.25)); view.zoom = zoom; draw(); }));
  const canvas = $('#canvas');
  const setMode = (m) => { mode = m; const b = $('#drawBtn'); if (b) { b.setAttribute('aria-pressed', m === 'draw'); b.textContent = m === 'draw' ? 'Stop drawing' : 'Draw a section'; } $('#drawhint').hidden = m !== 'draw'; $('#msvg').setAttribute('class', 'm-' + m); };
  if (!crew) $('#drawBtn').onclick = () => setMode(mode === 'draw' ? 'select' : 'draw');
  document.onkeydown = (e) => { if (e.key === 'Escape' && current === 'map') { $('#ghost') && ($('#ghost').innerHTML = ''); $('.pop')?.remove(); act = null; setMode('select'); } };
  canvas.addEventListener('pointerdown', (e) => {
    if (!$('#msvg') || e.button > 0 || e.target.closest('.pop')) return;
    const p = svgPt(e), g = e.target.closest('.sec'), s = g && secs.find((x) => x.code === g.dataset.sec);
    if (!crew && e.target.closest('.rz') && s) act = { kind: 'resize', s, R: s.rows, C: s.cols };
    else if (!crew && e.target.closest('.sec-hd') && s) act = { kind: 'move', s, g, ox: p.x - s.x, oy: p.y - s.y, moved: false };
    else if (mode === 'draw' && !g) { $('.pop')?.remove(); act = { kind: 'draw', x0: Math.round(p.x / 10) * 10, y0: Math.round(p.y / 10) * 10 }; }
    else if (e.target.closest('.cell')) act = { kind: 'cell', id: e.target.dataset.id, el: e.target, x: e.clientX, y: e.clientY };
    if (act && act.kind !== 'cell') { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* optional */ } }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!act || act.kind === 'cell') return; const p = svgPt(e);
    if (act.kind === 'move') { act.s.x = Math.max(0, Math.round((p.x - act.ox) / 10) * 10); act.s.y = Math.max(0, Math.round((p.y - act.oy) / 10) * 10); act.moved = true; act.g.setAttribute('transform', `translate(${act.s.x},${act.s.y})`); act.g.classList.add('drag'); }
    if (act.kind === 'resize') { const { cols, rows } = cellsFor(p.x - act.s.x, p.y - act.s.y); act.R = Math.min(60, rows); act.C = Math.min(80, cols); ghost(act.s.x, act.s.y, act.R, act.C, `${act.R} rows × ${act.C} = ${act.R * act.C} graves`, act.R < act.s.rows || act.C < act.s.cols); }
    if (act.kind === 'draw') { const x = Math.min(act.x0, p.x), y = Math.min(act.y0, p.y), { cols, rows } = cellsFor(Math.abs(p.x - act.x0), Math.abs(p.y - act.y0)); Object.assign(act, { x, y, R: Math.min(60, rows), C: Math.min(80, cols) }); ghost(x, y, act.R, act.C, `${act.R} rows × ${act.C} = ${act.R * act.C} graves`); }
  });
  canvas.addEventListener('pointerup', async (e) => {
    const a = act; act = null; if (!a) return;
    if (a.kind === 'cell') { if (Math.abs(e.clientX - a.x) < 5 && Math.abs(e.clientY - a.y) < 5) { $$('#msvg .cell.on').forEach((x) => x.classList.remove('on')); a.el.classList.add('on'); sel = view.mapSel = null; spaceDetail(a.id); } return; }
    if (a.kind === 'move') { a.g.classList.remove('drag'); if (!a.moved) { sel = view.mapSel = a.s.code; draw(); editor(a.s); return; } try { await api('/sections/' + encodeURIComponent(a.s.code), { method: 'PATCH', body: { x: a.s.x, y: a.s.y } }); } catch (x) { toast(x.message); } draw(); return; }
    if (a.kind === 'resize') { $('#ghost').innerHTML = ''; if (a.R !== a.s.rows || a.C !== a.s.cols) resize(a.s, a.R, a.C); return; }
    if (a.kind === 'draw') {
      if (!a.R || a.R * a.C < 2 || a.x === undefined) { $('#ghost').innerHTML = ''; return; }
      const taken = new Set(secs.map((s) => s.code)), def = codeFor('', taken), wrap = canvas.getBoundingClientRect(), r = $('#ghost rect').getBoundingClientRect();
      const pop = document.createElement('form'); pop.className = 'pop card form';
      pop.style.left = Math.min(r.right - wrap.left + canvas.scrollLeft + 12, canvas.scrollWidth - 300) + 'px'; pop.style.top = Math.max(8, r.top - wrap.top + canvas.scrollTop) + 'px';
      pop.innerHTML = `<b>New section, ${a.R} × ${a.C}</b><label>Name<input name="name" value="${def}" maxlength="60" required></label><small class="muted" id="popIds"></small>
        <label>Graves start as<select name="status"><option value="available">Available</option><option value="unknown">Unknown, check on the ground</option></select></label>
        <div class="acts"><button class="pri" type="submit">Add ${a.R * a.C} graves</button><button type="button" class="quiet" data-x>Cancel</button></div>`;
      canvas.append(pop);
      const maxTop = canvas.scrollTop + canvas.clientHeight - pop.offsetHeight - 10; pop.style.top = Math.max(canvas.scrollTop + 8, Math.min(parseFloat(pop.style.top), maxTop)) + 'px';
      const ids = () => { const c = codeFor(pop.name.value, taken); $('#popIds').textContent = `Grave IDs ${c}-01-01 to ${c}-${String(a.R).padStart(2, '0')}-${String(a.C).padStart(2, '0')}`; };
      pop.name.addEventListener('input', ids); ids(); pop.name.select();
      pop.querySelector('[data-x]').onclick = () => { pop.remove(); $('#ghost').innerHTML = ''; };
      pop.addEventListener('submit', (ev) => { ev.preventDefault(); guard(ev.submitter, async () => { const code = codeFor(pop.name.value, taken);
        const res = await post('/sections', { name: pop.name.value.trim(), code, display_name: pop.name.value.trim(), rows: a.R, per_row: a.C, status: pop.status.value, x: a.x, y: a.y });
        toast(`${pop.name.value.trim()} added with ${res.made} graves.`); view.mapSel = code; cemMapView(); }); });
    }
  });
}

/* ---------- burial requests ---------- */
async function requestsView() {
  const d = await api('/requests'); view.newReq = d.requests.filter((r) => r.status === 'new').length;
  const deep = hashParam('r'); if (deep) { view.req = deep; history.replaceState(null, '', '#requests'); }
  shell('requests', `<div class="head"><div><h1>Burial requests</h1><p>Every request is checked before anything is booked. Funeral homes can send them to you online.</p></div><div class="acts"><button type="button" id="fh">Funeral homes</button><button class="pri" type="button" id="nr">Log a request</button></div></div>
    <div class="split"><div class="tbl"><table><thead><tr><th>Requested by</th><th>Space</th><th>When</th><th>Status</th></tr></thead><tbody>
    ${d.requests.map((r) => `<tr data-id="${r.id}" ${r.status === 'new' ? 'data-new' : ''}><td><b>${esc(r.from_name)}</b><br><span class="muted">${esc(r.deceased || '')}</span>${r.partner_org_id ? ' <span class="st st-online">Online</span>' : ''}</td><td><b>${esc(r.label || (r.space_text ? `“${r.space_text}”` : 'Not in register'))}</b></td><td class="nw">${shortWhen(r.requested_for)}</td><td>${chip(r.status)}</td></tr>`).join('') || `<tr><td colspan="4">${empty('No requests yet. Log one when a funeral home calls.')}</td></tr>`}
    </tbody></table></div><div class="panel" id="detail"><div class="card">${empty('Pick a request to run its checks.')}</div></div></div>`);
  $$('tr[data-id]').forEach((r) => (r.onclick = () => requestDetail(r.dataset.id)));
  $('#fh').onclick = () => partnersPanel();
  $('#nr').onclick = () => {
    $('#detail').innerHTML = `<form class="card form" id="rf"><h2 class="serif" style="font-size:24px;color:var(--yew)">Log a burial request</h2>
      <label>Funeral home or family<input name="from_name" required></label><label>Deceased<input name="deceased"></label>
      <div class="row2"><label>Space<input name="space" placeholder="B-05-10" required></label><label>Date and time<input name="requested_for" type="datetime-local" required></label></div>
      <label>Burial permit number<input name="permit"></label><label>Notes for the crew<textarea name="notes"></textarea></label><button class="pri" type="submit">Save request</button></form>`;
    $('#rf').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { const r = await post('/requests', formData($('#rf'))); view.req = r.id; await requestsView(); }); });
  };
  if (view.req && d.requests.some((r) => r.id === view.req)) requestDetail(view.req);
}
async function requestDetail(id) {
  view.req = id; $$('tr[data-id]').forEach((r) => r.classList.toggle('on', r.dataset.id === id));
  const d = await api('/requests/' + id), r = d.request, ready = d.checks.every((c) => c.ok);
  $('#detail').innerHTML = `<div class="card form"><div class="head"><h2 class="serif" style="font-size:24px;color:var(--yew)">${esc(r.from_name)}</h2>${chip(r.status)}</div>
    ${r.partner_org_id ? `<p class="via">Sent online by ${esc(r.from_name)}${r.contact_phone ? ` · <a href="tel:${esc(r.contact_phone)}">${esc(r.contact_phone)}</a>` : ''}. They'll be emailed when you approve or decline.</p>` : ''}
    <dl><dt>Deceased</dt><dd>${esc(r.deceased || 'Not given')}${r.died_on ? `, died ${esc(r.died_on)}` : ''}</dd><dt>Space</dt><dd>${esc(r.label || 'Not in register')}${!r.label && r.space_text ? `<small>The funeral home wrote: “${esc(r.space_text)}”</small>` : ''}</dd><dt>When</dt><dd>${when(r.requested_for)}</dd>${r.service ? `<dt>Service</dt><dd>${esc(r.service)}</dd>` : ''}${r.rights_holder ? `<dt>Rights holder, per family</dt><dd>${esc(r.rights_holder)}</dd>` : ''}${r.container ? `<dt>Vault or container</dt><dd>${esc(r.container)}</dd>` : ''}${r.notes ? `<dt>Notes</dt><dd>${esc(r.notes)}</dd>` : ''}${r.decline_reason ? `<dt>Declined</dt><dd>${esc(r.decline_reason)}</dd>` : ''}</dl>
    <b>Checks</b><ul class="checks">${d.checks.map((c) => `<li class="${c.ok ? 'ok' : 'no'}">${esc(c.text)}</li>`).join('')}</ul>
    ${r.status === 'new' && !r.space_id ? `<form id="sf2" class="toolbar"><input name="space" placeholder="Grave ID, like B-05-10" aria-label="Grave ID" required><button type="submit">Set the grave</button></form>` : ''}
    ${r.status === 'new' ? `${!r.permit ? `<form id="pf" class="toolbar"><input name="permit" placeholder="Permit number" aria-label="Permit number" required><button type="submit">Record permit</button></form>` : ''}
    <div class="acts"><button class="pri" type="button" id="ap" ${ready ? '' : 'disabled'}>Approve and send to crew</button><button type="button" id="dc">Decline</button></div>
    <p class="muted">${ready ? 'Approving creates a work order on the crew\'s list.' : 'Every check has to pass before this can be booked.'}</p>` : ''}</div>`;
  const pf = $('#pf'); if (pf) pf.addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post(`/requests/${id}/permit`, formData(pf)); requestDetail(id); }); });
  const sf2 = $('#sf2'); if (sf2) sf2.addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post(`/requests/${id}/space`, formData(sf2)); requestDetail(id); }); });
  const ap = $('#ap'); if (ap) ap.onclick = () => guard(ap, async () => { const x = await post(`/requests/${id}/approve`); toast(x.work_order ? `Approved. WO-${x.work_order.number} is on the crew's list.${x.notified ? ` ${r.from_name} was emailed a confirmation.` : ''}` : 'Checks have not all passed.'); requestsView(); });
  const dc = $('#dc'); if (dc) dc.onclick = () => {
    dc.closest('.acts').outerHTML = `<form id="df" class="form"><label>Reason the family or funeral home will see<input name="reason" required placeholder="Crew booked at that time; 1:30 PM is open"></label><button type="submit">Decline request</button></form>`;
    $('#df').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { const x = await post(`/requests/${id}/decline`, formData($('#df'))); if (x.notified) toast(`Declined. ${r.from_name} was emailed your reason.`); requestsView(); }); });
  };
}

/* ---------- work orders ---------- */
async function workView() {
  const d = await api('/work-orders'), crew = me.user.role === 'crew';
  const open = d.work_orders.filter((w) => ['scheduled', 'opened', 'flagged'].includes(w.status)), done = d.work_orders.filter((w) => ['closed', 'posted'].includes(w.status));
  const card = (w) => `<div class="card" data-id="${w.id}"><div class="top"><b>WO-${w.number} ${esc(w.kind)}</b>${chip(w.status)}</div>
    <span><b>${esc(w.label || 'No space')}</b> · ${when(w.scheduled_for)}${w.label ? ` · <a href="#map?find=${encodeURIComponent(w.label)}">Show on map</a>` : ''}</span>${w.instructions ? `<span class="muted">${esc(w.instructions)}</span>` : ''}${w.crew_note ? `<span class="muted">Crew note: ${esc(w.crew_note)}</span>` : ''}
    <div class="acts">${w.status === 'scheduled' ? '<button class="dark" data-a="open" type="button">Mark opened</button>' : ''}${['scheduled', 'opened', 'flagged'].includes(w.status) ? `<button ${w.status === 'scheduled' ? '' : 'class="dark" '}data-a="close" type="button">Close job</button><button data-a="flag" type="button">Flag a problem</button>` : ''}${!crew && w.status === 'closed' && w.deceased ? `<button class="dark" data-a="post" type="button">Post burial of ${esc(w.deceased)}</button>` : ''}</div></div>`;
  shell('work', `<div class="head"><div><h1>Work orders</h1><p>${open.length} open. Print the list for the truck when you're out of signal.</p></div><div class="acts"><button type="button" onclick="print()">Print route sheet</button>${crew ? '' : '<button class="pri" type="button" id="nw">New work order</button>'}</div></div>
    <div id="nwf"></div><h2 class="serif" style="font-size:24px;color:var(--yew)">To do</h2><div class="wo">${open.map(card).join('') || `<div class="card">${empty('Nothing open. Approved burials and new jobs show up here.')}</div>`}</div>
    <h2 class="serif" style="font-size:24px;color:var(--yew)">Done</h2><div class="wo">${done.slice(0, 30).map(card).join('') || '<div class="card empty">Nothing closed yet.</div>'}</div>`);
  $$('.wo [data-a]').forEach((b) => (b.onclick = () => {
    const id = b.closest('[data-id]').dataset.id, a = b.dataset.a;
    if (a === 'flag') { b.closest('.acts').outerHTML = `<form class="form" data-f="${id}"><label>What's wrong?<input name="note" required placeholder="Marker sits 2 ft west of the plat"></label><button type="submit">Send flag to the office</button></form>`;
      $(`[data-f="${id}"]`).addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post(`/work-orders/${id}/flag`, formData(e.target)); toast('Flag sent to the office.'); workView(); }); }); return; }
    guard(b, async () => { await post(`/work-orders/${id}/${a}`); toast({ open: 'Marked opened.', close: 'Job closed. The office can post it now.', post: 'Burial posted to the register.' }[a]); workView(); });
  }));
  const nw = $('#nw'); if (nw) { const showForm = () => { $('#nwf').innerHTML = `<form class="card form" id="wf"><div class="row2"><label>Job<select name="kind"><option>Grave opening</option><option>Monument foundation</option><option>Marker repair</option><option>Grounds maintenance</option><option>Family care request</option></select></label><label>Space<input name="space" value="${esc(view.woSpace || '')}" placeholder="B-05-10"></label><label>When<input name="scheduled_for" type="datetime-local"></label></div><label>Instructions<textarea name="instructions"></textarea></label><button class="pri" type="submit">Create work order</button></form>`;
      $('#wf').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { const r = await post('/work-orders', formData($('#wf'))); view.woSpace = ''; toast(`WO-${r.number} created.`); workView(); }); }); };
    nw.onclick = showForm; if (view.woSpace) showForm(); }
}

/* ---------- import: instant (we read it) or custom (we do it) ---------- */
const FIELDS = [['skip', 'Don\'t import'], ['label', 'Full space ID, like B-05-10'], ['section', 'Section or block'], ['lot', 'Lot, row or tier'], ['space', 'Space or grave number'], ['status', 'Status'], ['holder', 'Rights holder or owner'], ['deceased', 'Deceased, full name'], ['first', 'Deceased, first name'], ['last', 'Deceased, last name'], ['born', 'Born'], ['died', 'Died'], ['interred_on', 'Burial date'], ['notes', 'Notes']];
const SYN = {
  label: ['space id', 'grave id', 'plot id', 'location', 'grave location', 'plot location', 'lot grave', 'site id', 'space no', 'full id', 'id'],
  section: ['section', 'sec', 'block', 'blk', 'area', 'garden', 'division', 'sect'],
  lot: ['lot', 'row', 'tier', 'range', 'lot no', 'lot number', 'row no'],
  space: ['space', 'grave', 'grave no', 'grave number', 'space no', 'space number', 'plot', 'plot no', 'site', 'position', 'spot', 'no', 'number'],
  status: ['status', 'occupancy', 'occupied', 'sold', 'vacant', 'availability', 'state'],
  holder: ['owner', 'rights holder', 'holder', 'purchaser', 'deed holder', 'deed', 'sold to', 'owned by', 'lot owner', 'plot owner', 'owner name', 'buyer', 'proprietor'],
  deceased: ['name', 'deceased', 'decedent', 'interred', 'buried', 'full name', 'deceased name', 'name of deceased', 'burial name', 'occupant', 'person'],
  first: ['first', 'first name', 'given name', 'forename', 'fname'], last: ['last', 'last name', 'surname', 'family name', 'lname'],
  born: ['born', 'birth', 'dob', 'date of birth', 'birth date', 'birth year', 'b'], died: ['died', 'death', 'dod', 'date of death', 'death date', 'death year', 'd'],
  interred_on: ['burial date', 'interment date', 'date of burial', 'interred on', 'buried on', 'date interred', 'burial', 'interment', 'date buried'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks', 'memo', 'description'],
};
const normH = (h) => String(h || '').toLowerCase().replace(/[#.:_\-/()]+/g, ' ').replace(/\s+/g, ' ').trim();
const LABELISH = /^[A-Za-z0-9]{1,5}\s*[-\/.\s]\s*[A-Za-z0-9]{1,5}(\s*[-\/.\s]\s*[A-Za-z0-9]{1,5})?$/;
const DATEISH = /^(\d{4}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{5})$/;
const STATUSISH = /^(interred|occupied|used|buried|full|sold|owned|reserved|purchased|rights|available|vacant|open|empty|unsold|unknown|y|n|yes|no)$/i;
function hScore(h, f) { const n = normH(h); if (!n) return 0; if (SYN[f]?.includes(n)) return 1; return SYN[f]?.some((s) => s.length > 2 && (n.includes(s) || (n.length > 3 && s.includes(n)))) ? 0.6 : 0; }
function detect(grid) {
  let best = -1, bestScore = 1;
  grid.slice(0, 10).forEach((row, i) => { const sc = row.reduce((a, c) => a + (Object.keys(SYN).some((f) => hScore(c, f) >= 0.6) ? 1 : 0), 0); if (sc > bestScore) { bestScore = sc; best = i; } });
  const head = best >= 0 ? grid[best].map((h, i) => String(h || '').trim() || `Column ${String.fromCharCode(65 + (i % 26))}`) : grid[0].map((_, i) => `Column ${String.fromCharCode(65 + (i % 26))}`);
  const data = grid.slice(best + 1).filter((r) => r.some((c) => String(c).trim()));
  const cols = head.map((h, i) => { const vals = data.map((r) => String(r[i] ?? '').trim()).filter(Boolean); const share = (re) => (vals.length ? vals.filter((v) => re.test(v)).length / vals.length : 0);
    return { h, i, samples: [...new Set(vals)].slice(0, 3), label: share(LABELISH), date: share(DATEISH), status: share(STATUSISH), numeric: share(/^\d+[A-Za-z]?$/), filled: vals.length }; });
  const used = new Set(), map = cols.map(() => ({ f: 'skip', sure: false }));
  const cands = [];
  cols.forEach((c, i) => Object.keys(SYN).forEach((f) => { let s = hScore(c.h, f);
    if (['label', 'space'].includes(f) && s) s += f === 'label' ? (c.label > 0.6 && c.numeric < 0.5 ? 0.5 : -0.3) : (c.numeric > 0.6 ? 0.3 : 0);
    if (['born', 'died', 'interred_on'].includes(f) && s) s += c.date > 0.5 ? 0.2 : -0.4;
    if (f === 'status' && s) s += c.status > 0.5 ? 0.2 : 0;
    if (!s && f === 'label' && c.label > 0.8 && c.numeric < 0.3) s = 0.55;
    if (!s && f === 'status' && c.status > 0.8) s = 0.5;
    if (s > 0.3) cands.push([s, i, f]); }));
  cands.sort((a, b) => b[0] - a[0]).forEach(([s, i, f]) => { if (map[i].f === 'skip' && !used.has(f)) { map[i] = { f, sure: s >= 0.9 }; used.add(f); } });
  return { head, data, cols, map, headerRow: best + 1 };
}
const title = (s) => (s && s === s.toUpperCase() && /[A-Z]{2}/.test(s) ? s.toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s);
const flip = (s) => { const m = s.match(/^([^,\d]+),\s*([^,\d]+)$/); return m && !/^(jr|sr|ii|iii|iv)\.?$/i.test(m[2].trim()) ? `${m[2].trim()} ${m[1].trim()}` : s; };
const person = (s) => flip(title(String(s || '').trim()));
function date(v) { const s = String(v || '').trim(); if (!s) return '';
  if (/^\d{5}$/.test(s) && +s > 1000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + +s * 864e5).toISOString().slice(0, 10);
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/); if (m) { const y = m[3].length === 2 ? (+m[3] > 30 ? '19' : '20') + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  if (/^\d{4}(-\d{2}-\d{2})?$/.test(s)) return s; const t = Date.parse(s); return isNaN(t) ? s : new Date(t).toISOString().slice(0, 10); }
function status(v) { const s = String(v || '').trim().toLowerCase(); if (!s) return '';
  if (/interr|occup|bur|used|full|^int|^y(es)?$/.test(s)) return 'interred'; if (/sold|own|right|reserv|purch|deed/.test(s)) return 'rights'; if (/avail|vacan|open|empty|unsold|for sale|^n(o)?$/.test(s)) return 'available'; return 'unknown'; }
function rowsFrom(state) {
  const { data, map, headerRow } = state, at = (f) => map.findIndex((m) => m.f === f);
  const ix = Object.fromEntries(FIELDS.map(([f]) => [f, at(f)]));
  const g = (r, f) => (ix[f] >= 0 ? String(r[ix[f]] ?? '').trim() : '');
  return data.map((r, n) => {
    let label = g(r, 'label'); if (label) label = label.replace(/\b(section|sect|sec|block|blk|lot|row|tier|grave|gr|space|sp|plot|site|no|number)\b\.?/gi, ' ').replace(/#/g, ' ').trim();
    const dec = g(r, 'deceased') || [g(r, 'first'), g(r, 'last')].filter(Boolean).join(' ');
    return { _row: headerRow + n + 1, label, section: g(r, 'section'), lot: g(r, 'lot'), space: g(r, 'space'), status: status(g(r, 'status')), holder: person(g(r, 'holder')), deceased: person(dec), born: date(g(r, 'born')), died: date(g(r, 'died')), interred_on: date(g(r, 'interred_on')), notes: g(r, 'notes') };
  });
}
function parseText(text) {
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '', delim = ['\t', ',', ';', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"' && !cell) q = true; else if (c === delim) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function loadXLSX() { return window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = ok; s.onerror = () => no(new Error('Couldn\'t load the Excel reader. Save the sheet as CSV and try again.')); document.head.append(s); }); }
async function readFile(f) {
  if (/\.(xlsx|xls|ods)$/i.test(f.name)) { await loadXLSX(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: false }); const ws = wb.Sheets[wb.SheetNames[0]]; return XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }); }
  return parseText(await f.text());
}
let imp = null;
function importView() {
  shell('import', `<div class="head"><div><h1>Import your records</h1><p>Two ways in. Either way, nothing you already entered is overwritten.</p></div><a class="btn" href="/template.csv">Download a template</a></div>
    <div class="two"><div class="card form"><h2 class="serif" style="font-size:26px;color:var(--yew)">Instant import</h2><p class="muted">Excel, Google Sheets, CSV or rows pasted straight from a spreadsheet. We find your columns, tidy names, dates and space numbers, and show you every change first.</p>
      <label class="drop" id="drop">${icon('upload')}<b>Drop your file here</b><span class="muted">or click to choose. Excel (.xlsx) and CSV both work.</span><input type="file" id="file" accept=".csv,.tsv,.txt,.xlsx,.xls,.ods" aria-label="Choose a spreadsheet"></label>
      <details><summary class="muted">Or paste rows</summary><div class="form" style="margin-top:10px"><textarea id="paste" placeholder="Copy the rows in Excel or Google Sheets, headers included, and paste here"></textarea><button type="button" id="pasteGo">Read pasted rows</button></div></details></div>
    <div class="card form"><h2 class="serif" style="font-size:26px;color:var(--yew)">Custom import</h2><p class="muted">Messy file, several spreadsheets, or ledger pages? Send it to us. We clean it up and load it within two business days, free. Paper records are typed at $0.50 a record, and the first 100 are free.</p>
      <form id="cu" class="form"><label>File<input type="file" name="file" required></label><label>Anything we should know?<textarea name="note" placeholder="Section C is in a second tab. Owners are in the margin notes."></textarea></label><button class="dark" type="submit">Send it to us</button></form><div id="cuList"></div></div></div>
    <div id="res"></div>`);
  const drop = $('#drop'), handle = async (name, grid) => {
    if (!grid.length) return toast('That file looks empty.');
    imp = { name, ...detect(grid) }; mapView(); await preview();
  };
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) readFile(f).then((g) => handle(f.name, g)).catch((x) => toast(x.message)); });
  $('#file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) readFile(f).then((g) => handle(f.name, g)).catch((x) => toast(x.message)); });
  $('#pasteGo').onclick = () => { const t = $('#paste').value; if (t.trim()) handle('Pasted rows', parseText(t)); };
  $('#cu').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.file.files[0]; if (!f) return; guard(e.submitter, async () => {
    if (f.size > 1.4e6) throw new Error('That file is over 1.4 MB. Send the first part now and we\'ll email you a link for the rest.');
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.readAsDataURL(f); });
    await post('/uploads', { filename: f.name, type: f.type, data, note: e.target.note.value }); e.target.reset(); toast('Sent. We\'ll email you when it\'s loaded.'); listUploads(); post('/onboarding', { done: 'records' }).then(refreshOB); }); });
  listUploads();
}
async function listUploads() { const d = await api('/uploads').catch(() => ({ uploads: [] })); const el = $('#cuList'); if (el && d.uploads.length) el.innerHTML = `<ul class="list">${d.uploads.map((u) => `<li>${esc(u.filename)}<small>Sent ${esc(u.created_at)} UTC · ${u.status === 'received' ? 'We have it' : esc(u.status)}</small></li>`).join('')}</ul>`; }
function mapView() {
  const sure = imp.map.filter((m) => m.f !== 'skip').length;
  $('#res').innerHTML = `<div class="card form"><div class="head"><div><h2 class="serif" style="font-size:26px;color:var(--yew)">${esc(imp.name)}</h2><p class="muted">${imp.data.length.toLocaleString('en-US')} rows. We matched ${sure} of ${imp.cols.length} columns automatically${imp.headerRow > 1 ? `, using row ${imp.headerRow} as the headings` : ''}.</p></div></div>
    <details class="map" ${imp.map.some((m) => m.f !== 'skip' && !m.sure) ? 'open' : ''}><summary>Check the column matches</summary><div class="cols" style="margin-top:12px">${imp.cols.map((c, i) => `<div class="col ${imp.map[i].f === 'skip' ? 'skip' : ''}"><div class="h"><span>${esc(c.h)}</span>${imp.map[i].f === 'skip' ? '' : `<em class="${imp.map[i].sure ? '' : 'g'}">${imp.map[i].sure ? 'Matched' : 'Best guess'}</em>`}</div>
      <ul>${c.samples.map((s) => `<li>${esc(s)}</li>`).join('') || '<li>Empty</li>'}</ul><select data-c="${i}" aria-label="Use ${esc(c.h)} as">${FIELDS.map(([f, t]) => `<option value="${f}" ${imp.map[i].f === f ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`).join('')}</div></details><div id="pv"></div></div>`;
  $$('[data-c]').forEach((s) => (s.onchange = () => { const i = +s.dataset.c; if (s.value !== 'skip') imp.map.forEach((m, j) => { if (j !== i && m.f === s.value) imp.map[j] = { f: 'skip' }; }); imp.map[i] = { f: s.value, sure: true }; mapView(); preview(); }));
}
async function preview() {
  const pv = $('#pv'); if (!pv) return;
  const hasId = imp.map.some((m) => m.f === 'label') || (imp.map.some((m) => m.f === 'section') && imp.map.some((m) => m.f === 'space'));
  if (!hasId) { pv.innerHTML = '<p class="banner calm">Tell us which column holds the space number, either one full ID like B-05-10 or separate section and space columns.</p>'; return; }
  pv.innerHTML = '<p class="muted">Reading rows…</p>';
  try {
    const d = await post('/import/dry', { filename: imp.name, rows: rowsFrom(imp) }); imp.dry = d;
    const tag = { new: '<span class="st st-available">New space</span>', matched: '<span class="st st-rights">Matches your register</span>', merged: '<span class="st st-interred">Same space, another row</span>' };
    pv.innerHTML = `<div class="sum"><div class="card"><span class="big">${d.summary.new}</span><span class="muted">new spaces</span></div><div class="card"><span class="big">${d.summary.matched}</span><span class="muted">match spaces you have</span></div><div class="card"><span class="big">${d.summary.merged}</span><span class="muted">extra burials in a space</span></div><div class="card"><span class="big">${d.summary.unclear}</span><span class="muted">left for you to check</span></div></div>
      ${d.over_limit ? `<p class="banner">${esc(d.over_limit)} <a class="btn pri" href="#billing">See plans</a></p>` : ''}
      <div class="acts"><button class="pri" type="button" id="commit" ${d.summary.new + d.summary.matched + d.summary.merged && !d.over_limit ? '' : 'disabled'}>Import ${(d.summary.new + d.summary.matched + d.summary.merged).toLocaleString('en-US')} rows</button><span class="muted">You can undo the whole import afterwards.</span></div>
      <div class="tbl"><table><thead><tr><th>Row</th><th>Space</th><th>Result</th><th>Holder</th><th>Deceased</th><th>Dates</th></tr></thead><tbody>${d.rows.map((r) => `<tr><td>${r.row}</td><td><b>${esc(r.label || '?')}</b></td><td>${r.outcome === 'unclear' ? `<span class="st st-flagged">Check</span> <span class="muted">${esc(r.why)}</span>` : tag[r.outcome]}</td><td>${esc(r.data.holder)}</td><td>${esc(r.data.deceased)}</td><td class="muted">${esc([r.data.born, r.data.died].filter(Boolean).join(' to '))}${r.data.interred_on ? ' · buried ' + esc(r.data.interred_on) : ''}</td></tr>`).join('')}</tbody></table></div>`;
    $('#commit').onclick = (ev) => guard(ev.target, async () => { const x = await post(`/import/${d.id}/commit`);
      $('#res').innerHTML = `<div class="card form">${sprig(1, true)}<h2 class="serif" style="font-size:28px;color:var(--yew)">Import saved</h2><p>${x.added} spaces added and ${x.filled} gaps filled on spaces you already had. ${x.unclear ? `${x.unclear} rows were left for you to check.` : ''} Nothing you had entered was overwritten.</p><div class="acts"><a class="btn pri" href="#register">Open the register</a><button type="button" id="undo">Undo this import</button></div></div>`;
      $('.sprig', $('#res')).style.width = '56px';
      $('#undo').onclick = (u) => guard(u.target, async () => { const y = await post(`/import/${d.id}/undo`); toast(`Removed ${y.removed} spaces from this import.`); importView(); }); refreshOB(); });
  } catch (x) { pv.innerHTML = `<p class="banner">${esc(x.message)}</p>`; }
}

/* ---------- plan and billing ---------- */
async function billingView() {
  const b = await api('/billing'), a = b.access, iv = view.iv || (b.interval === 'month' ? 'month' : 'year');
  const paidPlan = ['paid', 'past_due'].includes(a.state) ? b.plan : null, end = (s) => (s ? new Date(s).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
  const status = a.state === 'trial' ? `You're on a free trial of the ${b.plans[b.plan].name} plan with ${a.trial_days} day${a.trial_days === 1 ? '' : 's'} left. Choose how to pay before it ends to keep every feature. If you don't, cemeteries under 1,000 spaces move to the free plan, and larger ones become read-only until a plan is chosen.`
    : a.state === 'free' ? `You're on the free Volunteer plan. ${a.spaces.toLocaleString('en-US')} of ${a.limit.toLocaleString('en-US')} spaces used.`
    : a.state === 'paid' ? `${b.plans[b.plan].name} plan, billed ${b.interval === 'month' ? 'monthly' : 'yearly'} by ${b.pay_method === 'invoice' ? 'invoice to ' + esc(b.billing_email) : 'card'}.${b.period_end ? ` Renews ${end(b.period_end)}.` : ''}`
    : a.state === 'past_due' ? 'Your last payment didn\'t go through. Update your card or pay the open invoice to keep things running.'
    : `Your free trial has ended and you have ${a.spaces.toLocaleString('en-US')} spaces, so the register is read-only. Choose a plan to keep editing. Export always works.`;
  const card = (k, list) => { const p = b.plans[k], cur = (paidPlan || b.plan) === k, price = k === 'volunteer' ? '$0' : money(iv === 'year' ? Math.round(p.year / 12) : p.month);
    let acts = '';
    if (k === 'volunteer') acts = cur ? '<span class="muted">Your plan</span>' : '';
    else if (paidPlan === k) acts = '<span class="muted">Your plan</span>';
    else if (a.state === 'free' && !b.had_trial) acts = `<button ${k === 'cemetery' ? 'class="pri" ' : ''}type="button" data-trial="${k}">Start 30 days free</button>`;
    else acts = `<button class="pri" type="button" data-card="${k}" ${b.ready ? '' : 'disabled'}>Pay by card</button><button type="button" data-inv="${k}" ${b.ready ? '' : 'disabled'}>Pay by invoice</button>`;
    return `<div class="plan ${cur ? 'cur' : ''}"><h3>${p.name}${cur ? '<span>Current</span>' : ''}</h3><div class="p">${price}<small> ${k === 'volunteer' ? 'for good' : 'a month'}</small></div><span class="muted">${k === 'volunteer' ? 'No card, ever' : iv === 'year' ? `Billed yearly: one payment of ${money(p.year)}` : 'Billed monthly, cancel any time'}</span><ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul><div class="acts">${acts}</div></div>`; };
  shell('billing', `<div class="head"><div><h1>Plan and billing</h1><p>Software is billed per cemetery. Staff, crew and funeral home accounts are always free.</p></div>${b.has_customer && b.ready ? '<button type="button" id="portal">Manage billing</button>' : ''}</div>
    <div class="banner ${['locked', 'past_due'].includes(a.state) ? '' : 'calm'}"><span>${status}</span></div>
    ${a.limit ? `<div class="card form"><b>${a.spaces.toLocaleString('en-US')} of ${a.limit.toLocaleString('en-US')} spaces on the free plan</b><div class="meter"><i style="width:${Math.min(100, (a.spaces / a.limit) * 100).toFixed(1)}%"></i></div></div>` : ''}
    ${b.ready ? '' : '<p class="muted">Card and invoice payments aren\'t switched on yet. Trials and the free plan work as normal.</p>'}
    <div class="seg" role="group" aria-label="Billing period"><button type="button" data-iv="year" aria-pressed="${iv === 'year'}">Yearly, save 20%</button><button type="button" data-iv="month" aria-pressed="${iv === 'month'}">Monthly</button></div>
    <div class="plans">${card('volunteer', ['One cemetery up to 1,000 spaces', 'Every feature', 'Unlimited volunteer accounts'])}${card('cemetery', ['One cemetery of any size', 'Every feature', 'Free spreadsheet import', 'Phone support'])}${card('township', ['Up to five cemeteries', 'Pay by invoice or purchase order', 'Three-year price lock', 'Onboarding call for clerk and crew'])}</div>
    <div id="invf"></div>
    ${b.invoices.filter((i) => i.total > 0 || i.status !== 'draft').length ? `<h2 class="serif" style="font-size:24px;color:var(--yew)">Invoices</h2><div class="tbl"><table><thead><tr><th>Invoice</th><th>Amount</th><th>Status</th><th>Due</th><th></th></tr></thead><tbody>${b.invoices.filter((i) => i.total > 0 || i.status !== 'draft').map((i) => `<tr><td>${esc(i.number || 'Draft')}</td><td>${money(i.total)}</td><td>${esc(i.status)}</td><td>${i.due ? new Date(i.due * 1000).toLocaleDateString('en-US') : ''}</td><td>${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">View or pay</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`);
  $$('[data-iv]').forEach((x) => (x.onclick = () => { view.iv = x.dataset.iv; billingView(); }));
  $$('[data-trial]').forEach((x) => (x.onclick = () => guard(x, async () => { await post('/billing/trial', { plan: x.dataset.trial }); me = await api('/me'); toast('Your 30-day trial has started.'); billingView(); })));
  $$('[data-card]').forEach((x) => (x.onclick = () => guard(x, async () => { const r = await post('/billing/checkout', { plan: x.dataset.card, interval: iv }); location.href = r.url; })));
  $$('[data-inv]').forEach((x) => (x.onclick = () => {
    const k = x.dataset.inv; $('#invf').innerHTML = `<form class="card form" id="if"><h2 class="serif" style="font-size:24px;color:var(--yew)">Pay the ${b.plans[k].name} plan by invoice</h2><p class="muted">We email an invoice for ${money(iv === 'year' ? b.plans[k].year : b.plans[k].month)}${iv === 'year' ? ' a year' : ' a month'}, plus any sales tax, due in 30 days. Pay by check, bank transfer or card.${a.state === 'trial' ? ' The first invoice goes out when your trial ends.' : ''}</p>
      <div class="row2"><label>Send invoices to<input name="billing_email" type="email" value="${esc(b.billing_email)}" required></label><label>Purchase order number<input name="po" placeholder="Optional"></label></div>
      <label>Name on the invoice<input name="legal_name" value="${esc(me.org.name)}" required></label><label>Billing address<input name="line1" placeholder="Street address" required autocomplete="address-line1"></label>
      <div class="row2"><label>City<input name="city" required autocomplete="address-level2"></label><label>State<input name="state" required maxlength="2" placeholder="MI" autocomplete="address-level1"></label><label>ZIP<input name="postal_code" required autocomplete="postal-code"></label></div>
      <div class="acts"><button class="pri" type="submit">Set up invoice billing</button></div></form>`;
    $('#if').scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    $('#if').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { const fd = formData(e.target); await post('/billing/invoice', { billing_email: fd.billing_email, po: fd.po, legal_name: fd.legal_name, address: { line1: fd.line1, city: fd.city, state: fd.state.toUpperCase(), postal_code: fd.postal_code }, plan: k, interval: iv }); me = await api('/me'); toast('Invoice billing is set up.'); billingView(); }); });
  }));
  const pt = $('#portal'); if (pt) pt.onclick = () => guard(pt, async () => { const r = await post('/billing/portal'); location.href = r.url; });
  if (/paid=1/.test(location.hash)) { toast('Thanks. Your plan is active.'); track('purchase', { transaction_id: `${b.plan}-${b.interval}-${Date.now()}`, plan: b.plan, interval: b.interval, value: PRICE_C[b.plan]?.[b.interval], currency: 'USD', payment_type: 'card', items: planItem(b.plan, b.interval) }); history.replaceState(null, '', '#billing'); }
}

/* ---------- funeral homes: who can send requests (cemetery side) ---------- */
async function partnersPanel() {
  const d = await api('/partners'), admin = me.user.role === 'admin';
  const opt = (v, t, s) => `<label class="chk"><input type="radio" name="accept" value="${v}" ${d.accept === v ? 'checked' : ''} ${admin ? '' : 'disabled'}> <span><b>${t}</b><small>${s}</small></span></label>`;
  $('#detail').innerHTML = `<div class="card form"><h2 class="serif" style="font-size:24px;color:var(--yew)">Funeral homes</h2>
    <p class="muted">Funeral homes with a free Yewkeep account can send burial requests straight to this list. They get a confirmation email with a calendar invite when you approve.</p>
    <fieldset class="radios"><legend>Who can send you requests online</legend>${opt('anyone', 'Any funeral home on Yewkeep', 'Recommended. You still approve every request.')}${opt('partners', 'Only funeral homes on your list', 'Others are told to call the office.')}${opt('off', 'Nobody', 'Turn off online requests.')}</fieldset>
    <ul class="list">${d.partners.map((x) => `<li class="fee"><span><b>${esc(x.name)}</b><small>${esc([x.city, x.phone, x.email].filter(Boolean).join(' · '))}${x.requests ? ` · ${x.requests} request${x.requests === 1 ? '' : 's'}` : ''}</small></span>${x.status === 'removed' ? '<span class="st st-declined">Removed</span>' : '<span class="st st-approved">Can send</span>'}<button type="button" class="sm quiet" data-pt="${x.id}" data-act="${x.status === 'removed' ? 'restore' : 'remove'}">${x.status === 'removed' ? 'Restore' : 'Remove'}</button></li>`).join('') || '<li class="muted">No funeral homes yet. Invite the ones you work with.</li>'}</ul>
    <form id="ivf" class="form"><b>Invite a funeral home</b><div class="row2"><label>Funeral home<input name="firm" required></label><label>Director's email<input name="email" type="email" required></label></div><label>Director's name<input name="name" placeholder="Optional"></label><button type="submit" class="pri">Send invite</button><p class="muted">They get a free account and can send their next request online.</p></form></div>`;
  $$('[name=accept]').forEach((r) => (r.onchange = () => guard(null, async () => { await post('/partners/settings', { accept: r.value }); toast('Saved.'); })));
  $$('[data-pt]').forEach((b) => (b.onclick = () => guard(b, async () => { await post(`/partners/${b.dataset.pt}/${b.dataset.act}`); partnersPanel(); })));
  $('#ivf').addEventListener('submit', (e) => { e.preventDefault(); const fd = formData(e.target); guard(e.submitter, async () => { const r = await post('/partners/invite', fd); track('funeral_home_invited'); toast(r.existing ? `${fd.firm} already uses Yewkeep. They're on your list now and were emailed.` : `Invite sent to ${fd.email}.`); partnersPanel(); }); });
}

/* ---------- funeral home portal ---------- */
function partnerSignupView() {
  app.innerHTML = `<div class="auth">${stage('For funeral homes', 'Send burial requests to any Yewkeep cemetery and get the confirmation by email. Free for every director.', 1, true)}<section class="panelR"><div class="wiz"><form id="f" class="enter" novalidate><h1>Create a free funeral home account</h1>
    <label>Funeral home<input name="firm" autocomplete="organization" required></label>
    <div class="row2"><label>Your name<input name="name" autocomplete="name" required></label><label>Phone<input name="phone" autocomplete="tel" placeholder="Optional"></label></div>
    <div class="row2"><label>Town<input name="city" autocomplete="address-level2"></label><label>State<input name="state" maxlength="2" value="MI" autocomplete="address-level1"></label></div>
    <label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
    <p class="terms">By creating an account you agree to the <a href="https://yewkeep.com/terms/" target="_blank" rel="noopener">terms</a> and <a href="https://yewkeep.com/privacy/" target="_blank" rel="noopener">privacy policy</a>.</p>
    <p class="err" id="e" hidden></p><div class="nav"><a href="#login">I already have an account</a><button class="pri" type="submit">Create account</button></div></form></div></section></div>`;
  $('#f').addEventListener('submit', async (e) => { e.preventDefault(); const b = e.submitter; b.disabled = true;
    try { await post('/partner/signup', formData(e.target)); track('sign_up', { method: 'email', account_type: 'funeral_home' }); me = null; location.hash = '#new'; }
    catch (x) { $('#e').hidden = false; $('#e').textContent = x.message; b.disabled = false; } });
}
const PNAV = [['requests', 'Burial requests'], ['new', 'New request'], ['team', 'Directors'], ['account', 'Funeral home']];
function pshell(active, body) {
  current = active;
  app.innerHTML = `<div class="shell"><nav class="side" aria-label="App"><img class="wm" src="/brand/wordmark-light.svg" alt="Yewkeep"><div class="org"><b>${esc(me.org.name)}</b><span>Funeral home</span></div>
    ${PNAV.map(([k, t]) => `<a class="nv" href="#${k}" ${active === k ? 'aria-current="page"' : ''}>${t}</a>`).join('')}
    <div class="bot"><span>${esc(me.user.name)}</span><button type="button" id="out">Sign out</button></div></nav><main id="main">${body}</main></div>`;
  $('#out').onclick = async () => { await post('/logout'); me = null; location.hash = '#login'; };
}
async function partnerRoute(h) {
  const v = PNAV.some(([k]) => k === h) ? h : 'requests';
  try { await ({ requests: pRequestsView, new: pNewView, team: pTeamView, account: pAccountView })[v](); if (route.seen) track('page_view', { page_location: `${location.origin}/partner/${v}`, page_title: 'Funeral home | Yewkeep' }); route.seen = true; } catch (e) { if (e.message !== 'signed out') toast(e.message); }
}
const pchip = (s) => `<span class="st st-${esc(s)}">${s === 'approved' ? 'Confirmed' : s === 'declined' ? 'Not booked' : 'Waiting'}</span>`;
const pStatus = (r) => (r.status === 'approved' ? 'Confirmed' : r.status === 'declined' ? 'Not booked' : 'Waiting for the cemetery');
async function pRequestsView() {
  const deep = hashParam('r'); if (deep) { view.preq = deep; history.replaceState(null, '', '#requests'); }
  const d = await api('/partner/requests');
  pshell('requests', `<div class="head"><div><h1>Burial requests</h1><p>Everything you've sent, and what each cemetery decided.</p></div><a class="btn pri" href="#new">New request</a></div>
    ${d.requests.length ? `<div class="split"><div class="tbl"><table><thead><tr><th>Deceased</th><th>Cemetery</th><th>When</th><th>Status</th></tr></thead><tbody>${d.requests.map((r) => `<tr data-id="${r.id}"><td><b>${esc(r.deceased)}</b><br><span class="muted">${esc(r.service || '')}</span></td><td>${esc(r.cem_name)}<br><span class="muted">${esc([r.city, r.state].filter(Boolean).join(', '))}</span></td><td class="nw">${shortWhen(r.requested_for)}</td><td>${pchip(r.status)}</td></tr>`).join('')}</tbody></table></div><div class="panel" id="detail"><div class="card">${empty('Pick a request to see its details.')}</div></div></div>`
      : `<div class="card pay-intro">${empty('No requests yet.')}<ul class="steps3"><li><b>Find the cemetery</b><span>Search any cemetery on Yewkeep that takes requests online.</span></li><li><b>Send the request</b><span>Name, date and time, the grave or the family's rights holder, and the permit if you have it.</span></li><li><b>Get the confirmation</b><span>The office checks everything and books it. You get an email with a calendar invite.</span></li></ul><div class="acts"><a class="btn pri" href="#new">Send your first request</a></div></div>`}`);
  $$('tr[data-id]').forEach((t) => (t.onclick = () => pDetail(t.dataset.id)));
  if (view.preq && d.requests.some((r) => r.id === view.preq)) pDetail(view.preq);
}
async function pDetail(id) {
  view.preq = id; $$('tr[data-id]').forEach((t) => t.classList.toggle('on', t.dataset.id === id));
  const r = (await api('/partner/requests/' + id)).request;
  $('#detail').innerHTML = `<div class="card form"><div class="head"><h2 class="serif" style="font-size:24px;color:var(--yew)">${esc(r.deceased)}</h2>${pchip(r.status)}</div>
    <p class="pstat ${r.status}">${pStatus(r)}${r.status === 'approved' ? `. The crew has it on their list. Check your email for the calendar invite.` : r.status === 'declined' ? `: ${esc(r.decline_reason || 'no reason given')}` : '. You\'ll get an email as soon as the office decides.'}</p>
    <dl><dt>Cemetery</dt><dd>${esc(r.cem_name)}${r.address ? `<small>${esc(r.address)}</small>` : ''}</dd><dt>When</dt><dd>${when(r.requested_for)}</dd>${r.service ? `<dt>Service</dt><dd>${esc(r.service)}</dd>` : ''}<dt>Grave</dt><dd>${esc(r.label || r.space_text || 'Office will confirm')}</dd>${r.rights_holder ? `<dt>Rights holder</dt><dd>${esc(r.rights_holder)}</dd>` : ''}<dt>Permit</dt><dd>${esc(r.permit || 'Not added yet')}</dd>${r.notes ? `<dt>Notes</dt><dd>${esc(r.notes)}</dd>` : ''}<dt>Sent</dt><dd>${esc(String(r.created_at).slice(0, 16))} UTC</dd></dl>
    ${r.status === 'new' && !r.permit ? `<form id="ppf" class="toolbar"><input name="permit" placeholder="Burial permit number" aria-label="Burial permit number" required><button type="submit">Add permit</button></form><p class="muted">Most cemeteries need the permit before they can book.</p>` : ''}
    ${r.status === 'declined' ? `<div class="acts"><a class="btn" href="#new">Send a new request</a></div>` : ''}</div>`;
  const f = $('#ppf'); if (f) f.addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post(`/partner/requests/${id}/permit`, formData(f)); toast('Permit added. The cemetery can see it now.'); pDetail(id); }); });
}
async function pNewView() {
  const first = await post('/partner/cemeteries', { q: '' });
  let picked = null;
  pshell('new', `<div class="head"><div><h1>New burial request</h1><p>The cemetery office checks the grave, the permit and the crew's calendar, then confirms by email.</p></div></div>
    <form class="card form preq" id="nf"><b>1. Cemetery</b>
      <div id="cpick"></div>
      <b>2. The burial</b>
      <div class="row2"><label>Name of the deceased<input name="deceased" required maxlength="120"></label><label>Date of death<input name="died_on" type="date"></label></div>
      <div class="row2"><label>Requested date and time<input name="requested_for" type="datetime-local" required></label><label>Service<select name="service">${(first.services || []).map((s) => `<option>${esc(s)}</option>`).join('')}</select></label></div>
      <div class="row2"><label>Grave, if you know it<input name="space_text" placeholder="Grave ID like B-05-10, or a description" maxlength="80"></label><label>Rights holder, per the family<input name="rights_holder" placeholder="Who owns the grave" maxlength="120"></label></div>
      <div class="row2"><label>Burial permit number<input name="permit" placeholder="If you have it" maxlength="40"></label><label>Vault, liner or urn<input name="container" placeholder="Optional" maxlength="80"></label></div>
      <label>Notes for the office<textarea name="notes" rows="3" maxlength="800" placeholder="Tent, chairs, family arriving early, anything the crew should know"></textarea></label>
      <label>Best phone for the office to reach you<input name="contact_phone" value="${esc(me.org.phone || '')}" maxlength="30"></label>
      <div class="acts"><button class="pri" type="submit">Send request</button></div></form>`);
  const picker = () => { $('#cpick').innerHTML = '<input id="cq" placeholder="Search by cemetery name or town" autocomplete="off" aria-label="Search cemeteries"><div id="cres" class="dirres"></div>'; draw(first.cemeteries);
    let t; $('#cq').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(async () => { const q = e.target.value.trim(); draw(q.length >= 2 ? (await post('/partner/cemeteries', { q })).cemeteries : first.cemeteries); }, 250); }); };
  const draw = (list) => { $('#cres').innerHTML = list.map((c, i) => `<button type="button" data-ci="${i}" class="${picked && picked.id === c.id ? 'on' : ''}"><b>${esc(c.name)}</b><span>${esc([c.city, c.state].filter(Boolean).join(', ') || c.org_name)}${c.partner === 'active' ? ' · you\'ve sent requests here' : ''}</span></button>`).join('') || '<p class="muted">Search for the cemetery. If it isn\'t on Yewkeep yet, call the office as usual.</p>';
    $$('[data-ci]').forEach((b) => (b.onclick = () => { picked = list[+b.dataset.ci]; $('#cpick').innerHTML = `<div class="picked"><b>${esc(picked.name)}</b><span>${esc([picked.city, picked.state].filter(Boolean).join(', '))}</span><button type="button" class="sm quiet" id="chg">Change</button></div>`; $('#chg').onclick = () => { picked = null; picker(); $('#cq').focus(); }; })); };
  picker();
  $('#nf').addEventListener('submit', (e) => { e.preventDefault(); if (!picked) return toast('Pick the cemetery first.'); const fd = formData(e.target);
    guard(e.submitter, async () => { const r = await post('/partner/requests', { ...fd, cemetery_id: picked.id }); track('burial_request_sent', { matched_grave: r.matched }); toast(`Sent to ${picked.name}. You'll get an email when they decide.`); view.preq = r.id; location.hash = '#requests'; }); });
}
async function pTeamView() {
  const d = await api('/partner/team');
  pshell('team', `<div class="head"><div><h1>Directors</h1><p>Everyone at your funeral home can send and track requests. Accounts are free.</p></div></div>
    <div class="split"><div class="tbl"><table><thead><tr><th>Name</th><th>Email</th></tr></thead><tbody>${d.users.map((x) => `<tr><td>${esc(x.name)}${x.invite_pending ? ' <span class="st st-sale-open">Invited</span>' : ''}</td><td>${esc(x.email)}</td></tr>`).join('')}</tbody></table></div>
    <form class="card form" id="tf"><h2 class="serif" style="font-size:24px;color:var(--yew)">Add a director</h2><div class="row2"><label>Name<input name="name" required></label><label>Email<input name="email" type="email" required></label></div><button class="pri" type="submit">Send invite</button></form></div>`);
  $('#tf').addEventListener('submit', (e) => { e.preventDefault(); const fd = formData(e.target); guard(e.submitter, async () => { await post('/partner/team', fd); toast(`Invite sent to ${fd.email}.`); pTeamView(); }); });
}
async function pAccountView() {
  pshell('account', `<div class="head"><div><h1>Funeral home</h1><p>Cemeteries see these details on your requests.</p></div></div>
    <form class="card form" id="af" style="max-width:640px"><label>Funeral home name<input name="name" value="${esc(me.org.name)}" required></label><div class="row2"><label>Phone<input name="phone" value="${esc(me.org.phone || '')}"></label><label>Town<input name="city" value="${esc(me.org.city || '')}"></label></div><label>State<input name="state" maxlength="2" value="${esc(me.org.state || '')}"></label>
    ${me.user.role === 'admin' ? '<button class="pri" type="submit">Save</button>' : ''}</form>`);
  $('#af').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post('/partner/profile', formData(e.target)); me = null; toast('Saved.'); route(); }); });
}

/* ---------- payments: invoices for plots and burial fees, paid online ---------- */
const SALE = { open: 'Unpaid', paid: 'Paid', void: 'Void', uncollectible: 'Uncollectible', refunded: 'Refunded' };
const saleChip = (s) => `<span class="st st-sale-${esc(s)}">${SALE[s] || esc(s)}</span>`;
const FEE_KIND = { plot: 'Grave or right of burial', opening: 'Opening and closing', foundation: 'Monument foundation', care: 'Perpetual care', other: 'Other' };
const dollars = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
async function startConnect(btn) { await guard(btn, async () => { const r = await post('/payments/connect'); location.href = r.url; }); }
async function paymentsView() {
  const h = location.hash, p = await api('/payments');
  if (/resume=1/.test(h)) { history.replaceState(null, '', '#payments'); if (p.admin) return startConnect(null); }
  if (/connected=1/.test(h)) { history.replaceState(null, '', '#payments'); track('payments_connected', { status: p.status }); toast(p.status === 'active' ? 'Payments are on. You can send invoices now.' : 'Thanks. Stripe is checking your details, which usually takes a few minutes.'); }
  const how = `<ul class="steps3"><li><b>Send an invoice</b><span>Pick the grave and the charges from your price list. Stripe emails the family a bill they can pay by card.</span></li><li><b>Get paid to your account</b><span>Money goes to your cemetery's own Stripe account and on to your bank. Yewkeep never holds it.</span></li><li><b>The register updates itself</b><span>When a grave is paid for, the buyer is recorded as rights holder and the grave is marked sold.</span></li></ul>
    <p class="muted">Yewkeep keeps 1.5% of each online payment ($15 on a $1,000 grave), and Stripe takes its standard card processing fee. Both come out of the payment, so families pay your listed price. Checks and cash you record here cost nothing.</p>`;
  if (p.status !== 'active') {
    const msg = p.status === 'none' ? (p.admin ? '<button class="pri" type="button" id="cn">Set up payments with Stripe</button><span class="muted">Takes about 10 minutes. Have your EIN and bank account handy.</span>' : '<span class="muted">Ask your account owner to set up payments.</span>')
      : p.status === 'needs_info' ? (p.admin ? '<button class="pri" type="button" id="cn">Finish setting up with Stripe</button><span class="muted">Stripe needs a few more details before you can take payments.</span>' : '<span class="muted">Your account owner needs to finish setting up payments.</span>')
      : '<button type="button" id="ck">Check again</button><span class="muted">Stripe is checking your details. This usually takes a few minutes, sometimes a day.</span>';
    shell('payments', `<div class="head"><div><h1>Take payments for graves and burials</h1><p>Send invoices that families pay online. Free to set up, on every plan.</p></div></div>
      <div class="card form pay-intro">${how}<div class="acts">${msg}</div></div>`);
    const cn = $('#cn'); if (cn) cn.onclick = () => startConnect(cn);
    const ck = $('#ck'); if (ck) ck.onclick = () => paymentsView();
    return;
  }
  const [s, f] = await Promise.all([api('/sales'), api('/fees')]);
  view.fees = f.fees;
  const row = (x) => `<tr data-sale="${x.id}"><td><b>${esc(x.number || '')}</b><small class="muted">${esc(String(x.created_at).slice(0, 10))}</small></td><td>${esc(x.buyer_name)}<small class="muted">${esc(x.buyer_email)}</small></td><td>${x.space ? `<a href="#map?find=${encodeURIComponent(x.space)}" data-cem="${esc(x.cemetery_id || '')}">${esc(x.space)}</a>${(me.cemeteries || []).length > 1 && x.cemetery ? `<small class="muted">${esc(x.cemetery)}</small>` : ''}` : '<span class="muted">None</span>'}</td><td>${money(x.total)}</td><td>${saleChip(x.status)}${x.method && x.status === 'paid' ? `<small class="muted">${esc(x.method)}</small>` : ''}</td>
    <td class="acts">${x.invoice_url ? `<a class="btn sm" href="${esc(x.invoice_url)}" target="_blank" rel="noopener">Invoice</a>` : ''}${x.status === 'open' ? '<button class="sm" data-act="remind" type="button">Resend</button><button class="sm" data-act="paid" type="button">Paid by check</button><button class="sm quiet" data-act="void" type="button">Void</button>' : ''}</td></tr>`;
  shell('payments', `<div class="head"><div><h1>Payments</h1><p>Invoices for graves, openings and other fees. Families pay online by card.</p></div><div class="acts"><a class="btn" href="https://dashboard.stripe.com/" target="_blank" rel="noopener">Stripe dashboard</a><button class="pri" type="button" id="ns">New invoice</button></div></div>
    <div class="sum"><div class="card"><span class="big">${money(p.collected)}</span><span class="muted">collected this year</span></div><div class="card"><span class="big">${money(p.open)}</span><span class="muted">unpaid on ${p.open_n} invoice${p.open_n === 1 ? '' : 's'}</span></div><div class="card"><span class="big">${money(p.fees)}</span><span class="muted">Yewkeep fees this year (1.5%)</span></div></div>
    <div class="split"><div class="tbl"><table><thead><tr><th>Invoice</th><th>Billed to</th><th>Grave</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>${s.sales.map(row).join('') || `<tr><td colspan="6">${empty('No invoices yet. Send your first one with New invoice.')}</td></tr>`}</tbody></table></div>
    <div class="panel" id="detail"></div></div>`);
  $('#ns').onclick = () => saleForm();
  // A grave in another cemetery: switch to that cemetery, then open the map there.
  $$('a[data-cem]').forEach((a) => (a.onclick = (e) => { if (a.dataset.cem && a.dataset.cem !== me.cemetery?.id) { e.preventDefault(); switchCemetery(a.dataset.cem, a.getAttribute('href').slice(1)); } }));
  $$('[data-act]').forEach((b) => (b.onclick = () => {
    const id = b.closest('tr').dataset.sale, act = b.dataset.act, x = s.sales.find((y) => y.id === id);
    if (act === 'void' && !confirm(`Void ${x.number}? The family won't be able to pay it.`)) return;
    if (act === 'paid' && !confirm(`Mark ${x.number} as paid by check or cash? ${x.add_holder && x.space ? `${x.buyer_name} will be recorded as rights holder for ${x.space}.` : ''}`)) return;
    guard(b, async () => { await post(`/sales/${id}/${act}`); toast(act === 'remind' ? `Sent again to ${x.buyer_email}.` : act === 'void' ? 'Voided.' : 'Marked paid.'); paymentsView(); });
  }));
  if (view.saleSpace) { saleForm(view.saleSpace, view.saleKind); view.saleSpace = null; } else priceList();
}
function priceList() {
  const fees = view.fees || [];
  $('#detail').innerHTML = `<div class="card form"><h2 class="serif" style="font-size:24px;color:var(--yew)">Your price list</h2><p class="muted">Charges you bill often. They appear as one-tap buttons on every invoice.</p>
    <ul class="list">${fees.map((x) => `<li class="fee"><span>${esc(x.name)}<small>${esc(FEE_KIND[x.kind] || '')}</small></span><b>${money(x.amount)}</b><button type="button" class="sm quiet" data-del="${x.id}" aria-label="Remove ${esc(x.name)}">Remove</button></li>`).join('') || '<li class="muted">Nothing yet. Add your grave price and opening fees.</li>'}</ul>
    <form id="pf" class="form"><div class="row2"><label>Charge<input name="name" required placeholder="Resident grave"></label><label>Price<span class="dollar"><input name="amount" required inputmode="decimal" placeholder="850"></span></label></div>
    <label>Kind<select name="kind">${Object.entries(FEE_KIND).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label><div class="acts"><button type="submit">Add to price list</button></div></form></div>`;
  $('#pf').addEventListener('submit', (e) => { e.preventDefault(); guard(e.submitter, async () => { await post('/fees', formData(e.target)); view.fees = (await api('/fees')).fees; priceList(); toast('Added to your price list.'); }); });
  $$('[data-del]').forEach((b) => (b.onclick = () => guard(b, async () => { await post('/fees', { id: b.dataset.del, delete: true }); view.fees = (await api('/fees')).fees; priceList(); })));
}
function saleForm(space = '', kind = '') {
  const fees = view.fees || [], lines = [];
  const pre = fees.find((x) => x.kind === kind); if (pre) lines.push({ name: pre.name, amount: dollars(pre.amount), kind: pre.kind });
  if (!lines.length) lines.push({ name: '', amount: '', kind: 'other' });
  $('#detail').innerHTML = `<form class="card form" id="sf"><div class="head"><h2 class="serif" style="font-size:24px;color:var(--yew)">New invoice</h2><button type="button" class="sm quiet" id="sx">Cancel</button></div>
    <label>Grave${(me.cemeteries || []).length > 1 ? ` <span class="muted">in ${esc(me.cemetery?.name || '')}</span>` : ''}<input name="space" value="${esc(space)}" placeholder="Grave ID, like B-01-03 (optional)" autocomplete="off"></label>
    <div class="row2"><label>Billed to<input name="buyer_name" required autocomplete="off"></label><label>Their email<input name="buyer_email" type="email" required autocomplete="off"></label></div>
    <div class="charges"><b>Charges</b>${fees.length ? `<div class="pills">${fees.map((x, i) => `<button type="button" class="pill" data-fee="${i}">+ ${esc(x.name)} ${money(x.amount)}</button>`).join('')}</div>` : '<span class="muted">Tip: save your usual fees to a price list and they show up here.</span>'}<div id="lines"></div><button type="button" class="sm" id="al">Add a charge</button></div>
    <label class="chk"><input type="checkbox" name="add_holder" ${kind === 'plot' || lines.some((l) => l.kind === 'plot') ? 'checked' : ''}> When it's paid, record the buyer as rights holder for this grave</label>
    <div class="row2"><label>Due in<select name="due_days"><option value="14">14 days</option><option value="30" selected>30 days</option><option value="60">60 days</option></select></label><label>Note on the invoice<input name="memo" placeholder="Optional"></label></div>
    <div class="sale-sum" id="ss" aria-live="polite"></div>
    <div class="acts"><button class="pri" type="submit">Send invoice</button></div></form>`;
  const draw = () => {
    $('#lines').innerHTML = lines.map((l, i) => `<div class="line"><input aria-label="Charge" data-i="${i}" data-k="name" value="${esc(l.name)}" placeholder="What it's for"><span class="dollar"><input aria-label="Price" data-i="${i}" data-k="amount" value="${esc(l.amount)}" inputmode="decimal" placeholder="0"></span><button type="button" class="sm quiet" data-rm="${i}" aria-label="Remove this charge">×</button></div>`).join('');
    sum();
  };
  const sum = () => {
    const t = Math.round(lines.reduce((a, l) => a + (parseFloat(String(l.amount).replace(/[$,]/g, '')) || 0), 0) * 100), fee = Math.round(t * 0.015);
    $('#ss').innerHTML = t ? `<b>Family pays ${money(t)}</b><span>Yewkeep keeps ${money(fee)} (1.5%). Stripe's card fee also comes out of the payment. Paid by check: no fees.</span>` : '<span class="muted">Add a charge to see the total.</span>';
  };
  $('#lines').addEventListener('input', (e) => { const el = e.target; if (el.dataset.i == null) return; lines[+el.dataset.i][el.dataset.k] = el.value; sum(); });
  $('#lines').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; lines.splice(+b.dataset.rm, 1); if (!lines.length) lines.push({ name: '', amount: '', kind: 'other' }); draw(); });
  $('#al').onclick = () => { lines.push({ name: '', amount: '', kind: 'other' }); draw(); $$('#lines input[data-k=name]').pop().focus(); };
  $$('[data-fee]').forEach((b) => (b.onclick = () => { const x = fees[+b.dataset.fee], blank = lines.findIndex((l) => !l.name && !l.amount); const l = { name: x.name, amount: dollars(x.amount), kind: x.kind }; if (blank >= 0) lines[blank] = l; else lines.push(l); if (x.kind === 'plot') $('#sf').add_holder.checked = true; draw(); }));
  $('#sx').onclick = () => priceList();
  draw();
  $('#sf').addEventListener('submit', (e) => { e.preventDefault(); const fd = formData(e.target);
    guard(e.submitter, async () => {
      const r = await post('/sales', { ...fd, add_holder: !!fd.add_holder, items: lines.map((l) => ({ name: l.name, amount: String(l.amount).replace(/[$,]/g, ''), kind: l.kind })) });
      toast(`Invoice ${r.number} for ${money(r.total)} sent to ${fd.buyer_email}.`); paymentsView();
    }); });
  $('#sf [name=buyer_name]').focus();
}

/* ---------- public grave search settings ---------- */
async function publicView() {
  const d = await api('/public'); if (!d.cemeteries.length) return shell('public', empty('Add a cemetery first.'));
  const idx = Math.max(0, d.cemeteries.findIndex((x) => x.id === me.cemetery?.id)), c = d.cemeteries[idx], live = !!c.public, n = c.counts || {};
  const embed = c.slug ? `<iframe src="https://yewkeep.com/graves/${c.slug}/embed" title="Search ${esc(c.name)} burial records" style="width:100%;height:480px;border:0"></iframe>\n<p style="font-size:13px"><a href="https://yewkeep.com/graves/${c.slug}">${esc(c.name)} burial records and map</a></p>` : '';
  const opt = (v, t, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${t}</option>`;
  shell('public', `<div class="head"><div><h1>Public grave search</h1><p>Put your burial records online so families can find a grave themselves, on any phone, without calling the office. Free on every plan.</p></div>${live ? `<div class="acts"><a class="btn" href="${esc(c.url)}" target="_blank" rel="noopener">View your public page</a></div>` : ''}</div>
    ${d.cemeteries.length > 1 ? `<p class="muted" style="margin:-4px 0 14px">Settings for ${esc(c.name)}. ${d.cemeteries.filter((x) => x.public).length} of your ${d.cemeteries.length} cemeteries are published. Switch cemeteries from the menu.</p>` : ''}
    ${live ? `<div class="sum"><div class="card"><span class="big">${(c.views || 0).toLocaleString()}</span><span class="muted">page views, last 30 days</span></div><div class="card"><span class="big">${(c.searches || 0).toLocaleString()}</span><span class="muted">searches, last 30 days</span></div><div class="card"><span class="big">${c.inquiries30 || 0}</span><span class="muted">messages from families, last 30 days</span></div></div>` : ''}
    <div class="split"><form class="card form" id="pubf">
      <div class="pub-state ${live ? 'on' : ''}"><b>${live ? 'Your records are live' : 'Not published yet'}</b><span>${live ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.url.replace('https://', ''))}</a>` : 'Fill in where the cemetery is, then publish. You can take it offline any time.'}</span></div>
      <label>Cemetery name, as families know it<input name="name" value="${esc(c.name)}" required maxlength="120"></label>
      <div class="row2"><label>Town or city<input name="city" value="${esc(c.city || '')}" maxlength="80" placeholder="Chelsea"></label><label>State<select name="state"><option value="">Choose</option>${Object.entries(d.states).map(([k, v]) => opt(k, v, c.state || 'MI')).join('')}</select></label></div>
      <div class="dirlink"><b>Michigan cemetery directory</b>${c.dir ? `<span>Linked to <a href="${esc(c.dir.url)}" target="_blank" rel="noopener">${esc(c.dir.name)}, ${esc(c.dir.township || c.dir.county + ' County')}</a>. Its directory page sends families to your records.</span><button type="button" class="sm quiet" id="dirx">Change</button>` : '<span>Find your cemetery in our directory of every Michigan cemetery, so its page links families to your records.</span>'}
        <div id="dirfind" ${c.dir ? 'hidden' : ''}><input id="dirq" placeholder="Cemetery name or township" autocomplete="off"><div id="dirres" class="dirres"></div></div><input type="hidden" name="gnis_id" value="${c.gnis_id || ''}"></div>
      <div class="row2"><label>County<input name="county" value="${esc(c.county || '')}" maxlength="80" placeholder="Washtenaw"></label><label>Street address, for directions<input name="address" value="${esc(c.address || '')}" maxlength="160" placeholder="Optional"></label></div>
      <label>A short note for visitors<textarea name="about" rows="3" maxlength="600" placeholder="Optional. Hours, where to park, who to call about burials.">${esc(c.about || '')}</textarea></label>
      <label>Recent burials<select name="hide_recent_days">${opt(0, 'Show every burial', c.hide_recent_days)}${opt(30, 'Hide burials from the last 30 days', c.hide_recent_days)}${opt(90, 'Hide burials from the last 90 days', c.hide_recent_days)}${opt(365, 'Hide burials from the last year', c.hide_recent_days)}</select></label>
      <label class="chk"><input type="checkbox" name="show_map" ${c.show_map ? 'checked' : ''}> Show the cemetery map, with each grave marked</label>
      <label class="chk"><input type="checkbox" name="inquiries" ${c.inquiries ? 'checked' : ''}> Let visitors send the office a message (it's emailed to your admins)</label>
      <div class="acts">${live ? '<button class="pri" type="submit">Save changes</button><button type="button" class="quiet" id="unpub">Take offline</button>' : '<button class="pri" type="submit">Publish records</button><button type="button" id="savedraft">Save without publishing</button>'}</div>
    </form>
    <div class="panel"><div class="card form"><h2 class="serif" style="font-size:22px;color:var(--yew)">What families see</h2>
      <p>Names, birth and death dates, burial dates, and the grave on your map. Each person gets their own page, so a search for a name can find it.</p>
      <p><b>Never shown:</b> rights holders, contact details, prices, notes, or which graves are for sale.</p>
      <ul class="list"><li><b>${(n.visible || 0).toLocaleString()}</b> burials will be public</li><li><b>${(n.hidden || 0).toLocaleString()}</b> hidden by you<small>To hide one, open its grave in the Register and choose Hide from grave search.</small></li>${n.sample ? `<li><b>${n.sample}</b> sample records, never published</li>` : ''}</ul></div>
      ${live ? `<div class="card form"><h2 class="serif" style="font-size:22px;color:var(--yew)">Add search to your website</h2><p>Paste this into your township or church website and visitors can search right there.</p><textarea readonly rows="5" id="emb" style="font:12.5px ui-monospace,monospace">${esc(embed)}</textarea><div class="acts"><button type="button" id="cpe">Copy code</button></div></div>` : ''}
    </div></div>`);
  const save = (publish, btn) => { const f = $('#pubf'), fd = formData(f); guard(btn, async () => {
    const r = await post('/public', { id: c.id, ...fd, show_map: !!f.show_map.checked, inquiries: !!f.inquiries.checked, public: publish });
    if (r.turned_on) track('grave_search_published'); toast(publish ? (r.turned_on ? 'Published. Your records are live.' : 'Saved.') : live ? 'Taken offline.' : 'Saved. Publish when you\'re ready.'); if (fd.name && fd.name !== c.name) me = await api('/me'); publicView(); }); };
  $('#pubf').addEventListener('submit', (e) => { e.preventDefault(); save(true, e.submitter); });
  const dx = $('#dirx'); if (dx) dx.onclick = () => { $('#dirfind').hidden = false; $('#dirq').focus(); };
  let dt; const dq = $('#dirq');
  if (dq) dq.addEventListener('input', () => { clearTimeout(dt); dt = setTimeout(async () => {
    if (dq.value.trim().length < 2) { $('#dirres').innerHTML = ''; return; }
    const r = await post('/public/directory', { q: dq.value });
    $('#dirres').innerHTML = r.matches.map((m, i) => `<button type="button" data-di="${i}"><b>${esc(m.name)}</b><span>${esc([m.township, m.county + ' County'].filter(Boolean).join(', '))}</span></button>`).join('') || '<p class="muted">No match. Try just the name, or the township.</p>';
    $$('[data-di]').forEach((b) => (b.onclick = () => { const m = r.matches[+b.dataset.di], f = $('#pubf');
      f.gnis_id.value = m.gnis_id; if (!f.county.value) f.county.value = m.county; if (!f.city.value) f.city.value = m.near_mi === 0 ? m.near : (m.township || '').replace(/^(City|Village) of /, '').replace(/ (Charter )?Township$/, ''); f.state.value = 'MI';
      $('#dirres').innerHTML = `<p class="dirpick">Selected: <b>${esc(m.name)}</b>, ${esc(m.township || m.county + ' County')}. Save to link it.</p>`; }));
  }, 250); });
  const un = $('#unpub'); if (un) un.onclick = () => { if (confirm('Take your records offline? The public pages will stop working until you publish again.')) save(false, un); };
  const sd = $('#savedraft'); if (sd) sd.onclick = () => save(false, sd);
  const cp = $('#cpe'); if (cp) cp.onclick = () => { navigator.clipboard.writeText($('#emb').value).then(() => toast('Copied. Paste it into your website.')); };
}

/* ---------- activity and team ---------- */
async function activityView() {
  const d = await api('/events');
  shell('activity', `<div class="head"><div><h1>Activity</h1><p>Every change, who made it and when.</p></div></div><div class="card"><ul class="list">${d.events.map((e) => `<li>${esc(e.detail || e.action)}<small>${esc(e.actor)} · ${esc(e.entity)} ${esc(e.action)} · ${esc(e.at)} UTC</small></li>`).join('') || '<li class="muted">Nothing yet.</li>'}</ul></div>`);
}
async function teamView() {
  const d = await api('/users');
  shell('team', `<div class="head"><div><h1>Team</h1><p>Accounts are free and unlimited. Crew accounts see work orders and the map.</p></div></div>
    <div class="split"><div class="tbl"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead><tbody>${d.users.map((x) => `<tr><td>${esc(x.name)}${x.invite_pending ? ' <span class="st st-sale-open">Invited</span>' : ''}</td><td>${esc(x.email)}</td><td>${esc(x.role)}${x.invite_pending && me.user.role === 'admin' ? ` <button type="button" class="sm quiet" data-resend="${esc(x.email)}">Resend invite</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    ${me.user.role === 'admin' ? `<form class="card form" id="tf"><h2 class="serif" style="font-size:24px;color:var(--yew)">Add someone</h2><div class="row2"><label>Name<input name="name" required></label><label>Email<input name="email" type="email" required></label></div><label>Role<select name="role"><option value="crew">Crew: work orders and the map</option><option value="clerk">Clerk: the register, requests and work orders</option><option value="admin">Admin: everything, including team and billing</option></select></label><p class="muted">We'll email them a link to set their own password.</p><button class="pri" type="submit">Send invite</button><p class="muted">Share the temporary password with them directly.</p></form>` : ''}</div>`);
  const tf = $('#tf'); if (tf) tf.addEventListener('submit', (e) => { e.preventDefault(); const fd = formData(tf); guard(e.submitter, async () => { const r = await post('/users', fd); toast(r.invite_failed ? `${fd.name} was added, but the invite email didn't send. Use Resend invite in a minute.` : `Invite sent to ${fd.email}.`); teamView(); }); });
  $$('[data-resend]').forEach((b) => (b.onclick = () => guard(b, async () => { await post('/users/resend', { email: b.dataset.resend }); toast(`Invite sent again to ${b.dataset.resend}.`); })));
}

/* ---------- router ---------- */
async function route() {
  const h = location.hash.slice(1).split('?')[0] || '';
  $('#spot')?.remove(); $('#coach')?.remove();
  if (h === 'signup') return signupView();
  if (h === 'login') return loginView();
  if (h === 'signin') return signinView();
  if (h === 'forgot') return forgotView();
  if (h === 'reset') return resetView();
  if (h === 'verify') return verifyView();
  if (h === 'funeral-home') return partnerSignupView();
  try { if (!me) me = await api('/me'); } catch { return; }
  if (me.cemetery?.id && view.cem !== me.cemetery.id) { view.cem = me.cemetery.id; try { localStorage.setItem(CEM_KEY, view.cem); } catch (e) { /* private mode */ } }
  if (me.org.type === 'funeral_home') return partnerRoute(h);
  if (me.setup_pending && !me.user.two_step_required) return setupView();
  const crew = me.user.role === 'crew';
  const views = { account: accountView, register: registerView, map: cemMapView, requests: requestsView, work: workView, payments: paymentsView, public: publicView, import: importView, activity: activityView, team: teamView, billing: billingView };
  let v = crew ? (h === 'map' ? 'map' : h === 'account' ? 'account' : 'work') : views[h] ? h : 'register'; if (v === 'billing' && me.user.role !== 'admin') v = 'register';
  if (me.user.two_step_required) v = 'account';
  if (!crew && !me.user.two_step_required && view.newReq == null) api('/requests').then((d) => { view.newReq = d.requests.filter((r) => r.status === 'new').length; }).catch(() => {});
  try { await views[v](); if (route.seen) track('page_view', { page_location: `${location.origin}/${v}`, page_title: `${(NAV.find(([k]) => k === v) || [v, v])[1]} | Yewkeep` }); route.seen = true; } catch (e) { if (e.message !== 'signed out') toast(e.message); }
}
addEventListener('hashchange', route); route();
}
