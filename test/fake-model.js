'use strict';
// Scripted stand-in for an OpenAI-compatible model API. For browser tests only. Not a real model.
const http = require('http');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
  const body = JSON.parse(b); const q = /Question from/.test(body.messages[1].content);
  const steps = [
    [call('t1', 'drill_down', { customer: 'Marlow Health', workflow: 'Claim status', payer: 'Northern Mutual' })],
    [call('t2', 'sample_calls', { customer: 'Cedar Ridge Clinics', workflow: 'Prior authorization', payer: 'Summit Health Plan', outcome: 'handoff', since_days: 7, limit: 3 })],
    [call('t3', 'submit_plan', { headline: 'Two segments slipped. Start with the Northern Mutual claim status calls for Marlow Health.', answer: q ? 'No. Only Marlow Health is affected by the Northern Mutual drop.' : '', actions: [
      { title: 'Re-map the Northern Mutual phone menu for claim status', why: 'Completion fell from 84% to 57% and most failures say the menu option was not recognized, which points to a menu change.', owner: 'Prosper product and engineering', customer: 'Marlow Health', workflow: 'Claim status', payer: 'Northern Mutual' },
      { title: 'Agree a member ID rule with Cedar Ridge Clinics', why: 'Handoffs for "Member ID not found" grew on Summit Health Plan prior authorization.', owner: 'Customer and Prosper deployment team', customer: 'Cedar Ridge Clinics', workflow: 'Prior authorization', payer: 'Summit Health Plan' }] })],
  ];
  const step = steps[Math.min(body.messages.filter(m => m.role === 'tool').length, 2)];
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: step } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })); }); }).listen(4556, () => console.log('fake model on 4556'));
