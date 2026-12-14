// AI provider layer. Default: Claude (Anthropic API). Optional: OpenRouter (any model, e.g. openai/gpt-4o-mini).
// Choose with env AI_PROVIDER=anthropic|openrouter|mock. Keys: ANTHROPIC_API_KEY or OPENROUTER_API_KEY.

const PROVIDER = (process.env.AI_PROVIDER || 'anthropic').toLowerCase();
const MODEL = process.env.AI_MODEL || (PROVIDER === 'openrouter' ? 'openai/gpt-4o-mini' : 'claude-haiku-5-5');

export function providerLabel() {
  if (PROVIDER === 'mock') return 'Mock summariser (testing)';
  if (PROVIDER === 'openrouter') return `${MODEL} via OpenRouter`;
  return `Claude (${MODEL})`;
}

export function aiAvailable() {
  if (PROVIDER === 'mock') return true;
  return PROVIDER === 'openrouter' ? !!process.env.OPENROUTER_API_KEY : !!process.env.ANTHROPIC_API_KEY;
}

export const usage = { input: 0, output: 0 };
export async function complete(prompt, { maxTokens = 2500, system } = {}) {
  if (PROVIDER === 'mock') return mock(prompt);
  if (PROVIDER === 'openrouter') {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error('OPENROUTER_API_KEY is not set');
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-title': 'BasinView' },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: prompt }] })
    });
    if (!r.ok) throw new Error(`OpenRouter ${r.status}: ${await r.text()}`);
    const j = await r.json();
    return j.choices?.[0]?.message?.content || '';
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  let r;
  for (let attempt = 0; ; attempt++) {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, ...(system ? { system } : {}), messages: [{ role: 'user', content: prompt }] })
    });
    // back off on rate limits and overload, up to 4 retries
    if ((r.status === 429 || r.status === 529 || r.status >= 500) && attempt < 4) {
      const wait = (+r.headers.get('retry-after') || 0) * 1000 || 5000 * 2 ** attempt;
      await new Promise((res) => setTimeout(res, Math.min(wait, 60000))); continue;
    }
    break;
  }
  if (!r.ok) throw new Error(`Anthropic ${r.status}: ${await r.text()}`);
  const j = await r.json();
  usage.input += j.usage?.input_tokens || 0; usage.output += j.usage?.output_tokens || 0;
  return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}

export const SUMMARY_SYSTEM = `You are the editor of BasinView, an oil and gas news aggregator modelled on Ground News.
You receive one story: several articles from different outlets, each with outlet name, lens (industry | general | policy), reliability rating, headline and short excerpt.
Write ONLY from the supplied material. Never add facts, figures or dates that are not in it. Use neutral, plain English and no em dashes.
Return strict JSON, nothing else, with this shape:
{"relevant": boolean (true only if the story is materially about the oil, gas, LNG, refining or offshore industry, or renewable energy such as wind, solar, hydrogen, carbon capture, storage or geothermal, including their markets, assets, companies, policy, and the shipping, dredging and marine work that serves them; false for general stock markets, EVs and consumer tech, mining, defence or politics with no energy-industry angle),
 "sector": one of "oil_gas" | "renewables" | "both",
 "region": one of "global" | "mena" | "namerica" | "europe" | "africa" | "latam" | "apac" | "eurasia" (where the assets or events are; mena = Middle East & North Africa incl. GCC, Iran, Iraq, Egypt, Libya, Algeria; eurasia = Russia, Caspian, Central Asia; global = OPEC+, IEA, benchmark prices without one region),
 "title": string (<= 14 words, factual, no clickbait),
 "dek": string (one sentence of context),
 "summary": [3-4 short factual bullets],
 "lens": {"industry": string|null, "general": string|null, "policy": string|null} (1-2 sentences each, ONLY from that lens's articles; null if that lens has no articles),
 "comparison": string (2-3 sentences: what the lenses agree on, how framing differs, what is missing; flag heavy reliance on unverified sources),
 "keyFigures": [{"label": string, "value": string}] (0-4, only numbers stated in the material),
 "assets": [field, project, pipeline or company asset names mentioned] (0-6)}
Output rules: the first character must be { and the last must be }. Escape any double quote inside a string as \" (or use single quotes in prose). No comments, no trailing commas, no markdown fences.`;

export function summaryPrompt(story) {
  const lines = story.articles.map((a, i) => `[${i + 1}] ${a.outletName} | lens=${a.lens} | reliability=${a.rating} | ${a.date}\nHEADLINE: ${a.title}\nEXCERPT: ${a.description || '(none)'}`);
  return `Region guess: ${story.region}\nArticles:\n\n${lines.join('\n\n')}\n\nReturn the JSON now.`;
}

export function parseJSON(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '').replace(/\u201c|\u201d/g, '"');
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('No JSON in model output');
  return JSON.parse(m[0].replace(/,\s*([}\]])/g, '$1'));
}

// Ask, parse, and retry once with the parse error if the model returns invalid JSON.
export async function completeJSON(prompt, opts = {}) {
  const first = await complete(prompt, opts);
  try { return parseJSON(first); } catch (e) {
    const retry = await complete(prompt + `\n\nYour previous reply was not valid JSON (${e.message}). Reply again with ONLY the corrected JSON object.`, opts);
    return parseJSON(retry);
  }
}

function mock(prompt) {
  const heads = [...prompt.matchAll(/HEADLINE: (.*)/g)].map((m) => m[1]);
  const lenses = new Set([...prompt.matchAll(/lens=(\w+)/g)].map((m) => m[1]));
  return JSON.stringify({
    title: heads[0] || 'Untitled story', dek: 'Mock summary for pipeline testing.',
    summary: heads.slice(0, 3).map((h) => `Reported: ${h}`),
    lens: { industry: lenses.has('industry') ? 'Mock industry summary.' : null, general: lenses.has('general') ? 'Mock general summary.' : null, policy: lenses.has('policy') ? 'Mock policy summary.' : null },
    comparison: 'Mock comparison.', keyFigures: [], assets: []
  });
}
