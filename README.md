# BasinView

An oil and gas news aggregator built on the Ground News model. Stories are grouped from many outlets, split by region, rated by lens and reliability, checked for blindspots and summarised by Claude. No paywall and no accounts: preferences live in the browser.

## What's in the box

```
site/            The website (static: index.html, styles.css, app.js, config.js, data.js)
pipeline/        Data pipeline (Node 18+, zero dependencies)
  feeds.json       RSS feeds to read (one line per source)
  outlets.json     Source ratings: lens + reliability + type + country
  stories.seed.json  Hand-built launch dataset (24 stories, 93 articles, Dec 2026)
  run.mjs          Fetch -> filter -> cluster -> classify -> summarise -> site/data.js
  lib.mjs          RSS parser, oil & gas filter, TF-IDF clustering, region + tag classifiers
  ai.mjs           AI provider switch (Claude by default, OpenRouter optional)
  build-site.mjs   Compiles a stories file + outlets into site/data.js
functions/api/   Cloudflare Pages Functions: subscribe.js (newsletter), ask.js (Ask AI)
.github/workflows/refresh.yml   Runs the pipeline every 3 hours and commits new data
```

## Run it locally

```
npm run serve          # opens the site at http://localhost:8080
```

## Refresh the news

```
export ANTHROPIC_API_KEY=sk-ant-...
npm run refresh
```

The pipeline reads every feed in `pipeline/feeds.json`, keeps oil and gas items from the last 7 days and groups articles about the same event (TF-IDF cosine similarity within a 72-hour window). It then assigns a region and topic tags, asks the AI for summaries and writes `site/data.js`. Summaries are cached by article set, so unchanged stories cost nothing on the next run.

Useful settings (environment variables):

| Variable | Default | Meaning |
|---|---|---|
| `AI_PROVIDER` | `anthropic` | `anthropic`, `openrouter` or `mock` (no AI, for testing) |
| `AI_MODEL` | `claude-haiku-5-5` (Anthropic) / `openai/gpt-4o-mini` (OpenRouter) | Any model the provider offers |
| `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY` | none | Key for the chosen provider |
| `MAX_AGE_DAYS` | `7` | How far back to keep articles |
| `MAX_STORIES` | `80` | Stories kept per run |
| `SUMMARISE_LIMIT` | `40` | Max new AI calls per run (cost cap) |
| `FIXTURE_DIR` | none | Read `<outlet>.xml` files from a folder instead of the network |

### Switching to OpenRouter (cheapest option)

```
export AI_PROVIDER=openrouter
export AI_MODEL=openai/gpt-4o-mini
export OPENROUTER_API_KEY=sk-or-...
```

No code change is needed. The prompt, JSON format and caching stay the same.

## Hosting (when you give the green light)

The site is plain static files, so any static host works.

1. Push this folder to a GitHub repo.
2. **Cloudflare Pages** (current): see below.
4. In GitHub → Settings → Secrets and variables → Actions, add the same API key as a secret. The workflow then refreshes the data every 3 hours, and Vercel redeploys on each commit.
5. Attach your domain in Vercel → Domains.

GitHub Pages also serves the site, but without sign-up or Ask AI.

## Editing sources

- **Add a feed:** add `{"outlet": "<id>", "url": "<rss url>"}` to `pipeline/feeds.json`, and give the outlet an entry in `outlets.json` if it is new.
- **Change a rating:** edit `lens` (`industry` | `general` | `policy`) or `rating` (`primary` | `established` | `mixed` | `unverified`) in `outlets.json`.
- **Add a region:** add it to `regions` in the stories file and its keywords to `REGION_TERMS` in `lib.mjs`.

## Accessibility

Semantic landmarks, a skip link, full keyboard support (including arrow keys in the tabs and Escape to close menus), visible focus rings, ARIA labels on charts, screen-reader announcements for actions, light, dark and system themes, and reduced-motion support. Colour is never the only signal: bars carry text labels and flags use words.

## Notes and limits

- The pipeline works from headlines and RSS descriptions, not paywalled full text.
- Lens and reliability ratings are BasinView's own editorial judgements. They are published openly and users can override the lens.
- Respect each publisher's terms: show headlines and link out, and don't republish article bodies.
- Some feed URLs in `feeds.json` may change over time. Failed feeds are logged and skipped, not fatal.


## Hosting on Cloudflare Pages (current)

- Cloudflare Pages project connected to this repo. Build command: none. Build output directory: `site`.
- `functions/api/subscribe.js` (newsletter sign-up) and `functions/api/ask.js` (Ask AI) run as Pages Functions.
- Cloudflare environment variables: `ANTHROPIC_API_KEY` and `BREVO_API_KEY` (secrets), `BREVO_SENDER_EMAIL`, `SITE_URL`.
- Every push (including the twice-daily data refresh) redeploys the site.

## Newsletter

- Brevo free plan (300 emails a day). Lists `BasinView Daily/Weekly/Monthly` are created automatically in a `BasinView` folder.
- `.github/workflows/newsletter.yml` sends daily (07:00 Dubai), weekly (Mondays) and monthly (1st). Run it by hand with a test address to preview.
- GitHub settings: secret `BREVO_API_KEY`, variables `BREVO_SENDER_EMAIL` and `SITE_URL`.
- Preview locally: `DRY_RUN=1 node pipeline/newsletter.mjs weekly` writes `pipeline/out/newsletter-weekly.html`.
