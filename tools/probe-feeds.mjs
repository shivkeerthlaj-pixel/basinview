// Usage: node tools/probe-feeds.mjs candidates.json  -> prints status, item count and newest date per URL
import { readFileSync } from 'node:fs';
import { parseFeed } from '../pipeline/lib.mjs';
const list = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const UA = 'Mozilla/5.0 (compatible; BasinViewBot/1.0; +https://shivkeerthlaj-pixel.github.io/basinview/)';
const out = await Promise.all(list.map(async ([id, url]) => {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' } });
    const txt = await r.text(); const items = r.ok ? parseFeed(txt) : [];
    const newest = items.map(i => i.date).sort().pop() || '';
    return `${r.ok && items.length ? 'OK ' : 'BAD'} ${id.padEnd(16)} ${String(r.status).padEnd(4)} n=${String(items.length).padEnd(3)} ${newest.slice(0,10)} ${url}${items[0] ? '\n      e.g. ' + items[0].title.slice(0,90) : ''}`;
  } catch (e) { return `BAD ${id.padEnd(16)} ERR  ${e.message.slice(0,40)} ${url}`; } finally { clearTimeout(t); }
}));
console.log(out.join('\n'));
