// Cloudflare Pages Function: POST /api/subscribe  { email, frequency: daily|weekly|monthly }
// Adds the contact to the chosen BasinView list in Brevo (and removes it from the other two), then sends a welcome email.
// Env (Cloudflare Pages > Settings > Variables and Secrets): BREVO_API_KEY (secret), BREVO_SENDER_EMAIL, SITE_URL (optional)
import { brevo, FREQS } from '../../pipeline/brevo.mjs';

const hits = new Map(); // per-instance soft rate limit: 5 sign-ups per IP per hour
function limited(ip) {
  const now = Date.now(); const arr = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  if (arr.length >= 5) return true; arr.push(now); hits.set(ip, arr); return false;
}
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const LABEL = { daily: 'daily', weekly: 'weekly (Mondays)', monthly: 'monthly (1st of the month)' };

export async function onRequestPost({ request, env }) {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) return json({ error: 'not_configured' }, 503);
  let body; try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  if (body.website) return json({ ok: true }); // honeypot: bots fill hidden fields
  const email = String(body.email || '').trim().toLowerCase();
  const freq = String(body.frequency || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return json({ error: 'invalid_email' }, 400);
  if (!FREQS.includes(freq)) return json({ error: 'invalid_frequency' }, 400);
  if (limited(request.headers.get('cf-connecting-ip') || 'x')) return json({ error: 'rate_limited' }, 429);

  const api = brevo(env.BREVO_API_KEY, env.BREVO_API_BASE || undefined);
  try {
    const lists = await api.ensureLists();
    await api.call('POST', '/contacts', { email, listIds: [lists[freq]], updateEnabled: true, emailBlacklisted: false });
    for (const f of FREQS) if (f !== freq) {
      try { await api.call('POST', `/contacts/lists/${lists[f]}/contacts/remove`, { emails: [email] }); } catch { /* not on that list */ }
    }
    const site = env.SITE_URL || new URL(request.url).origin;
    await api.call('POST', '/smtp/email', {
      sender: { name: 'BasinView', email: env.BREVO_SENDER_EMAIL },
      to: [{ email }],
      subject: 'You are subscribed to the BasinView ' + freq + ' briefing',
      htmlContent: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2328;max-width:560px">
<p>Thanks for signing up. You'll get the BasinView energy briefing <b>${LABEL[freq]}</b>: contract awards, tenders, project decisions and the most-covered oil, gas and renewables stories by region.</p>
<p>To change how often you get it, sign up again on the site with a different option. Every briefing has an unsubscribe link at the bottom.</p>
<p><a href="${site}" style="color:#8a5a12">Open BasinView</a></p>
<p style="color:#6e7781;font-size:13px">If you didn't sign up, ignore this email and you won't hear from us.</p></div>`
    }).catch(() => { /* welcome mail is best effort */ });
    return json({ ok: true, frequency: freq });
  } catch (e) {
    return json({ error: 'provider_error' }, 502);
  }
}
export const onRequest = () => json({ error: 'POST only' }, 405);
