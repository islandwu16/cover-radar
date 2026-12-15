import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreIssue, rankIssues, absenceImpact } from '../src/risk.js';
import { suggestCover } from '../src/cover.js';
import { buildHandoverBrief } from '../src/brief.js';

const NOW = new Date('2026-12-20T09:00:00Z');
const ctx = { now: NOW, openLoadByAccount: { 'u-ana': 16, 'u-ben': 4, 'u-cid': 9 } };

const healthy = {
  key: 'OPS-1', summary: 'Renew vendor contract', statusCategory: 'indeterminate',
  assignee: { accountId: 'u-ben', displayName: 'Ben' },
  updatedAt: '2026-12-19T09:00:00Z', dueDate: '2027-01-15',
  description: 'Renew the cleaning vendor contract before the January price review, terms already agreed.',
  handoverNotes: 'Owner checklist: attach signed contract, notify finance.',
  contributorIds: ['u-ben', 'u-cid'],
  comments: [{ authorId: 'u-cid', createdAt: '2026-12-18T09:00:00Z' }],
};

const risky = {
  key: 'OPS-2', summary: 'Exam roster', statusCategory: 'indeterminate',
  assignee: { accountId: 'u-ana', displayName: 'Ana' },
  updatedAt: '2026-11-25T09:00:00Z', dueDate: '2026-12-18',
  blockedBy: [{ key: 'OPS-9', statusCategory: 'indeterminate' }],
  description: 'roster', contributorIds: ['u-ana'], comments: [],
};

test('healthy issue scores low with no critical reasons', () => {
  const r = scoreIssue(healthy, ctx);
  assert.equal(r.level, 'healthy');
  assert.ok(r.score < 20, `score ${r.score}`);
});

test('stale + overdue + blocked + silo + overload stacks to critical', () => {
  const r = scoreIssue(risky, ctx);
  assert.equal(r.level, 'critical');
  const codes = r.reasons.map((x) => x.code);
  for (const code of ['stale', 'overdue', 'blocked', 'silo', 'overload']) {
    assert.ok(codes.includes(code), `missing ${code}`);
  }
  assert.ok(r.score <= 100);
});

test('done issues score zero and sink in ranking', () => {
  const done = { ...risky, key: 'OPS-3', statusCategory: 'done' };
  assert.equal(scoreIssue(done, ctx).score, 0);
  const ranked = rankIssues([healthy, done, risky], ctx);
  assert.deepEqual(ranked.map((r) => r.key), ['OPS-2', 'OPS-1', 'OPS-3']);
});

test('absence impact concentrates risk on the absent owner', () => {
  const impact = absenceImpact([healthy, risky], 'u-ana', ctx);
  assert.equal(impact.openIssues, 1);
  assert.equal(impact.critical, 1);
  assert.ok(impact.riskShare > 50, `share ${impact.riskShare}`);
  assert.ok(impact.ranked[0].reasons.some((r) => r.code === 'assignee-absent'));
});

test('cover candidates excludes owner and absent people, prefers context holders', () => {
  const history = [
    { key: 'OPS-4', projectKey: 'OPS', labels: ['roster'], assignee: { accountId: 'u-ben' }, contributorIds: ['u-ben', 'u-cid'] },
    { key: 'OPS-5', projectKey: 'OPS', labels: ['roster'], assignee: { accountId: 'u-cid' }, contributorIds: ['u-cid'] },
    { key: 'OPS-6', projectKey: 'OPS', labels: [], assignee: { accountId: 'u-ana' }, contributorIds: ['u-ana'] },
  ];
  const issue = { ...risky, projectKey: 'OPS', labels: ['roster'] };
  const cover = suggestCover(issue, history, {
    ...ctx, absentAccountIds: ['u-cid'],
    displayNames: { 'u-ben': 'Ben', 'u-cid': 'Cid' },
  });
  assert.equal(cover[0].accountId, 'u-ben');
  assert.ok(!cover.some((c) => c.accountId === 'u-ana' || c.accountId === 'u-cid'));
  assert.match(cover[0].why, /related touch/);
});

test('brief states unknowns instead of inventing them', () => {
  const scored = scoreIssue(risky, ctx);
  const brief = buildHandoverBrief(risky, scored, {
    awayNote: 'Away Dec 22 – Jan 2',
    relatedDocs: [{ title: 'Roster policy', url: 'https://example.invalid/wiki' }],
    coverSuggestions: [{ displayName: 'Ben', why: '3 related touches · 4 open issues' }],
  });
  assert.match(brief, /OPS-2: Exam roster/);
  assert.match(brief, /No handover notes or resolution steps recorded/);
  assert.match(brief, /Blocked by[\s\S]*OPS-9/);
  assert.match(brief, /Suggested Cover[\s\S]*Ben/);
});
