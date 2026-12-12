'use strict';
// Scripted stand-in for an OpenAI-compatible model API. For browser tests only. Not a real model.
const http = require('http');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const NPI = 'Main menu > Provider services > Claims > Claim status > Enter NPI';
http.createServer((req, res) => { let body = ''; req.on('data', c => body += c); req.on('end', () => {
  const m = JSON.parse(body), q = /Question from/.test(m.messages[1].content), nt = m.messages.filter(x => x.role === 'assistant').length;
  const steps = [[call('t1', 'get_summary', {})], [call('t2', 'get_step', { payer: 'Summit Care', step: NPI }), call('t2b', 'simulate_fix', { steps: [{ payer: 'Summit Care', step: NPI }] })],
    [call('t3', 'submit_plan', { fixes: [{ payer: 'Summit Care', step: NPI, reason: 'hold' }, { payer: 'Nowhere', step: 'x', reason: 'speech' }], summary: 'Fix the NPI prompt first.', answer: q ? 'Start with Summit Care, where speech recognition fails at the NPI step.' : '' })]];
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: steps[Math.min(nt, 2)] } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
}); }).listen(+process.env.FAKE_PORT || 5702);
