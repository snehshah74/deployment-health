'use strict';
// An agent that reviews a week of AI phone-agent calls with tools and returns a ranked plan.
// Runs on a server so the model key stays secret. Without a key, basePlan() gives a rule-based plan.
const C = require('./calls');
const { makeClient } = require('./llm');

const pct = C.pct;
const segKey = (i) => i.customer + ' | ' + i.workflow + (i.payer ? ' | ' + i.payer : '');
function ownerFor(reason) {
  const s = String(reason || '').toLowerCase();
  if (/member|subscriber|id|not found|claim.*not/.test(s)) return 'Customer and Prosper deployment team';
  if (/ivr|menu|speech|recogni|prompt/.test(s)) return 'Prosper product and engineering';
  if (/down|unavailable|outage|time/.test(s)) return 'Prosper deployment team (check the payer)';
  return 'Prosper deployment team';
}
// A short ticket written from the numbers. Call ids come from the export so engineering can listen to real calls.
function ticket(R, i) {
  const ids = R.calls.filter(c => c.customer === i.customer && c.workflow === i.workflow && (!i.payer || c.payer === i.payer) && (c.outcome === 'failed' || c.outcome === 'handoff') && c.day >= Date.parse(R.recentFrom + 'T00:00:00Z') && (!i.reason || c.reason === i.reason.reason)).slice(0, 5).map(c => c.id);
  return {
    title: C.issueTitle(i),
    body: 'Customer: ' + i.customer + '\nWorkflow: ' + i.workflow + (i.payer ? '\nPayer: ' + i.payer : '') + '\nWindow: ' + R.recentFrom + ' to ' + R.asOf + ' compared with ' + R.baseFrom + ' to ' + R.recentFrom + '\n\nCompletion by the agent fell from ' + pct(i.rateBase) + ' (' + i.nBase + ' calls reached) to ' + pct(i.rateRecent) + ' (' + i.nRecent + ' calls reached). About ' + i.callsLost + ' more calls than usual needed a person or failed.' + (i.reason ? '\nThe reason that grew most: "' + i.reason.reason + '" (' + i.reason.count + ' calls, ' + pct(i.reason.recentShare) + ' of problem calls, up from ' + pct(i.reason.baseShare) + ').' : '\nNo single reason stands out.') + (ids.length ? '\n\nExample calls to review: ' + ids.join(', ') : '') + '\n\nSuggested first step: ' + i.suggestion,
    owner: ownerFor(i.reason && i.reason.reason),
  };
}
function basePlan(R) {
  const actions = R.issues.map((i, n) => ({ priority: n + 1, title: (i.payer ? i.payer + ': ' : '') + i.workflow + ' for ' + i.customer, why: 'Completion fell from ' + pct(i.rateBase) + ' to ' + pct(i.rateRecent) + (i.reason ? '. The reason that grew most is "' + i.reason.reason + '".' : '.') + ' About ' + i.callsLost + ' extra calls needed a person or failed this week. ' + i.suggestion, owner: ownerFor(i.reason && i.reason.reason), customer: i.customer, workflow: i.workflow, payer: i.payer, callsLost: i.callsLost }));
  return { headline: headline(R), actions, tickets: R.issues.slice(0, 6).map(i => ticket(R, i)), notes: R.customers.map(c => ({ customer: c, subject: 'Weekly AI agent summary for ' + c, body: C.customerNote(R, c) })), improved: R.wins.map(w => C.issueTitle(w)), source: 'rules' };
}
function headline(R) {
  if (!R.hasBaseline) return 'This export covers less than a week, so there is nothing to compare yet. Overall completion is ' + pct(R.rate) + '.';
  const n = R.issues.length; const lost = R.issues.reduce((a, i) => a + i.callsLost, 0);
  return n ? n + (n === 1 ? ' segment slipped' : ' segments slipped') + ' this week, about ' + lost + ' extra calls needing a person or failing. Biggest: ' + C.issueTitle(R.issues[0]) + '.' : 'No segment dropped significantly this week. Overall completion is ' + pct(R.rateRecent) + ' against ' + pct(R.rateBase) + ' before.';
}

// ---- read-only tools ----
const TOOLS = [
  { name: 'get_summary', description: 'Overall completion this week vs the three weeks before, call counts, every customer and workflow, and the segments the system already flagged as dropped or improved.', input_schema: { type: 'object', properties: {} } },
  { name: 'list_segments', description: 'Completion rate this week and before for each customer and workflow (and payer if payers=true). Optional filters.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, workflow: { type: 'string' }, payers: { type: 'boolean' }, limit: { type: 'integer' } } } },
  { name: 'drill_down', description: 'Weekly trend, failure and handoff reasons, and payer breakdown for one customer and workflow, optionally one payer.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, workflow: { type: 'string' }, payer: { type: 'string' } }, required: ['customer', 'workflow'] } },
  { name: 'sample_calls', description: 'Real call ids with date, outcome and reason, for a segment. Use to give engineering examples to listen to.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, workflow: { type: 'string' }, payer: { type: 'string' }, outcome: { type: 'string', enum: ['failed', 'handoff', 'completed', 'noanswer'] }, since_days: { type: 'integer', description: 'Only calls in the last N days' }, limit: { type: 'integer' } }, required: ['customer', 'workflow'] } },
  { name: 'submit_plan', description: 'Finish. Call exactly once after you have verified findings with the other tools.', input_schema: { type: 'object', properties: {
    headline: { type: 'string', description: 'One or two sentences: how the deployment is doing and the most important thing to do' },
    answer: { type: 'string', description: 'If the user asked a question, the direct answer in plain language' },
    actions: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, why: { type: 'string', description: 'What changed, with numbers you checked, and the most likely cause' }, owner: { type: 'string' }, customer: { type: 'string' }, workflow: { type: 'string' }, payer: { type: 'string' } }, required: ['title', 'why', 'owner', 'customer', 'workflow'] } } }, required: ['headline', 'actions'] } },
];
const findSeg = (R, a) => R.cells.find(c => c.customer.toLowerCase() === String(a.customer || '').toLowerCase() && c.workflow.toLowerCase() === String(a.workflow || '').toLowerCase());
const lite = x => (x == null ? null : Math.round(x * 1000) / 10);
function runTool(name, a, R) {
  a = a || {};
  if (name === 'get_summary') return { window_this_week: R.recentFrom + ' to ' + R.asOf, comparison: R.hasBaseline ? R.baseFrom + ' to ' + R.recentFrom : 'none, export is too short', calls: R.rows, completion_pct_all_time: lite(R.rate), completion_pct_this_week: lite(R.rateRecent), completion_pct_before: lite(R.rateBase), customers: R.customers, workflows: R.workflows, flagged_drops: R.issues.map(i => ({ customer: i.customer, workflow: i.workflow, payer: i.payer || undefined, before_pct: lite(i.rateBase), now_pct: lite(i.rateRecent), extra_calls_lost: i.callsLost, top_reason: i.reason ? i.reason.reason : undefined })), flagged_improvements: R.wins.map(i => ({ customer: i.customer, workflow: i.workflow, payer: i.payer || undefined, before_pct: lite(i.rateBase), now_pct: lite(i.rateRecent) })), note: 'Rates exclude calls that went to voicemail or no answer. A segment is only flagged when both windows have 25+ reached calls and the drop is statistically clear.' };
  if (name === 'list_segments') { const lim = Math.min(Math.max(+a.limit || 30, 1), 50); let rows = a.payers ? R.payers : R.cells; rows = rows.filter(r => (!a.customer || r.customer.toLowerCase() === String(a.customer).toLowerCase()) && (!a.workflow || r.workflow.toLowerCase() === String(a.workflow).toLowerCase())); return { total_matching: rows.length, shown: Math.min(rows.length, lim), segments: rows.slice(0, lim).map(r => ({ customer: r.customer, workflow: r.workflow, payer: r.payer || undefined, calls_this_week: r.recent.calls, completion_pct_this_week: lite(r.rateRecent), completion_pct_before: lite(r.rateBase), reached_this_week: C.reached(r.recent) })) }; }
  if (name === 'drill_down') { const d = C.drill(R, a); if (!d) return { error: 'No calls for that customer and workflow. Use names exactly as in get_summary.' }; return { customer: d.customer, workflow: d.workflow, payer: d.payer || undefined, calls: d.calls, weekly_completion: d.trend.map(t => ({ week_ending: t.weekEnding, calls: t.calls, completion_pct: lite(t.rate) })), reasons_for_failed_or_handoff: d.reasons, payers: d.payers.map(p => ({ payer: p.payer, completion_pct_this_week: lite(p.rateRecent), completion_pct_before: lite(p.rateBase), reached_this_week: p.nRecent })) }; }
  if (name === 'sample_calls') { const since = a.since_days ? Date.parse(R.asOf + 'T00:00:00Z') - (+a.since_days - 1) * 864e5 : -Infinity; let l = R.calls.filter(c => c.customer.toLowerCase() === String(a.customer || '').toLowerCase() && c.workflow.toLowerCase() === String(a.workflow || '').toLowerCase() && (!a.payer || c.payer.toLowerCase() === String(a.payer).toLowerCase()) && (!a.outcome || c.outcome === a.outcome) && c.day >= since); const lim = Math.min(Math.max(+a.limit || 8, 1), 15); return { total_matching: l.length, shown: Math.min(l.length, lim), calls: l.slice(-lim).map(c => ({ call_id: c.id, date: new Date(c.day).toISOString().slice(0, 10), payer: c.payer || undefined, outcome: c.rawOutcome, reason: c.reason || undefined })) }; }
  return { error: 'Unknown tool ' + name };
}
const SYSTEM = `You are a deployment analyst for a company that runs AI phone agents for healthcare billing teams (eligibility checks, claim status, prior authorization). A product manager has loaded a call export. Work out which customer workflows got worse or better this week, why, and what to do first.

Rules:
- Use the tools to check facts before you state them. Never invent customers, workflows, payers, call ids, rates or counts.
- Say what changed (before and after rates, calls affected) and the most likely cause from the failure reasons. If the data does not show a cause, say so. Do not guess at causes the reasons do not support.
- Rank actions by extra calls lost, biggest first. Name an owner: the customer, the Prosper deployment team, or Prosper product and engineering.
- Tickets and customer notes are generated for you from the data, so do not write them.
- Plain language, no jargon, no exclamation marks.
- Finish by calling submit_plan once. If the user asked a question, put the direct answer in "answer".`;

async function runAgent(o) {
  const R = o.result; const maxTurns = o.maxTurns || 8;
  const client = o.client || makeClient(o.llm || { provider: 'anthropic', key: o.apiKey, base: (o.baseUrl || 'https://api.anthropic.com').replace(/\/$/, ''), model: o.model || 'claude-sonnet-5-5', label: 'anthropic' }, { fetchImpl: o.fetchImpl, sleep: o.sleep });
  const first = (o.question ? 'Question from the product manager: ' + String(o.question).slice(0, 500) + '\n\nInvestigate with the tools, answer it, and still include the ranked actions.' : 'Review this call export and give me the plan for this week.') + '\n\nStarting summary (verify details with the tools before you rely on them):\n' + JSON.stringify(runTool('get_summary', {}, R));
  client.start(SYSTEM, TOOLS, first);
  const trace = []; let plan = null; const usage = { input: 0, output: 0 };
  for (let turn = 0; turn < maxTurns && !plan; turn++) {
    const r = await client.step(); usage.input += r.usage.input; usage.output += r.usage.output;
    if (!r.calls.length) { client.nudge('Call submit_plan now with your findings.'); continue; }
    const results = [];
    for (const c of r.calls) {
      if (c.name === 'submit_plan') { plan = c.input || {}; trace.push({ tool: 'submit_plan', note: 'Plan submitted' }); results.push({ id: c.id, content: 'Received.' }); continue; }
      const out = runTool(c.name, c.input, R); trace.push({ tool: c.name, input: c.input || {}, note: describe(c.name, c.input || {}, out) });
      results.push({ id: c.id, content: JSON.stringify(out).slice(0, 5000) });
    }
    client.addResults(results);
  }
  if (!plan) { const b = basePlan(R); b.note = 'The agent did not finish, so this is the rule-based plan.'; return { plan: b, trace, usage }; }
  return { plan: clean(plan, R), trace, usage, model: client.label };
}
function describe(n, a, out) {
  if (out.error) return 'No result';
  if (n === 'get_summary') return 'Read the weekly summary';
  if (n === 'list_segments') return 'Compared ' + out.shown + ' ' + (a.payers ? 'payer ' : '') + 'segments' + (a.customer ? ' for ' + a.customer : '');
  if (n === 'drill_down') return 'Drilled into ' + out.customer + ', ' + String(out.workflow).toLowerCase() + (out.payer ? ', ' + out.payer : '');
  if (n === 'sample_calls') return 'Pulled ' + out.shown + ' of ' + out.total_matching + ' example calls';
  return n;
}
// The model proposes; the server checks. Unknown segments are dropped and counts come from the data.
function clean(p, R) {
  const str = (v, n) => String(v == null ? '' : v).slice(0, n); const lc = s => String(s || '').toLowerCase();
  const actions = [];
  (Array.isArray(p.actions) ? p.actions : []).slice(0, 12).forEach(a => {
    const cell = findSeg(R, a); if (!cell) return;
    const payer = a.payer ? (R.payers.find(x => x.customer === cell.customer && x.workflow === cell.workflow && lc(x.payer) === lc(a.payer)) || {}).payer || '' : '';
    const issue = R.issues.find(i => i.customer === cell.customer && i.workflow === cell.workflow && (i.payer || '') === payer) || R.issues.find(i => i.customer === cell.customer && i.workflow === cell.workflow);
    actions.push({ title: str(a.title, 140), why: str(a.why, 600), owner: str(a.owner, 80), customer: cell.customer, workflow: cell.workflow, payer, callsLost: issue ? issue.callsLost : 0, flagged: !!issue });
  });
  actions.sort((a, b) => b.callsLost - a.callsLost); actions.forEach((a, i) => (a.priority = i + 1));
  return { headline: str(p.headline, 400), answer: p.answer ? str(p.answer, 1500) : '', actions, tickets: R.issues.slice(0, 6).map(i => ticket(R, i)), notes: R.customers.map(c => ({ customer: c, subject: 'Weekly AI agent summary for ' + c, body: C.customerNote(R, c) })), improved: R.wins.map(w => C.issueTitle(w)), source: 'agent' };
}
module.exports = { runAgent, basePlan, runTool, TOOLS, clean, headline, ticket };
