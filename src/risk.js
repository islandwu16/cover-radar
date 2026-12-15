// Cover Radar — deterministic context-risk scoring.
// Pure functions, no I/O: the Forge resolvers feed Jira data in,
// the UI Kit frontend and the Rovo agent render what comes out.
// Every point of score carries a plain-language reason, so a judge
// (or a manager) can see *why* an issue is flagged, not just a number.

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from, to) {
  return Math.floor((to.getTime() - from.getTime()) / DAY_MS);
}

function asDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Calendar-day difference (UTC), the ONE due-date calculation shared by
 * the dashboard UI, the issue panel, briefs and the Rovo actions.
 * Jira due dates are date-only (YYYY-MM-DD); comparing raw timestamps
 * with Math.floor made the same issue read zero-days in the UI
 * and "Due in 1 day" via Rovo depending on the time of day. Normalising
 * both sides to their UTC calendar date makes the answer identical
 * everywhere, at any hour, in any timezone.
 */
function calendarDaysBetween(from, to) {
  const utcDay = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS;
  return utcDay(to) - utcDay(from);
}

/** Plain-language due label for a calendar-day offset. */
function dueLabel(daysLeft) {
  if (daysLeft < 0) return `Overdue by ${-daysLeft} day${-daysLeft === 1 ? '' : 's'}`;
  if (daysLeft === 0) return 'Due today';
  if (daysLeft === 1) return 'Due tomorrow';
  return `Due in ${daysLeft} days`;
}

/**
 * Due status for an issue at `now`: { daysLeft, label } or null.
 * Every surface (UI reasons, Rovo reasons, brief) derives its wording
 * from this, so they can never disagree.
 */
function dueStatus(issue, now = new Date()) {
  const due = asDate(issue?.dueDate);
  if (!due) return null;
  const daysLeft = calendarDaysBetween(now, due);
  return { daysLeft, label: dueLabel(daysLeft) };
}

/**
 * Heading for the Why? detail. When raw points exceed the 100 cap the
 * arithmetic is shown, so nobody mental-maths the listed points,
 * gets 112, and suspects a bug.
 */
function scoreHeading(key, scored) {
  const raw = scored.rawScore ?? scored.score;
  return raw > 100
    ? `Why ${key} scores ${scored.score}/100 (${raw} raw pts, capped at 100)`
    : `Why ${key} scores ${scored.score}/100`;
}

/**
 * Heuristic context-risk index 0-100 (not a probability): signals
 * associated with a possible stall during a user-specified absence.
 *
 * @param {object} issue
 * @param {string} issue.key
 * @param {string} [issue.summary]
 * @param {string} [issue.statusCategory] 'new' | 'indeterminate' | 'done'
 * @param {{accountId: string, displayName?: string} | null} [issue.assignee]
 * @param {string|Date} [issue.updatedAt]
 * @param {string|Date} [issue.dueDate]
 * @param {Array<{key: string, statusCategory?: string}>} [issue.blockedBy]
 * @param {string} [issue.description]
 * @param {string} [issue.handoverNotes] handover notes / resolution steps / owner checklist
 * @param {Array<{authorId: string, createdAt?: string|Date}>} [issue.comments]
 * @param {string[]} [issue.contributorIds] everyone who has touched the issue
 * @param {object} [context]
 * @param {Date} [context.now]
 * @param {Record<string, number>} [context.openLoadByAccount] open issues per person
 * @param {Set<string>|string[]} [context.absentAccountIds] people away in the window
 * @returns {{key: string, score: number, level: string, reasons: Array<{code: string, points: number, message: string}>}}
 */
function scoreIssue(issue, context = {}) {
  const now = context.now instanceof Date ? context.now : new Date();
  const absent = new Set(context.absentAccountIds ?? []);
  const load = context.openLoadByAccount ?? {};
  const reasons = [];
  const add = (code, points, message) => reasons.push({ code, points, message });

  if (issue.statusCategory === 'done') {
    return { key: issue.key, score: 0, rawScore: 0, level: 'done', reasons: [] };
  }

  // Nobody owns it.
  if (!issue.assignee?.accountId) {
    add('unassigned', 25, 'No assignee — nobody is accountable for the next step.');
  } else if ((context.leavingAccountIds ?? []).includes(issue.assignee.accountId)) {
    add('assignee-leaving', 30, `${issue.assignee.displayName ?? 'The assignee'} is leaving the team and still owns the next step.`);
  } else if ((context.onLeaveAccountIds ?? []).includes(issue.assignee.accountId)) {
    add('assignee-on-leave', 30, `${issue.assignee.displayName ?? 'The assignee'} is on leave and still owns the next step.`);
  } else if (absent.has(issue.assignee.accountId)) {
    add('assignee-absent', 30, `${issue.assignee.displayName ?? 'The assignee'} is away in this window and still owns the next step.`);
  }

  // Staleness: silence is where context dies.
  const updated = asDate(issue.updatedAt);
  if (updated) {
    const staleDays = daysBetween(updated, now);
    if (staleDays >= 21) add('stale', 25, `No update for ${staleDays} days.`);
    else if (staleDays >= 14) add('stale', 18, `No update for ${staleDays} days.`);
    else if (staleDays >= 7) add('stale', 10, `No update for ${staleDays} days.`);
  } else {
    add('stale-unknown', 8, 'No recorded update time.');
  }

  // Due-date pressure — shared calendar-day logic (see dueStatus).
  const due = dueStatus(issue, now);
  if (due) {
    if (due.daysLeft < 0) add('overdue', 20, `${due.label}.`);
    else if (due.daysLeft <= 3) add('due-soon', 12, `${due.label}.`);
    else if (due.daysLeft <= 7) add('due-soon', 6, `${due.label}.`);
  }

  // Blocked by unfinished work.
  const openBlockers = (issue.blockedBy ?? []).filter((b) => b.statusCategory !== 'done');
  if (openBlockers.length > 0) {
    add('blocked', Math.min(20, 8 + openBlockers.length * 4),
      `Blocked by ${openBlockers.map((b) => b.key).join(', ')}.`);
  }

  // Knowledge silo: only one person has ever touched it.
  const contributors = new Set(issue.contributorIds ?? []);
  if (issue.assignee?.accountId) contributors.add(issue.assignee.accountId);
  for (const c of issue.comments ?? []) if (c.authorId) contributors.add(c.authorId);
  if (contributors.size <= 1 && issue.assignee?.accountId) {
    add('silo', 15, 'Only one person has context on this issue.');
  }

  // Thin written context: a cover person cannot pick it up cold.
  const description = (issue.description ?? '').trim();
  if (description.length < 40) {
    add('thin-description', 10, 'Description is too thin for someone else to pick this up.');
  }
  if (!(issue.handoverNotes ?? '').trim()) {
    add('no-handover-notes', 8, 'No handover notes or resolution steps recorded.');
  }

  // Assignee overload.
  const assigneeId = issue.assignee?.accountId;
  if (assigneeId && typeof load[assigneeId] === 'number') {
    if (load[assigneeId] >= 15) add('overload', 12, `Assignee carries ${load[assigneeId]} open issues.`);
    else if (load[assigneeId] >= 10) add('overload', 7, `Assignee carries ${load[assigneeId]} open issues.`);
  }

  const rawScore = reasons.reduce((sum, r) => sum + r.points, 0);
  const score = Math.min(100, rawScore);
  const level = score >= 60 ? 'critical' : score >= 40 ? 'high' : score >= 20 ? 'watch' : 'healthy';
  reasons.sort((a, b) => b.points - a.points);
  return { key: issue.key, score, rawScore, level, reasons };
}

/** Score and rank a list of issues, highest risk first. Done issues sink. */
function rankIssues(issues, context = {}) {
  return issues
    .map((issue) => ({ issue, ...scoreIssue(issue, context) }))
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

/**
 * The ONE shared risk-share calculation, used by both the dashboard UI
 * and the Rovo actions so the two can never disagree.
 *
 * Every open issue is scored exactly once under the same context, its
 * score is attributed to its assignee (unassigned work counts too, in
 * the "unassigned" bucket), and integer percentages are produced by
 * largest-remainder rounding — so shares always sum to exactly 100%
 * whenever there is any risk at all.
 *
 * @returns {Array<{accountId: string, openIssues: number, riskPoints: number, riskShare: number}>}
 *   sorted by riskShare desc; accountId is UNASSIGNED_ID for unclaimed work.
 */
const UNASSIGNED_ID = 'unassigned';

function riskShares(issues, context = {}) {
  const open = issues.filter((i) => i.statusCategory !== 'done');
  const buckets = new Map();
  for (const issue of open) {
    const accountId = issue.assignee?.accountId ?? UNASSIGNED_ID;
    const bucket = buckets.get(accountId) ?? { accountId, openIssues: 0, riskPoints: 0 };
    bucket.openIssues += 1;
    bucket.riskPoints += scoreIssue(issue, context).score;
    buckets.set(accountId, bucket);
  }
  const rows = [...buckets.values()];
  const total = rows.reduce((sum, r) => sum + r.riskPoints, 0);
  if (total === 0) return rows.map((r) => ({ ...r, riskShare: 0 }));
  for (const r of rows) {
    const exact = (r.riskPoints / total) * 100;
    r.riskShare = Math.floor(exact);
    r.remainder = exact - r.riskShare;
  }
  let left = 100 - rows.reduce((sum, r) => sum + r.riskShare, 0);
  const byRemainder = [...rows].sort(
    (a, b) => b.remainder - a.remainder || b.riskPoints - a.riskPoints || a.accountId.localeCompare(b.accountId),
  );
  for (const r of byRemainder) {
    if (left <= 0) break;
    r.riskShare += 1;
    left -= 1;
  }
  return rows
    .map(({ remainder, ...r }) => r)
    .sort((a, b) => b.riskShare - a.riskShare || b.riskPoints - a.riskPoints);
}

/**
 * "What stalls if this person is away?" — the Rovo agent's core answer.
 * The ranked list re-scores the person's issues with them marked away
 * (so reasons say so), but riskShare comes from the shared riskShares()
 * above — identical to the number the dashboard shows for this person.
 */
function absenceImpact(issues, accountId, context = {}) {
  const ctx = {
    ...context,
    absentAccountIds: [...(context.absentAccountIds ?? []), accountId],
  };
  const owned = issues.filter(
    (i) => i.assignee?.accountId === accountId && i.statusCategory !== 'done',
  );
  const ranked = rankIssues(owned, ctx);
  const share = riskShares(issues, context).find((r) => r.accountId === accountId);
  return {
    accountId,
    openIssues: owned.length,
    critical: ranked.filter((r) => r.level === 'critical').length,
    high: ranked.filter((r) => r.level === 'high').length,
    riskShare: share?.riskShare ?? 0,
    ranked,
  };
}

module.exports = {
  scoreIssue,
  rankIssues,
  riskShares,
  absenceImpact,
  dueStatus,
  dueLabel,
  calendarDaysBetween,
  scoreHeading,
  UNASSIGNED_ID,
};
