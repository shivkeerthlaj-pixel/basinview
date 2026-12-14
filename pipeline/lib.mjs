// Shared helpers for the BasinView pipeline. Zero dependencies, Node 18+.

/* ---------- RSS / Atom parsing ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
}
function attr(block, name, a) {
  const m = block.match(new RegExp(`<${name}\\b[^>]*\\b${a}="([^"]+)"`, 'i'));
  return m ? m[1] : '';
}
export function parseFeed(xml) {
  const items = [];
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = decode(tag(b, 'title'));
    let link = decode(tag(b, 'link')) || attr(b, 'link', 'href') || decode(tag(b, 'guid'));
    const desc = decode(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded') || tag(b, 'content')).replace(/\s*The post .*? appeared first on .*$/i, '').replace(/\s*\[(\u2026|\.\.\.)\]\s*$/, '\u2026').slice(0, 600);
    const dateRaw = decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    const d = new Date(dateRaw);
    if (!title || !/^https?:\/\//.test(link)) continue;
    items.push({ title, url: link, description: desc, date: isNaN(d) ? new Date().toISOString() : d.toISOString() });
  }
  return items;
}

/* ---------- relevance filter: oil & gas plus renewables ---------- */
const OG = /\b(oil|crude|brent|wti|gas|lng|lpg|opec|refiner\w*|refinery|upstream|downstream|midstream|pipeline|drilling|rig|offshore|onshore|shale|barrel\w*|bpd|b\/d|boe|petroleum|petrochem\w*|condensate|fpso|tanker|hydrocarbon\w*|exploration|well|field|aramco|adnoc|qatarenergy|petrobras|exxon\w*|chevron|shell|bp|totalenergies|equinor|eni|repsol|ongc|sinopec|cnooc|petronas|nnpc|kpc|socar|kazmunaygas|gazprom|rosneft|lukoil|serica|harbour|woodside|santos|oxy|occidental|conocophillips|hess|apache|diamondback|devon)\b/i;
const RENEW = /\b(renewables?|wind ?farms?|offshore wind|onshore wind|wind (power|energy|turbines?|projects?)|turbines?|solar|photovoltaic|pv|hydrogen|electrolys[ie]r?s?|ammonia|carbon capture|ccus?|geothermal|battery storage|bess|energy storage|interconnectors?|green power|clean energy|energy transition|biofuels?|saf|biomethane|floating wind|dredg\w*|jack-?up|subsea|ppa)\b/i;
export function isRenewable(item) { return RENEW.test(item.title + ' ' + item.description); }
export function isOilGas(item) { return OG.test(item.title + ' ' + item.description); }
const JUNK = /\bjobs? (in|with|at)\b|\bjob openings?\b|\bvacanc(y|ies)\b|\bhiring\b.*\bjobs\b|\bsponsored\b|\bwebinar\b/i;
export function isEnergy(item) { return !JUNK.test(item.title) && (isOilGas(item) || isRenewable(item)); }
export function sectorGuess(text) { const o = OG.test(text), r = RENEW.test(text); return o && r ? 'both' : r ? 'renewables' : 'oil_gas'; }

/* ---------- regions ---------- */
export const REGION_TERMS = {
  mena: ['saudi','aramco','uae','emirates','abu dhabi','adnoc','dubai','qatar','ras laffan','kuwait','oman','bahrain','iraq','basra','kurdistan','iran','hormuz','yemen','houthi','red sea','gcc','gulf','egypt','libya','algeria','israel','leviathan','jordan','syria','lebanon','yanbu','jafurah'],
  namerica: ['permian','shale','texas','new mexico','north dakota','bakken','gulf of mexico','gulf of america','henry hub','canada','alberta','oil sands','eia','u.s.','united states','american','mexico','pemex','wti','haynesville','marcellus','alaska','louisiana','corpus christi','golden pass'],
  europe: ['north sea','uk','britain','british','scotland','aberdeen','norway','norwegian','equinor','denmark','netherlands','groningen','germany','eu ','european','italy','eni','france','totalenergies','spain','repsol','poland','romania','cyprus','ttf','shetland','nsta'],
  africa: ['nigeria','nnpc','angola','mozambique','rovuma','namibia','ghana','senegal','ivory coast','cote d\'ivoire','tanzania','uganda','kenya','south africa','congo','gabon','equatorial guinea','cameroon','sudan','african'],
  latam: ['brazil','petrobras','pre-salt','buzios','búzios','guyana','stabroek','suriname','argentina','vaca muerta','ypf','colombia','ecopetrol','venezuela','pdvsa','ecuador','peru','trinidad','chile','bolivia'],
  apac: ['china','chinese','sinopec','cnooc','petrochina','india','ongc','reliance','iocl','bpcl','hpcl','japan','korea','australia','woodside','santos','malaysia','petronas','indonesia','pertamina','vietnam','thailand','png','papua','philippines','singapore','jkm','pakistan','bangladesh'],
  eurasia: ['russia','russian','rosneft','lukoil','gazprom','novatek','kazakhstan','kazakh','tengiz','kashagan','karachaganak','cpc','caspian','azerbaijan','socar','turkmenistan','uzbekistan','novorossiysk','druzhba','ukraine','urals','arctic lng']
};
export const GLOBAL_TERMS = ['opec','iea','oil market report','global oil','world oil','oil prices','brent'];
export function classifyRegion(text) {
  const t = ' ' + text.toLowerCase() + ' ';
  const scores = {};
  for (const [r, terms] of Object.entries(REGION_TERMS)) scores[r] = terms.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);
  const g = GLOBAL_TERMS.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  if (/\bopec\b|\biea\b|oil market report/.test(t) && best[1] < 3) return 'global';
  if (g >= 2 && g >= best[1]) return 'global';
  return best[1] > 0 ? best[0] : 'global';
}

/* ---------- tags ---------- */
const TAGS = [
  ['LNG', /\blng\b|liquefied natural gas/i], ['Gas', /natural gas|\bgas field|bcf|mmbtu/i], ['Prices', /\bbrent\b|\bwti\b|price/i],
  ['OPEC+', /\bopec/i], ['M&A', /acqui|merger|takeover|\bsell\w*\b.*(stake|business|assets)|divest/i], ['Upstream', /upstream|field|drill|well|exploration|discover/i],
  ['Midstream', /pipeline|terminal|storage/i], ['Downstream', /refin|petrochem|fuel export|gasoline|diesel/i], ['Shipping', /tanker|shipping|freight|vessel/i],
  ['Security', /attack|strike|drone|missile|houthi|sabotage/i], ['Policy', /licen[cs]e|regulat|tax|law|bill|minister|government|sanction/i],
  ['Offshore wind', /offshore wind|floating wind|wind farm/i], ['Solar', /\bsolar\b|photovoltaic/i], ['Hydrogen', /hydrogen|electroly|ammonia/i], ['CCS', /carbon capture|\bccus?\b/i], ['Dredging', /dredg/i],
  ['Capex', /capex|capital (spending|expenditure)|budget/i], ['Exploration', /discover|exploration well/i], ['Forecasts', /forecast|outlook|report/i]
];
export function tagsFor(text) { return TAGS.filter(([, re]) => re.test(text)).map(([n]) => n).slice(0, 4); }

/* ---------- clustering (TF-IDF cosine, greedy) ---------- */
const STOP = new Set('a an and are as at be by for from has have in into is it its of on or that the this to was were will with after amid over says said new its their than up down more as us u.s. per year week month day oil gas'.split(' '));
function tokens(s) { return s.toLowerCase().replace(/[^a-z0-9$%. -]/g, ' ').split(/\s+/).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter((w) => w.length > 2 && !STOP.has(w)); }
export function cluster(items, { threshold = 0.32, windowHours = 72 } = {}) {
  const docs = items.map((it) => tokens(it.title + ' ' + it.title + ' ' + it.description));
  const df = new Map();
  docs.forEach((d) => new Set(d).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
  const N = docs.length;
  const vecs = docs.map((d) => {
    const tf = new Map(); d.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1));
    const v = new Map(); let norm = 0;
    tf.forEach((c, w) => { const x = (1 + Math.log(c)) * Math.log(1 + N / (df.get(w) || 1)); v.set(w, x); norm += x * x; });
    norm = Math.sqrt(norm) || 1; v.forEach((x, w) => v.set(w, x / norm));
    return v;
  });
  const cos = (a, b) => { let s = 0; const [sm, lg] = a.size < b.size ? [a, b] : [b, a]; sm.forEach((x, w) => { const y = lg.get(w); if (y) s += x * y; }); return s; };
  const order = items.map((_, i) => i).sort((i, j) => items[i].date.localeCompare(items[j].date));
  const clusters = [];
  for (const i of order) {
    let best = null; let bestScore = threshold;
    for (const c of clusters) {
      const hours = Math.abs(new Date(items[i].date) - new Date(c.last)) / 36e5;
      if (hours > windowHours) continue;
      const score = Math.max(...c.members.map((m) => cos(vecs[i], vecs[m])));
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best) { best.members.push(i); if (items[i].date > best.last) best.last = items[i].date; }
    else clusters.push({ members: [i], last: items[i].date });
  }
  return clusters.map((c) => c.members.map((i) => items[i]));
}

export function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70); }
