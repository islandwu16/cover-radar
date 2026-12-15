// Suggest who can cover an issue while its owner is away.
// Explainable on purpose: related-work history first, current load as
// the counterweight, absent people and the owner excluded outright.

/**
 * @param {object} issue the issue needing cover
 * @param {Array<object>} historyIssues other issues (same project/labels)
 * @param {object} [context]
 * @param {Record<string, number>} [context.openLoadByAccount]
 * @param {Set<string>|string[]} [context.absentAccountIds]
 * @param {Record<string, string>} [context.displayNames]
 * @param {number} [context.limit]
 * @returns {Array<{accountId: string, displayName: string, score: number, why: string}>}
 */
function suggestCover(issue, historyIssues, context = {}) {
  const absent = new Set(context.absentAccountIds ?? []);
  const load = context.openLoadByAccount ?? {};
  const names = context.displayNames ?? {};
  const ownerId = issue.assignee?.accountId;
  const issueLabels = new Set(issue.labels ?? []);

  const related = new Map(); // accountId -> {touches, sharedLabels}
  const touch = (accountId, sharedLabelCount) => {
    if (!accountId || accountId === ownerId || absent.has(accountId)) return;
    const entry = related.get(accountId) ?? { touches: 0, sharedLabels: 0 };
    entry.touches += 1;
    entry.sharedLabels += sharedLabelCount;
    related.set(accountId, entry);
  };

  for (const other of historyIssues) {
    if (other.key === issue.key) continue;
    const shared = (other.labels ?? []).filter((l) => issueLabels.has(l)).length;
    const sameProject = issue.projectKey && other.projectKey === issue.projectKey;
    if (!sameProject && shared === 0) continue;
    touch(other.assignee?.accountId, shared);
    for (const id of other.contributorIds ?? []) touch(id, shared);
    for (const c of other.comments ?? []) touch(c.authorId, shared);
  }

  // Contributors on the issue itself already hold context — strongest signal.
  for (const id of issue.contributorIds ?? []) {
    if (!id || id === ownerId || absent.has(id)) continue;
    const entry = related.get(id) ?? { touches: 0, sharedLabels: 0 };
    entry.touches += 3;
    related.set(id, entry);
  }

  const ranked = [...related.entries()]
    .map(([accountId, { touches, sharedLabels }]) => {
      const openLoad = load[accountId] ?? 0;
      const overloaded = openLoad >= 10;
      // Current load is a hard counterweight: an overloaded person must
      // never outrank someone with capacity, however much context they hold.
      const score =
        touches * 10 + sharedLabels * 4 - Math.max(0, openLoad - 5) * 8 - (overloaded ? 100 : 0);
      const bits = [`${touches} related touch${touches === 1 ? '' : 'es'}`];
      if (sharedLabels > 0) bits.push(`${sharedLabels} shared label${sharedLabels === 1 ? '' : 's'}`);
      bits.push(`${openLoad} open issue${openLoad === 1 ? '' : 's'}`);
      if (overloaded) bits.push('overloaded — not recommended');
      return {
        accountId,
        displayName: names[accountId] ?? accountId,
        score,
        overloaded,
        // Structured metrics so the UI can render an aligned table
        // instead of a wrapping sentence; `why` stays for Rovo/briefs.
        touches,
        sharedLabels,
        openIssues: openLoad,
        why: bits.join(' · '),
      };
    })
    .sort((a, b) => Number(a.overloaded) - Number(b.overloaded) || b.score - a.score);
  // Drop overloaded people entirely when anyone with capacity exists;
  // only surface them (flagged) if there is no alternative at all.
  const withCapacity = ranked.filter((c) => !c.overloaded);
  return (withCapacity.length > 0 ? withCapacity : ranked).slice(0, context.limit ?? 3);
}

module.exports = { suggestCover };
