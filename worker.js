// Cloudflare Worker entry. Serves the board from the assets binding and runs the agent API.
// Secrets: wrangler secret put GROQ_API_KEY (and ACCESS_CODE, DIGEST_TOKEN, SLACK_WEBHOOK_URL as needed).
const { handle } = require('./lib/handler');
const { runDigest } = require('./lib/digest');
const { kvState } = require('./lib/state');
const { corsHeaders } = require('./lib/cors');
const json = (o, env) => new Response(o.body === null ? null : JSON.stringify(o.body), { status: o.status, headers: Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, corsHeaders(env)) });
module.exports = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/agent' || url.pathname === '/api/digest' || url.pathname === '/api/feed') {
      let body = {}; if (request.method === 'POST') { try { body = await request.json(); } catch (e) { body = {}; } }
      const headers = {}; request.headers.forEach((v, k) => (headers[k] = v));
      return json(await handle({ method: request.method, body, headers, route: url.pathname === '/api/digest' ? 'digest' : url.pathname === '/api/feed' ? 'feed' : 'agent' }, env, { state: kvState(env.STATE) }), env);
    }
    return env.ASSETS.fetch(request);
  },
  // Cron trigger (see wrangler.toml): post the digest on a schedule.
  async scheduled(event, env, ctx) { if (env.CALLS_URL) ctx.waitUntil(runDigest({ env, state: kvState(env.STATE) }).catch(e => console.log('digest failed: ' + e.message))); },
};
