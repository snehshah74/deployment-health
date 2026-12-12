'use strict';
// For a cron job (Render cron, Kubernetes CronJob, crontab): node scripts/digest.js
const path = require('path');
const { runDigest } = require('../lib/digest'); const { fileState } = require('../lib/state');
runDigest({ env: process.env, state: fileState(process.env.STATE_FILE || path.join(__dirname, '..', 'data', 'state.json')) })
  .then(r => { console.log(r.message); console.log(r.posted ? '\nPosted to Slack.' : '\nNo SLACK_WEBHOOK_URL set, nothing posted.'); })
  .catch(e => { console.error('Digest failed:', e.message); process.exit(1); });
