import { test } from 'node:test';
import assert from 'node:assert/strict';
import demo from '../src/demo.js';
import risk from '../src/risk.js';
import cover from '../src/cover.js';
import brief from '../src/brief.js';
import jira from '../src/jira.js';

const now = new Date('2026-12-12T12:00:00Z');
const issues = demo.buildDemoIssues(now);
const context = {
  now,
  openLoadByAccount: jira.openLoadByAccount(issues),
  absentAccountIds: demo.DEMO_ABSENT_IDS,
};
const ranked = risk.rankIssues(issues, context);
const byKey = Object.fromEntries(ranked.map((r) => [r.key, r]));

test('demo dataset covers support, operations and HR approvals', () => {
  assert.equal(issues.length, 25);
  for (const prefix of ['SUPD-', 'OPSD-', 'HRD-']) {
    assert.ok(issues.some((i) => i.key.startsWith(prefix)), prefix);
  }
  assert.ok(ranked.some((r) => r.level === 'critical'));
  assert.ok(ranked.some((r) => r.level === 'healthy'));
});

test('leave and offboarding owners light up as critical', () => {
  assert.equal(byKey['SUPD-101'].level, 'critical'); // support lead on leave
  assert.equal(byKey['HRD-301'].level, 'critical'); // HR approver leaving
  const codes = byKey['SUPD-101'].reasons.map((r) => r.code);
  for (const code of ['assignee-absent', 'stale', 'overdue', 'blocked', 'silo']) {
    assert.ok(codes.includes(code), code);
  }
});

test('unclaimed queues and overload are detected', () => {
  assert.ok(byKey['SUPD-102'].reasons.some((r) => r.code === 'unassigned'));
  assert.ok(byKey['OPSD-205'].reasons.some((r) => r.code === 'unassigned'));
  const diego = issues.filter((i) => i.assignee?.accountId === 'demo-diego');
  assert.ok(diego.length >= 10, `Diego carries ${diego.length}`);
  assert.ok(ranked.some((r) => r.reasons.some((x) => x.code === 'overload')));
});

test('absence impact names what stalls for the support lead', () => {
  const impact = risk.absenceImpact(issues, 'demo-amina', context);
  assert.ok(impact.openIssues >= 2);
  assert.ok(impact.critical >= 1);
  assert.ok(impact.riskShare > 0);
});

test('cover candidates and brief work on demo issues', () => {
  const issue = issues.find((i) => i.key === 'HRD-301');
  const names = Object.fromEntries(demo.DEMO_PEOPLE.map((p) => [p.accountId, p.displayName]));
  const suggestions = cover.suggestCover(issue, issues, { ...context, displayNames: names });
  assert.ok(suggestions.length > 0);
  assert.ok(!suggestions.some((s) => s.accountId === 'demo-george'));
  const text = brief.buildHandoverBrief(issue, byKey['HRD-301'], { coverSuggestions: suggestions });
  assert.match(text, /Cover Packet — HRD-301/);
  assert.match(text, /Why this needs cover/);
});

test('demo presentation forbids fake browse links and mentions', () => {
  // Demo issues do not exist in Jira; Rovo must use plain key + title.
  assert.match(demo.DEMO_PRESENTATION, /plain text/);
  assert.match(demo.DEMO_PRESENTATION, /never construct \/browse\/ URLs/);
  assert.match(demo.DEMO_PRESENTATION, /@mentions/);
  assert.match(demo.DEMO_PRESENTATION, /Real Jira issues may be linked normally/);
});

test('demo keys and people are recognisable for Rovo routing', () => {
  assert.ok(demo.isDemoIssueKey('HRD-301'));
  assert.ok(!demo.isDemoIssueKey('OPS-123'));
  assert.equal(demo.findDemoPerson('amina patel')?.accountId, 'demo-amina');
  assert.equal(demo.findDemoPerson('Nobody Here'), null);
});

test('risk shares sum to exactly 100 including Unassigned', () => {
  const shares = risk.riskShares(issues, context);
  assert.equal(shares.reduce((sum, r) => sum + r.riskShare, 0), 100);
  const unassigned = shares.find((r) => r.accountId === risk.UNASSIGNED_ID);
  assert.ok(unassigned, 'unassigned bucket present');
  assert.ok(unassigned.openIssues >= 2);
  assert.ok(unassigned.riskShare > 0);
});

test('UI and Rovo risk-share values are identical (one shared function)', () => {
  // Dashboard people list and Rovo get-person-load both read riskShares();
  // absenceImpact must return the same number for every person.
  const shares = Object.fromEntries(
    risk.riskShares(issues, context).map((r) => [r.accountId, r.riskShare]),
  );
  for (const person of demo.DEMO_PEOPLE) {
    const impact = risk.absenceImpact(issues, person.accountId, context);
    assert.equal(impact.riskShare, shares[person.accountId] ?? 0, person.displayName);
  }
});

test('overloaded people are not suggested as cover when alternatives exist', () => {
  const issue = issues.find((i) => i.key === 'HRD-301');
  const names = Object.fromEntries(demo.DEMO_PEOPLE.map((p) => [p.accountId, p.displayName]));
  const suggestions = cover.suggestCover(issue, issues, { ...context, displayNames: names });
  // Diego Ramos carries 11 open issues — never recommend him over capacity.
  assert.ok(!suggestions.some((s) => s.accountId === 'demo-diego'));
  assert.ok(suggestions.every((s) => !s.overloaded));
});

test('demo briefs show seeded related docs and Resolution checklist', () => {
  const issue = issues.find((i) => i.key === 'HRD-301');
  const text = brief.buildHandoverBrief(issue, byKey['HRD-301'], {
    relatedDocs: demo.demoRelatedDocs('HRD-301'),
  });
  assert.match(text, /Payroll exception policy \(Confluence\)/);
  assert.match(text, /### Resolution checklist/);
  assert.doesNotMatch(text, /No related Confluence pages found/);
  assert.doesNotMatch(text, /Done means|acceptance criteria/i);
});

test('leaving vs on-leave copy is distinct in reasons and briefs', () => {
  const ctx = { ...context, ...demo.demoContext(now) };
  const george = risk.scoreIssue(issues.find((i) => i.key === 'HRD-301'), ctx);
  assert.ok(george.reasons.some((r) => /leaving the team/.test(r.message)));
  assert.ok(!george.reasons.some((r) => /away in this window/.test(r.message)));
  const amina = risk.scoreIssue(issues.find((i) => i.key === 'SUPD-101'), ctx);
  assert.ok(amina.reasons.some((r) => /on leave/.test(r.message)));

  const leavingBrief = brief.buildHandoverBrief(issues.find((i) => i.key === 'HRD-301'), george, {
    ownerStatus: 'leaving',
    relatedDocs: demo.demoRelatedDocs('HRD-301'),
  });
  assert.match(leavingBrief, /incoming owner inherits facts, not archaeology/);
  assert.doesNotMatch(leavingBrief, /owner returns/);

  const leaveBrief = brief.buildHandoverBrief(issues.find((i) => i.key === 'SUPD-101'), amina, {
    ownerStatus: 'onLeave',
    relatedDocs: demo.demoRelatedDocs('SUPD-101'),
  });
  assert.match(leaveBrief, /owner returns to facts, not archaeology/);
  assert.match(leaveBrief, /VIP Escalation Playbook \(Confluence\)/);
});

test('next actions prompt recording missing rules when no doc is linked', () => {
  const issue = issues.find((i) => i.key === 'HRD-301');
  const text = brief.buildHandoverBrief(issue, byKey['HRD-301'], { relatedDocs: [] });
  assert.match(text, /record the missing rules/);
  assert.doesNotMatch(text, /Read the linked work and docs above/);
});

test('cover excludes on-leave and leaving people', () => {
  const names = Object.fromEntries(demo.DEMO_PEOPLE.map((p) => [p.accountId, p.displayName]));
  for (const key of ['HRD-301', 'SUPD-101', 'OPSD-201']) {
    const issue = issues.find((i) => i.key === key);
    const suggestions = cover.suggestCover(issue, issues, { ...context, displayNames: names });
    assert.ok(!suggestions.some((s) => ['demo-amina', 'demo-george'].includes(s.accountId)), key);
  }
});

test('all demo dates are relative to load date', () => {
  const later = new Date(now.getTime() + 40 * 24 * 60 * 60 * 1000);
  const a = issues.find((i) => i.key === 'HRD-301');
  const b = demo.buildDemoIssues(later).find((i) => i.key === 'HRD-301');
  assert.notEqual(a.dueDate, b.dueDate);
  assert.equal(
    new Date(b.dueDate) - new Date(a.dueDate),
    40 * 24 * 60 * 60 * 1000,
  );
});
