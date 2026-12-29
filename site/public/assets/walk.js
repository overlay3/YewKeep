// The office walkthrough on the transfer form page (components/TransferWalk.astro).
// Its events are kept apart from form downloads: office_demo_start fires once, on the first thing a person does here.
(() => {
  const w = document.getElementById('walk'); if (!w) return;
  const all = (s) => [...w.querySelectorAll(s)], track = (e, p) => window.ykTrack && window.ykTrack(e, { demo: 'deed transfer', ...p });
  const d = new Date(), iso = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  all('[data-today]').forEach((x) => (x.textContent = iso));
  all('[data-long]').forEach((x) => (x.textContent = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })));
  let started = false; const seen = new Set();
  const start = (how) => { if (started) return; started = true; track('office_demo_start', { method: how }); };
  function go(n, focus) {
    w.dataset.step = n;
    all('[data-p]').forEach((p) => (p.hidden = +p.dataset.p !== n));
    all('.o-steps li').forEach((li) => { const s = +li.dataset.s; li.className = s < n ? 'done' : s === n ? 'now' : ''; const b = li.querySelector('button'); if (b) b.hidden = s === n; if (s === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    w.querySelector('[data-n]').textContent = n; w.querySelector('[data-again]').hidden = n === 1;
    if (!seen.has(n)) { seen.add(n); if (started) track('office_demo_step', { step: n }); if (n === 4) track('office_demo_complete'); }
    if (focus) w.querySelector('.walk-b').focus({ preventScroll: true });
  }
  w.addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]'); if (!b) return;
    start(b.closest('.o-steps') ? 'step list' : 'screen');
    const nm = (document.getElementById('walkName').value.trim() || 'David Ellison').slice(0, 40);
    all('[data-name]').forEach((x) => (x.textContent = nm));
    go(+b.dataset.go, true);
    // On a phone the screen sits below the steps, so bring it into view.
    if (b.closest('.o-steps') && matchMedia('(max-width:900px)').matches) w.querySelector('.walk').scrollIntoView({ block: 'start' });
  });
  document.getElementById('walkName').addEventListener('keydown', (e) => { if (e.key === 'Enter') w.querySelector('[data-p="2"] [data-go]').click(); });
  go(1);
})();
