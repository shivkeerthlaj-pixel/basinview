// Builds the BasinView email briefing and sends it through Gmail.
// Usage:  node pipeline/newsletter.mjs daily|weekly|monthly
// Env:    GMAIL_USER, GMAIL_APP_PASSWORD (Google app password), SUBSCRIBERS_URL (Apps Script web app), SUBSCRIBERS_KEY, SITE_URL
//         TEST_EMAIL=you@x.com  -> send only a test copy to that address
//         DRY_RUN=1             -> just write pipeline/out/newsletter-<freq>.html
// Needs:  npm i nodemailer (the workflow installs it)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const FREQ = process.argv[2] || 'daily';
const CFG = {
  daily: { days: 1.25, label: 'Daily', deals: 8, perRegion: 2, intro: 'the last 24 hours' },
  weekly: { days: 7, label: 'Weekly', deals: 12, perRegion: 3, intro: 'the past week' },
  monthly: { days: 31, label: 'Monthly', deals: 15, perRegion: 4, intro: 'the past month' }
}[FREQ];
if (!CFG) { console.error('frequency must be daily, weekly or monthly'); process.exit(1); }
const SITE = (process.env.SITE_URL || 'https://shivkeerthlaj-pixel.github.io/basinview/').replace(/\/?$/, '/');

const data = JSON.parse(readFileSync(join(here, 'stories.json'), 'utf8'));
const { outlets } = JSON.parse(readFileSync(join(here, 'outlets.json'), 'utf8'));
const OUT = Object.fromEntries(outlets.map((o) => [o.id, o]));

// same commercial signal as the website briefing
const STRONG = /\b(contracts?|awarded|awards?|wins?|won|secures|secured|tenders?|bids?|bidding|bidders?|epc|epci|feed|fid|final investment decision|charters?|chartered|orders?|ordered|letter of intent|loi|tasked|selected|picks?|hires?|frame(work)? agreement|supply deal|offtake|spa|heads of agreement|farm-?(in|out)|licen[cs]e round|block awards?|scope of work|front-end engineering)\b/i;
const NEG = /\b(prices? (rise|fall|fell|rose|drop|slip|climb|edge)|futures|stocks|shares (rise|fall)|rally|selloff|sell-off|court|lawsuit|sues?|ruling|arbitration|emergency|election|vote)\b/i;
const isDeal = (s) => { const t = s.title + ' ' + (s.dek || ''); return STRONG.test(t) && !NEG.test(t); };
const lastOf = (s) => s.articles.reduce((m, a) => (a.date > m ? a.date : m), '');
const nOut = (s) => new Set(s.articles.map((a) => a.outlet)).size;
const summarised = (s) => s.comparison !== 'Not yet summarised.';

const since = new Date(Date.now() - CFG.days * 864e5).toISOString();
const pool = data.stories.filter((s) => lastOf(s) >= since && summarised(s));
const rank = (a, b) => nOut(b) - nOut(a) || lastOf(b).localeCompare(lastOf(a));
const deals = pool.filter(isDeal).sort(rank).slice(0, CFG.deals);
const used = new Set(deals.map((s) => s.id));
const regions = data.regions.map((r) => ({ r, list: pool.filter((s) => s.region === r.id && !used.has(s.id)).sort(rank).slice(0, CFG.perRegion) })).filter((x) => x.list.length);

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' });
const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' }).format(new Date());
const regionName = Object.fromEntries(data.regions.map((r) => [r.id, r.short || r.name]));

function item(s) {
  const n = nOut(s);
  const names = [...new Set(s.articles.map((a) => (OUT[a.outlet] || {}).name || a.outlet))].slice(0, 3).join(', ');
  return `<tr><td style="padding:14px 0;border-bottom:1px solid #e6e8eb">
<div style="font-size:12px;color:#6e7781;margin-bottom:4px">${esc(regionName[s.region] || '')} &middot; ${dFmt.format(new Date(lastOf(s)))} &middot; ${n} source${n === 1 ? '' : 's'}</div>
<a href="${SITE}#story-${encodeURIComponent(s.id)}" style="font-family:Georgia,serif;font-size:18px;line-height:1.3;color:#1f2328;text-decoration:none;font-weight:bold">${esc(s.title)}</a>
<div style="font-size:14px;line-height:1.5;color:#424a53;margin-top:6px">${esc(s.dek)}</div>
<div style="font-size:12px;color:#6e7781;margin-top:6px">${esc(names)}${n > 3 ? ' and others' : ''}</div></td></tr>`;
}
function block(title, list, accent) {
  return `<tr><td style="padding:26px 0 4px"><div style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:${accent};font-weight:bold;border-bottom:2px solid ${accent};padding-bottom:6px">${esc(title)}</div></td></tr>${list.map(item).join('')}`;
}

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BasinView ${CFG.label} Briefing</title></head>
<body style="margin:0;padding:0;background:#f6f7f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7f9"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #e6e8eb;border-radius:10px">
<tr><td style="padding:24px 28px 8px;font-family:Arial,Helvetica,sans-serif">
<div style="font-size:22px;font-weight:bold;color:#1f2328">BasinView</div>
<div style="font-size:14px;color:#6e7781;margin-top:2px">${CFG.label} energy briefing &middot; ${today}</div>
<p style="font-size:15px;line-height:1.5;color:#424a53;margin:16px 0 0">Contract awards, tenders, project decisions and the most-covered oil, gas and renewables stories from ${CFG.intro}, grouped from many outlets and summarised by AI.</p>
</td></tr>
<tr><td style="padding:0 28px;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${deals.length ? block('Contracts & projects', deals, '#8a5a12') : ''}
${regions.map((x) => block(x.r.name, x.list, '#0e6e86')).join('\n')}
</table></td></tr>
<tr><td style="padding:24px 28px;font-family:Arial,Helvetica,sans-serif">
<a href="${SITE}" style="display:inline-block;background:#1f2328;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px">Open BasinView</a>
<p style="font-size:12px;line-height:1.5;color:#6e7781;margin:20px 0 0">Summaries are written by AI from the linked reports and may contain errors. Check the original sources before relying on a figure.<br>
Add this address to your contacts so future briefings reach your inbox. You get this because you signed up on BasinView. <a href="{{ unsubscribe }}" style="color:#6e7781">Unsubscribe</a></p>
</td></tr></table></td></tr></table></body></html>`;

mkdirSync(join(here, 'out'), { recursive: true });
const preview = join(here, 'out', `newsletter-${FREQ}.html`);
writeFileSync(preview, html);
const count = deals.length + regions.reduce((n, x) => n + x.list.length, 0);
console.log(`${FREQ}: ${deals.length} deal stories + ${count - deals.length} regional stories -> ${preview}`);
if (process.env.DRY_RUN) process.exit(0);
if (!count) { console.log('Nothing to send for this period.'); process.exit(0); }

const { GMAIL_USER, GMAIL_APP_PASSWORD, SUBSCRIBERS_URL, SUBSCRIBERS_KEY, TEST_EMAIL } = process.env;
if (!GMAIL_USER || !GMAIL_APP_PASSWORD) { console.log('GMAIL_USER or GMAIL_APP_PASSWORD not set; skipping send.'); process.exit(0); }
let recipients;
if (TEST_EMAIL) recipients = [{ email: TEST_EMAIL, token: '' }];
else {
  if (!SUBSCRIBERS_URL || !SUBSCRIBERS_KEY) { console.log('SUBSCRIBERS_URL or SUBSCRIBERS_KEY not set; skipping send.'); process.exit(0); }
  const r = await fetch(SUBSCRIBERS_URL + '?action=list&key=' + encodeURIComponent(SUBSCRIBERS_KEY), { redirect: 'follow' });
  const j = await r.json();
  if (!j.subscribers) throw new Error('Could not read subscribers: ' + JSON.stringify(j).slice(0, 200));
  recipients = j.subscribers.filter((s) => s.frequency === FREQ);
}
console.log(`${recipients.length} ${FREQ} recipient(s)`);
if (!recipients.length) process.exit(0);

const nodemailer = (await import('nodemailer')).default;
const mail = nodemailer.createTransport({ service: 'gmail', auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
const lead = deals[0] || regions[0].list[0];
const subject = `${TEST_EMAIL ? '[Test] ' : ''}BasinView ${CFG.label}: ${lead.title}`.slice(0, 150);
let sent = 0, failed = 0;
for (const r of recipients) {
  const unsub = SUBSCRIBERS_URL && r.token ? `${SUBSCRIBERS_URL}?action=unsubscribe&e=${encodeURIComponent(r.email)}&t=${encodeURIComponent(r.token)}` : SITE;
  try {
    await mail.sendMail({
      from: { name: 'BasinView', address: GMAIL_USER }, to: r.email, subject,
      html: html.replace('{{ unsubscribe }}', unsub),
      headers: { 'List-Unsubscribe': `<${unsub}>` }
    });
    sent++;
  } catch (e) { failed++; console.warn('send failed for one recipient:', e.message.slice(0, 120)); }
  await new Promise((res) => setTimeout(res, 1200)); // stay well under Gmail's rate limits
}
console.log(`sent ${sent}${failed ? `, failed ${failed}` : ''}`);
