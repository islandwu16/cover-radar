import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHandoverBrief, blindSpotChecks } from '../src/brief.js';

const issue = { key: 'HRD-301', summary: 'Payroll approvals', status: 'In Progress',
  assignee: { displayName: 'George Liu' }, dueDate: '2026-12-24',
  description: '', handoverNotes: '',
  blockedBy: [{ key: 'HRD-299', summary: 'Bank file', statusCategory: 'indeterminate' }] };
const scored = { score: 100, rawScore: 112, level: 'critical', reasons: [{ message: 'Blocked' }] };

test('Cover Packet has known/unknown/cover/blind-spot sections', () => {
  const md = buildHandoverBrief(issue, scored, { demoPreview: true,
    coverSuggestions: [{ displayName: 'Farah Khan', why: 'related HR work' }] });
  for (const s of ['## Cover Packet — HRD-301', '### Known Facts (evidence)',
    '### Unknowns / Open Questions', '### Suggested Cover',
    '### Cold-Start Blind-Spot Check', '### First actions',
    'Drafted by Cover Radar']) assert.ok(md.includes(s), s);
  assert.ok(md.includes('HRD-299'));
});

test('blindSpotChecks returns exactly 3 deterministic checks', () => {
  const a = blindSpotChecks(issue, scored, {});
  assert.equal(a.length, 3);
  assert.deepEqual(a, blindSpotChecks(issue, scored, {}));
  assert.ok(a[0].includes('HRD-299'));
});
