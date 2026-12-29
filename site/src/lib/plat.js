// The Yewkeep pattern: a plat map. Graves lie in back-to-back rows, a lane bends through them, and one lot is berry.
// Every page gets its own ground, drawn from its address, so no two page headers are the same.
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export function plat(key, { cols = 46, rows = 26, w = 11, h = 15, gx = 5, pair = 4, lane = 15, tone = 'sky', berry = true } = {}) {
  let sd = hash(key) % 233280; const rnd = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 5; i++) rnd();
  const T = tone === 'sky' ? { granite: '#AEC5CC', yew: '#0B3A2C', stone: '#6F8EA3', moss: '#93AB67', berry: '#A43A30' }
    : { granite: '#164A3A', yew: '#2C6350', stone: '#4F7186', moss: '#7F9B4E', berry: '#C2564A' };
  const W = cols * (w + gx), H = Math.ceil(rows / 2) * (h * 2 + pair + lane);
  // The lane: a slow curve that enters at the bottom and leaves at the right, like the one on the illustration.
  const x0 = W * (0.1 + rnd() * 0.3), bend = W * (0.25 + rnd() * 0.3), wide = 20 + rnd() * 8, drift = rnd() * 6.28;
  const onLane = (x, y) => { const t = 1 - y / H, lx = x0 + bend * t * t * 1.5 + Math.sin(t * 3 + drift) * 26; return Math.abs(x - lx) < wide; };
  const cx = W * (0.62 + rnd() * 0.25), cy = H * (0.3 + rnd() * 0.45), tree = 34 + rnd() * 18;
  const d = { granite: '', yew: '', stone: '', moss: '' }, spots = [];
  for (let r = 0; r < rows; r++) {
    const y = Math.floor(r / 2) * (h * 2 + pair + lane) + (r % 2) * (h + pair);
    for (let c = 0; c < cols; c++) {
      const x = c * (w + gx), mx = x + w / 2, my = y + h / 2, q = rnd();
      if (onLane(mx, my) || Math.hypot(mx - cx, my - cy) < tree) continue;
      const k = q < 0.8 ? 'granite' : q < 0.87 ? 'yew' : q < 0.94 ? 'stone' : 'moss';
      if (mx > W * 0.3 && mx < W * 0.62 && my > H * 0.2 && my < H * 0.6) spots.push([x, y, k]);
      d[k] += `M${x} ${y}h${w}v${h}h-${w}z`;
    }
  }
  const b = berry && spots.length ? spots[Math.floor(rnd() * spots.length)] : null;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${Object.entries(d).map(([k, p]) => `<path fill="${T[k]}" d="${p}"/>`).join('')}${b ? `<path fill="${T.berry}" d="M${b[0]} ${b[1]}h${w}v${h}h-${w}z"/>` : ''}</svg>`;
  return { svg, W, H };
}
export const platUrl = (key, o) => `url("data:image/svg+xml,${plat(key, o).svg.replace(/"/g, "'").replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`;
