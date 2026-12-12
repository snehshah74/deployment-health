'use strict';
// Where the digest remembers the last run. Optional: without it the digest still works, just without "since last run".
const fileState = file => ({
  async get() { const fs = require('fs'); try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } },
  async set(v) { const fs = require('fs'), path = require('path'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(v)); },
});
const kvState = (kv, name) => ({ async get() { return kv ? JSON.parse((await kv.get(name || 'health-state')) || 'null') : null; }, async set(v) { if (kv) await kv.put(name || 'rollout-state', JSON.stringify(v)); } });
module.exports = { fileState, kvState };
