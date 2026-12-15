// Absence what-if + cover simulation + evidence ledger. Pure, no I/O,
// no Jira writes: a hypothetical plan rehearsed in memory before leave.
//
// Cover simulation rule (deterministic, documented): the candidate is
// hypothetically assigned the issue and added as a contributor, with
// their open load +1. Re-scoring with the SAME scoreIssue() therefore
// removes the absence/leaving/on-leave signal (candidate is present),
// removes the single-owner silo signal (two people now hold context),
// and re-derives overload from the candidate's new load. Staleness,
// due pressure, blockers and thin documentation remain — cover does
// not magically fix those, and the UI lists them as unresolved.
const { scoreIssue, calendarDaysBetween } = require('./risk');

function contributorsOf(issue) {
  const ids = new Set(issue.contributorIds ?? []);
  if (issue.assignee?.accountId) ids.add(issue.assignee.accountId);
  for (const c of issue.comments ?? []) if (c.authorId) ids.add(c.authorId);
  return ids;
}
const isSoleOwner = (issue) => Boolean(issue.assignee?.accountId) && contributorsOf(issue).size <= 1;
// "Documented backup" proxy: handover notes/resolution steps exist AND
// someone besides the owner has touched the issue. Absence of either is
// reported as no documented backup — an inference, labelled as such.
const hasDocumentedBackup = (issue) =>
  Boolean((issue.handoverNotes ?? '').trim()) && contributorsOf(issue).size > 1;

function simulateCover(issue, candidate, context = {}) {
  const before = scoreIssue(issue, context);
  const load = { ...(context.openLoadByAccount ?? {}) };
  const loadAfter = (load[candidate.accountId] ?? 0) + 1;
  load[candidate.accountId] = loadAfter;
  const hypothetical = {
    ...issue,
    assignee: { accountId: candidate.accountId, displayName: candidate.displayName },
    contributorIds: [...new Set([...(issue.contributorIds ?? []), candidate.accountId])],
  };
  const after = scoreIssue(hypothetical, {
    ...context,
    openLoadByAccount: load,
    absentAccountIds: (context.absentAccountIds ?? []).filter((id) => id !== candidate.accountId),
    onLeaveAccountIds: (context.onLeaveAccountIds ?? []).filter((id) => id !== candidate.accountId),
    leavingAccountIds: (context.leavingAccountIds ?? []).filter((id) => id !== candidate.accountId),
  });
  return {
    accountId: candidate.accountId,
    displayName: candidate.displayName,
    before: before.score, beforeRaw: before.rawScore,
    after: after.score, afterRaw: after.rawScore,
    delta: after.score - before.score,
    resolvedSignals: before.reasons.filter((r) => !after.reasons.some((a) => a.code === r.code)).map((r) => r.code),
    unresolved: after.reasons,
    loadAfter,
    overloadWarning: loadAfter >= 10,
    note: 'Hypothetical plan only — nothing written to Jira. Candidate availability, eligibility and suitability are unknown and for a human to confirm.',
  };
}

/** Scenario summary for one person absent [from,to] (YYYY-MM-DD). */
function absenceScenario(issues, accountId, from, to, context = {}) {
  const now = context.now instanceof Date ? context.now : new Date();
  const fromDate = new Date(`${from}T00:00:00Z`);
  const toDate = new Date(`${to}T00:00:00Z`);
  const owned = issues.filter((i) => i.assignee?.accountId === accountId && i.statusCategory !== 'done');
  const inWindow = owned.filter((i) => {
    if (!i.dueDate) return false;
    const due = new Date(i.dueDate);
    return calendarDaysBetween(fromDate, due) >= 0 && calendarDaysBetween(due, toDate) >= 0;
  });
  const overdue = owned.filter((i) => i.dueDate && calendarDaysBetween(now, new Date(i.dueDate)) < 0);
  const scored = owned.map((issue) => ({ issue, ...scoreIssue(issue, {
    ...context, absentAccountIds: [...(context.absentAccountIds ?? []), accountId],
  }) })).sort((a, b) => {
    const da = a.issue.dueDate ? new Date(a.issue.dueDate).getTime() : Infinity;
    const db = b.issue.dueDate ? new Date(b.issue.dueDate).getTime() : Infinity;
    return da - db || b.score - a.score;
  });
  const earliest = scored.find((r) => r.issue.dueDate) ?? scored[0] ?? null;
  return {
    accountId, from, to,
    assumption: 'Scenario assumption — not detected from a calendar',
    openIssues: owned.length,
    dueInWindow: inWindow.length,
    overdue: overdue.length,
    soleOwner: owned.filter(isSoleOwner).length,
    noDocumentedBackup: owned.filter((i) => !hasDocumentedBackup(i)).length,
    earliestAtRisk: earliest ? {
      key: earliest.key, summary: earliest.issue.summary,
      dueDate: earliest.issue.dueDate ?? null, score: earliest.score,
      businessNode: earliest.issue.summary,
    } : null,
  };
}

function evidenceLedger(issue, scored, coverage = {}) {
  const observed = [`${issue.key} — ${issue.summary ?? ''}`.trim()];
  observed.push(issue.assignee?.displayName ? `Assignee: ${issue.assignee.displayName}` : 'Assignee: none');
  if (issue.dueDate) observed.push(`Due date: ${String(issue.dueDate).slice(0, 10)}`);
  if (issue.updatedAt) observed.push(`Last updated: ${String(issue.updatedAt).slice(0, 10)}`);
  const blockers = (issue.blockedBy ?? []).filter((b) => b.statusCategory !== 'done');
  if (blockers.length) observed.push(`Blocked by: ${blockers.map((b) => b.key).join(', ')}`);
  observed.push(`Contributors seen in Jira: ${contributorsOf(issue).size}`);
  observed.push((issue.handoverNotes ?? '').trim() ? 'Handover notes recorded on the issue' : 'No handover notes on the issue');
  return {
    observed,
    inferred: scored.reasons.map((r) => `${r.message} (+${r.points}, proxy signal)`),
    unknown: [
      'No leave/departure calendar is connected — absence is a user-supplied scenario.',
      'Confluence pages, attachments and verbal processes are not inspected.',
      'No backup-approver record exists in Jira data; backup status is inferred.',
      'Cover candidate availability, eligibility and suitability are unknown.',
    ],
    coverage: `Scanned ${coverage.scanned ?? '?'} open issue(s)${coverage.truncated ? ' — truncated at the 300-issue cap, evidence is partial' : ''} at ${coverage.scannedAt ?? 'unknown time'}, as the viewing user.`,
  };
}

module.exports = { simulateCover, absenceScenario, evidenceLedger, isSoleOwner, hasDocumentedBackup };
