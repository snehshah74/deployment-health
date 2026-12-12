'use strict';
// The agent reads where calls drop off and picks which prompt fixes to make first. It can only choose nodes the rules flagged and
// reasons actually seen at that node. Fix wording comes from a fixed table; every number is calculated by the server.
const { makeClient } = require('./llm'); const D = require('./domain');
const TOOLS = [
  { name: 'get_summary', description: 'Total calls, completion rate, and each payer with its completion rate and flagged problem steps.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_step', description: 'Detail for one menu step: calls that reached it, calls that stopped there, and the reasons seen.', input_schema: { type: 'object', properties: { payer: { type: 'string' }, step: { type: 'string', description: 'The step key from get_summary.' } }, required: ['payer', 'step'] } },
  { name: 'simulate_fix', description: 'Completion rate if the chosen steps were fixed, assuming a share of the stopped calls then complete.', input_schema: { type: 'object', properties: { steps: { type: 'array', items: { type: 'object', properties: { payer: { type: 'string' }, step: { type: 'string' } } } } }, required: ['steps'] } },
  { name: 'submit_plan', description: 'Submit the plan once. "fixes" is an ordered list of {payer, step, reason}, with reason one of: ' + D.RIDS.join(', ') + ', and it must be a reason seen at that step. "summary" is one plain sentence. If a question was asked, put the answer in "answer".', input_schema: { type: 'object', properties: { fixes: { type: 'array', items: { type: 'object', properties: { payer: { type: 'string' }, step: { type: 'string' }, reason: { type: 'string' } } } }, summary: { type: 'string' }, answer: { type: 'string' } }, required: ['fixes', 'summary'] } },
];
const SYSTEM = `You help an operations lead improve an AI phone agent that calls health plan phone systems to check claims, eligibility and authorizations. You decide which prompt fixes to make first.

Rules:
- Read the summary and the steps with the tools before you decide. Simulate before you choose.
- Choose only steps the summary flags, and only a reason that was seen at that step.
- Put the step that loses the most calls first.
- The recovery share is an assumption, not a measurement. Say so if asked how sure the numbers are.
- Plain language, no exclamation marks. Finish by calling submit_plan once.`;
function find(rules, payer, key) { const p = rules.payers.find(x => x.name === payer); const n = p && p.nodes.find(x => x.key === key); return n ? { p, n } : null; }
function runTool(name, input, ctx) {
  const R = ctx.rules;
  if (name === 'get_summary') return { total_calls: R.total, completion: Math.round(R.completion * 1000) / 10, payers: R.payers.map(p => ({ payer: p.name, calls: p.calls, completion: Math.round(p.completion * 1000) / 10, problem_steps: p.worst.map(w => ({ step: w.key, reached: w.reached, stopped: w.dropped, stop_rate: Math.round(w.dropRate * 100), top_reason: w.topReason })) })) };
  if (name === 'get_step') { const f = find(R, String(input.payer), String(input.step)); return f ? { payer: f.p.name, step: f.n.key, reached: f.n.reached, stopped: f.n.dropped, reasons: f.n.reasons } : { error: 'No such step. Use a step key from get_summary.' }; }
  if (name === 'simulate_fix') { const fx = (Array.isArray(input.steps) ? input.steps : []).map(s => ({ payer: String(s.payer), key: String(s.step) })).filter(s => find(R, s.payer, s.key)); const w = D.whatIf(R, fx, ctx.recover); return { fixed_steps: fx.length, completion_before: Math.round(w.before * 1000) / 10, completion_after: Math.round(w.after * 1000) / 10, calls_recovered: w.recovered, assumption: 'Half of the stopped calls at those steps complete after the fix.'.replace('Half', Math.round(ctx.recover * 100) + '%').replace(' of', ' of') }; }
  return { error: 'Unknown tool.' };
}
const describe = (n, i, o) => n === 'get_summary' ? 'Read ' + (o.payers || []).length + ' payers, ' + o.total_calls + ' calls' : n === 'get_step' ? 'Looked at ' + (i.step || '?') : n === 'simulate_fix' ? 'Tried ' + (o.fixed_steps || 0) + ' fixes: ' + (o.completion_before || 0) + '% → ' + (o.completion_after || 0) + '%' : n;
function assemble(ctx, picks, source, summary, answer) {
  const R = ctx.rules, fixes = picks.map(x => { const f = find(R, x.payer, x.key), r = D.REASONS[x.reason]; return { payer: x.payer, key: x.key, name: f.n.name, path: f.n.key, reached: f.n.reached, stopped: f.n.dropped, rate: f.n.dropRate, reason: x.reason, label: r.label, fix: r.fix, prompt: r.prompt, recover: Math.round(f.n.dropped * ctx.recover) }; });
  const w = D.whatIf(R, picks.map(x => ({ payer: x.payer, key: x.key })), ctx.recover);
  return { source, fixes, before: w.before, after: w.after, recovered: w.recovered, recoverShare: ctx.recover, summary, answer };
}
function seen(n, r) { return D.RIDS.includes(r) && n.reasons[r] > 0; }
function build(ctx, sub, source) {
  sub = sub || {}; const R = ctx.rules, picks = [], used = {};
  (Array.isArray(sub.fixes) ? sub.fixes : []).forEach(x => { const flagged = R.worst.find(w => w.payer === String(x.payer) && w.key === String(x.step)); if (!flagged) return; const id = flagged.payer + '|' + flagged.key; if (used[id]) return; used[id] = 1; picks.push({ payer: flagged.payer, key: flagged.key, reason: seen(flagged, x.reason) ? x.reason : flagged.topReason }); });
  return assemble(ctx, picks.slice(0, 6), source, String(sub.summary || '').slice(0, 300), String(sub.answer || '').slice(0, 500));
}
function basePlan(ctx) { return assemble(ctx, ctx.rules.worst.slice(0, 4).map(w => ({ payer: w.payer, key: w.key, reason: w.topReason })), 'rules', '', ''); }
async function runAgent(o) {
  const ctx = o.ctx, client = o.client || makeClient(o.llm, { fetchImpl: o.fetchImpl, sleep: o.sleep }), maxTurns = o.maxTurns || 9;
  client.start(SYSTEM, TOOLS, ctx.rules.total + ' calls to ' + ctx.rules.payers.length + ' payers have been grouped by menu path.\n\n' + (o.question ? 'Question from the operations lead: ' + String(o.question).slice(0, 400) + '\n\n' : '') + 'Read the summary and the problem steps with the tools, simulate before you choose, then submit your plan.');
  const trace = [], usage = { input: 0, output: 0 }; let sub = null;
  for (let t = 0; t < maxTurns && !sub; t++) {
    const x = await client.step(); usage.input += x.usage.input; usage.output += x.usage.output;
    if (!x.calls.length) { client.nudge('Call submit_plan now.'); continue; }
    const results = [];
    for (const c of x.calls) {
      if (c.name === 'submit_plan') { sub = c.input || {}; trace.push({ tool: 'submit_plan', note: 'Plan submitted' }); results.push({ id: c.id, content: 'Received.' }); continue; }
      const out = runTool(c.name, c.input || {}, ctx); trace.push({ tool: c.name, input: c.input || {}, note: describe(c.name, c.input || {}, out) }); results.push({ id: c.id, content: JSON.stringify(out).slice(0, 4500) });
    }
    client.addResults(results);
  }
  if (!sub) { const b = basePlan(ctx); b.note = 'The agent did not finish, so this is the rule-based plan.'; return { plan: b, trace, usage }; }
  return { plan: build(ctx, sub, 'agent'), trace, usage, model: client.label };
}
module.exports = { TOOLS, SYSTEM, runTool, basePlan, build, runAgent };
