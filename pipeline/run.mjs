// BasinView refresh pipeline: fetch feeds -> filter -> cluster -> classify -> summarise -> site/data.js
// Usage:  node pipeline/run.mjs
// Env:    AI_PROVIDER=anthropic|openrouter|mock   AI_MODEL=...   ANTHROPIC_API_KEY / OPENROUTER_API_KEY
//         FIXTURE_DIR=path (read *.xml files instead of the network, for testing)
//         MAX_AGE_DAYS=7  MAX_STORIES=80  SUMMARISE_LIMIT=40 (new AI calls per run, to cap cost)
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseFeed, isEnergy, cluster, classifyRegion, tagsFor, slugify, sectorGuess } from './lib.mjs';
import { completeJSON, SUMMARY_SYSTEM, summaryPrompt, providerLabel, aiAvailable } from './ai.mjs';
import { buildSite } from './build-site.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const env = (k, d) => process.env[k] ?? d;
const MAX_AGE_DAYS = +env('MAX_AGE_DAYS', 7);
const MAX_STORIES = +env('MAX_STORIES', 120);
const SUMMARISE_LIMIT = +env('SUMMARISE_LIMIT', 60);

const { outlets } = JSON.parse(readFileSync(join(here, 'outlets.json'), 'utf8'));
const OUT = Object.fromEntries(outlets.map((o) => [o.id, o]));
const { feeds } = JSON.parse(readFileSync(join(here, 'feeds.json'), 'utf8'));
const seed = JSON.parse(readFileSync(join(here, 'stories.seed.json'), 'utf8'));
const cachePath = join(here, 'cache.json');
const REGIONS = new Set(seed.regions.map((r) => r.id));
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let gnQueue = Promise.resolve();
// Google News rate-limits bursts, so its queries go one at a time, 2.5s apart
function fetchFeed(f) {
  if (!f.gnews || process.env.FIXTURE_DIR) return fetchWithRetry(f);
  const p = gnQueue.then(() => fetchWithRetry(f));
  gnQueue = p.catch(() => {}).then(() => sleep(2500));
  return p;
}
async function fetchWithRetry(f) {
  try { return await fetchOnce(f); } catch (e) {
    if (!/HTTP (403|429|5\d\d)|abort/i.test(e.message)) throw e;
    await sleep(8000); return fetchOnce(f);
  }
}
async function fetchOnce(f) {
  if (process.env.FIXTURE_DIR) {
    const file = join(process.env.FIXTURE_DIR, f.outlet + '.xml');
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const url = f.gnews ? 'https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=' + encodeURIComponent(f.gnews + ' when:3d') : f.url;
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'BasinViewBot/1.0 (+news aggregator; respects robots)' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

async function main() {
  const started = Date.now();
  const cutoff = new Date(Date.now() - MAX_AGE_DAYS * 864e5).toISOString();
  const results = await Promise.allSettled(feeds.map(fetchFeed));
  let items = []; const perFeed = [];
  results.forEach((r, i) => {
    const f = feeds[i];
    if (r.status === 'rejected') { console.warn(`feed failed: ${f.outlet} ${f.url || f.gnews} (${r.reason?.message})`); return; }
    let parsed = parseFeed(r.value).map((it) => ({ ...it, outlet: f.outlet }));
    // Google News: drop the " - Publisher" suffix and the HTML-only description
    if (f.gnews) parsed = parsed.map((it) => ({ ...it, title: it.title.replace(/\s+-\s+[^-]{2,60}$/, ''), description: '' }));
    perFeed.push(`${f.outlet}:${parsed.length}`);
    items.push(...parsed);
  });
  const seen = new Set();
  items = items.filter((it) => it.date >= cutoff && isEnergy(it) && OUT[it.outlet] && !seen.has(it.url) && seen.add(it.url));
  console.log('fetched ' + perFeed.join(' '));
  console.log(`${items.length} energy articles from ${feeds.length} feeds`);

  const groups = cluster(items)
    .map((g) => ({ g, outlets: new Set(g.map((a) => a.outlet)).size, last: g.reduce((m, a) => (a.date > m ? a.date : m), '') }))
    .sort((a, b) => b.outlets - a.outlets || b.last.localeCompare(a.last))
    .slice(0, MAX_STORIES);

  let calls = 0;
  const stories = [];
  for (const { g } of groups) {
    const text = g.map((a) => a.title + ' ' + a.description).join(' ');
    const region = classifyRegion(text);
    const key = createHash('sha1').update(g.map((a) => a.url).sort().join('|')).digest('hex').slice(0, 16);
    const articles = g.map((a) => ({ outlet: a.outlet, title: a.title, url: a.url, date: a.date }));
    let ai = cache[key];
    if (!ai && calls < SUMMARISE_LIMIT && aiAvailable()) {
      calls++;
      try {
        const prompt = summaryPrompt({ region, articles: g.map((a) => ({ ...a, outletName: OUT[a.outlet].name, lens: OUT[a.outlet].lens, rating: OUT[a.outlet].rating })) });
        ai = await completeJSON(prompt, { system: SUMMARY_SYSTEM });
        cache[key] = ai;
      } catch (e) { console.warn('summary failed:', e.message); }
    }
    if (ai && ai.relevant === false) continue;
    if (!ai) ai = { title: g[0].title, dek: g[0].description.slice(0, 200), summary: [g[0].description.slice(0, 280) || g[0].title], lens: { industry: null, general: null, policy: null }, comparison: 'Not yet summarised.', keyFigures: [], assets: [] };
    stories.push({
      id: slugify(ai.title || g[0].title) + '-' + key.slice(0, 5), region: REGIONS.has(ai.region) ? ai.region : region,
      sector: ['oil_gas', 'renewables', 'both'].includes(ai.sector) ? ai.sector : sectorGuess(text),
      title: ai.title, dek: ai.dek, tags: tagsFor(text), assets: ai.assets || [], keyFigures: ai.keyFigures || [],
      summary: ai.summary || [], lens: ai.lens || {}, comparison: ai.comparison || '', articles
    });
  }

  // Keep hand-built seed stories while recent. A fresh AI-summarised cluster replaces a seed story it overlaps;
  // an unsummarised cluster that overlaps a seed story is dropped so the better summary stays.
  const isSummarised = (s) => s.comparison !== 'Not yet summarised.';
  const urlsOf = (s) => s.articles.map((a) => a.url);
  const summarisedUrls = new Set(stories.filter(isSummarised).flatMap(urlsOf));
  const seedCutoff = new Date(Date.now() - Math.max(MAX_AGE_DAYS, 21) * 864e5).toISOString();
  const keptSeed = seed.stories.filter((s) => s.articles.some((a) => a.date >= seedCutoff) && !urlsOf(s).some((u) => summarisedUrls.has(u)));
  const seedUrls = new Set(keptSeed.flatMap(urlsOf));
  const shown = stories.filter((s) => !urlsOf(s).some((u) => seedUrls.has(u)) && (isSummarised(s) || new Set(s.articles.map((a) => a.outlet)).size >= 2));
  if (!aiAvailable()) console.log('No AI key set: new stories use feed descriptions. Add ANTHROPIC_API_KEY (or OpenRouter) to enable summaries.');
  const out = { generatedAt: new Date().toISOString(), summariser: aiAvailable() ? providerLabel() : 'Claude (launch set); feed excerpts for newer stories', regions: seed.regions, stories: [...keptSeed.map((s) => ({ sector: 'oil_gas', ...s })), ...shown] };
  writeFileSync(join(here, 'stories.json'), JSON.stringify(out, null, 1));
  writeFileSync(cachePath, JSON.stringify(cache));
  const built = buildSite(join(here, 'stories.json'));
  console.log(`built ${built.stories} stories, ${built.articles} articles, ${calls} new AI summaries, ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

main().catch((e) => { console.error(e); process.exit(1); });
