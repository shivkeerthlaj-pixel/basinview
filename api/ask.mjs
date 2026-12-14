// Serverless endpoint for "Ask Claude" when BasinView is self-hosted (Vercel / Netlify functions style).
// POST { prompt } -> { text, model }. Uses the same provider switch as the pipeline (AI_PROVIDER, AI_MODEL, keys).
import { complete, providerLabel } from '../pipeline/ai.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const prompt = String(body.prompt || '').slice(0, 24000);
    if (!prompt) { res.status(400).json({ error: 'prompt required' }); return; }
    const text = await complete(prompt, { maxTokens: 500 });
    res.status(200).json({ text, model: providerLabel() });
  } catch (e) {
    res.status(500).json({ error: 'AI request failed' });
  }
}
