// Cover Radar — Jira data-mapping layer.
// Pure functions only (no @forge/api import) so the whole layer is
// unit-testable with mocked Jira REST responses. src/index.js does the
// actual requestJira calls and feeds raw JSON through here.
//
// Input: Jira Cloud REST v3 issue objects (enhanced search
// POST /rest/api/3/search/jql, or GET /rest/api/3/issue/{key}).
// Output: the plain issue shape src/risk.js / cover.js / brief.js expect.

/** Fields requested from Jira — everything the core modules read. */
const ISSUE_FIELDS = [
  'summary',
  'status',
  'assignee',
  'reporter',
  'updated',
  'duedate',
  'description',
  'labels',
  'project',
  'issuelinks',
  'comment',
];

/** Escape a value for safe interpolation into a JQL string literal. */
function escapeJql(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * JQL for the radar: open issues, optionally scoped to one project.
 * Project keys are validated to the Jira key charset; anything else is
 * dropped rather than interpolated (no JQL injection via UI/agent input).
 */
function buildOpenIssuesJql(projectKey) {
  const base = 'statusCategory != Done';
  const key = String(projectKey ?? '').trim().toUpperCase();
  if (/^[A-Z][A-Z0-9_]*$/.test(key)) {
    return `project = "${escapeJql(key)}" AND ${base} ORDER BY updated ASC`;
  }
  return `${base} ORDER BY updated ASC`;
}

/** Flatten Atlassian Document Format (ADF) to plain text. */
function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text ?? '';
  const inner = (node.content ?? []).map(adfToText).join('');
  // Block-level nodes get a trailing newline so paragraphs don't fuse.
  if (['paragraph', 'heading', 'listItem', 'blockquote'].includes(node.type)) {
    return `${inner}\n`;
  }
  return inner;
}

function person(raw) {
  if (!raw?.accountId) return null;
  return { accountId: raw.accountId, displayName: raw.displayName ?? raw.accountId };
}

function statusCategoryOf(rawStatus) {
  const key = rawStatus?.statusCategory?.key;
  return key === 'done' || key === 'indeterminate' || key === 'new' ? key : 'indeterminate';
}

/**
 * Map one raw Jira issue to the core shape.
 * Blocked-by: an issuelink whose inwardIssue is present means the linked
 * issue blocks this one when the link type's inward label says so
 * (standard "Blocks" type: inward = "is blocked by").
 */
function mapIssue(raw) {
  const f = raw?.fields ?? {};
  const blockedBy = [];
  const linkedIssues = [];
  for (const link of f.issuelinks ?? []) {
    const inward = link.inwardIssue;
    const outward = link.outwardIssue;
    const other = inward ?? outward;
    if (!other?.key) continue;
    const entry = {
      key: other.key,
      summary: other.fields?.summary,
      statusCategory: statusCategoryOf(other.fields?.status),
    };
    linkedIssues.push(entry);
    const inwardLabel = (link.type?.inward ?? '').toLowerCase();
    if (inward && inwardLabel.includes('blocked by')) blockedBy.push(entry);
  }

  const comments = (f.comment?.comments ?? []).map((c) => ({
    authorId: c.author?.accountId,
    createdAt: c.created,
  }));

  const contributorIds = new Set();
  if (f.reporter?.accountId) contributorIds.add(f.reporter.accountId);
  for (const c of comments) if (c.authorId) contributorIds.add(c.authorId);

  return {
    key: raw?.key,
    summary: f.summary ?? '',
    statusCategory: statusCategoryOf(f.status),
    statusName: f.status?.name,
    assignee: person(f.assignee),
    reporter: person(f.reporter),
    updatedAt: f.updated,
    dueDate: f.duedate,
    description: adfToText(f.description).trim(),
    // Handover notes / resolution steps usually live in a custom field
    // whose id varies per site; until configured, treat as not recorded.
    handoverNotes: '',
    labels: f.labels ?? [],
    projectKey: f.project?.key,
    blockedBy,
    linkedIssues,
    comments,
    contributorIds: [...contributorIds],
  };
}

/** Map an enhanced-search response page; returns issues + next cursor. */
function mapSearchPage(raw) {
  return {
    issues: (raw?.issues ?? []).map(mapIssue),
    nextPageToken: raw?.isLast ? undefined : raw?.nextPageToken,
  };
}

/** Open-issue load per account, for overload scoring and cover ranking. */
function openLoadByAccount(issues) {
  const load = {};
  for (const issue of issues) {
    const id = issue.assignee?.accountId;
    if (id && issue.statusCategory !== 'done') load[id] = (load[id] ?? 0) + 1;
  }
  return load;
}

/** accountId -> displayName for everyone seen in the issue set. */
function displayNamesOf(issues) {
  const names = {};
  const note = (p) => {
    if (p?.accountId && p.displayName) names[p.accountId] = p.displayName;
  };
  for (const issue of issues) {
    note(issue.assignee);
    note(issue.reporter);
  }
  return names;
}

/**
 * Minimal markdown -> ADF for posting the handover brief as a comment.
 * Handles the exact constructs brief.js emits: ##/### headings, - bullets,
 * 1. numbered items, **bold**, [text](url), _italic_, plain paragraphs.
 */
function markdownToAdf(markdown) {
  const inline = (text) => {
    const nodes = [];
    const pattern = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|_[^_]+_)/g;
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index > last) nodes.push({ type: 'text', text: text.slice(last, match.index) });
      const token = match[0];
      if (token.startsWith('**')) {
        nodes.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'strong' }] });
      } else if (token.startsWith('[')) {
        const [, label, href] = token.match(/\[([^\]]+)\]\(([^)]+)\)/);
        nodes.push({ type: 'text', text: label, marks: [{ type: 'link', attrs: { href } }] });
      } else {
        nodes.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'em' }] });
      }
      last = match.index + token.length;
    }
    if (last < text.length) nodes.push({ type: 'text', text: text.slice(last) });
    return nodes.length ? nodes : [{ type: 'text', text: '' }];
  };

  const content = [];
  let list = null;
  const flushList = () => {
    if (list) content.push(list);
    list = null;
  };
  for (const rawLine of String(markdown ?? '').split('\n')) {
    const line = rawLine.trimEnd();
    const heading = line.match(/^(#{2,3})\s+(.*)$/);
    const bullet = line.match(/^-\s+(.*)$/);
    const numbered = line.match(/^\d+\.\s+(.*)$/);
    if (heading) {
      flushList();
      content.push({
        type: 'heading',
        attrs: { level: heading[1].length },
        content: inline(heading[2]),
      });
    } else if (bullet || numbered) {
      const type = bullet ? 'bulletList' : 'orderedList';
      if (!list || list.type !== type) {
        flushList();
        list = { type, content: [] };
      }
      list.content.push({
        type: 'listItem',
        content: [{ type: 'paragraph', content: inline((bullet ?? numbered)[1]) }],
      });
    } else if (line.trim()) {
      flushList();
      content.push({ type: 'paragraph', content: inline(line.trim()) });
    } else {
      flushList();
    }
  }
  flushList();
  return { type: 'doc', version: 1, content };
}

/** Plain-language truncation disclosure; null when the scan was complete. */
function scanTruncationNote(scanned, truncated) {
  if (!truncated) return null;
  return `Scanned the first ${scanned} open issues (oldest-updated first) — more exist beyond this slice, so scores and shares cover only what was scanned. Narrow by project key for a complete picture.`;
}

/** Explicit data-source marker carried by every Rovo tool result, so
 * demo data can never be silently mixed with live Jira data. */
function sourceMarker(demo) {
  return demo ? 'DEMO' : 'LIVE';
}

module.exports = { ISSUE_FIELDS, scanTruncationNote, sourceMarker, escapeJql, buildOpenIssuesJql, adfToText, mapIssue, mapSearchPage, openLoadByAccount, displayNamesOf, markdownToAdf };
