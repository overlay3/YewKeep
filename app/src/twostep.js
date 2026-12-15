// Two-step sign-in: a six-digit code from an authenticator app (TOTP, RFC 6238) after the password,
// with ten one-time recovery codes. Between the password and the code the user holds a short-lived
// challenge (a token of kind 'mfa', 10 minutes, 5 tries). An admin can require it for the whole account.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export function b32encode(bytes) {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(s) {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, ''), out = [];
  let bits = 0, val = 0;
  for (const ch of clean) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
async function hotp(secret, counter) {
  const key = await crypto.subtle.importKey('raw', b32decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new ArrayBuffer(8), view = new DataView(msg);
  view.setUint32(0, Math.floor(counter / 2 ** 32)); view.setUint32(4, counter >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)), o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
// Accepts the current 30-second step and one on either side, for clock drift.
export async function checkCode(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6 || !secret) return false;
  const step = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) if ((await hotp(secret, step + d)) === c) return true;
  return false;
}
const newRecovery = () => Array.from({ length: 10 }, () => {
  const s = b32encode(crypto.getRandomValues(new Uint8Array(5))).toLowerCase();
  return s.slice(0, 4) + '-' + s.slice(4, 8);
});

// Issues the challenge that stands between the password and the session.
export async function startChallenge(db, userId) {
  const t = hex(crypto.getRandomValues(new Uint8Array(24)));
  await db.prepare("INSERT INTO tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, 'mfa', ?)").bind(await sha256(t), userId, new Date(Date.now() + 10 * 60e3).toISOString()).run();
  return t;
}

// Finishes sign-in: a code or a recovery code against the challenge. Returns { userId } or { error, status }.
export async function finishChallenge(db, challenge, code) {
  const h = await sha256(String(challenge || ''));
  const row = await db.prepare("SELECT t.token_hash, t.user_id, t.expires_at, t.used_at, t.tries, u.totp_secret, u.recovery FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.kind = 'mfa'").bind(h).first();
  if (!row || row.used_at || row.expires_at < new Date().toISOString() || row.tries >= 5) return { error: 'That sign-in has expired. Sign in again.', status: 410 };
  const raw = String(code || '').trim().toLowerCase();
  let ok = await checkCode(row.totp_secret, raw), recovery = null;
  if (!ok && /^[a-z2-7]{4}-?[a-z2-7]{4}$/.test(raw)) {
    const hashes = JSON.parse(row.recovery || '[]'), rh = await sha256(raw.replace('-', ''));
    if (hashes.includes(rh)) { ok = true; recovery = hashes.filter((x) => x !== rh); }
  }
  if (!ok) {
    await db.prepare('UPDATE tokens SET tries = tries + 1 WHERE token_hash = ?').bind(h).run();
    return { error: row.tries >= 4 ? 'That code didn\'t match, and that was the last try. Sign in again.' : 'That code didn\'t match. Check the time on your phone and try the newest code.', status: 401 };
  }
  const stmts = [db.prepare("UPDATE tokens SET used_at = datetime('now') WHERE token_hash = ?").bind(h)];
  if (recovery) stmts.push(db.prepare('UPDATE users SET recovery = ? WHERE id = ?').bind(JSON.stringify(recovery), row.user_id));
  await db.batch(stmts);
  return { userId: row.user_id, usedRecovery: !!recovery, recoveryLeft: recovery ? recovery.length : null };
}

// The signed-in user's own two-step settings, plus the admin's "require it for everyone" switch.
export async function twoStepApi(p, m, body, { db, u, org, J, err, log, checkPassword }) {
  if (!p.startsWith('/account/two-step')) return null;
  const me = await db.prepare('SELECT totp_secret, totp_pending, recovery FROM users WHERE id = ?').bind(u.id).first();
  if (p === '/account/two-step' && m === 'GET') {
    return J({ on: !!me.totp_secret, recovery_left: me.totp_secret ? JSON.parse(me.recovery || '[]').length : 0, required: !!org?.require_two_step, admin: u.role === 'admin' });
  }
  if (p === '/account/two-step/start' && m === 'POST') {
    if (me.totp_secret) return err('Two-step sign-in is already on.');
    const secret = b32encode(crypto.getRandomValues(new Uint8Array(20)));
    await db.prepare('UPDATE users SET totp_pending = ? WHERE id = ?').bind(secret, u.id).run();
    const label = encodeURIComponent(`Yewkeep:${u.email}`);
    return J({ secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=Yewkeep&digits=6&period=30` });
  }
  if (p === '/account/two-step/enable' && m === 'POST') {
    if (!me.totp_pending) return err('Start again: the setup key has expired.');
    if (!(await checkCode(me.totp_pending, body.code))) return err('That code didn\'t match. Enter the six-digit code your app shows now.', 401);
    const codes = newRecovery(), hashes = await Promise.all(codes.map((c) => sha256(c.replace('-', ''))));
    await db.prepare('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, recovery = ? WHERE id = ?').bind(JSON.stringify(hashes), u.id).run();
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(u.id, u.sid).run();
    await log('user', u.id, 'two-step on', `${u.name} turned on two-step sign-in`);
    return J({ ok: true, recovery: codes });
  }
  if (p === '/account/two-step/recovery' && m === 'POST') {
    if (!me.totp_secret) return err('Two-step sign-in is off.');
    if (!(await checkCode(me.totp_secret, body.code))) return err('That code didn\'t match. Enter the six-digit code your app shows now.', 401);
    const codes = newRecovery(), hashes = await Promise.all(codes.map((c) => sha256(c.replace('-', ''))));
    await db.prepare('UPDATE users SET recovery = ? WHERE id = ?').bind(JSON.stringify(hashes), u.id).run();
    await log('user', u.id, 'recovery codes', `${u.name} made new recovery codes`);
    return J({ recovery: codes });
  }
  if (p === '/account/two-step/disable' && m === 'POST') {
    if (!me.totp_secret) return J({ ok: true });
    if (org?.require_two_step) return err('Your account requires two-step sign-in, so it can\'t be turned off. An admin can change that.', 403);
    // Someone who signs in with emailed links has no password to confirm with, so the app's current code does it.
    if (u.pw_set === 0 ? !(await checkCode(me.totp_secret, body.code)) : !(await checkPassword(body.password))) return err(u.pw_set === 0 ? 'That code didn\'t match. Enter the six-digit code your app shows now.' : 'That password isn\'t right.', 401);
    await db.prepare('UPDATE users SET totp_secret = NULL, totp_pending = NULL, recovery = NULL WHERE id = ?').bind(u.id).run();
    await log('user', u.id, 'two-step off', `${u.name} turned off two-step sign-in`);
    return J({ ok: true });
  }
  if (p === '/account/two-step/require' && m === 'POST') {
    if (u.role !== 'admin' || !org) return err('Only an admin can change this.', 403);
    if (body.on && !me.totp_secret) return err('Turn on two-step sign-in for yourself first, so you aren\'t locked out.');
    await db.prepare('UPDATE orgs SET require_two_step = ? WHERE id = ?').bind(body.on ? 1 : 0, org.id).run();
    await log('org', org.id, body.on ? 'two-step required' : 'two-step optional', body.on ? `${u.name} required two-step sign-in for everyone` : `${u.name} made two-step sign-in optional`);
    return J({ ok: true });
  }
  return err('Not found.', 404);
}
