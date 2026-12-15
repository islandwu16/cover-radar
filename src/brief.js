const { dueStatus } = require('./risk');

// Assemble a handover brief a cover person can act on cold.
// Deterministic assembly from Jira fields — no LLM, no invented facts.
// Anything unknown is said out loud ("not recorded") instead of guessed.

/**
 * @param {object} issue
 * @param {object} scored result of scoreIssue()
 * @param {object} [extras]
 * @param {Array<{key: string, summary?: string, statusCategory?: string}>} [extras.linkedIssues]
 * @param {Array<{title: string, url?: string}>} [extras.relatedDocs] Confluence pages
 * @param {Array<{displayName: string, why: string}>} [extras.coverSuggestions]
 * @param {string} [extras.awayNote] e.g. "On leave" / "Leaving the team"
 * @param {string} [extras.ownerStatus] 'onLeave' | 'leaving'
 * @param {string} [extras.postedBy] display name of the human who reviews
 *   and posts; footer discloses AI drafting in the audit trail
 * @param {boolean} [extras.demoPreview] demo brief: preview-only footer
 * @returns {string} markdown brief
 */

// Cold-Start Blind-Spot Check: exactly 3 deterministic verifications the
// cover person should run before starting, derived from blockers, missing
// docs/notes and unknowns. No invented facts.
function blindSpotChecks(issue, scored, extras = {}) {
  const checks = [];
  const blockers = (issue.blockedBy ?? []).filter((b) => b.statusCategory !== 'done');
  for (const b of blockers) checks.push(`Verify blocker ${b.key} is still blocking — check its current status before planning around it.`);
  if (!(extras.relatedDocs ?? []).length) checks.push('No decision doc is linked: confirm the approval rules (who approves what, by when) with a human before acting.');
  if (!(issue.handoverNotes ?? '').trim()) checks.push('No handover notes recorded: confirm the resolution steps and any do-not-change decisions before starting.');
  if (!(issue.description ?? '').trim()) checks.push('Description is empty: confirm scope and acceptance from the reporter/owner context, do not infer it.');
  if (issue.dueDate) checks.push(`Confirm the due date ${String(issue.dueDate).slice(0,10)} is still the real deadline and who it is owed to.`);
  checks.push('Confirm you actually have permission/access for every system and approval this issue touches.');
  checks.push('Confirm cover availability and current load with a human — candidates here are evidence-ranked, not assigned.');
  return [...new Set(checks)].slice(0, 3);
}

function buildHandoverBrief(issue, scored, extras = {}) {
  const lines = [];
  lines.push(`## Cover Packet — ${issue.key}: ${issue.summary ?? '(no summary)'}`);
  lines.push('');
  const owner = issue.assignee?.displayName ?? 'Unassigned';
  lines.push(`**Owner:** ${owner}${extras.awayNote ? ` (${extras.awayNote})` : ''}`);
  const raw = scored.rawScore ?? scored.score;
  lines.push(
    `**Context risk:** ${scored.score}/100 (${scored.level})` +
      (raw > 100 ? ` — ${raw} raw pts, capped at 100` : ''),
  );
  if (issue.dueDate) {
    const due = dueStatus(issue, extras.now ?? new Date());
    lines.push(`**Due:** ${String(issue.dueDate).slice(0, 10)}${due ? ` (${due.label.toLowerCase()})` : ''}`);
  }
  lines.push('');

  lines.push('### Known Facts (evidence)');
  lines.push(`- Issue ${issue.key} in Jira: owner ${owner}, status ${issue.status ?? 'not recorded'}${issue.dueDate ? `, due ${String(issue.dueDate).slice(0,10)}` : ''}.`);
  lines.push('');
  lines.push('### Why this needs cover');
  if (scored.reasons.length === 0) lines.push('- No risk signals detected.');
  for (const r of scored.reasons) lines.push(`- ${r.message}`);
  lines.push('');

  lines.push('### What this is');
  lines.push((issue.description ?? '').trim() || '_Not recorded — ask the owner before they leave._');
  lines.push('');

  lines.push('### Resolution checklist');
  lines.push((issue.handoverNotes ?? '').trim() || '_No handover notes or resolution steps recorded._');
  lines.push('');

  const blockers = (issue.blockedBy ?? []).filter((b) => b.statusCategory !== 'done');
  lines.push('### Blocked by');
  if (blockers.length === 0) lines.push('- Nothing recorded.');
  for (const b of blockers) lines.push(`- ${b.key}${b.summary ? `: ${b.summary}` : ''}`);
  lines.push('');

  const linked = extras.linkedIssues ?? [];
  if (linked.length > 0) {
    lines.push('### Linked work');
    for (const l of linked) lines.push(`- ${l.key}${l.summary ? `: ${l.summary}` : ''}`);
    lines.push('');
  }

  const docs = extras.relatedDocs ?? [];
  lines.push('### Decisions & docs');
  if (docs.length === 0) lines.push('- No related Confluence pages found.');
  for (const d of docs) lines.push(d.url ? `- [${d.title}](${d.url})` : `- ${d.title}`);
  lines.push('');

  const cover = extras.coverSuggestions ?? [];
  lines.push('### Unknowns / Open Questions');
  const unknowns = [];
  if (!(extras.relatedDocs ?? []).length) unknowns.push('No linked decision doc — approval rules not recorded.');
  if (!(issue.handoverNotes ?? '').trim()) unknowns.push('No handover notes — resolution steps unknown.');
  if (!(issue.description ?? '').trim()) unknowns.push('No description — scope not recorded.');
  unknowns.push('Cover availability, permissions and approval eligibility are unknown — confirm with a human.');
  for (const u of unknowns) lines.push(`- ${u}`);
  lines.push('');
  lines.push('### Suggested Cover');
  lines.push('_Candidates from visible related-work history only — availability, permissions and suitability are for a human to confirm; this is not an assignment._');
  if (cover.length === 0) lines.push('- No obvious cover candidate from related-work history — assign explicitly.');
  for (const c of cover) lines.push(`- **${c.displayName}** — ${c.why}`);
  lines.push('');

  lines.push('### Cold-Start Blind-Spot Check');
  lines.push('_Verify these three before starting:_');
  blindSpotChecks(issue, scored, extras).forEach((c, i) => lines.push(`${i + 1}. ${c}`));
  lines.push('');
  lines.push('### First actions for the cover person');
  if (docs.length === 0) {
    lines.push(
      '1. No linked decision doc yet — record the missing rules (who approves what, and by when) in Confluence and link the page here before the owner goes.',
    );
  } else {
    lines.push('1. Read the linked work and docs above; note anything only the owner knows.');
  }
  lines.push('2. Post a status comment here within one working day of taking over.');
  if (extras.ownerStatus === 'onLeave') {
    lines.push('3. If a blocker moves, update this issue the same day so the owner returns to facts, not archaeology.');
  } else {
    // Leaving (or unknown): there is no return — the next owner inherits.
    lines.push('3. If a blocker moves, update this issue the same day so the incoming owner inherits facts, not archaeology.');
  }

  lines.push('');
  lines.push('---');
  lines.push(
    extras.demoPreview
      ? '_Drafted by Cover Radar · demo preview only — nothing was posted to Jira._'
      : `_Drafted by Cover Radar · reviewed and posted by ${extras.postedBy ?? 'the requesting user'}._`,
  );
  return lines.join('\n');
}

module.exports = { buildHandoverBrief, blindSpotChecks };
