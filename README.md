# Deployment health

Upload an export of AI phone-agent calls (eligibility checks, claim status, prior authorization). It shows which customer workflows and payers got worse this week compared with the three weeks before, which failure reason grew, a ticket for engineering and a note for each customer. An agent investigates the export with tools and ranks what to do first. An optional weekly digest watches your own export and posts to an internal Slack channel.

The sample data is synthetic: customers, payers and numbers are invented, with three planted stories so you can check the tool finds them.

## How it decides something slipped
Completion = completed calls / calls that reached a person or system (voicemail and no answer are left out). A segment (customer + workflow, or customer + workflow + payer) is flagged only when both periods have at least 25 reached calls, completion fell by 10 points or more, and a two-proportion test says it is unlikely to be chance. Small segments are never flagged. The test suite includes a false-alarm check on steady data.

## The agent
Tools (read-only on the export): summary, segment list, drill-down (weekly trend, reasons, payers), sample call ids. Guardrails: segments the model invents are dropped, call counts are recomputed from the data, and tickets and customer notes are generated from the data rather than written by the model. If the model fails or never finishes you get the rule-based plan.

## Pick a model (environment variables, see `.env.example`)
- Groq free tier: `GROQ_API_KEY` (default `openai/gpt-oss-120b`; change with `LLM_MODEL` if Groq retires it).
- Your own model: `LLM_PROVIDER=openai`, `LLM_BASE_URL=http://localhost:11434/v1`, `LLM_MODEL=...`. Call data then stays inside your network. The model must support tool calling.
- Anthropic: `ANTHROPIC_API_KEY`.

## Deploy
Keys go only in the host's secret settings, never in code or the repo. Set `ACCESS_CODE` on anything public.
- **Render:** New > Blueprint (reads `render.yaml`). Add `GROQ_API_KEY` and `ACCESS_CODE`.
- **Cloudflare:** `npx wrangler deploy`, then `npx wrangler secret put GROQ_API_KEY`.
- **Docker:** `docker build -t deployment-health . && docker run -p 3000:3000 -e GROQ_API_KEY=... deployment-health`
- **GitHub Pages:** `node build-pages.js`, publish `docs/`. Works in the browser with the rule-based plan; no agent.

## Weekly digest
Set `CALLS_URL` (where your job drops the latest CSV; `CALLS_AUTH` is sent as the Authorization header), `SLACK_WEBHOOK_URL` and `DIGEST_TOKEN`, then schedule `POST /api/digest` with header `x-digest-token`. Cloudflare has a cron in `wrangler.toml`; Render free sleeps, so use `examples/digest-workflow.yml`. Nothing is ever sent to customers.

## Limits
Up to 20,000 calls (about 1.5 MB) per agent run; export one to four weeks. Not tested with a real model key. Statistics assume independent calls. Causes are suggestions from failure reasons, not proof.

`npm test` runs 17 engine tests and 18 agent/host tests.

## Everything dynamic, on any host
The page does the analysis in the browser on whatever file or live feed you give it. The agent, live data and digest need a small backend, because a model key must never sit in a web page (and Groq does not allow direct browser calls reliably). Pick one:

1. **One host does everything (simplest).** Deploy to Render, Cloudflare or Docker as above. The same address serves the page and the API.
2. **GitHub Pages for the page, a free Worker or Render service for the API.** Deploy the backend, then either edit `docs/config.js` (`apiBase: "https://your-backend"`), or open the Pages site once with `?api=https://your-backend`, or paste the address into the agent card's Connect box. Set `ALLOWED_ORIGIN=https://yourname.github.io` on the backend to lock it to your page.
3. **Live data.** Set `CALLS_URL` (and `ACCESS_CODE`, which is required for this) on the backend. A "Load live data" button then appears on the start page and pulls the latest export on demand, with no upload. The backend fetches only the address you configured; visitors cannot point it anywhere else.
