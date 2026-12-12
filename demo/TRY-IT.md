# Try it: Phone tree map (Prosper)

Live page: https://deployment-health.snehshah74.workers.dev

Demo file: calls-demo.csv

## Steps

1. Open the page and upload `calls-demo.csv` (900 payer calls with menu path, outcome and drop reason).
2. Expected: the call completion rate is 72% overall, and a tree of menu steps with drop rates.
3. The worst spots planted in the file: Atlas Benefits at Enter NPI (speech), Granite Mutual at Claim status (hold), Orchid Health at Enter member ID (missing data), Lumen Care at Provider services (wrong option).
4. Click a node to see the fix and the prompt text to give the calling agent.
5. If the model key is set on the Worker, click the agent button for a ranked plan.

## Note

This one needs `GROQ_API_KEY` set on its Worker for the agent part. The map itself works without it.
