// Transactional email through Cloudflare Email Service (the EMAIL binding), sent from hello@yewkeep.com.
// Replies go to hello@yewkeep.com, which forwards to the team, unless a reply-to is given.
// The same values as brand/tokens.css. Email clients can't read variables, so they're written out here.
const BRAND = { yew: '#0B3A2C', night: '#051E17', flag: '#A43A30', ink: '#10231C', mute: '#44564F', line: '#D3DFE1', sky: '#CBDCE1', ground: '#CBDCE1' };
const ASSET = 'https://yewkeep.com/assets/email';
const IMAGES = { banner: `${ASSET}/banner.jpg`, aerial: `${ASSET}/aerial.jpg` };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif", SERIF = "Georgia,'Times New Roman',serif";

// Branded layout: evergreen header with the wordmark, optional illustration, a serif heading, body, one button,
// optional numbered steps, small print, and a quiet footer. Tables and inline styles so Gmail and Outlook agree.
export function render({ heading, paras = [], button, steps = [], small = [], image, preheader, reason }) {
  const btn = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 8px"><tr><td style="background:${BRAND.flag};border-radius:5px">
<a href="${esc(button.url)}" style="display:inline-block;padding:14px 26px;font:700 16px ${SANS};color:#ffffff;text-decoration:none;border-radius:5px">${esc(button.label)}</a></td></tr></table>
<p style="margin:0 0 4px;font:13px/1.5 ${SANS};color:${BRAND.mute}">Button not working? Paste this into your browser:<br><a href="${esc(button.url)}" style="color:${BRAND.yew};word-break:break-all">${esc(button.url)}</a></p>` : '';
  const stepRows = steps.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 4px;border-top:1px solid ${BRAND.line}">${steps.map((st, n) => `<tr>
<td valign="top" width="40" style="padding:16px 0 0"><div style="width:27px;height:36px;border-radius:2px;background:${BRAND.yew};color:#ffffff;font:700 16px/36px ${SANS};text-align:center">${n + 1}</div></td>
<td valign="top" style="padding:16px 0 0;font:15px/1.5 ${SANS};color:${BRAND.ink}"><b style="color:${BRAND.yew}">${esc(st.title)}</b><br><span style="color:${BRAND.mute}">${esc(st.text)}</span></td></tr>`).join('')}</table>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.sky};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${BRAND.sky}">${esc(preheader || paras[0] || '')}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.sky}"><tr><td align="center" style="padding:28px 12px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:6px;overflow:hidden;border:1px solid ${BRAND.line}">
<tr><td style="background:${BRAND.yew};padding:20px 32px"><a href="https://yewkeep.com"><img src="${ASSET}/wordmark-light.png" width="128" height="31" alt="Yewkeep" style="display:block;border:0;width:128px;height:auto"></a></td></tr>
${image && IMAGES[image] ? `<tr><td style="line-height:0;background:${BRAND.ground}"><img src="${IMAGES[image]}" width="580" alt="" style="display:block;width:100%;max-width:580px;height:auto;border:0"></td></tr>` : ''}
<tr><td style="padding:34px 32px 30px">
<h1 style="margin:0 0 16px;font:600 28px/1.2 ${SERIF};color:${BRAND.yew};letter-spacing:-0.2px">${esc(heading)}</h1>
${paras.map((p) => `<p style="margin:0 0 14px;font:16px/1.6 ${SANS};color:${BRAND.ink}">${esc(p)}</p>`).join('')}
${btn}${stepRows}
${small.length ? `<div style="margin-top:26px;padding-top:18px;border-top:1px solid ${BRAND.line}">${small.map((p) => `<p style="margin:0 0 10px;font:14px/1.55 ${SANS};color:${BRAND.mute}">${esc(p)}</p>`).join('')}</div>` : ''}
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px"><tr><td align="center" style="padding:24px 24px 0">
<img src="${ASSET}/sprig.png" width="22" height="25" alt="" style="display:block;border:0;margin:0 auto 10px">
<p style="margin:0 0 6px;font:13px/1.5 ${SANS};color:${BRAND.mute}">Yewkeep, cemetery management software. Chelsea, Michigan</p>
<p style="margin:0;font:13px/1.5 ${SANS};color:${BRAND.mute}"><a href="https://yewkeep.com" style="color:${BRAND.mute}">yewkeep.com</a> · <a href="mailto:hello@yewkeep.com" style="color:${BRAND.mute}">hello@yewkeep.com</a> · <a href="https://yewkeep.com/privacy/" style="color:${BRAND.mute}">Privacy</a></p>
${reason ? `<p style="margin:10px 0 0;font:12px/1.5 ${SANS};color:#44564F">${esc(reason)}</p>` : ''}
</td></tr></table>
</td></tr></table></body></html>`;
  const text = [heading, '', ...paras.flatMap((p) => [p, '']), ...(button ? [`${button.label}: ${button.url}`, ''] : []), ...steps.flatMap((st, n) => [`${n + 1}. ${st.title}: ${st.text}`]), ...(steps.length ? [''] : []), ...small.flatMap((p) => [p, '']), '--', 'Yewkeep, cemetery management software. Chelsea, Michigan. https://yewkeep.com', ...(reason ? [reason] : [])].join('\n');
  return { html, text };
}

export async function sendMail(env, { to, subject, replyTo, fromName, attachments, ...content }) {
  if (!env.EMAIL) { console.log('mail skipped (no EMAIL binding):', subject); return { ok: false, reason: 'not configured' }; }
  try {
    const { html, text } = render(content);
    const r = await env.EMAIL.send({ to, from: { email: 'hello@yewkeep.com', name: fromName || 'Yewkeep' }, replyTo: replyTo || { email: 'hello@yewkeep.com', name: 'Yewkeep' }, subject, html, text, ...(attachments ? { attachments } : {}) });
    return { ok: true, id: r?.messageId };
  } catch (e) { console.log('mail failed', e.code, e.message); return { ok: false, reason: e.code || e.message }; }
}

// Single-use links for password reset, invites and email confirmation. Only a hash of the token is stored.
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const tokenHash = async (t) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
export async function makeToken(db, userId, kind, hours) {
  const t = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await db.prepare("INSERT INTO tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, datetime('now', ?))").bind(await tokenHash(t), userId, kind, `+${hours} hours`).run();
  return t;
}
export async function useToken(db, t, kinds) {
  const row = await db.prepare("SELECT * FROM tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')").bind(await tokenHash(String(t || ''))).first();
  if (!row || !kinds.includes(row.kind)) return null;
  await db.prepare("UPDATE tokens SET used_at = datetime('now') WHERE token_hash = ?").bind(row.token_hash).run();
  return row;
}
