'use strict';
// Builds samples/sample-calls.csv: a made-up export of AI phone-agent calls for three invented customers.
// Everything is synthetic: customers, payers and numbers. Three planted stories let you check the tool finds them:
//   1. Marlow Health, claim status, Northern Mutual: completion collapses on Dec 3 (phone menu changed)
//   2. Cedar Ridge Clinics, prior authorization, Summit Health Plan: completion drops from Nov 30 (member ID not found)
//   3. Tern Bay Medical Group, eligibility, Pacific Shield: improves from Dec 1 (a speech fix)
// Plus a tiny segment (Tern Bay claim status, Cobalt Care) that looks terrible but has too few calls to trust.
const fs = require('fs'), path = require('path');
let seed = 20261208; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)]; const wpick = o => { let r = rnd() * Object.values(o).reduce((a, b) => a + b, 0); for (const k in o) { if ((r -= o[k]) < 0) return k; } return Object.keys(o)[0]; };
const END = Date.UTC(2026, 11, 8), DAY = 864e5;
const SEG = [
  ['Marlow Health', 'Eligibility check', 40, { 'Northern Mutual': 3, 'Summit Health Plan': 3, 'Evergreen Choice': 2, 'Pacific Shield': 2 }, 0.89],
  ['Marlow Health', 'Claim status', 30, { 'Northern Mutual': 3, 'Summit Health Plan': 2.5, 'Evergreen Choice': 2.5, 'Pacific Shield': 2 }, 0.81],
  ['Marlow Health', 'Prior authorization', 14, { 'Northern Mutual': 3, 'Summit Health Plan': 3, 'Evergreen Choice': 2 }, 0.57],
  ['Cedar Ridge Clinics', 'Eligibility check', 24, { 'Northern Mutual': 3, 'Summit Health Plan': 3, 'Evergreen Choice': 2, 'Pacific Shield': 2 }, 0.88],
  ['Cedar Ridge Clinics', 'Claim status', 16, { 'Northern Mutual': 3, 'Summit Health Plan': 3, 'Evergreen Choice': 2 }, 0.8],
  ['Cedar Ridge Clinics', 'Prior authorization', 14, { 'Summit Health Plan': 5, 'Evergreen Choice': 3, 'Pacific Shield': 2 }, 0.6],
  ['Tern Bay Medical Group', 'Eligibility check', 16, { 'Pacific Shield': 4, 'Summit Health Plan': 3, 'Evergreen Choice': 3 }, 0.9],
  ['Tern Bay Medical Group', 'Claim status', 10, { 'Summit Health Plan': 4, 'Evergreen Choice': 4, 'Cobalt Care': 0.25 }, 0.8],
];
const REASONS = { failed: ['Payer system unavailable', 'Call dropped', 'Speech not recognized', 'Hold time limit reached'], handoff: ['Needs supervisor', 'Claim not found', 'Complex case, routed to staff', 'Payer asked for a callback'] };
const OUT = { completed: ['Completed', 'Completed', 'completed'], handoff: ['Transferred to human', 'Handed off'], failed: ['Failed', 'Abandoned'], noanswer: ['Voicemail', 'No answer'] };
const rows = [['call_id', 'started_at', 'customer', 'workflow', 'payer', 'outcome', 'failure_reason', 'duration_sec']]; let n = 1000;
for (let d = 27; d >= 0; d--) {
  const day = END - d * DAY, dstr = new Date(day).toISOString().slice(0, 10);
  for (const [cust, wf, perDay, pw, baseRate] of SEG) {
    const count = Math.round(perDay * (0.92 + rnd() * 0.16) * ([0, 6].includes(new Date(day).getUTCDay()) ? 0.35 : 1));
    for (let i = 0; i < count; i++) {
      const payer = wpick(pw); let p = baseRate + (rnd() - 0.5) * 0.03, reasonBias = null;
      if (cust === 'Marlow Health' && wf === 'Claim status' && payer === 'Northern Mutual' && dstr >= '2026-12-03') { p = 0.42; reasonBias = ['failed', 'IVR menu changed, option not recognized', 0.72]; }
      if (cust === 'Cedar Ridge Clinics' && wf === 'Prior authorization' && payer === 'Summit Health Plan' && dstr >= '2026-11-30') { p = 0.24; reasonBias = ['handoff', 'Member ID not found', 0.68]; }
      if (cust === 'Tern Bay Medical Group' && wf === 'Eligibility check' && payer === 'Pacific Shield') { if (dstr >= '2026-12-01') p = 0.93; else { p = 0.68; reasonBias = ['failed', 'Speech not recognized', 0.6]; } }
      if (cust === 'Tern Bay Medical Group' && payer === 'Cobalt Care') p = dstr >= '2026-12-02' ? 0.1 : 0.8;
      let outcome, reason = '';
      if (rnd() < 0.05) outcome = 'noanswer';
      else if (rnd() < p) outcome = 'completed';
      else { outcome = rnd() < 0.55 ? 'handoff' : 'failed'; if (reasonBias && rnd() < reasonBias[2]) { outcome = reasonBias[0]; reason = reasonBias[1]; } else reason = pick(REASONS[outcome]); }
      const secs = Math.round(outcome === 'completed' ? 110 + rnd() * 120 : outcome === 'handoff' ? 150 + rnd() * 200 : outcome === 'noanswer' ? 20 + rnd() * 20 : 60 + rnd() * 100);
      const t = String(8 + Math.floor(rnd() * 10)).padStart(2, '0') + ':' + String(Math.floor(rnd() * 60)).padStart(2, '0');
      rows.push(['C' + (n++), dstr + ' ' + t, cust, wf, payer, pick(OUT[outcome]), reason, secs]);
    }
  }
}
// A few untidy rows, like a real export has: missing date, blank outcome reason, mixed case.
rows.push(['C' + n++, '', 'Marlow Health', 'Claim status', 'Summit Health Plan', 'Completed', '', 140]);
rows.push(['C' + n++, 'not a date', 'Marlow Health', 'Claim status', 'Summit Health Plan', 'Failed', 'Call dropped', 70]);
const esc = v => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
fs.writeFileSync(path.join(__dirname, 'sample-calls.csv'), rows.map(r => r.map(esc).join(',')).join('\n') + '\n');
console.log('wrote sample-calls.csv with ' + (rows.length - 1) + ' calls');
