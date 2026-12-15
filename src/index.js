// Cover Radar — Forge backend.
// One resolver for the UI Kit dashboard + issue panel, and three Rovo
// action handlers for the Cover Assistant agent. All of them share
// the same deterministic core (risk/cover/brief) over live Jira data.
// No Forge LLM calls and no external paid APIs (platform plan/quota applies).
const Resolver = require('@forge/resolver').default;
const forgeApi = require('@forge/api');
const api = forgeApi.default;
const { route } = forgeApi;
const { rankIssues, scoreIssue, riskShares, absenceImpact, scoreHeading, UNASSIGNED_ID } = require('./risk');
const { suggestCover } = require('./cover');
const { simulateCover, evidenceLedger, isSoleOwner, hasDocumentedBackup } = require('./scenario');
const { buildHandoverBrief } = require('./brief');
const {
  buildDemoIssues,
  demoContext,
  findDemoPerson,
  isDemoIssueKey,
  DEMO_PEOPLE,
  DEMO_PRESENTATION,
  demoRelatedDocs,
} = require('./demo');
const {
  ISSUE_FIELDS,
  buildOpenIssuesJql,
  mapIssue,
  mapSearchPage,
  openLoadByAccount,
  displayNamesOf,
  markdownToAdf,
  scanTruncationNote,
  sourceMarker,
} = require('./jira');

const MAX_ISSUES = 300; // radar scope cap; keeps function time predictable
const PAGE_SIZE = 100;

async function jiraJson(response, what) {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Jira ${what} failed (${response.status}): ${body.slice(0, 200)}`);
  }
  return response.json();
}

/** Fetch open issues (optionally one project) via enhanced JQL search.
 * Returns { issues, truncated } — truncated is true when the 300-issue
 * cap cut the scan short (more pages existed), never silently. */
async function fetchOpenIssues(projectKey) {
  const issues = [];
  let nextPageToken;
  do {
    const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jql: buildOpenIssuesJql(projectKey),
        fields: ISSUE_FIELDS,
        maxResults: PAGE_SIZE,
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    const page = mapSearchPage(await jiraJson(response, 'search'));
    issues.push(...page.issues);
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && issues.length < MAX_ISSUES);
  return { issues: issues.slice(0, MAX_ISSUES), truncated: Boolean(nextPageToken) };
}

async function currentUserName() {
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/myself`);
    const me = await jiraJson(response, 'myself');
    return me.displayName ?? null;
  } catch {
    return null;
  }
}

async function fetchIssue(issueKey) {
  const fields = ISSUE_FIELDS.join(',');
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fields}`);
  return mapIssue(await jiraJson(response, `issue ${issueKey}`));
}

function contextFor(issues, absentAccountIds = [], extra = {}) {
  return {
    now: new Date(),
    openLoadByAccount: openLoadByAccount(issues),
    absentAccountIds,
    ...extra,
  };
}

// Demo scoring context: absent + on-leave/leaving distinction, exact now.
function demoScoringContext(issues, now) {
  const dc = demoContext(now);
  return contextFor(issues, dc.absentAccountIds, {
    now,
    onLeaveAccountIds: dc.onLeaveAccountIds,
    leavingAccountIds: dc.leavingAccountIds,
  });
}

function summarize(ranked) {
  const counts = { critical: 0, high: 0, watch: 0, healthy: 0 };
  for (const r of ranked) if (counts[r.level] !== undefined) counts[r.level] += 1;
  return counts;
}

function dashboardRow(r) {
  return {
    key: r.key,
    summary: r.issue.summary,
    statusName: r.issue.statusName,
    assigneeName: r.issue.assignee?.displayName ?? 'Unassigned',
    score: r.score,
    rawScore: r.rawScore,
    whyTitle: scoreHeading(r.key, r),
    level: r.level,
    reasons: r.reasons,
  };
}

function dashboardFromIssues(issues, { projectKey = null, demo = false, absentAccountIds = [], now = null, onLeaveAccountIds = [], leavingAccountIds = [], truncated = false } = {}) {
  // Demo dates sit on exact day boundaries: scoring must use the exact
  // build instant (as the Rovo demo paths do) or due-soon brackets flip
  // a millisecond later and UI/Rovo numbers diverge (16% vs 17%).
  const context = { ...contextFor(issues, absentAccountIds, { onLeaveAccountIds, leavingAccountIds }), ...(now ? { now } : {}) };
  const ranked = rankIssues(issues, context);
  const names = displayNamesOf(issues);
  if (demo) for (const p of DEMO_PEOPLE) names[p.accountId] = p.displayName;
  const demoStatus = Object.fromEntries(
    DEMO_PEOPLE.filter((p) => p.status).map((p) => [p.accountId, p.status]),
  );
  const statusOf = (accountId, openIssues) => {
    const tags = [];
    if (demo && demoStatus[accountId]) tags.push(demoStatus[accountId]);
    else if ((absentAccountIds ?? []).includes(accountId)) tags.push('Away');
    if (openIssues >= 10) tags.push('High load');
    return tags;
  };
  // One shared calculation (incl. Unassigned) — identical to Rovo's number,
  // integer shares always sum to exactly 100%.
  const people = riskShares(issues, context).map((r) => ({
    accountId: r.accountId,
    displayName: r.accountId === UNASSIGNED_ID ? 'Unassigned' : (names[r.accountId] ?? r.accountId),
    openIssues: r.openIssues,
    riskShare: r.riskShare,
    statusTags: statusOf(r.accountId, r.openIssues),
  }));
  return {
    projectKey,
    demo,
    truncated,
    truncationNote: scanTruncationNote(issues.length, truncated),
    totalOpen: issues.length,
    counts: summarize(ranked),
    // Cover candidates for the highest-risk rows (all demo rows; capped
    // for large live sites so function time stays predictable).
    scannedAt: (now ?? new Date()).toISOString(),
    rows: ranked.map((r, i) => ({
      ...dashboardRow(r),
      assigneeId: r.issue.assignee?.accountId ?? null,
      dueDate: r.issue.dueDate ? String(r.issue.dueDate).slice(0, 10) : null,
      soleOwner: isSoleOwner(r.issue),
      noDocumentedBackup: !hasDocumentedBackup(r.issue),
      evidence: evidenceLedger(r.issue, r, { scanned: issues.length, truncated, scannedAt: (now ?? new Date()).toISOString() }),
      ownerStatusTags: statusOf(
        r.issue.assignee?.accountId ?? UNASSIGNED_ID,
        people.find((p) => p.accountId === (r.issue.assignee?.accountId ?? UNASSIGNED_ID))?.openIssues ?? 0,
      ),
      projectKey: r.issue.projectKey ?? null,
      cover:
        demo || i < 25
          ? suggestCover(r.issue, issues, { ...context, displayNames: names })
          : [],
      simulations:
        demo || i < 25
          ? suggestCover(r.issue, issues, { ...context, displayNames: names })
              .slice(0, 2)
              .map((c) => simulateCover(r.issue, c, context))
          : [],
    })),
    people,
  };
}

async function buildDashboard(projectKey) {
  if (String(projectKey ?? '').trim().toUpperCase() === 'DEMO') return buildDemoDashboard();
  const { issues, truncated } = await fetchOpenIssues(projectKey);
  return dashboardFromIssues(issues, { projectKey: projectKey ?? null, truncated });
}

/** One-click demo data: bundled sample set, no Jira data required. */
function buildDemoDashboard() {
  const now = new Date();
  const issues = buildDemoIssues(now);
  return dashboardFromIssues(issues, {
    projectKey: 'DEMO',
    demo: true,
    absentAccountIds: demoContext(now).absentAccountIds,
    onLeaveAccountIds: demoContext(now).onLeaveAccountIds,
    leavingAccountIds: demoContext(now).leavingAccountIds,
    now,
  });
}

function demoIssueRisk(issueKey) {
  const now = new Date();
  const issues = buildDemoIssues(now);
  const issue = issues.find((i) => i.key === String(issueKey).trim().toUpperCase());
  if (!issue) return null;
  const context = demoScoringContext(issues, now);
  const scored = scoreIssue(issue, context);
  const names = displayNamesOf(issues);
  for (const p of DEMO_PEOPLE) names[p.accountId] = p.displayName;
  const cover = suggestCover(issue, issues, { ...context, displayNames: names });
  return { issue, scored, cover, demo: true, now };
}

async function buildIssueRisk(issueKey) {
  const issue = await fetchIssue(issueKey);
  const { issues: siblings, truncated } = await fetchOpenIssues(issue.projectKey);
  const context = contextFor(siblings);
  const scored = scoreIssue(issue, context);
  const cover = suggestCover(issue, siblings, {
    ...context,
    displayNames: displayNamesOf(siblings),
  });
  return { issue, scored, cover, context, scanned: siblings.length, truncated, truncationNote: scanTruncationNote(siblings.length, truncated) };
}

async function generateBrief(issueKey, awayNote) {
  if (isDemoIssueKey(issueKey)) {
    const demo = demoIssueRisk(issueKey);
    if (!demo) throw new Error(`Demo issue ${issueKey} not found.`);
    const owner = DEMO_PEOPLE.find((p) => p.accountId === demo.issue.assignee?.accountId);
    const brief = buildHandoverBrief(demo.issue, demo.scored, {
      now: demo.now,
      linkedIssues: demo.issue.linkedIssues,
      relatedDocs: demoRelatedDocs(demo.issue.key),
      coverSuggestions: demo.cover,
      demoPreview: true,
      ownerStatus: owner?.statusKind ?? null,
      awayNote:
        awayNote ??
        (owner?.statusKind === 'leaving'
          ? 'Leaving the team — demo data'
          : owner?.statusKind === 'onLeave'
            ? 'On leave — demo data'
            : 'Demo data'),
    });
    return { ...demo, brief };
  }
  const { issue, scored, cover } = await buildIssueRisk(issueKey);
  const brief = buildHandoverBrief(issue, scored, {
    linkedIssues: issue.linkedIssues,
    coverSuggestions: cover,
    awayNote,
    postedBy: await currentUserName(),
  });
  return { issue, scored, cover, brief };
}

async function postBriefComment(issueKey, briefMarkdown) {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body: markdownToAdf(briefMarkdown) }),
  });
  const comment = await jiraJson(response, `comment on ${issueKey}`);
  return comment.id;
}

// ---- UI Kit resolver -------------------------------------------------------

const resolver = new Resolver();

resolver.define('getRiskDashboard', async ({ payload }) => {
  return buildDashboard(payload?.projectKey);
});

resolver.define('getDemoDashboard', async () => buildDemoDashboard());

resolver.define('generateDemoBrief', async ({ payload }) => {
  const { brief, scored, cover } = await generateBrief(payload?.issueKey, payload?.awayNote);
  return { issueKey: payload?.issueKey, brief, score: scored.score, level: scored.level, cover, demo: true };
});

resolver.define('getIssueRisk', async ({ payload, context }) => {
  const issueKey = payload?.issueKey ?? context?.extension?.issue?.key;
  if (!issueKey) throw new Error('No issue in context.');
  const { issue, scored, cover, context: scoringContext, scanned, truncated, truncationNote } = await buildIssueRisk(issueKey);
  return {
    truncationNote,
    key: issue.key,
    summary: issue.summary,
    assigneeName: issue.assignee?.displayName ?? 'Unassigned',
    score: scored.score,
    rawScore: scored.rawScore,
    whyTitle: scoreHeading(issue.key, scored),
    level: scored.level,
    reasons: scored.reasons,
    cover,
    simulations: cover.slice(0, 2).map((c) => simulateCover(issue, c, scoringContext)),
    evidence: evidenceLedger(issue, scored, { scanned, truncated, scannedAt: new Date().toISOString() }),
  };
});

resolver.define('generateBrief', async ({ payload, context }) => {
  const issueKey = payload?.issueKey ?? context?.extension?.issue?.key;
  if (!issueKey) throw new Error('No issue in context.');
  const { brief } = await generateBrief(issueKey, payload?.awayNote);
  return { issueKey, brief };
});

resolver.define('postBrief', async ({ payload, context }) => {
  const issueKey = payload?.issueKey ?? context?.extension?.issue?.key;
  if (!issueKey) throw new Error('No issue in context.');
  const { brief } = await generateBrief(issueKey, payload?.awayNote);
  const commentId = await postBriefComment(issueKey, brief);
  return { issueKey, commentId, brief };
});

const handler = resolver.getDefinitions();

// ---- Rovo answer helpers ---------------------------------------------------
// Every absence/risk answer ends with a named cover candidate (from
// cover.js) and a concrete next-step offer the user may accept or ignore —
// data returned here so the agent is constrained to tool evidence.

function topCoverCandidate(issues, ranked, context, awayAccountId) {
  const names = displayNamesOf(issues);
  for (const p of DEMO_PEOPLE) names[p.accountId] = p.displayName;
  const ctx = {
    ...context,
    absentAccountIds: [...(context.absentAccountIds ?? []), awayAccountId].filter(Boolean),
    displayNames: names,
  };
  const agg = new Map();
  for (const r of ranked.slice(0, 3)) {
    for (const c of suggestCover(r.issue, issues, ctx)) {
      const entry = agg.get(c.accountId) ?? { ...c, totalScore: 0, forIssues: [] };
      entry.totalScore += c.score;
      entry.forIssues.push(r.key);
      agg.set(c.accountId, entry);
    }
  }
  const shares = Object.fromEntries(riskShares(issues, context).map((r) => [r.accountId, r.riskShare]));
  const load = openLoadByAccount(issues);
  const best = [...agg.values()].sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      (shares[a.accountId] ?? 0) - (shares[b.accountId] ?? 0) ||
      (load[a.accountId] ?? 0) - (load[b.accountId] ?? 0),
  )[0];
  if (!best) return null;
  const open = load[best.accountId] ?? 0;
  return {
    displayName: best.displayName,
    why: best.why,
    coversIssues: best.forIssues,
    openIssues: open,
    riskSharePercent: shares[best.accountId] ?? 0,
    summary: `${best.displayName} — ${open} open issue${open === 1 ? '' : 's'}, ${shares[best.accountId] ?? 0}% of scanned risk (candidate only; availability and suitability are for a human to confirm)`,
  };
}

function briefOffer(keys) {
  const top = keys.filter(Boolean).slice(0, 2);
  if (top.length === 0) return null;
  return `Want me to draft a handover brief for ${top.join(' or ')} right now?`;
}

// ---- Rovo action handlers --------------------------------------------------
// Payload = the action inputs declared in manifest.yml. Return values are
// read by the agent, so keep them structured and plain-language.

async function actionGetContextRisk(payload) {
  if (payload?.issueKey && isDemoIssueKey(payload.issueKey)) {
    const demo = demoIssueRisk(payload.issueKey);
    if (!demo) return { source: sourceMarker(true), error: `Demo issue ${payload.issueKey} not found.` };
    return {
      source: sourceMarker(true),
      demo: true,
      presentation: DEMO_PRESENTATION,
      reference: `${demo.issue.key} — ${demo.issue.summary}`,
      issueKey: demo.issue.key,
      summary: demo.issue.summary,
      assignee: demo.issue.assignee?.displayName ?? 'Unassigned',
      score: demo.scored.score,
      rawScore: demo.scored.rawScore,
      scoreExplanation: scoreHeading(demo.issue.key, demo.scored),
      level: demo.scored.level,
      reasons: demo.scored.reasons.map((r) => r.message),
      coverCandidates: demo.cover,
      nextStepOffer: briefOffer([demo.issue.key]),
    };
  }
  if (payload?.issueKey) {
    const { issue, scored, cover } = await buildIssueRisk(payload.issueKey);
    return {
      source: sourceMarker(false),
      issueKey: issue.key,
      summary: issue.summary,
      assignee: issue.assignee?.displayName ?? 'Unassigned',
      score: scored.score,
      rawScore: scored.rawScore,
      scoreExplanation: scoreHeading(issue.key, scored),
      level: scored.level,
      reasons: scored.reasons.map((r) => r.message),
      coverCandidates: cover,
      nextStepOffer: briefOffer([issue.key]),
    };
  }
  const dashboard = await buildDashboard(payload?.projectKey);
  return {
    source: sourceMarker(dashboard.demo),
    ...(dashboard.demo ? { demo: true, presentation: DEMO_PRESENTATION } : {}),
    projectKey: dashboard.projectKey,
    ...(dashboard.truncationNote ? { truncationNote: dashboard.truncationNote } : {}),
    totalOpen: dashboard.totalOpen,
    counts: dashboard.counts,
    topRisk: dashboard.rows.slice(0, 10).map((r) => ({
      ...(dashboard.demo ? { reference: `${r.key} — ${r.summary}` } : {}),
      key: r.key,
      summary: r.summary,
      assignee: r.assigneeName,
      score: r.score,
      rawScore: r.rawScore,
      scoreExplanation: scoreHeading(r.key, r),
      level: r.level,
      reasons: r.reasons.map((x) => x.message),
      coverCandidates: (r.cover ?? []).map((c) => c.displayName),
    })),
    people: dashboard.people.slice(0, 10),
    nextStepOffer: briefOffer(dashboard.rows.slice(0, 2).map((r) => r.key)),
  };
}

async function actionGetPersonLoad(payload) {
  const demoPerson =
    findDemoPerson(payload?.displayName) ??
    DEMO_PEOPLE.find((p) => p.accountId === payload?.accountId) ??
    null;
  if (demoPerson || String(payload?.projectKey ?? '').trim().toUpperCase() === 'DEMO') {
    const person = demoPerson ?? findDemoPerson(payload?.displayName);
    if (!person) return { source: sourceMarker(true), error: 'Name a demo person, e.g. Amina Patel, Diego Ramos or George Liu.' };
    const now = new Date();
    const issues = buildDemoIssues(now);
    const impact = absenceImpact(issues, person.accountId, demoScoringContext(issues, now));
    return {
      source: sourceMarker(true),
      demo: true,
      presentation: DEMO_PRESENTATION,
      accountId: person.accountId,
      displayName: person.displayName,
      role: person.role,
      status: person.status ?? null,
      statusKind: person.statusKind ?? null,
      openIssues: impact.openIssues,
      critical: impact.critical,
      high: impact.high,
      riskSharePercent: impact.riskShare,
      coverCandidate: topCoverCandidate(
        issues,
        impact.ranked,
        demoScoringContext(issues, now),
        person.accountId,
      ),
      nextStepOffer: briefOffer(impact.ranked.slice(0, 2).map((r) => r.key)),
      stallsFirst: impact.ranked.slice(0, 10).map((r) => ({
        reference: `${r.key} — ${r.issue.summary}`,
        key: r.key,
        summary: r.issue.summary,
        score: r.score,
        level: r.level,
        reasons: r.reasons.map((x) => x.message),
      })),
    };
  }
  let accountId = payload?.accountId;
  if (!accountId && payload?.displayName) {
    const query = encodeURIComponent(payload.displayName);
    const response = await api
      .asUser()
      .requestJira(route`/rest/api/3/user/search?query=${query}&maxResults=5`);
    const users = await jiraJson(response, 'user search');
    const match =
      users.find(
        (u) => u.displayName?.toLowerCase() === payload.displayName.toLowerCase(),
      ) ?? users[0];
    if (!match) return { error: `No Jira user found matching "${payload.displayName}".` };
    accountId = match.accountId;
  }
  if (!accountId) return { error: 'Provide an accountId or a displayName.' };

  const { issues, truncated } = await fetchOpenIssues(payload?.projectKey);
  const impact = absenceImpact(issues, accountId, contextFor(issues));
  const names = displayNamesOf(issues);
  return {
    source: sourceMarker(false),
    ...(truncated ? { truncationNote: scanTruncationNote(issues.length, true) } : {}),
    accountId,
    displayName: names[accountId] ?? payload?.displayName ?? accountId,
    openIssues: impact.openIssues,
    critical: impact.critical,
    high: impact.high,
    riskSharePercent: impact.riskShare,
    coverCandidate: topCoverCandidate(issues, impact.ranked, contextFor(issues), accountId),
    nextStepOffer: briefOffer(impact.ranked.slice(0, 2).map((r) => r.key)),
    stallsFirst: impact.ranked.slice(0, 10).map((r) => ({
      key: r.key,
      summary: r.issue.summary,
      score: r.score,
      rawScore: r.rawScore,
      scoreExplanation: scoreHeading(r.key, r),
      level: r.level,
      reasons: r.reasons.map((x) => x.message),
    })),
  };
}

async function createBrief(payload) {
  if (!payload?.issueKey) return { error: 'issueKey is required.' };
  if (isDemoIssueKey(payload.issueKey)) {
    const { brief, scored } = await generateBrief(payload.issueKey, payload.awayNote);
    return {
      source: sourceMarker(true),
      demo: true,
      presentation: DEMO_PRESENTATION,
      issueKey: payload.issueKey,
      score: scored.score,
      level: scored.level,
      brief,
      note: `Demo data: this brief is a preview only — nothing was posted to Jira, and no comment exists. On a real issue this action posts the brief as a comment after confirmation, with a footer disclosing it was drafted by Cover Radar and reviewed and posted by the requesting user. State the preview-only semantics explicitly to the user. ${DEMO_PRESENTATION}`,
    };
  }
  const { brief, scored } = await generateBrief(payload.issueKey, payload.awayNote);
  const commentId = await postBriefComment(payload.issueKey, brief);
  return {
    source: sourceMarker(false),
    issueKey: payload.issueKey,
    commentId,
    score: scored.score,
    level: scored.level,
    brief,
    note: 'Brief posted as a comment on the issue. The comment footer discloses it was drafted by Cover Radar and reviewed and posted by the requesting user.',
  };
}

module.exports = { handler, actionGetContextRisk, actionGetPersonLoad, createBrief };
