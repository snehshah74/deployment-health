'use strict';
// Builds docs/ for GitHub Pages. Everything runs in the browser; the agent card shows the rule-based plan there.
const fs = require('fs'), path = require('path');
const rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const bundle = 'const CallKit=(function(){const module={exports:{}};' + rd('lib/calls.js') + '\nreturn module.exports;})();\nconst AgentKit=(function(){const module={exports:{}};const require=function(n){return /llm/.test(n)?{makeClient:function(){throw new Error("no model in the browser")}}:CallKit};' + rd('lib/agent.js') + '\nreturn module.exports;})();';
let html = rd('public/index.template.html'); if (!html.includes('/*KIT*/')) throw new Error('marker missing');
html = html.replace('/*KIT*/', () => bundle);
fs.mkdirSync(path.join(__dirname, 'docs/samples'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'docs/index.html'), html); fs.writeFileSync(path.join(__dirname, 'docs/.nojekyll'), '');
const cfg = path.join(__dirname, 'docs/config.js'); if (!fs.existsSync(cfg)) fs.writeFileSync(cfg, '// Set apiBase to your deployed backend (Cloudflare Worker, Render, etc.) so this page can run the agent and load live data.\nwindow.APP_CONFIG = { apiBase: "" };\n');
fs.copyFileSync(path.join(__dirname, 'samples/sample-calls.csv'), path.join(__dirname, 'docs/samples/sample-calls.csv'));
console.log('built docs/ (' + Math.round(html.length / 1024) + ' KB)');
