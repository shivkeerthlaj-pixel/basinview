// Minimal Brevo (ex-Sendinblue) client shared by the newsletter sender (Node) and the sign-up function (Cloudflare).
// Lists live in a "BasinView" folder: "BasinView Daily", "BasinView Weekly", "BasinView Monthly".
export const FREQS = ['daily', 'weekly', 'monthly'];
const API = 'https://api.brevo.com/v3';

export function brevo(apiKey, base = API) {
  async function call(method, path, body) {
    const r = await fetch(base + path, {
      method,
      headers: { 'api-key': apiKey, accept: 'application/json', 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await r.text();
    const data = text ? (() => { try { return JSON.parse(text); } catch { return { raw: text }; } })() : {};
    if (!r.ok) { const e = new Error(`Brevo ${method} ${path} ${r.status}: ${data.message || text}`.slice(0, 300)); e.status = r.status; e.data = data; throw e; }
    return data;
  }

  // find or create the three lists; returns { daily: id, weekly: id, monthly: id }
  async function ensureLists() {
    const want = Object.fromEntries(FREQS.map((f) => ['BasinView ' + f[0].toUpperCase() + f.slice(1), f]));
    const out = {};
    let offset = 0;
    for (;;) {
      const page = await call('GET', `/contacts/lists?limit=50&offset=${offset}`);
      for (const l of page.lists || []) if (want[l.name]) out[want[l.name]] = l.id;
      offset += 50;
      if (!page.lists || page.lists.length < 50) break;
    }
    if (FREQS.every((f) => out[f])) return out;
    const folders = await call('GET', '/contacts/folders?limit=50&offset=0');
    let folder = (folders.folders || []).find((f) => f.name === 'BasinView');
    if (!folder) folder = await call('POST', '/contacts/folders', { name: 'BasinView' });
    for (const [name, f] of Object.entries(want)) if (!out[f]) out[f] = (await call('POST', '/contacts/lists', { name, folderId: folder.id })).id;
    return out;
  }

  return { call, ensureLists };
}
