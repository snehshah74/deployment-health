'use strict';
// Phone tree map: calls made by an AI phone agent to payer phone systems, as paths through each payer's menu.
// The sample calls are invented, generated from a fixed seed. Browser and server.
const REASONS = {
  speech: { label: 'Menu did not understand the agent', fix: 'Send digits as keypad tones instead of speaking them', prompt: 'At this prompt, send the answer as keypad tones (DTMF) when the menu allows it. If it asks for speech, say each digit slowly with a pause between groups.' },
  missing: { label: 'Asked for something the agent did not have', fix: 'Give the agent this field before the call starts', prompt: 'Before dialling, collect the field this prompt asks for and pass it in the call brief. If the field is not known, ask the menu for the alternative path (for example, search by claim number).' },
  hold: { label: 'Hold was too long', fix: 'Raise the hold limit and call at a quieter time', prompt: 'Stay on hold for up to the longer limit before hanging up, and schedule these calls for early morning when queues are short.' },
  wrong: { label: 'Chose the wrong menu option', fix: 'Reword the option the agent listens for', prompt: 'Listen for the full list of options before choosing. Pick the option that mentions provider claims, not the first one that mentions claims.' },
  loop: { label: 'Menu sent the agent back to the start', fix: 'Add a fallback that asks for a representative after one repeat', prompt: 'If the same menu plays twice, say "representative" or press 0 instead of repeating the answer.' },
};
const RIDS = Object.keys(REASONS);
const MIN_REACHED = 15, RECOVER = 0.5;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// each branch: list of nodes, the chance to continue past each node, and the reasons used when the call stops there
const BR = {
  status: { weight: .5, nodes: ['Main menu', 'Provider services', 'Claims', 'Claim status', 'Enter NPI', 'Enter claim number', 'Answer'] },
  elig: { weight: .32, nodes: ['Main menu', 'Provider services', 'Eligibility', 'Enter member ID', 'Enter date of birth', 'Answer'] },
  auth: { weight: .18, nodes: ['Main menu', 'Provider services', 'Prior authorization', 'Auth status', 'Enter auth number', 'Answer'] },
};
function makeSample(seed) {
  const R = rng(seed || 20261211), calls = [], payers = ['Northwind Health', 'Cedar Mutual', 'Blue Harbor', 'Summit Care'];
  // [payer, node] -> [drop chance, reason weights]
  const P = { 'Summit Care|Enter NPI': [.4, { speech: 1 }], 'Cedar Mutual|Answer': [.0, {}], 'Cedar Mutual|Claim status': [.3, { hold: .8, loop: .2 }], 'Northwind Health|Enter member ID': [.27, { missing: 1 }], 'Blue Harbor|Provider services': [.16, { wrong: .7, loop: .3 }], 'Summit Care|Auth status': [.2, { loop: 1 }], 'Cedar Mutual|Enter date of birth': [.14, { speech: 1 }] };
  for (let i = 0; i < 960; i++) {
    const payer = payers[Math.floor(R() * 4)]; let x = R(), key = 'status'; for (const k of Object.keys(BR)) { if (x < BR[k].weight) { key = k; break; } x -= BR[k].weight; }
    const nodes = BR[key].nodes, path = []; let drop = null;
    for (let d = 0; d < nodes.length; d++) { path.push(nodes[d]); if (nodes[d] === 'Answer') break; const cfg = P[payer + '|' + nodes[d]], base = d === 0 ? 0.02 : 0.035, pr = cfg ? cfg[0] : base;
      if (R() < pr) { let reasons = cfg ? cfg[1] : { speech: .2, missing: .2, hold: .2, wrong: .2, loop: .2 }, y = R(), why = 'loop'; for (const r of Object.keys(reasons)) { if (y < reasons[r]) { why = r; break; } y -= reasons[r]; } drop = why; break; } }
    calls.push({ id: 'K' + (4000 + i), payer, path, outcome: drop ? 'drop' : 'done', reason: drop || '', day: 1 + Math.floor(R() * 7), secs: Math.round((drop ? 60 + R() * 200 : 140 + R() * 260)) });
  }
  return calls;
}
function analyze(calls) {
  const byPayer = {}; calls.forEach(c => { (byPayer[c.payer] = byPayer[c.payer] || []).push(c); });
  const payers = Object.keys(byPayer).sort().map(name => {
    const cs = byPayer[name], nodes = {}, key = p => p.join(' > ');
    cs.forEach(c => { for (let d = 0; d < c.path.length; d++) { const k = key(c.path.slice(0, d + 1)); const n = nodes[k] = nodes[k] || { key: k, name: c.path[d], depth: d, parent: d ? key(c.path.slice(0, d)) : null, reached: 0, dropped: 0, reasons: {} }; n.reached++; if (d === c.path.length - 1 && c.outcome === 'drop') { n.dropped++; n.reasons[c.reason] = (n.reasons[c.reason] || 0) + 1; } } });
    const list = Object.values(nodes).map(n => Object.assign(n, { dropRate: n.reached ? n.dropped / n.reached : 0, topReason: Object.keys(n.reasons).sort((a, b) => n.reasons[b] - n.reasons[a])[0] || '' }));
    const done = cs.filter(c => c.outcome === 'done').length;
    return { name, calls: cs.length, done, completion: done / cs.length, nodes: list, worst: list.filter(n => n.reached >= MIN_REACHED && n.dropped >= 5 && n.dropRate >= 0.12).sort((a, b) => b.dropped - a.dropped) };
  });
  const all = [].concat(...payers.map(p => p.worst.map(w => Object.assign({ payer: p.name }, w)))).sort((a, b) => b.dropped - a.dropped);
  const done = calls.filter(c => c.outcome === 'done').length;
  return { total: calls.length, done, completion: calls.length ? done / calls.length : 0, payers, worst: all };
}
function whatIf(A, fixes, recover) {
  // fixes: [{payer,key}] ; recover share of drops at those nodes that complete after the fix (an assumption the user sets)
  const r = recover == null ? RECOVER : Math.min(Math.max(+recover, 0), 1); let gain = 0;
  fixes.forEach(f => { const p = A.payers.find(x => x.name === f.payer), n = p && p.nodes.find(x => x.key === f.key); if (n) gain += n.dropped * r; });
  return { before: A.completion, after: A.total ? (A.done + gain) / A.total : 0, recovered: Math.round(gain) };
}
function fixFor(node) { const r = REASONS[node.topReason]; return r ? { reason: node.topReason, label: r.label, fix: r.fix, prompt: r.prompt } : null; }
function parseCalls(csv) {
  const lines = String(csv || '').split(/\r?\n/).filter(l => l.trim()); if (lines.length < 2) return { error: 'The file needs a header row and at least one call.' };
  const d = [',', '\t', ';', '|'].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0], norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
  const head = lines[0].split(d).map(norm), col = ns => head.findIndex(h => ns.includes(h));
  const c = { id: col(['callid', 'id']), payer: col(['payer', 'plan', 'carrier']), path: col(['path', 'menupath', 'route']), out: col(['outcome', 'result', 'status']), why: col(['reason', 'dropreason', 'failurereason']) };
  const miss = ['payer:a payer column', 'path:a path column (menu steps separated by >)', 'out:an outcome column'].filter(x => c[x.split(':')[0]] < 0).map(x => x.split(':')[1]);
  if (miss.length) return { error: 'Missing ' + miss.join(', ') + '. Found: ' + lines[0] + '.' };
  const calls = []; let skipped = 0, unknown = 0;
  lines.slice(1).forEach((l, i) => { const p = l.split(d).map(s => s.trim().replace(/^"|"$/g, '')), path = (p[c.path] || '').split('>').map(s => s.trim()).filter(Boolean); if (!p[c.payer] || !path.length) { skipped++; return; }
    const o = (p[c.out] || '').toLowerCase(), drop = /drop|fail|abandon|hang|no|incomplete/.test(o) && !/^(done|success|complete)/.test(o); let why = c.why >= 0 ? norm(p[c.why]) : ''; why = RIDS.find(r => why.includes(r)) || (/speech|understand|voice|recogni/.test(why) ? 'speech' : /hold|wait|timeout/.test(why) ? 'hold' : /missing|data|info|field/.test(why) ? 'missing' : /menu|option|wrong/.test(why) ? 'wrong' : /loop|repeat/.test(why) ? 'loop' : ''); if (drop && !why) { why = 'loop'; unknown++; }
    calls.push({ id: (c.id >= 0 && p[c.id]) || 'U' + (i + 1), payer: p[c.payer], path, outcome: drop ? 'drop' : 'done', reason: drop ? why : '' }); });
  if (!calls.length) return { error: 'No calls could be read.' }; if (new Set(calls.map(x => x.payer)).size > 12) return { error: 'More than 12 payers.' };
  return { calls, skipped, unknown };
}
module.exports = { REASONS, RIDS, MIN_REACHED, RECOVER, makeSample, analyze, whatIf, fixFor, parseCalls,
  prepare(body) { const rows = body && body.calls; if (!Array.isArray(rows) || !rows.length) return { error: 'Send the calls as a list: [id, payer, path, outcome, reason].' }; if (rows.length > 6000) return { error: 'The agent takes up to 6,000 calls.' };
    const calls = []; for (const r of rows) { if (!Array.isArray(r) || r.length < 4 || !Array.isArray(r[2]) || !r[2].length) return { error: 'Each call needs an id, payer, path (a list of menu steps) and outcome.' }; calls.push({ id: String(r[0]), payer: String(r[1]), path: r[2].map(String), outcome: r[3] === 'drop' ? 'drop' : 'done', reason: r[3] === 'drop' && RIDS.includes(r[4]) ? r[4] : (r[3] === 'drop' ? 'loop' : '') }); }
    const recover = body.recover == null ? RECOVER : Math.min(Math.max(+body.recover || 0, 0), 1); return { ctx: { calls, recover, rules: analyze(calls) } }; } };
