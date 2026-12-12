'use strict';
// Call from a scheduler (Vercel Cron, cron-job.org, GitHub Actions) with header x-digest-token.
// Vercel functions have no persistent disk, so "since last run" is not available here; Render, Docker and Cloudflare keep it.
const { handle } = require('../lib/handler');
module.exports = async (req, res) => {
  const out = await handle({ method: req.method, headers: req.headers, route: 'digest' }, process.env);
  return res.status(out.status).json(out.body);
};
