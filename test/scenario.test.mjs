import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { simulateCover, absenceScenario, evidenceLedger } = require('../src/scenario.js');
const { buildDemoIssues, demoContext, DEMO_PEOPLE } = require('../src/demo.js');

const now = new Date('2026-12-15T12:00:00Z');
const issues = buildDemoIssues(now);
const dc = demoContext(now);
const ctx = { now, openLoadByAccount: {}, absentAccountIds: dc.absentAccountIds, onLeaveAccountIds: dc.onLeaveAccountIds, leavingAccountIds: dc.leavingAccountIds };
for (const i of issues) if (i.assignee) ctx.openLoadByAccount[i.assignee.accountId] = (ctx.openLoadByAccount[i.assignee.accountId] ?? 0) + 1;

test('cover simulation: exact before/after, unresolved remain, no mutation', () => {
  const issue = issues.find((i) => i.key === 'HRD-301');
  const cand = DEMO_PEOPLE.find((p) => p.displayName === 'Farah Khan') ?? DEMO_PEOPLE[3];
  const sim = simulateCover(issue, { accountId: cand.accountId, displayName: cand.displayName }, ctx);
  assert.equal(sim.delta, sim.after - sim.before);
  assert.ok(sim.after < sim.before, `${sim.before} -> ${sim.after}`);
  assert.equal(sim.loadAfter, (ctx.openLoadByAccount[cand.accountId] ?? 0) + 1);
  assert.equal(sim.unresolved.reduce((s, r) => s + r.points, 0), sim.afterRaw);
  assert.ok(!sim.unresolved.some((r) => ['assignee-leaving', 'assignee-on-leave', 'assignee-absent', 'silo'].includes(r.code)));
  assert.equal(issue.assignee.accountId !== cand.accountId, true);
});

test('absence scenario counts are internally consistent', () => {
  const amina = DEMO_PEOPLE.find((p) => p.displayName === 'Amina Patel');
  const s = absenceScenario(issues, amina.accountId, '2026-12-15', '2026-12-22', ctx);
  assert.match(s.assumption, /not detected from a calendar/);
  assert.ok(s.openIssues >= s.dueInWindow && s.soleOwner <= s.openIssues && s.noDocumentedBackup <= s.openIssues);
  assert.ok(s.earliestAtRisk?.key);
});

test('evidence ledger has observed/inferred/unknown/coverage', () => {
  const issue = issues[0];
  const led = evidenceLedger(issue, { reasons: [{ message: 'x', points: 5 }] }, { scanned: 25, truncated: false, scannedAt: '2026-12-15T12:00:00Z' });
  assert.ok(led.observed[0].includes(issue.key));
  assert.equal(led.inferred.length, 1);
  assert.ok(led.unknown.length >= 3);
  assert.match(led.coverage, /25 open/);
});
