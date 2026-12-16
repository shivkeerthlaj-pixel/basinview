/* BasinView front end. No build step, no dependencies.
   Data comes from data.js (window.BV_DATA), written by the pipeline. */
(function () {
  'use strict';

  var D = window.BV_DATA || { stories: [], outlets: [], regions: [] };
  var CFG = window.BV_CONFIG || {};
  var LENSES = [
    { id: 'industry', name: 'Industry', desc: 'Energy trade press, company and investor communications' },
    { id: 'general', name: 'General', desc: 'Wires, general and business news' },
    { id: 'policy', name: 'Policy & Security', desc: 'Government agencies, policy, security and regional analysis' }
  ];
  var RATINGS = [
    { id: 'primary', name: 'Primary', desc: 'Official document: company filing, regulator, agency' },
    { id: 'established', name: 'Established', desc: 'Professional newsroom with editorial standards and corrections' },
    { id: 'mixed', name: 'Mixed', desc: 'Partisan, state-aligned, thin sourcing or frequent errors' },
    { id: 'unverified', name: 'Unverified', desc: 'Automated or AI-written aggregators, anonymous blogs' }
  ];
  var RATING_ORDER = { primary: 0, established: 1, mixed: 2, unverified: 3 };
  var LENS_ORDER = { industry: 0, general: 1, policy: 2 };

  /* ---------- storage (best effort) ---------- */
  function load(key, fallback) {
    try { var v = localStorage.getItem('bv.' + key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, val) {
    try { localStorage.setItem('bv.' + key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ }
  }
  var S = {
    follow: load('follow', []),
    saved: load('saved', []),
    hidden: load('hidden', []),
    lens: load('lens', {}),
    sector: load('sector', 'all'),
    theme: (function () { try { return localStorage.getItem('bv.theme') || 'system'; } catch (e) { return 'system'; } })()
  };

  /* ---------- indexes ---------- */
  var OUT = {};
  D.outlets.forEach(function (o) { OUT[o.id] = o; });
  var REG = {};
  D.regions.forEach(function (r) { REG[r.id] = r; });
  var STORY = {};
  D.stories.forEach(function (s) { STORY[s.id] = s; });
  var SECTORS = [{ id: 'all', name: 'All energy' }, { id: 'oil_gas', name: 'Oil & Gas' }, { id: 'renewables', name: 'Renewables' }];
  var SECTOR_NAME = { oil_gas: 'Oil & Gas', renewables: 'Renewables', both: 'Oil & Gas + Renewables' };
  /* stories in the chosen sector; 'both' shows under either */
  function SS() {
    if (S.sector === 'all') return D.stories;
    return D.stories.filter(function (s) { var x = s.sector || 'oil_gas'; return x === S.sector || x === 'both'; });
  }

  /* ---------- DOM helper: never uses innerHTML for data ---------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else if (k === 'style') el.setAttribute('style', v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function safeUrl(u) { return /^https:\/\//i.test(u || '') ? u : null; }

  /* ---------- country names ---------- */
  var CN = null;
  try { CN = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { CN = null; }
  var CN_FIX = { GB: 'United Kingdom', US: 'United States', AE: 'United Arab Emirates', HK: 'Hong Kong', RU: 'Russia', KR: 'South Korea' };
  function countryName(c) {
    if (!c || c === '--' || c === 'Unknown') return 'Unknown';
    if (CN_FIX[c]) return CN_FIX[c];
    try { return (CN && CN.of(c)) || c; } catch (e) { return c; }
  }

  /* ---------- commercial signal: contracts, tenders, awards, FIDs, deals ---------- */
  var COMM_STRONG = /\b(contracts?|awarded|awards?|wins?|won|secures|secured|tenders?|bids?|bidding|bidders?|epc|epci|feed|fid|final investment decision|charters?|chartered|orders?|ordered|letter of intent|loi|tasked|selected|picks?|hires?|frame(work)? agreement|supply deal|offtake|spa|heads of agreement|farm-?(in|out)|licen[cs]e round|block awards?|scope of work|front-end engineering|appoints? .* (contractor|partner))\b/i;
  var COMM_MED = /\b(acquires?|acquisition|buys?|takeover|merger|stake|joint venture|jv|partnership|agreement|deal|mou|memorandum|project|development|expansion|capex|investment|financing|start-?up|first (oil|gas|lng|power)|commissioning)\b/i;
  var COMM_NEG = /\b(prices? (rise|fall|fell|rose|drop|slip|climb|edge)|futures|stocks|shares (rise|fall)|rally|selloff|sell-off|court|lawsuit|sues?|ruling|arbitration|emergency|election|vote)\b/i;
  function commScore(s) {
    if (s._comm !== undefined) return s._comm;
    var t = s.title + ' ' + (s.dek || '');
    var x = COMM_STRONG.test(t) ? 2 : COMM_MED.test(t) ? 1 : COMM_STRONG.test((s.summary || []).join(' ')) ? 1 : 0;
    if (x && COMM_NEG.test(t)) x = 0;
    s._comm = x;
    return x;
  }
  var COMM_TAG = 'Contracts & projects';
  function markComm(list) { list.forEach(function (s) { if (commScore(s) === 2 && (s.tags || []).indexOf(COMM_TAG) === -1) s.tags = [COMM_TAG].concat(s.tags || []); }); }
  markComm(D.stories);

  /* ---------- derived data ---------- */
  function lensOf(outletId) { return S.lens[outletId] || (OUT[outletId] ? OUT[outletId].lens : 'general'); }
  function ratingOf(outletId) { return OUT[outletId] ? OUT[outletId].rating : 'unverified'; }
  function visibleArticles(s) { return s.articles.filter(function (a) { return S.hidden.indexOf(a.outlet) === -1; }); }

  function stats(s) {
    var arts = visibleArticles(s);
    var lens = { industry: 0, general: 0, policy: 0 };
    var rating = { primary: 0, established: 0, mixed: 0, unverified: 0 };
    var types = {}; var countries = {}; var outlets = {};
    var first = null; var last = null;
    arts.forEach(function (a) {
      outlets[a.outlet] = true;
      lens[lensOf(a.outlet)]++;
      rating[ratingOf(a.outlet)]++;
      var o = OUT[a.outlet] || {};
      types[o.type || 'Unknown'] = (types[o.type || 'Unknown'] || 0) + 1;
      var c = o.country && o.country !== '--' ? o.country : 'Unknown';
      countries[c] = (countries[c] || 0) + 1;
      if (!first || a.date < first.date) first = a;
      if (!last || a.date > last.date) last = a;
    });
    var total = arts.length;
    var missing = total >= 2 ? LENSES.filter(function (l) { return lens[l.id] === 0; }).map(function (l) { return l.id; }) : [];
    return {
      arts: arts, total: total, outletCount: Object.keys(outlets).length, lens: lens, rating: rating, types: types, countries: countries,
      first: first, last: last, missing: missing,
      single: Object.keys(outlets).length <= 1,
      unverifiedHeavy: total > 0 && rating.unverified / total >= 0.5,
      hiddenCount: s.articles.length - total
    };
  }
  function pct(n, t) { return t ? Math.round((n / t) * 100) : 0; }
  function lensName(id) { for (var i = 0; i < LENSES.length; i++) if (LENSES[i].id === id) return LENSES[i].name; return id; }
  function ratingName(id) { for (var i = 0; i < RATINGS.length; i++) if (RATINGS[i].id === id) return RATINGS[i].name; return id; }
  function topLensLabel(st) {
    if (!st.total) return 'No sources shown';
    var best = LENSES.slice().sort(function (a, b) { return st.lens[b.id] - st.lens[a.id]; })[0];
    return pct(st.lens[best.id], st.total) + '% ' + best.name + ' coverage · ' + st.outletCount + ' source' + (st.outletCount === 1 ? '' : 's');
  }

  var NOW = Date.now();
  var dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  var dtFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function ago(iso) {
    var d = new Date(iso); var m = Math.round((NOW - d.getTime()) / 60000);
    if (isNaN(m)) return '';
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    if (m < 60 * 24) return Math.round(m / 60) + ' h ago';
    if (m < 60 * 24 * 14) { var dd = Math.round(m / 1440); return dd + (dd === 1 ? ' day ago' : ' days ago'); }
    return dateFmt.format(d);
  }
  function timeEl(iso) { return h('time', { datetime: iso, title: dtFmt.format(new Date(iso)) }, ago(iso)); }

  /* ---------- shared components ---------- */
  function lensBar(st, thin) {
    var bar = h('div', { class: 'lensbar' + (thin ? ' thin' : ''), role: 'img',
      'aria-label': 'Coverage by lens: ' + LENSES.map(function (l) { return lensName(l.id) + ' ' + pct(st.lens[l.id], st.total) + '%'; }).join(', ') });
    LENSES.forEach(function (l) {
      var p = pct(st.lens[l.id], st.total);
      if (p > 0) bar.appendChild(h('span', { class: l.id, style: 'width:' + p + '%' }, p >= 14 ? (l.id === 'policy' ? 'P' : l.name.charAt(0)) + ' ' + p + '%' : ''));
    });
    return bar;
  }
  function legend() {
    return h('div', { class: 'legend', 'aria-hidden': 'true' }, LENSES.map(function (l) {
      return h('span', null, h('i', { style: 'background:var(--lens-' + l.id + ')' }), l.name);
    }));
  }
  function flags(st) {
    var f = [];
    if (st.missing.length) f.push(h('span', { class: 'flag blind', title: 'No ' + st.missing.map(lensName).join(' or ') + ' coverage' }, 'Blindspot: no ' + st.missing.map(lensName).join(' / ')));
    if (st.single) f.push(h('span', { class: 'flag single' }, 'Single source'));
    if (st.unverifiedHeavy) f.push(h('span', { class: 'flag unv' }, 'Mostly unverified sources'));
    return f.length ? h('div', { class: 'flags' }, f) : null;
  }
  function storyCard(s, lead) {
    var st = stats(s);
    var r = REG[s.region];
    var meta = h('div', { class: 'meta' }, h('span', null, r ? r.short : s.region), '·', st.last ? timeEl(st.last.date) : null, s.sector === 'renewables' || s.sector === 'both' ? h('span', { class: 'tag tag-renew' }, 'Renewables') : null, (s.tags || []).slice(0, 2).map(function (t) { return h('span', { class: 'tag' }, t); }));
    var title = h('h3', null, h('a', { href: '#story-' + s.id }, s.title));
    if (!lead) {
      return h('article', { class: 'card' }, meta, title, h('p', { class: 'muted small', style: 'margin:0' }, s.dek), lensBar(st, false), h('div', { class: 'lenslabel' }, topLensLabel(st)), flags(st));
    }
    return h('article', { class: 'card lead' },
      h('div', { class: 'body' }, meta, title, h('p', { class: 'muted', style: 'margin:0' }, s.dek), lensBar(st, false), h('div', { class: 'lenslabel' }, topLensLabel(st)), flags(st)),
      h('div', { class: 'side' }, h('h4', { style: 'margin:0', class: 'small muted' }, 'AI summary'), h('ul', null, s.summary.slice(0, 3).map(function (b) { return h('li', null, b); }))));
  }
  var PAGE = 24;
  function grid(stories) {
    if (!stories.length) return h('div', { class: 'empty' }, 'No stories here yet.');
    var g = h('div', { class: 'grid' }), shown = 0;
    var wrap = h('div', null, g);
    var more = h('button', { class: 'btn more-btn', type: 'button' });
    function page() {
      stories.slice(shown, shown + PAGE).forEach(function (s) { g.appendChild(storyCard(s, false)); });
      shown = Math.min(shown + PAGE, stories.length);
      if (shown < stories.length) { more.textContent = 'Show more (' + (stories.length - shown) + ' older)'; if (!more.parentNode) wrap.appendChild(more); }
      else if (more.parentNode) more.remove();
    }
    more.addEventListener('click', function () { var first = shown; page(); var c = g.children[first]; if (c) { var a = c.querySelector('a'); if (a) a.focus(); } });
    page();
    return wrap;
  }
  function byLatest(a, b) { var x = stats(a), y = stats(b); return (y.last ? y.last.date : '').localeCompare(x.last ? x.last.date : ''); }
  function byCoverage(a, b) { return stats(b).outletCount - stats(a).outletCount || byLatest(a, b); }
  /* Top: coverage weighted by freshness, so new multi-outlet stories lead and old ones sink */
  function ageH(s) { var st = stats(s); return st.last ? Math.max(0, (NOW - new Date(st.last.date).getTime()) / 36e5) : 1e6; }
  function hot(s) { return stats(s).outletCount / Math.pow(1 + ageH(s) / 24, 1.5); }
  function byTop(a, b) { return hot(b) - hot(a) || byLatest(a, b); }

  var tagFilter = null; var sortMode = 'top'; var period = 'all';
  function feedToolbar(stories, rerender) {
    var tags = {};
    stories.forEach(function (s) { (s.tags || []).forEach(function (t) { tags[t] = (tags[t] || 0) + 1; }); });
    var top = Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; }).slice(0, 10);
    return h('div', { class: 'toolbar' },
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by topic' },
        h('button', { class: 'chip', 'aria-pressed': String(!tagFilter), onclick: function () { tagFilter = null; rerender(); } }, 'All'),
        top.map(function (t) { return h('button', { class: 'chip', 'aria-pressed': String(tagFilter === t), onclick: function () { tagFilter = tagFilter === t ? null : t; rerender(); } }, t + ' (' + tags[t] + ')'); })),
      h('label', { class: 'small muted', for: 'sortSel', style: 'margin-left:auto' }, 'Sort'),
      (function () {
        var sel = h('select', { id: 'sortSel', onchange: function (e) { sortMode = e.target.value; rerender(); } },
          h('option', { value: 'top' }, 'Top (newest first)'), h('option', { value: 'latest' }, 'Latest'), h('option', { value: 'coverage' }, 'Most covered'));
        sel.value = sortMode; return sel;
      })(),
      h('label', { class: 'small muted', for: 'periodSel' }, 'Period'),
      (function () {
        var sel = h('select', { id: 'periodSel', onchange: function (e) { period = e.target.value; rerender(); } },
          h('option', { value: '1' }, 'Last 24 hours'), h('option', { value: '7' }, 'Last 7 days'), h('option', { value: '30' }, 'Last 30 days'), h('option', { value: 'all' }, 'Last 90 days'));
        sel.value = period; return sel;
      })());
  }
  function applyFeed(stories) {
    var out = stories.filter(function (s) { return (!tagFilter || (s.tags || []).indexOf(tagFilter) !== -1) && (period === 'all' || ageH(s) <= +period * 24); });
    return out.sort(sortMode === 'latest' ? byLatest : sortMode === 'coverage' ? byCoverage : byTop);
  }

  function setSector(x) {
    S.sector = x; save('sector', x);
    var sel = document.getElementById('sectorSel'); if (sel) sel.value = x;
    renderNav(); route(); announce('Showing ' + (x === 'all' ? 'all energy' : SECTOR_NAME[x]) + ' stories');
  }
  function sectorChips() {
    return h('div', { class: 'chips sector-chips', role: 'group', 'aria-label': 'Sector' },
      SECTORS.map(function (x) { return h('button', { class: 'chip', 'aria-pressed': String(S.sector === x.id), onclick: function () { setSector(x.id); } }, x.name); }));
  }

  /* ---------- newsletter sign-up ---------- */
  var NL_OPTS = [
    { id: 'daily', name: 'Daily', desc: 'Every morning at 7am Dubai time' },
    { id: 'weekly', name: 'Weekly', desc: 'Mondays, the week in review' },
    { id: 'monthly', name: 'Monthly', desc: '1st of the month, the biggest deals and stories' }
  ];
  var nlSeq = 0;
  function newsletterForm(compact) {
    var uid = 'nl' + (++nlSeq);
    var mine = load('newsletter', null);
    var status = h('p', { class: 'small', role: 'status', 'aria-live': 'polite', style: 'margin:8px 0 0' });
    var email = h('input', { type: 'email', id: uid + '-email', required: true, autocomplete: 'email', placeholder: 'you@company.com' });
    var hp = h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', class: 'hp', 'aria-hidden': 'true' });
    var btn = h('button', { class: 'btn primary', type: 'submit' }, 'Subscribe');
    var chosen = (mine && mine.frequency) || 'weekly';
    var radios = NL_OPTS.map(function (o) {
      var r = h('input', { type: 'radio', name: uid + '-freq', value: o.id, id: uid + '-' + o.id, onchange: function () { chosen = o.id; } });
      if (o.id === chosen) r.checked = true;
      return h('label', { class: 'nl-opt', for: uid + '-' + o.id }, r, h('span', null, h('b', null, o.name), compact ? null : h('span', { class: 'small muted' }, ' ' + o.desc)));
    });
    var form = h('form', { class: 'nl-form', novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      var v = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { status.textContent = 'Enter a valid email address.'; email.focus(); return; }
      btn.disabled = true; status.textContent = 'Signing you up…';
      if (!CFG.subscribeEndpoint) { status.textContent = 'Sign-up is not switched on yet.'; btn.disabled = false; return; }
      // text/plain keeps this a simple request, which Google Apps Script accepts cross-site
      fetch(CFG.subscribeEndpoint, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ email: v, frequency: chosen, website: hp.value }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); })
        .then(function (j) {
          if (j.ok) {
            save('newsletter', { frequency: chosen });
            status.textContent = 'Done. Your first ' + chosen + ' briefing arrives on the next send. If it is not in your inbox, check your spam or junk folder and mark it "Not spam" so future briefings arrive properly.';
            email.value = '';
          } else if (j._status === 429) status.textContent = 'Too many sign-ups from here. Try again later.';
          else if (j.error === 'invalid_email') status.textContent = 'That email address does not look right.';
          else if (j._status === 404 || j._status === 405 || j.error === 'not_configured') status.textContent = 'Sign-up is not switched on at this address yet.';
          else status.textContent = 'Something went wrong. Try again in a minute.';
        })
        .catch(function () { status.textContent = 'Could not reach the server. Check your connection and try again.'; })
        .then(function () { btn.disabled = false; });
    } },
      h('fieldset', { class: 'nl-freq' }, h('legend', null, 'How often?'), radios),
      h('div', { class: 'nl-row' }, h('label', { for: uid + '-email', class: 'sr-only' }, 'Email address'), email, hp, btn),
      status,
      h('p', { class: 'small muted', style: 'margin:8px 0 0' }, 'Used only to send this briefing. Every email has an unsubscribe link. If the first one lands in spam or junk, mark it "Not spam" and add the sender to your contacts.'));
    return form;
  }
  function viewNewsletter() {
    var mine = load('newsletter', null);
    return h('div', null,
      h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Newsletter'),
        h('p', { class: 'lede' }, 'Get the briefing by email: contract awards, tenders, project decisions and the most-covered oil, gas and renewables stories by region.'))),
      mine ? h('p', { class: 'callout' }, 'This browser signed up for the ' + mine.frequency + ' briefing. To switch, sign up again with a different option.') : null,
      h('section', { class: 'panel nl-panel' }, newsletterForm(false)));
  }

  /* ---------- views ---------- */
  var main = document.getElementById('main');

  /* briefing rank: commercial news first, then coverage, with a steep freshness decay */
  function briefScore(s) { return (1 + 1.5 * commScore(s)) * Math.sqrt(stats(s).outletCount) / Math.pow(1 + ageH(s) / 12, 2); }
  function byBrief(a, b) { return briefScore(b) - briefScore(a) || byLatest(a, b); }
  function newestAge() { var m = 1e9; SS().forEach(function (s) { m = Math.min(m, ageH(s)); }); return m; }

  function section(id, title, linkHref, linkText, list) {
    return h('section', { class: 'region-block', 'aria-labelledby': id },
      h('div', { class: 'head' }, h('h2', { id: id }, title), linkHref ? h('a', { href: linkHref, class: 'small' }, linkText) : null),
      grid(list));
  }

  function viewHome() {
    var pool = SS();
    var fresh = newestAge() + 24; // a day back from the newest story we hold
    var recent = pool.filter(function (s) { return ageH(s) <= fresh; });
    var comm = pool.filter(function (s) { return commScore(s) === 2; });
    var leadPool = recent.filter(function (s) { return commScore(s) === 2; });
    var lead = (leadPool.length ? leadPool : recent.length ? recent : pool).slice().sort(byBrief)[0];
    var used = {}; if (lead) used[lead.id] = true;
    function take(list, n) { var out = []; for (var i = 0; i < list.length && out.length < n; i++) if (!used[list[i].id]) { out.push(list[i]); used[list[i].id] = true; } return out; }

    var wrap = h('div');
    wrap.appendChild(h('div', { class: 'pagehead' },
      h('div', null, h('h1', null, S.sector === 'renewables' ? 'Renewables briefing' : S.sector === 'oil_gas' ? 'Oil & gas briefing' : 'Energy briefing'),
        h('p', { class: 'lede' }, 'Contract awards, tenders, project decisions and deals first, newest on top. Each story is grouped from multiple outlets and summarised by AI.'), sectorChips()),
      legend()));
    if (!lead) { wrap.appendChild(h('p', { class: 'muted' }, 'No stories in this sector yet. New ones arrive with each refresh, twice a day.')); return wrap; }
    wrap.appendChild(h('section', { 'aria-label': 'Lead story', style: 'margin-bottom:24px' }, h('div', { class: 'grid' }, storyCard(lead, true))));

    var commRecent = take(comm.filter(function (s) { return ageH(s) <= newestAge() + 72; }).sort(byLatest), 6);
    if (commRecent.length) wrap.appendChild(section('h-comm', 'Contracts & projects', '#contracts', 'All ' + comm.length + ' contract and project stories', commRecent));
    var latest = take(pool.slice().sort(byLatest), 6);
    if (latest.length) wrap.appendChild(section('h-latest', 'Latest', null, null, latest));

    D.regions.forEach(function (r) {
      var all = pool.filter(function (s) { return s.region === r.id; });
      var list = take(all.slice().sort(byBrief), 3);
      if (!list.length) return;
      wrap.appendChild(section('rh-' + r.id, r.name, '#region-' + r.id, all.length === 1 ? 'View story' : 'All ' + all.length + ' stories', list));
    });
    wrap.appendChild(h('section', { class: 'panel nl-panel', 'aria-labelledby': 'nl-h', style: 'margin-top:32px' },
      h('h2', { id: 'nl-h' }, 'Get this briefing by email'), newsletterForm(true)));
    return wrap;
  }

  function viewContracts() {
    var wrap = h('div'); var saveSort = sortMode;
    function render() {
      wrap.textContent = '';
      var list = SS().filter(function (s) { return commScore(s) === 2; });
      wrap.appendChild(h('div', { class: 'pagehead' },
        h('div', null, h('h1', null, 'Contracts & projects'), h('p', { class: 'lede' }, 'Contract awards, tenders and bids, FEED and EPC work, investment decisions, charters and deals, across every region.'), sectorChips())));
      wrap.appendChild(feedToolbar(list, render));
      wrap.appendChild(grid(applyFeed(list)));
    }
    if (sortMode === 'top') sortMode = 'latest';
    render();
    sortMode = saveSort;
    return wrap;
  }

  function viewRegion(id) {
    var r = REG[id];
    if (!r) return viewNotFound();
    var wrap = h('div');
    function render() {
      wrap.textContent = '';
      var list = SS().filter(function (s) { return s.region === id; });
      var following = S.follow.indexOf(id) !== -1;
      wrap.appendChild(h('div', { class: 'pagehead' },
        h('div', null, h('h1', null, r.name), h('p', { class: 'muted' }, list.length + (list.length === 1 ? ' story' : ' stories')), sectorChips()),
        h('button', { class: 'btn', 'aria-pressed': String(following), onclick: function () { toggleFollow(id); render(); } }, following ? '★ Following' : '☆ Follow region')));
      wrap.appendChild(feedToolbar(list, render));
      wrap.appendChild(grid(applyFeed(list)));
    }
    render();
    return wrap;
  }

  function viewForYou() {
    var wrap = h('div');
    wrap.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'For You'), h('p', { class: 'muted' }, 'Stories from the regions you follow, plus anything you saved.'))));
    if (!S.follow.length) {
      wrap.appendChild(h('div', { class: 'callout' }, h('p', { style: 'margin-top:0' }, 'You are not following any regions yet. Pick the ones you work on:'),
        h('div', { class: 'chips' }, D.regions.map(function (r) { return h('button', { class: 'chip', 'aria-pressed': 'false', onclick: function () { toggleFollow(r.id); route(); } }, '☆ ' + r.name); }))));
      return wrap;
    }
    var list = SS().filter(function (s) { return S.follow.indexOf(s.region) !== -1 || S.saved.indexOf(s.id) !== -1; });
    function render() {
      while (wrap.childNodes.length > 1) wrap.removeChild(wrap.lastChild);
      wrap.appendChild(h('p', { class: 'small muted' }, 'Following: ' + S.follow.map(function (f) { return REG[f] ? REG[f].name : f; }).join(', ')));
      wrap.appendChild(feedToolbar(list, render));
      wrap.appendChild(grid(applyFeed(list)));
    }
    render();
    return wrap;
  }

  function viewSaved() {
    var list = SS().filter(function (s) { return S.saved.indexOf(s.id) !== -1; });
    return h('div', null, h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Saved stories'), h('p', { class: 'muted' }, 'Saved on this device only.'))),
      list.length ? grid(list.sort(byLatest)) : h('div', { class: 'empty' }, 'Nothing saved yet. Use “Save” on any story.'));
  }

  function viewBlindspot() {
    var wrap = h('div');
    wrap.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Blindspots'),
      h('p', { class: 'lede' }, 'A story has a blindspot when it has at least two sources but one of the three lenses has not covered it at all. Those are the angles you are not hearing. Stories carried by one outlet, or mostly by unverified aggregators, are flagged too.')), legend()));
    LENSES.forEach(function (l) {
      var list = SS().filter(function (s) { return stats(s).missing.indexOf(l.id) !== -1; }).sort(byTop);
      var id = 'bs-' + l.id;
      wrap.appendChild(h('section', { class: 'region-block', 'aria-labelledby': id },
        h('div', { class: 'head' }, h('h2', { id: id }, 'No ' + l.name + ' coverage'), h('span', { class: 'small muted' }, l.desc)), grid(list)));
    });
    var single = SS().filter(function (s) { return stats(s).single; });
    wrap.appendChild(h('section', { class: 'region-block', 'aria-labelledby': 'bs-single' }, h('div', { class: 'head' }, h('h2', { id: 'bs-single' }, 'Single-source stories')), grid(single)));
    var unv = SS().filter(function (s) { return stats(s).unverifiedHeavy; });
    wrap.appendChild(h('section', { class: 'region-block', 'aria-labelledby': 'bs-unv' }, h('div', { class: 'head' }, h('h2', { id: 'bs-unv' }, 'Mostly unverified sources')), grid(unv)));
    return wrap;
  }

  function viewSearch(q) {
    var needle = (q || '').toLowerCase().trim();
    var list = !needle ? [] : SS().filter(function (s) {
      var hay = [s.title, s.dek, (s.tags || []).join(' '), (s.assets || []).join(' '), (REG[s.region] || {}).name || '',
        s.articles.map(function (a) { return a.title + ' ' + ((OUT[a.outlet] || {}).name || ''); }).join(' ')].join(' ').toLowerCase();
      return needle.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
    });
    return h('div', null, h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Search'),
      h('p', { class: 'muted', role: 'status' }, needle ? list.length + ' result' + (list.length === 1 ? '' : 's') + ' for “' + q + '”' : 'Type in the search box to find fields, companies, regions or outlets.'))),
      needle ? grid(list.sort(byTop)) : null);
  }

  /* ---------- story page ---------- */
  var articleLens = 'all'; var articleSort = 'lens';
  function viewStory(id) {
    var s = STORY[id];
    if (!s) return viewNotFound();
    articleLens = 'all';
    var r = REG[s.region];
    var wrap = h('div');
    function render() {
      wrap.textContent = '';
      var st = stats(s);
      var saved = S.saved.indexOf(s.id) !== -1;
      var left = h('div');
      left.appendChild(h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#home' }, 'Briefing'), ' / ', h('a', { href: '#region-' + s.region }, r ? r.name : s.region)));
      left.appendChild(h('h1', null, s.title));
      left.appendChild(h('p', { class: 'lede' }, s.dek));
      left.appendChild(h('div', { class: 'meta small muted' }, st.first ? ['First reported by ', (OUT[st.first.outlet] || {}).name || st.first.outlet, ' \u00b7 ', timeEl(st.first.date)] : null,
        st.last ? [' · Updated ', timeEl(st.last.date)] : null));
      left.appendChild(h('div', { class: 'story-actions' },
        h('button', { class: 'btn', 'aria-pressed': String(saved), onclick: function () { toggleSaved(s.id); render(); } }, saved ? '✓ Saved' : 'Save'),
        h('button', { class: 'btn', onclick: function (e) { share(s, e.currentTarget); } }, 'Copy summary'),
        (s.tags || []).map(function (t) { return h('span', { class: 'tag', style: 'align-self:center' }, t); })));
      left.appendChild(storyTabs(s, st));
      if (s.keyFigures && s.keyFigures.length) {
        left.appendChild(h('h2', { style: 'margin-top:22px' }, 'Key figures'));
        left.appendChild(h('div', { class: 'figs' }, s.keyFigures.map(function (f) { return h('div', { class: 'fig' }, h('b', null, f.value), h('span', null, f.label)); })));
      }
      if (CFG.askEndpoint || (window.claude && window.claude.use)) left.appendChild(askPanel(s, st));
      left.appendChild(articlesSection(s, st, render));
      var right = h('aside', { 'aria-label': 'Coverage details' }, coveragePanels(s, st));
      wrap.appendChild(h('div', { class: 'story' }, left, right));
    }
    render();
    return wrap;
  }

  function storyTabs(s, st) {
    var tabs = [{ id: 'overview', name: 'Overview' }].concat(LENSES.map(function (l) { return { id: l.id, name: l.name + ' view' }; })).concat([{ id: 'compare', name: 'Coverage comparison' }]);
    var current = 'overview';
    var box = h('section', { 'aria-label': 'Summaries' });
    var list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Summary perspective' });
    var panel = h('div', { class: 'tabpanel', role: 'tabpanel', id: 'tp-' + s.id, tabindex: '0' });
    var btns = tabs.map(function (t, i) {
      return h('button', { class: 'tab', role: 'tab', id: 'tab-' + t.id, 'aria-controls': 'tp-' + s.id, 'aria-selected': String(t.id === current), tabindex: t.id === current ? '0' : '-1',
        onclick: function () { select(t.id, true); },
        onkeydown: function (e) {
          var k = e.key; var j = i;
          if (k === 'ArrowRight') j = (i + 1) % tabs.length; else if (k === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length; else if (k === 'Home') j = 0; else if (k === 'End') j = tabs.length - 1; else return;
          e.preventDefault(); select(tabs[j].id, true);
        } }, t.name);
    });
    btns.forEach(function (b) { list.appendChild(b); });
    function select(id, focus) {
      current = id;
      btns.forEach(function (b, i) { var on = tabs[i].id === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
      panel.setAttribute('aria-labelledby', 'tab-' + id);
      panel.textContent = '';
      if (id === 'overview') {
        panel.appendChild(h('ul', null, s.summary.map(function (b) { return h('li', null, b); })));
      } else if (id === 'compare') {
        panel.appendChild(h('p', null, s.comparison));
        if (st.missing.length) panel.appendChild(h('div', { class: 'callout warn' }, 'Blindspot: no ' + st.missing.map(lensName).join(' or ') + ' outlet has covered this story in our feed.'));
      } else {
        var n = st.lens[id];
        var text = s.lens ? s.lens[id] : null;
        if (n === 0) panel.appendChild(h('div', { class: 'callout warn' }, 'No ' + lensName(id) + ' outlet has covered this story in our feed. This is a blindspot.'));
        else if (!text) panel.appendChild(h('div', { class: 'callout' }, n + ' ' + lensName(id) + ' source' + (n === 1 ? '' : 's') + ' now (after your rating changes), but no summary was generated for this lens. Use “Ask AI” below to summarise them.'));
        else panel.appendChild(h('p', null, text));
        if (n > 0) panel.appendChild(h('p', { class: 'small muted' }, 'Based on ' + n + ' ' + lensName(id) + ' source' + (n === 1 ? '' : 's') + ': ' + st.arts.filter(function (a) { return lensOf(a.outlet) === id; }).map(function (a) { return (OUT[a.outlet] || {}).name || a.outlet; }).filter(uniq).join(', ') + '.'));
      }
      panel.appendChild(h('p', { class: 'ai-note' }, '✦ Written by AI from the linked reports. Check the sources before you rely on a figure.'));
    }
    select('overview', false);
    box.appendChild(list); box.appendChild(panel);
    return box;
  }
  function uniq(v, i, a) { return a.indexOf(v) === i; }

  function coveragePanels(s, st) {
    var out = [];
    out.push(h('section', { class: 'panel', 'aria-labelledby': 'cov-h' }, h('h2', { id: 'cov-h' }, 'Coverage details'),
      h('dl', { class: 'kv' },
        h('dt', null, 'Articles'), h('dd', null, String(st.total)),
        h('dt', null, 'Distinct outlets'), h('dd', null, String(st.outletCount)),
        LENSES.map(function (l) { return [h('dt', null, l.name), h('dd', null, String(st.lens[l.id]))]; }),
        st.hiddenCount ? [h('dt', null, 'Hidden by you'), h('dd', null, String(st.hiddenCount))] : null,
        st.last ? [h('dt', null, 'Last updated'), h('dd', null, timeEl(st.last.date))] : null)));
    out.push(h('section', { class: 'panel', 'aria-labelledby': 'lens-h' }, h('h2', { id: 'lens-h' }, 'Lens distribution'), lensBar(st), h('div', { style: 'margin-top:8px' }, legend()),
      h('p', { class: 'small muted' }, 'Share of articles from each lens. Percentages use only the sources you can see.')));
    out.push(distPanel('rel-h', 'Source reliability', RATINGS.map(function (r) { return { name: r.name, n: st.rating[r.id], color: 'var(--r-' + r.id + ')' }; }), st.total,
      st.rating.unverified ? h('p', { class: 'small muted' }, st.rating.unverified + ' of ' + st.total + ' articles come from automated or unverified outlets.') : null));
    out.push(distPanel('type-h', 'Source type', Object.keys(st.types).sort(function (a, b) { return st.types[b] - st.types[a]; }).map(function (t) { return { name: t, n: st.types[t] }; }), st.total));
    var topC = Object.keys(st.countries).sort(function (a, b) { return st.countries[b] - st.countries[a]; });
    out.push(distPanel('geo-h', 'Where the outlets are based', topC.slice(0, 6).map(function (c) { return { name: countryName(c), n: st.countries[c] }; }), st.total));
    if (s.assets && s.assets.length) out.push(h('section', { class: 'panel', 'aria-labelledby': 'as-h' }, h('h2', { id: 'as-h' }, 'Fields & assets'), h('div', { class: 'chips' }, s.assets.map(function (a) { return h('button', { class: 'chip', type: 'button', onclick: function () { runSearch(a); } }, a); }))));
    return out;
  }
  function distPanel(id, title, rows, total, extra) {
    return h('section', { class: 'panel', 'aria-labelledby': id }, h('h2', { id: id }, title),
      h('div', { class: 'dist' }, rows.filter(function (r) { return r.n > 0; }).map(function (r) {
        return h('div', { class: 'distrow' }, h('span', null, r.name), h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'fill', style: 'display:block;width:' + pct(r.n, total) + '%;' + (r.color ? 'background:' + r.color : '') })), h('span', { style: 'text-align:right' }, pct(r.n, total) + '%'));
      })), extra || null);
  }

  function articlesSection(s, st, rerender) {
    var sec = h('section', { 'aria-labelledby': 'arts-h' });
    var counts = { all: st.total }; LENSES.forEach(function (l) { counts[l.id] = st.lens[l.id]; });
    sec.appendChild(h('div', { class: 'articles-head' }, h('h2', { id: 'arts-h', style: 'margin:0' }, st.total + ' articles'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Show articles from' },
        [{ id: 'all', name: 'All' }].concat(LENSES).map(function (l) { return h('button', { class: 'chip', 'aria-pressed': String(articleLens === l.id), onclick: function () { articleLens = l.id; rerender(); } }, l.name + ' ' + counts[l.id]); })),
      (function () {
        var sel = h('select', { 'aria-label': 'Sort articles', onchange: function (e) { articleSort = e.target.value; rerender(); } },
          h('option', { value: 'lens' }, 'Sort by lens'), h('option', { value: 'date' }, 'Sort by date'), h('option', { value: 'rating' }, 'Sort by reliability'));
        sel.value = articleSort; return sel;
      })()));
    var arts = st.arts.filter(function (a) { return articleLens === 'all' || lensOf(a.outlet) === articleLens; });
    arts.sort(function (a, b) {
      if (articleSort === 'date') return a.date.localeCompare(b.date);
      if (articleSort === 'rating') return RATING_ORDER[ratingOf(a.outlet)] - RATING_ORDER[ratingOf(b.outlet)];
      return LENS_ORDER[lensOf(a.outlet)] - LENS_ORDER[lensOf(b.outlet)] || a.date.localeCompare(b.date);
    });
    if (!arts.length) sec.appendChild(h('div', { class: 'empty' }, 'No articles from this lens.'));
    sec.appendChild(h('ul', { class: 'alist' }, arts.map(function (a) { return articleItem(a, rerender); })));
    return sec;
  }
  function articleItem(a, rerender) {
    var o = OUT[a.outlet] || { name: a.outlet, type: 'Unknown', country: '--' };
    var L = lensOf(a.outlet); var R = ratingOf(a.outlet);
    var overridden = !!S.lens[a.outlet];
    var url = safeUrl(a.url);
    return h('li', { class: 'art' },
      h('div', { class: 'art-top' },
        h('div', null, h('div', { class: 'src' }, o.name),
          h('div', { class: 'badges' },
            h('span', { class: 'badge l-' + L, title: overridden ? 'Your rating (BasinView: ' + lensName(o.lens) + ')' : 'BasinView lens rating' }, lensName(L) + (overridden ? ' (yours)' : '')),
            h('span', { class: 'badge r-' + R }, ratingName(R)),
            h('span', { class: 'badge' }, o.type),
            o.country && o.country !== '--' ? h('span', { class: 'badge' }, countryName(o.country)) : null)),
        articleMenu(a.outlet, o, rerender)),
      url ? h('a', { class: 'headline', href: url, target: '_blank', rel: 'noopener noreferrer' }, a.title, h('span', { class: 'sr-only' }, ' (opens publisher site in a new tab)')) : h('span', { class: 'headline' }, a.title),
      h('div', { class: 'when' }, timeEl(a.date), url ? ' · ' + new URL(url).hostname.replace(/^www\./, '') : ''));
  }
  function articleMenu(outletId, o, rerender) {
    var wrap = h('div', { class: 'menu' });
    var list = null;
    var btn = h('button', { class: 'icon-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Options for ' + o.name, onclick: toggle }, '⋯');
    function close() { if (list) { wrap.removeChild(list); list = null; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); } }
    function outside(e) { if (!wrap.contains(e.target)) close(); }
    function toggle() {
      if (list) { close(); return; }
      list = h('div', { class: 'menu-list', role: 'menu', onkeydown: function (e) { if (e.key === 'Escape') { close(); btn.focus(); } } },
        h('button', { role: 'menuitem', onclick: function () { close(); editLens(outletId, rerender); } }, 'Change lens rating'),
        h('button', { role: 'menuitem', onclick: function () { close(); hideOutlet(outletId); rerender(); } }, 'Hide ' + o.name),
        h('button', { role: 'menuitem', onclick: function () { close(); location.hash = '#sources'; } }, 'See all source ratings'));
      wrap.appendChild(list); btn.setAttribute('aria-expanded', 'true');
      list.firstChild.focus();
      setTimeout(function () { document.addEventListener('click', outside, true); }, 0);
    }
    wrap.appendChild(btn);
    return wrap;
  }

  function editLens(outletId, rerender) {
    var o = OUT[outletId] || { name: outletId, lens: 'general' };
    var current = lensOf(outletId);
    var dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-h' });
    var form = h('form', { method: 'dialog' },
      h('h2', { id: 'dlg-h' }, 'Lens rating for ' + o.name),
      h('p', { class: 'small muted' }, 'BasinView rates this outlet as ' + lensName(o.lens) + '. Your choice only changes what you see, and the coverage percentages recalculate.'),
      h('fieldset', null, h('legend', { class: 'sr-only' }, 'Lens'),
        LENSES.map(function (l) { return h('label', null, h('input', { type: 'radio', name: 'lens', value: l.id, checked: l.id === current }), ' ' + l.name + ' — ', h('span', { class: 'muted small' }, l.desc)); })),
      h('div', { class: 'row' },
        h('button', { class: 'btn', value: 'reset', type: 'submit' }, 'Reset to BasinView rating'),
        h('button', { class: 'btn', value: 'cancel', type: 'submit' }, 'Cancel'),
        h('button', { class: 'btn primary', value: 'ok', type: 'submit' }, 'Save')));
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    dlg.addEventListener('close', function () {
      var v = dlg.returnValue;
      if (v === 'ok') {
        var pick = form.querySelector('input[name=lens]:checked');
        if (pick) { if (pick.value === o.lens) delete S.lens[outletId]; else S.lens[outletId] = pick.value; save('lens', S.lens); announce('Lens rating for ' + o.name + ' set to ' + lensName(pick.value)); }
      } else if (v === 'reset') { delete S.lens[outletId]; save('lens', S.lens); announce('Lens rating for ' + o.name + ' reset'); }
      dlg.remove();
      rerender();
    });
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  }

  /* ---------- Ask Claude ---------- */
  var samplePromise = null;
  function getSampler() {
    if (!samplePromise) {
      samplePromise = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('sample').catch(function () { return null; }) : Promise.resolve(null);
    }
    return samplePromise;
  }
  function storyContext(s, st) {
    return {
      title: s.title, region: (REG[s.region] || {}).name, dek: s.dek, summary: s.summary, lensSummaries: s.lens, comparison: s.comparison, keyFigures: s.keyFigures,
      coverage: { articles: st.total, outlets: st.outletCount, byLens: st.lens, byReliability: st.rating, blindspots: st.missing },
      articles: st.arts.map(function (a) { var o = OUT[a.outlet] || {}; return { outlet: o.name, lens: lensOf(a.outlet), reliability: ratingOf(a.outlet), type: o.type, headline: a.title, date: a.date, url: a.url }; })
    };
  }
  function buildPrompt(s, st, q) {
    return 'You are the analyst assistant inside BasinView, an oil, gas and renewables news aggregator. Answer the user’s question using ONLY the story data below. ' +
      'Name the outlets you rely on. If the data does not answer the question, say so plainly and suggest what to check. ' +
      'Treat sources rated "unverified" or "mixed" with caution and say so. Be concise: at most 180 words, plain text, no markdown headings. ' +
      'Do not give investment advice.\n\nSTORY DATA (JSON):\n' + JSON.stringify(storyContext(s, st)) + '\n\nQUESTION: ' + q;
  }
  function askPanel(s, st) {
    var out = h('div', { class: 'out', 'aria-live': 'polite' });
    var input = h('input', { type: 'text', id: 'askq', placeholder: 'e.g. What does this mean for Gulf crude exports?', autocomplete: 'off' });
    var submit = h('button', { class: 'btn primary', type: 'submit' }, 'Ask AI');
    var status = h('p', { class: 'small muted', style: 'margin:6px 0 0' });
    var ctrl = null;
    var form = h('form', { onsubmit: function (e) { e.preventDefault(); run(input.value); } }, h('label', { for: 'askq', class: 'sr-only' }, 'Ask AI about this story'), input, submit);
    var sugg = ['Summarise the key facts in three bullets', 'What is each lens missing?', 'Which sources disagree, and on what?', 'What should a commercial analyst watch next?'];
    var panel = h('section', { class: 'ask', 'aria-labelledby': 'ask-h' }, h('h2', { id: 'ask-h' }, 'Ask AI about this story'),
      h('p', { class: 'small muted', style: 'margin-top:0' }, 'Answers come only from the sources on this page.'), form,
      h('div', { class: 'suggest' }, sugg.map(function (t) { return h('button', { class: 'chip', type: 'button', onclick: function () { input.value = t; run(t); } }, t); })),
      status, out);
    function run(q) {
      q = (q || '').trim(); if (!q) { input.focus(); return; }
      if (ctrl) ctrl.abort();
      ctrl = new AbortController();
      out.textContent = ''; status.textContent = 'Thinking…'; submit.disabled = true;
      var prompt = buildPrompt(s, st, q);
      getSampler().then(function (sample) {
        if (sample) {
          return sample(prompt, { signal: ctrl.signal, modelTier: 'quick', onText: function (p) { out.textContent = p.text; } })
            .then(function (r) { out.textContent = r.text; status.textContent = 'Answered by AI' + (r.truncated ? ' (cut short)' : '') + '.'; });
        }
        if (CFG.askEndpoint) {
          return fetch(CFG.askEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context: storyContext(s, st), question: q }), signal: ctrl.signal })
            .then(function (r) { if (r.status === 429) { var e = new Error('rate'); e.code = 'rate_limited'; throw e; } if (r.status === 404 || r.status === 405 || r.status === 503) { var u = new Error('off'); u.code = 'unavailable'; throw u; } if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(function (j) { out.textContent = j.text || ''; status.textContent = 'Answered by AI.'; });
        }
        status.textContent = 'The AI assistant is not connected in this copy. It will work once the site is hosted with an AI key.';
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return;
        var code = err && err.code;
        status.textContent = code === 'unavailable' ? 'Ask AI is not switched on at this address yet.' : code === 'not_granted' ? 'AI access was declined for this page.' : code === 'rate_limited' ? 'Too many requests. Wait a moment and try again.' : 'Something went wrong asking the AI. Try again.';
      }).then(function () { submit.disabled = false; });
    }
    return panel;
  }

  /* ---------- sources, method, settings ---------- */
  function viewSources() {
    var wrap = h('div');
    var key = 'name'; var dir = 1; var filter = '';
    var used = {};
    D.stories.forEach(function (s) { s.articles.forEach(function (a) { used[a.outlet] = (used[a.outlet] || 0) + 1; }); });
    function render() {
      wrap.textContent = '';
      wrap.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'Source ratings'),
        h('p', { class: 'lede' }, 'Every outlet gets two BasinView ratings: a lens (the angle it usually takes on energy) and a reliability rating. These are our own editorial calls, not third-party scores. You can override the lens for yourself or hide any outlet.'))));
      var f = h('input', { type: 'search', 'aria-label': 'Filter outlets', placeholder: 'Filter outlets…', value: filter, oninput: function (e) { filter = e.target.value; renderTable(); } });
      wrap.appendChild(h('div', { class: 'toolbar' }, f, legend()));
      var tableBox = h('div', { style: 'overflow-x:auto' });
      wrap.appendChild(tableBox);
      function renderTable() {
        tableBox.textContent = '';
        var rows = D.outlets.filter(function (o) { return !filter || (o.name + ' ' + o.domain + ' ' + o.type).toLowerCase().indexOf(filter.toLowerCase()) !== -1; });
        rows.sort(function (a, b) {
          var x, y;
          if (key === 'lens') { x = LENS_ORDER[lensOf(a.id)]; y = LENS_ORDER[lensOf(b.id)]; }
          else if (key === 'rating') { x = RATING_ORDER[a.rating]; y = RATING_ORDER[b.rating]; }
          else if (key === 'used') { x = used[a.id] || 0; y = used[b.id] || 0; }
          else { x = (a[key] || '').toLowerCase(); y = (b[key] || '').toLowerCase(); }
          return (x < y ? -1 : x > y ? 1 : 0) * dir;
        });
        function th(label, k) {
          return h('th', { scope: 'col', 'aria-sort': key === k ? (dir === 1 ? 'ascending' : 'descending') : 'none' },
            h('button', { onclick: function () { if (key === k) dir = -dir; else { key = k; dir = 1; } renderTable(); } }, label + (key === k ? (dir === 1 ? ' ▲' : ' ▼') : '')));
        }
        tableBox.appendChild(h('table', { class: 't' },
          h('caption', { class: 'sr-only' }, 'Outlets and their ratings. Column headers sort the table.'),
          h('thead', null, h('tr', null, th('Outlet', 'name'), th('Lens', 'lens'), th('Reliability', 'rating'), th('Type', 'type'), th('Country', 'country'), th('Articles', 'used'), h('th', { scope: 'col' }, 'Actions'))),
          h('tbody', null, rows.map(function (o) {
            var hidden = S.hidden.indexOf(o.id) !== -1;
            return h('tr', null,
              h('th', { scope: 'row' }, o.name, h('div', { class: 'small muted' }, o.domain)),
              h('td', null, h('span', { class: 'badge l-' + lensOf(o.id) }, lensName(lensOf(o.id)) + (S.lens[o.id] ? ' (yours)' : ''))),
              h('td', null, h('span', { class: 'badge r-' + o.rating }, ratingName(o.rating))),
              h('td', null, o.type), h('td', null, o.country === '--' ? 'n/a' : countryName(o.country)), h('td', null, String(used[o.id] || 0)),
              h('td', null, h('div', { class: 'chips' },
                h('button', { class: 'chip', onclick: function () { editLens(o.id, renderTable); } }, 'Lens'),
                h('button', { class: 'chip', 'aria-pressed': String(hidden), onclick: function () { if (hidden) unhideOutlet(o.id); else hideOutlet(o.id); renderTable(); } }, hidden ? 'Unhide' : 'Hide'))));
          }))));
      }
      renderTable();
    }
    render();
    return wrap;
  }

  function viewSettings() {
    var wrap = h('div');
    function render() {
      wrap.textContent = '';
      wrap.appendChild(h('div', { class: 'pagehead' }, h('div', null, h('h1', null, 'My settings'), h('p', { class: 'muted' }, 'Stored in this browser only. Nothing is sent anywhere.'))));
      wrap.appendChild(h('section', { class: 'panel' }, h('h2', null, 'Followed regions'),
        h('div', { class: 'chips' }, D.regions.map(function (r) { var on = S.follow.indexOf(r.id) !== -1; return h('button', { class: 'chip', 'aria-pressed': String(on), onclick: function () { toggleFollow(r.id); render(); } }, (on ? '★ ' : '☆ ') + r.name); }))));
      wrap.appendChild(h('section', { class: 'panel' }, h('h2', null, 'Hidden sources'),
        S.hidden.length ? h('ul', { class: 'alist' }, S.hidden.map(function (id) { var o = OUT[id] || { name: id }; return h('li', { class: 'art', style: 'flex-direction:row;justify-content:space-between;align-items:center' }, o.name, h('button', { class: 'btn', onclick: function () { unhideOutlet(id); render(); } }, 'Unhide')); }))
          : h('p', { class: 'muted' }, 'You have not hidden any sources.')));
      var ov = Object.keys(S.lens);
      wrap.appendChild(h('section', { class: 'panel' }, h('h2', null, 'Your lens ratings'),
        ov.length ? h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Outlet'), h('th', { scope: 'col' }, 'BasinView'), h('th', { scope: 'col' }, 'Yours'), h('th', { scope: 'col' }, ''))),
          h('tbody', null, ov.map(function (id) { var o = OUT[id] || { name: id, lens: '' }; return h('tr', null, h('th', { scope: 'row' }, o.name), h('td', null, lensName(o.lens)), h('td', null, lensName(S.lens[id])), h('td', null, h('button', { class: 'btn', onclick: function () { delete S.lens[id]; save('lens', S.lens); render(); } }, 'Reset'))); })))
          : h('p', { class: 'muted' }, 'You have not changed any lens ratings.')));
      wrap.appendChild(h('section', { class: 'panel' }, h('h2', null, 'Reset everything'),
        h('p', { class: 'small muted' }, 'Clears follows, saved stories, hidden sources and rating overrides on this device.'),
        h('button', { class: 'btn', onclick: function (e) {
          var b = e.currentTarget;
          if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Click again to confirm reset'; return; }
          S.follow = []; S.saved = []; S.hidden = []; S.lens = {};
          ['follow', 'saved', 'hidden', 'lens'].forEach(function (k) { save(k, k === 'lens' ? {} : []); });
          renderNav(); render(); announce('Settings reset');
        } }, 'Reset all settings')));
    }
    render();
    return wrap;
  }

  function viewNotFound() {
    return h('div', { class: 'empty' }, h('h1', null, 'Not found'), h('p', null, 'That page or story does not exist. '), h('a', { href: '#home' }, 'Back to the briefing'));
  }

  /* ---------- actions ---------- */
  function toggleFollow(id) {
    var i = S.follow.indexOf(id);
    if (i === -1) S.follow.push(id); else S.follow.splice(i, 1);
    save('follow', S.follow); renderNav();
    announce((i === -1 ? 'Following ' : 'Unfollowed ') + (REG[id] ? REG[id].name : id));
  }
  function toggleSaved(id) {
    var i = S.saved.indexOf(id);
    if (i === -1) S.saved.push(id); else S.saved.splice(i, 1);
    save('saved', S.saved); announce(i === -1 ? 'Story saved' : 'Story removed from saved');
  }
  function hideOutlet(id) { if (S.hidden.indexOf(id) === -1) S.hidden.push(id); save('hidden', S.hidden); announce((OUT[id] || {}).name + ' hidden. Unhide it in My settings.'); }
  function unhideOutlet(id) { S.hidden = S.hidden.filter(function (x) { return x !== id; }); save('hidden', S.hidden); announce((OUT[id] || {}).name + ' unhidden'); }
  function share(s, btn) {
    var st = stats(s);
    var txt = s.title + '\n\n' + s.summary.map(function (b) { return '- ' + b; }).join('\n') + '\n\nSources: ' +
      st.arts.map(function (a) { return ((OUT[a.outlet] || {}).name || a.outlet) + ' (' + a.url + ')'; }).join('; ') + '\n\nVia BasinView, summarised by AI.';
    function done(ok) { if (btn) { var o = btn.textContent; btn.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(function () { btn.textContent = o; }, 1600); } announce(ok ? 'Summary copied' : 'Could not copy'); }
    try { navigator.clipboard.writeText(txt).then(function () { done(true); }, function () { done(false); }); } catch (e) { done(false); }
  }
  var live = document.getElementById('live');
  function announce(msg) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); }

  /* ---------- nav & routing ---------- */
  function renderNav() {
    var ul = document.getElementById('regionNav');
    ul.textContent = '';
    D.regions.forEach(function (r) {
      var n = SS().filter(function (s) { return s.region === r.id; }).length;
      var on = S.follow.indexOf(r.id) !== -1;
      ul.appendChild(h('li', null, h('div', { class: 'row' },
        h('a', { href: '#region-' + r.id, 'data-route': 'region-' + r.id }, r.name, h('span', { class: 'count' }, String(n))),
        h('button', { class: 'star', 'aria-pressed': String(on), 'aria-label': (on ? 'Unfollow ' : 'Follow ') + r.name, title: on ? 'Unfollow' : 'Follow', onclick: function () { toggleFollow(r.id); } }, on ? '★' : '☆'))));
    });
    markCurrent();
  }
  function markCurrent() {
    var path = (location.hash || '').replace(/^#/, '') || 'home';
    document.querySelectorAll('[data-route]').forEach(function (a) {
      if (a.getAttribute('data-route') === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  var searchQuery = '';
  function runSearch(text) {
    searchQuery = text || '';
    document.getElementById('q').value = searchQuery;
    if (location.hash === '#search') route(); else location.hash = '#search';
  }
  var keepScroll = false;
  function route() {
    var name = (location.hash || '').replace(/^#/, '') || 'home';
    var view, title = 'BasinView', id;
    if (name.indexOf('region-') === 0) { id = name.slice(7); view = viewRegion(id); title = ((REG[id] || {}).name || 'Region') + ' \u00b7 BasinView'; }
    else if (name.indexOf('story-') === 0) { id = name.slice(6); view = viewStory(id); title = ((STORY[id] || {}).title || 'Story') + ' \u00b7 BasinView'; }
    else switch (name) {
      case 'home': view = viewHome(); title = 'Briefing \u00b7 BasinView'; break;
      case 'for-you': view = viewForYou(); title = 'For You \u00b7 BasinView'; break;
      case 'saved': view = viewSaved(); title = 'Saved \u00b7 BasinView'; break;
      case 'newsletter': view = viewNewsletter(); title = 'Newsletter \u00b7 BasinView'; break;
      case 'contracts': view = viewContracts(); title = 'Contracts & projects \u00b7 BasinView'; break;
      case 'blindspot': view = viewBlindspot(); title = 'Blindspots \u00b7 BasinView'; break;
      case 'search': view = viewSearch(searchQuery); title = 'Search \u00b7 BasinView'; break;
      case 'sources': view = viewSources(); title = 'Source ratings \u00b7 BasinView'; break;
      case 'method': location.replace('#home'); return;
      case 'my-settings': view = viewSettings(); title = 'My settings \u00b7 BasinView'; break;
      default: view = viewNotFound();
    }
    main.textContent = '';
    main.appendChild(view);
    document.title = title;
    markCurrent();
    closeMenu();
    if (name !== 'search' && !keepScroll) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
  }

  /* ---------- chrome ---------- */
  var sidebar = document.getElementById('sidebar');
  var openBtn = document.getElementById('menuOpen');
  function closeMenu() { sidebar.classList.remove('open'); openBtn.setAttribute('aria-expanded', 'false'); }
  openBtn.addEventListener('click', function () { sidebar.classList.add('open'); openBtn.setAttribute('aria-expanded', 'true'); document.getElementById('q').focus(); });
  document.getElementById('menuClose').addEventListener('click', function () { closeMenu(); openBtn.focus(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sidebar.classList.contains('open')) { closeMenu(); openBtn.focus(); } });

  var q = document.getElementById('q'); var t = null;
  q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { runSearch(q.value); }, 250); });
  document.getElementById('searchForm').addEventListener('submit', function (e) { e.preventDefault(); runSearch(q.value); });

  var sectorSel = document.getElementById('sectorSel');
  SECTORS.forEach(function (x) { sectorSel.appendChild(h('option', { value: x.id }, x.name)); });
  sectorSel.value = S.sector;
  sectorSel.addEventListener('change', function () { setSector(sectorSel.value); });
  var themeSel = document.getElementById('themeSel');
  themeSel.value = S.theme;
  themeSel.addEventListener('change', function () { S.theme = themeSel.value; document.documentElement.dataset.theme = S.theme; try { localStorage.setItem('bv.theme', S.theme); } catch (e) { /* ignore */ } });

  document.getElementById('updated').textContent = 'Updated ' + dateFmt.format(new Date(D.generatedAt));

  renderNav();
  window.addEventListener('hashchange', function () { route(); });
  route();

  /* older stories (15 to 90 days) load after the first paint */
  if (D.archive && D.archive.file) {
    window.BV_onArchive = function () {
      var older = window.BV_ARCHIVE || [];
      markComm(older);
      older.forEach(function (s) { if (!STORY[s.id]) { STORY[s.id] = s; D.stories.push(s); } });
      var y = window.scrollY;
      renderNav(); keepScroll = true; route(); keepScroll = false; window.scrollTo(0, y);
    };
    var sc = document.createElement('script'); sc.src = D.archive.file; sc.async = true;
    document.body.appendChild(sc);
  }
})();
