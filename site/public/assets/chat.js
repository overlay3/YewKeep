// Yewkeep help chat: answers basic questions, then collects an email for a person to follow up.
(() => {
  const me = document.currentScript, API = me?.dataset.api || 'https://app.yewkeep.com/api/chat', ICON = me?.dataset.icon || '/assets/brand/sprig-light.svg';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get() { try { return JSON.parse(sessionStorage.getItem('yk-chat') || 'null'); } catch (e) { return null; } }, set(v) { try { sessionStorage.setItem('yk-chat', JSON.stringify(v)); } catch (e) { /* private mode */ } } };
  const st = store.get() || { msgs: [], asked: false, done: false, email: '' };
  const root = document.createElement('div'); root.className = 'ykc';
  root.innerHTML = `<button type="button" class="ykc-go" aria-expanded="false" aria-controls="ykc-p"><img src="${ICON}" alt=""><span>Questions?</span></button>
    <section class="ykc-p" id="ykc-p" role="dialog" aria-label="Yewkeep help" hidden><header><div><b>Yewkeep help</b><small>A person replies to email within a few hours</small></div><button type="button" class="ykc-x" aria-label="Close help">×</button></header>
    <div class="ykc-log" aria-live="polite"></div><div class="ykc-chips"></div>
    <form class="ykc-f"><input name="q" autocomplete="off" placeholder="Ask about pricing, import, maps…" aria-label="Your question" maxlength="600"><button type="submit" aria-label="Send">↑</button></form></section>`;
  document.body.append(root);
  const go = root.querySelector('.ykc-go'), panel = root.querySelector('.ykc-p'), log = root.querySelector('.ykc-log'), chips = root.querySelector('.ykc-chips'), form = root.querySelector('.ykc-f');
  const say = (who, text) => { const d = document.createElement('div'); d.className = 'ykc-m ' + who; d.textContent = text; log.append(d); log.scrollTop = log.scrollHeight; return d; };
  const emailCard = () => {
    if (st.done || log.querySelector('.ykc-mail')) return;
    const f = document.createElement('form'); f.className = 'ykc-mail';
    f.innerHTML = `<b>Want a person to follow up?</b><span>Leave your email and we'll reply within a few hours.</span><input type="email" name="email" required placeholder="you@township.org" autocomplete="email" aria-label="Your email"><button type="submit">Send to the team</button>`;
    log.append(f); log.scrollTop = log.scrollHeight;
    f.addEventListener('submit', async (e) => { e.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
      try { const r = await fetch(API + '/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: f.email.value, messages: st.msgs, page: location.href }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
        st.done = true; st.email = f.email.value; store.set(st); window.gtag?.('event', 'generate_lead', { method: 'help chat' }); f.remove(); say('bot', `Thanks! We'll email you at ${st.email} within a few hours.`); }
      catch (x) { b.disabled = false; say('bot', x.message || 'That didn\'t send. You can email hello@yewkeep.com instead.'); } });
  };
  const CHIPS = ['How much does it cost?', 'Can you import my spreadsheet?', 'Do you map cemeteries?', 'Talk to a person'];
  const renderChips = () => { chips.innerHTML = st.msgs.length ? '' : CHIPS.map((c) => `<button type="button">${esc(c)}</button>`).join(''); };
  const ask = async (q) => {
    if (!q.trim()) return; window.gtag?.('event', st.msgs.length ? 'chat_question' : 'chat_start'); chips.innerHTML = ''; say('me', q); st.msgs.push({ role: 'user', content: q }); store.set(st);
    if (/^talk to a person$/i.test(q.trim())) { say('bot', 'Happy to connect you with the team.'); st.msgs.push({ role: 'assistant', content: 'Happy to connect you with the team.' }); store.set(st); return emailCard(); }
    const wait = say('bot typing', '…');
    try { const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: st.msgs }) }); const d = await r.json(); wait.remove();
      const text = d.reply || 'Something went wrong. Leave your email and we\'ll get back to you.'; say('bot', text); st.msgs.push({ role: 'assistant', content: text }); store.set(st); if (d.ask_email) { emailCard(); window.gtag?.('event', 'chat_handoff'); } }
    catch (x) { wait.remove(); say('bot', 'I can\'t reach the team\'s helper right now. Leave your email and a person will reply within a few hours.'); emailCard(); }
  };
  const open = (v) => { if (v) window.gtag?.('event', 'chat_open'); panel.hidden = !v; go.setAttribute('aria-expanded', v); root.classList.toggle('on', v); if (v) { if (!log.children.length) { say('bot', 'Hi! Ask me about pricing, bringing in your records, maps or anything else about Yewkeep.'); st.msgs.forEach((m) => say(m.role === 'user' ? 'me' : 'bot', m.content)); if (st.msgs.length && !st.done) emailCard(); } renderChips(); form.q.focus(); } else go.focus(); };
  go.onclick = () => open(panel.hidden); root.querySelector('.ykc-x').onclick = () => open(false);
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });
  chips.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
  form.addEventListener('submit', (e) => { e.preventDefault(); const q = form.q.value; form.q.value = ''; ask(q); });
})();
