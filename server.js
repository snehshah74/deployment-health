'use strict';
// Self-hosted server for Render, Docker or a plain VM. Serves the page and the agent API.
//   node server.js        (settings come from environment variables, see .env.example)
const http = require('http'), fs = require('fs'), path = require('path');
const { handle } = require('./lib/handler');
const { fileState } = require('./lib/state');
const { runDigest } = require('./lib/digest');
const { corsHeaders } = require('./lib/cors');
const MIME = { '.html': 'text/html; charset=utf-8', '.csv': 'text/csv', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const state = fileState(process.env.STATE_FILE || path.join(__dirname, 'data', 'state.json'));
const send = (res, o) => { res.statusCode = o.status; Object.entries(corsHeaders(process.env)).forEach(([k, v]) => res.setHeader(k, v)); res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(o.body === null ? '' : JSON.stringify(o.body)); };
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/api/agent' || url === '/api/digest' || url === '/api/feed') {
    let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) req.destroy(); });
    req.on('end', async () => { let body; try { body = b ? JSON.parse(b) : {}; } catch (e) { body = {}; }
      send(res, await handle({ method: req.method, body, headers: req.headers, route: url === '/api/digest' ? 'digest' : url === '/api/feed' ? 'feed' : 'agent' }, process.env, { state })); });
    return;
  }
  if (url === '/healthz') { res.end('ok'); return; }
  const root = path.join(__dirname, 'docs'); const f = path.join(root, url === '/' ? 'index.html' : url);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res);
});
if (require.main === module) {
  server.listen(process.env.PORT || 3000, () => console.log('Deployment health on http://localhost:' + (process.env.PORT || 3000)));
  const hrs = +process.env.DIGEST_EVERY_HOURS; // self-hosting: post a digest every N hours (needs CALLS_URL)
  if (hrs > 0 && process.env.CALLS_URL) setInterval(() => runDigest({ env: process.env, state }).then(r => console.log('digest ok', r.asOf, r.posted ? 'posted' : 'not posted')).catch(e => console.error('digest failed:', e.message)), hrs * 3600e3).unref();
}
module.exports = { server };
