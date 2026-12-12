'use strict';
// Weekly watch: pull the call export from the team's own URL, run the agent, compare with the last run, post to an internal Slack channel.
// Nothing is ever sent to customers.
const { analyze, pct } = require('./calls');
const { runAgent, basePlan } = require('./agent');
const { resolveLLM } = require('./llm');
const sk = i => i.customer + ' | ' + i.workflow + ' | ' + (i.payer || '');
function snapshot(R) { return { asOf: R.asOf, ranAt: new Date().toISOString(), open: R.issues.map(sk), rate: R.rateRecent }; }
function diff(prev, R) {
  if (!prev || !prev.open) return null; const now = R.issues.map(sk);
  return { newIssues: now.filter(k => !prev.open.includes(k)), resolved: prev.open.filter(k => !now.includes(k)), stillOpen: now.filter(k => prev.open.includes(k)), rateBefore: prev.rate };
}
const nice = k => k.split(' | ').filter(Boolean).join(', ');
function format(R, plan, d, label) {
  const L = ['*Deployment health, week ending ' + R.asOf + '*', plan.headline];
  if (d) { const b = [];
    if (d.newIssues.length) b.push(d.newIssues.length + ' new (' + d.newIssues.slice(0, 4).map(nice).join('; ') + ')');
    if (d.resolved.length) b.push(d.resolved.length + ' no longer flagged (' + d.resolved.slice(0, 4).map(nice).join('; ') + ')');
    if (d.stillOpen.length) b.push(d.stillOpen.length + ' still open');
    L.push('Since last run: ' + (b.length ? b.join('; ') : 'nothing flagged either time') + '.'); } else L.push('First run, so there is no comparison yet.');
  L.push('', '*Do first*'); plan.actions.slice(0, 3).forEach((a, i) => L.push((i + 1) + '. ' + a.title + (a.callsLost ? ' (about ' + a.callsLost + ' extra calls)' : '') + '. Owner: ' + a.owner + '.'));
  if (!plan.actions.length) L.push('Nothing flagged.');
  L.push('', '_' + (plan.source === 'agent' ? 'Plan by ' + label : 'Rule-based plan') + '. Drafts only: nothing was sent to customers._');
  return L.join('\n').slice(0, 3500);
}
async function runDigest(o) {
  const env = o.env || {}; const f = o.fetchImpl || fetch;
  if (!env.CALLS_URL) throw new Error('CALLS_URL is not set.');
  const headers = {}; if (env.CALLS_AUTH) headers.authorization = env.CALLS_AUTH;
  const r = await f(env.CALLS_URL, { headers }); if (!r.ok) throw new Error('Could not fetch the call export (' + r.status + ').');
  const R = analyze(await r.text(), {}); if (R.error) throw new Error('Export problem: ' + R.error);
  const llm = resolveLLM(env); let plan, usedAgent = false;
  if (llm.enabled && R.rows <= 20000) { try { plan = (await runAgent({ result: R, llm, fetchImpl: o.fetchImpl, sleep: o.sleep })).plan; usedAgent = plan.source === 'agent'; } catch (e) { plan = basePlan(R); } } else plan = basePlan(R);
  const prev = o.state ? await o.state.get() : null; const d = diff(prev, R); const msg = format(R, plan, d, llm.label); let posted = false;
  if (env.SLACK_WEBHOOK_URL) { const p = await f(env.SLACK_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: msg }) }); if (!p.ok) throw new Error('Slack webhook rejected the message (' + p.status + ').'); posted = true; }
  if (o.state) await o.state.set(snapshot(R));
  return { ok: true, asOf: R.asOf, issues: R.issues.length, changes: d, agent: usedAgent, posted, message: msg };
}
module.exports = { runDigest, diff, snapshot, format };
