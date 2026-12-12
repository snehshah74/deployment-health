'use strict';
const fs = require('fs'), assert = require('assert');
const C = require('../lib/calls');
const CSV = fs.readFileSync(__dirname + '/../samples/sample-calls.csv', 'utf8');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok  ' + name); };
const R = C.analyze(CSV);
// small seeded generator for stable and hand-made exports
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
function make(rows, head) { return (head || 'date,customer,workflow,payer,outcome,reason') + '\n' + rows.join('\n'); }
function stable(days, perDay, p) { const out = []; for (let d = 0; d < days; d++) { const day = new Date(Date.UTC(2026, 10, 10 + d)).toISOString().slice(0, 10); for (let i = 0; i < perDay; i++) out.push([day, 'A', 'Claim status', i % 2 ? 'P1' : 'P2', rnd() < p ? 'Completed' : 'Failed', 'Call dropped'].join(',')); } return out; }

t('reads the sample: 3,741 calls, as-of Dec 8, two untidy rows skipped', () => { assert.equal(R.rows, 3741); assert.equal(R.skipped, 2); assert.equal(R.asOf, '2026-12-08'); assert.equal(R.recentFrom, '2026-12-02'); });
t('finds both planted drops, biggest first, and names the reason that grew', () => {
  assert.equal(R.issues.length, 2); const [a, b] = R.issues;
  assert.equal(a.customer, 'Marlow Health'); assert.equal(a.workflow, 'Claim status'); assert.equal(a.payer, 'Northern Mutual'); assert.match(a.reason.reason, /IVR menu changed/); assert(a.rateBase > 0.75 && a.rateRecent < 0.65);
  assert.equal(b.customer, 'Cedar Ridge Clinics'); assert.equal(b.payer, 'Summit Health Plan'); assert.match(b.reason.reason, /Member ID not found/); assert(a.callsLost >= b.callsLost);
  assert.match(a.suggestion, /phone menu/i); assert.match(b.suggestion, /identifiers/i);
});
t('finds the improvement and ignores the tiny segment that looks bad', () => {
  assert.equal(R.wins.length, 1); assert.equal(R.wins[0].payer, 'Pacific Shield'); assert.equal(R.wins[0].customer, 'Tern Bay Medical Group');
  assert(!R.issues.concat(R.wins).some(i => i.payer === 'Cobalt Care'));
});
t('a payer problem is not listed twice as a workflow problem', () => assert(!R.issues.some(i => i.level === 'workflow' && i.customer === 'Marlow Health' && i.workflow === 'Claim status')));
t('outcome words: abandoned is failed (not completed), handed off is a handoff, unknown is other', () => {
  const x = C.analyze(make(['2026-12-01,A,W,P,Abandoned,', '2026-12-01,A,W,P,Handed off,', '2026-12-01,A,W,P,Call completed,', '2026-12-01,A,W,P,Unsuccessful,', '2026-12-01,A,W,P,Voicemail,', '2026-12-01,A,W,P,Banana,']));
  const m = {}; x.outcomeLabels.forEach(o => (m[o.raw] = o.as)); assert.deepEqual(m, { Abandoned: 'failed', 'Handed off': 'handoff', 'Call completed': 'completed', Unsuccessful: 'failed', Voicemail: 'noanswer', Banana: 'other' });
});
t('completion rate leaves voicemail out of the denominator', () => { const x = C.analyze(make(['2026-12-01,A,W,P,Completed,', '2026-12-01,A,W,P,Failed,', '2026-12-01,A,W,P,Voicemail,', '2026-12-01,A,W,P,Voicemail,'])); assert.equal(x.rate, 0.5); assert.equal(x.totals.all.calls, 4); });
t('date formats: ISO, ISO with time, US with time', () => { const x = C.analyze(make(['2026-12-01,A,W,P,Completed,', '2026-12-02 14:30,A,W,P,Completed,', '12/03/2026 9:05,A,W,P,Completed,'])); assert.equal(x.rows, 3); assert.equal(x.asOf, '2026-12-03'); });
t('plain errors for empty, Excel, PDF, binary, missing columns, no dates', () => {
  assert.match(C.analyze('').error, /empty/); assert.match(C.analyze('PK\u0003\u0004abc').error, /Excel/); assert.match(C.analyze('%PDF-1.4 x').error, /PDF/); assert.match(C.analyze('a\u0000b\nc').error, /binary/);
  const m = C.analyze('call,color\n1,red'); assert.match(m.error, /date or timestamp column and an outcome column/); assert.match(m.error, /call, color/);
  assert.match(C.analyze('date,outcome\nnope,Completed').error, /readable date/);
});
t('other delimiters and quoted fields (commas and line breaks inside quotes)', () => {
  const pipe = C.analyze('date|customer|outcome\n2026-12-01|A|Completed\n2026-12-01|A|Failed'); assert.equal(pipe.delim, '|'); assert.equal(pipe.rows, 2);
  const tab = C.analyze('date\tcustomer\toutcome\n2026-12-01\tA\tCompleted'); assert.equal(tab.delim, '\t');
  const semi = C.analyze('date;customer;outcome\n2026-12-01;A;Completed'); assert.equal(semi.delim, ';');
  const q = C.analyze('date,customer,outcome,reason\n2026-12-01,"Smith, Jones & Co",Failed,"line one\nline two"\n2026-12-01,B,Completed,'); assert.equal(q.rows, 2); assert.equal(q.customers.includes('Smith, Jones & Co'), true);
});
t('loose column names are matched', () => { const x = C.analyze(make(['12/01/2026,Acme,Claims,Insurer1,Resolved,'], 'Call Date,Health System,Call Type,Insurance,Result,Handoff Reason')); assert.equal(x.customers[0], 'Acme'); assert.equal(x.workflows[0], 'Claims'); assert.equal(x.calls[0].payer, 'Insurer1'); assert.equal(x.calls[0].outcome, 'completed'); });
t('a short export has no baseline, so nothing is flagged', () => { const x = C.analyze(make(stable(5, 30, 0.8))); assert.equal(x.hasBaseline, false); assert.equal(x.issues.length, 0); });
t('stable data does not raise false alarms (30 seeded runs)', () => { let alarms = 0; for (let k = 0; k < 30; k++) { seed = 100 + k; const x = C.analyze(make(stable(28, 40, 0.8))); alarms += x.issues.length + x.wins.length; } assert(alarms <= 1, 'alarms: ' + alarms); });
t('a real drop in otherwise steady data is caught', () => { seed = 3; const rows = stable(21, 40, 0.85).concat(stable(28, 40, 0.5).slice(21 * 40)); const x = C.analyze(make(rows)); assert(x.issues.length >= 1); assert(x.issues[0].rateBase - x.issues[0].rateRecent > 0.25); });
t('a segment with too few calls is never flagged', () => { const rows = []; for (let d = 0; d < 28; d++) { const day = new Date(Date.UTC(2026, 10, 10 + d)).toISOString().slice(0, 10); rows.push([day, 'A', 'W', 'P', d < 21 ? 'Completed' : 'Failed', 'x'].join(',')); } const x = C.analyze(make(rows)); assert.equal(x.issues.length, 0); });
t('drill: weekly trend, reasons and payers for one segment', () => { const d = C.drill(R, { customer: 'Marlow Health', workflow: 'Claim status' }); assert.equal(d.trend.length, 4); assert(d.trend[3].rate < d.trend[0].rate); assert(d.reasons.some(r => /IVR menu changed/.test(r.reason))); assert.equal(d.payers[0].payer, 'Northern Mutual'); assert.equal(C.drill(R, { customer: 'Nobody', workflow: 'x' }), null); });
t('customer note: real numbers, the right customer only, no other customer named', () => { const note = C.customerNote(R, 'Cedar Ridge Clinics'); assert.match(note, /Summit Health Plan/); assert.match(note, /Member ID not found/); assert(!/Marlow|Northern Mutual|Tern Bay/.test(note)); const calm = C.customerNote(R, 'Tern Bay Medical Group'); assert.match(calm, /Improved/); });
t('the playbook falls back to a plain, honest step when the reason is unknown', () => assert.match(C.playbook('something odd'), /transcripts/));
console.log(n + ' engine tests passed');
