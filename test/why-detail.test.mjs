import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreIssue, dueStatus, dueLabel, scoreHeading, riskShares } from '../src/risk.js';
import { suggestCover } from '../src/cover.js';
import { buildDemoIssues, demoContext } from '../src/demo.js';
import { openLoadByAccount } from '../src/jira.js';

test('due labels: today/tomorrow/singular overdue, never "Due in 0 days"', () => {
  assert.equal(dueLabel(0), 'Due today');
  assert.equal(dueLabel(1), 'Due tomorrow');
  assert.equal(dueLabel(2), 'Due in 2 days');
  assert.equal(dueLabel(-1), 'Overdue by 1 day');
  assert.equal(dueLabel(-3), 'Overdue by 3 days');
});

test('due calculation is calendar-day based: same answer at any hour', () => {
  // Jira date-only due date; UI scored in the morning, Rovo in the
  // evening — both must produce the identical string.
  const issue = { key: 'X-1', dueDate: '2026-12-13' };
  for (const now of [
    new Date('2026-12-12T00:01:00Z'),
    new Date('2026-12-12T09:00:00Z'),
    new Date('2026-12-12T23:59:00Z'),
  ]) {
    assert.deepEqual(dueStatus(issue, now), { daysLeft: 1, label: 'Due tomorrow' });
  }
  assert.deepEqual(
    dueStatus(issue, new Date('2026-12-13T23:59:00Z')),
    { daysLeft: 0, label: 'Due today' },
  );
  assert.deepEqual(
    dueStatus(issue, new Date('2026-12-14T00:01:00Z')),
    { daysLeft: -1, label: 'Overdue by 1 day' },
  );
});

test('UI reasons and Rovo reasons carry the identical due wording', () => {
  // Both surfaces render scoreIssue() reasons; assert the due reason
  // message equals the shared dueStatus label for every demo issue,
  // scored at two different times of day.
  for (const now of [new Date('2026-12-12T01:00:00Z'), new Date('2026-12-12T22:00:00Z')]) {
    const issues = buildDemoIssues(now);
    const dc = demoContext(now);
    const ctx = {
      now,
      openLoadByAccount: openLoadByAccount(issues),
      absentAccountIds: dc.absentAccountIds,
      onLeaveAccountIds: dc.onLeaveAccountIds,
      leavingAccountIds: dc.leavingAccountIds,
    };
    for (const issue of issues) {
      const scored = scoreIssue(issue, ctx);
      const dueReason = scored.reasons.find((r) => r.code === 'overdue' || r.code === 'due-soon');
      const status = dueStatus(issue, now);
      if (dueReason) assert.equal(dueReason.message, `${status.label}.`, issue.key);
      assert.ok(!scored.reasons.some((r) => /Due in 0 days/.test(r.message)), issue.key);
    }
  }
});

test('raw points sum to the stated total; cap is explained in the heading', () => {
  const now = new Date('2026-12-12T09:00:00Z');
  const issues = buildDemoIssues(now);
  const dc = demoContext(now);
  const ctx = {
    now,
    openLoadByAccount: openLoadByAccount(issues),
    absentAccountIds: dc.absentAccountIds,
    onLeaveAccountIds: dc.onLeaveAccountIds,
    leavingAccountIds: dc.leavingAccountIds,
  };
  let capped = 0;
  for (const issue of issues) {
    const scored = scoreIssue(issue, ctx);
    const listed = scored.reasons.reduce((sum, r) => sum + r.points, 0);
    assert.equal(listed, scored.rawScore, `${issue.key} listed points != rawScore`);
    assert.equal(scored.score, Math.min(100, scored.rawScore), issue.key);
    const heading = scoreHeading(issue.key, scored);
    if (scored.rawScore > 100) {
      capped += 1;
      assert.equal(
        heading,
        `Why ${issue.key} scores 100/100 (${scored.rawScore} raw pts, capped at 100)`,
      );
    } else {
      assert.equal(heading, `Why ${issue.key} scores ${scored.score}/100`);
    }
  }
  assert.ok(capped > 0, 'demo data should exercise the cap explanation');
  const hrd301 = scoreIssue(issues.find((i) => i.key === 'HRD-301'), ctx);
  assert.equal(hrd301.score, 100);
  assert.ok(hrd301.rawScore > 100, `HRD-301 raw ${hrd301.rawScore}`);
});

test('cover candidatess carry structured metrics for the aligned table', () => {
  const now = new Date('2026-12-12T09:00:00Z');
  const issues = buildDemoIssues(now);
  const dc = demoContext(now);
  const ctx = {
    now,
    openLoadByAccount: openLoadByAccount(issues),
    absentAccountIds: dc.absentAccountIds,
    displayNames: Object.fromEntries(
      issues.filter((i) => i.assignee).map((i) => [i.assignee.accountId, i.assignee.displayName]),
    ),
  };
  const cover = suggestCover(issues.find((i) => i.key === 'HRD-301'), issues, ctx);
  assert.ok(cover.length > 0);
  for (const c of cover) {
    assert.equal(typeof c.touches, 'number');
    assert.equal(typeof c.sharedLabels, 'number');
    assert.equal(typeof c.openIssues, 'number');
    assert.ok(!c.overloaded, `${c.displayName} overloaded but suggested`);
  }
});

test('risk shares still sum to exactly 100 after due-logic change', () => {
  const now = new Date('2026-12-12T09:00:00Z');
  const issues = buildDemoIssues(now);
  const dc = demoContext(now);
  const shares = riskShares(issues, {
    now,
    openLoadByAccount: openLoadByAccount(issues),
    absentAccountIds: dc.absentAccountIds,
    onLeaveAccountIds: dc.onLeaveAccountIds,
    leavingAccountIds: dc.leavingAccountIds,
  });
  assert.equal(shares.reduce((sum, r) => sum + r.riskShare, 0), 100);
});

import { buildHandoverBrief } from '../src/brief.js';
import { scanTruncationNote } from '../src/jira.js';

test('brief footer discloses AI drafting; demo variant is preview-only', () => {
  const issue = { key: 'X-1', summary: 'Payroll', assignee: { displayName: 'A' } };
  const scored = { score: 50, rawScore: 50, level: 'high', reasons: [] };
  const live = buildHandoverBrief(issue, scored, { postedBy: 'Jamie Lee' });
  assert.ok(live.endsWith('_Drafted by Cover Radar · reviewed and posted by Jamie Lee._'));
  const demo = buildHandoverBrief(issue, scored, { demoPreview: true });
  assert.ok(demo.includes('demo preview only — nothing was posted to Jira'));
  assert.ok(!demo.includes('reviewed and posted'));
});

test('truncation note only when scan was cut at the cap', () => {
  assert.equal(scanTruncationNote(42, false), null);
  const note = scanTruncationNote(300, true);
  assert.ok(note.includes('first 300') && note.includes('more exist'));
});
