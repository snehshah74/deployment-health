# Phone tree map

Shows where an AI phone agent loses calls inside payer phone menus. Each payer's calls are drawn as a flow through its menu steps (wider band = more calls), with the share that stopped at each step in red. Select a step to see why calls stopped there and a suggested prompt change. The fix queue ranks steps by calls lost and shows completion before and after the fixes you tick, using a recovery share you set. An optional AI agent reads the paths with tools, simulates fixes and picks the order.

The sample calls are invented (fixed seed). Paste your own export: call id, payer, menu path with steps separated by `>`, outcome, reason for stopped calls.

The recovery share is an assumption, labelled as such. The agent can only choose steps the rules flagged and a reason actually seen at that step. Fix wording comes from a fixed table; all numbers are computed by the server.

```
npm test   # 12 engine tests, 13 agent/server tests
npm start
```
Page: GitHub Pages (`main`, `/docs`). Backend: Cloudflare Worker or Render; set `GROQ_API_KEY` and `ACCESS_CODE` only in the host's secret settings, then open the page once with `?api=https://your-backend`.

Not proven: real model runs, real call data, real deploys.
