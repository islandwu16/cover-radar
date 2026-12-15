import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adfToText,
  buildOpenIssuesJql,
  mapIssue,
  mapSearchPage,
  openLoadByAccount,
  displayNamesOf,
  markdownToAdf,
  sourceMarker,
} from '../src/jira.js';
import { scoreIssue } from '../src/risk.js';

// A realistic Jira Cloud REST v3 issue, as enhanced search returns it.
const rawIssue = {
  key: 'OPS-42',
  fields: {
    summary: 'Renew vendor contract',
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    assignee: { accountId: 'acc-maya', displayName: 'Maya Chen' },
    reporter: { accountId: 'acc-leo', displayName: 'Leo Park' },
    updated: '2026-11-20T09:00:00.000+0800',
    duedate: '2026-12-10',
    labels: ['vendor', 'finance'],
    project: { key: 'OPS' },
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Contract renews automatically unless ' },
            { type: 'text', text: 'legal signs off', marks: [{ type: 'strong' }] },
            { type: 'text', text: ' before the deadline.' },
          ],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Ask Maya for the redline history.' }],
        },
      ],
    },
    issuelinks: [
      {
        type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        inwardIssue: {
          key: 'OPS-40',
          fields: {
            summary: 'Legal review',
            status: { name: 'To Do', statusCategory: { key: 'new' } },
          },
        },
      },
      {
        type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
        outwardIssue: {
          key: 'OPS-50',
          fields: {
            summary: 'Pay invoice',
            status: { name: 'Done', statusCategory: { key: 'done' } },
          },
        },
      },
      {
        type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
        inwardIssue: {
          key: 'OPS-41',
          fields: {
            summary: 'Budget check',
            status: { name: 'Done', statusCategory: { key: 'done' } },
          },
        },
      },
    ],
    comment: {
      comments: [
        { author: { accountId: 'acc-maya' }, created: '2026-11-20T09:05:00.000+0800' },
        { author: { accountId: 'acc-sam' }, created: '2026-11-21T10:00:00.000+0800' },
      ],
    },
  },
};

test('mapIssue maps core fields, ADF description, and blockers', () => {
  const issue = mapIssue(rawIssue);
  assert.equal(issue.key, 'OPS-42');
  assert.equal(issue.statusCategory, 'indeterminate');
  assert.equal(issue.assignee.displayName, 'Maya Chen');
  assert.equal(issue.projectKey, 'OPS');
  assert.match(issue.description, /legal signs off/);
  assert.match(issue.description, /redline history/);
  // Only the inward "is blocked by" link counts as a blocker.
  assert.deepEqual(issue.blockedBy.map((b) => b.key), ['OPS-40']);
  assert.equal(issue.linkedIssues.length, 3);
  assert.deepEqual(
    [...issue.contributorIds].sort(),
    ['acc-leo', 'acc-maya', 'acc-sam'],
  );
});

test('mapIssue tolerates unassigned, missing description, done status', () => {
  const issue = mapIssue({
    key: 'OPS-7',
    fields: {
      summary: 'Old ticket',
      status: { name: 'Done', statusCategory: { key: 'done' } },
      assignee: null,
      description: null,
    },
  });
  assert.equal(issue.assignee, null);
  assert.equal(issue.description, '');
  assert.equal(scoreIssue(issue).level, 'done');
});

test('mapped issue feeds risk scoring end to end', () => {
  const issue = mapIssue(rawIssue);
  const scored = scoreIssue(issue, { now: new Date('2026-12-12T00:00:00Z') });
  const codes = scored.reasons.map((r) => r.code);
  assert.ok(codes.includes('stale'), codes.join(','));
  assert.ok(codes.includes('overdue'), codes.join(','));
  assert.ok(codes.includes('blocked'), codes.join(','));
  assert.ok(scored.score >= 40);
});

test('buildOpenIssuesJql scopes valid keys and drops injection attempts', () => {
  assert.match(buildOpenIssuesJql('ops'), /project = "OPS"/);
  assert.doesNotMatch(buildOpenIssuesJql('OPS" OR project = "X'), /OR project/);
  assert.doesNotMatch(buildOpenIssuesJql(''), /project/);
  assert.match(buildOpenIssuesJql(undefined), /statusCategory != Done/);
});

test('mapSearchPage carries the pagination cursor only when not last', () => {
  const page = mapSearchPage({ issues: [rawIssue], nextPageToken: 'tok-2', isLast: false });
  assert.equal(page.issues[0].key, 'OPS-42');
  assert.equal(page.nextPageToken, 'tok-2');
  const last = mapSearchPage({ issues: [], nextPageToken: 'tok-3', isLast: true });
  assert.equal(last.nextPageToken, undefined);
});

test('openLoadByAccount and displayNamesOf aggregate people', () => {
  const issues = [
    mapIssue(rawIssue),
    mapIssue({
      key: 'OPS-43',
      fields: {
        summary: 'Second',
        status: { name: 'To Do', statusCategory: { key: 'new' } },
        assignee: { accountId: 'acc-maya', displayName: 'Maya Chen' },
      },
    }),
    mapIssue({
      key: 'OPS-44',
      fields: {
        summary: 'Finished',
        status: { name: 'Done', statusCategory: { key: 'done' } },
        assignee: { accountId: 'acc-maya', displayName: 'Maya Chen' },
      },
    }),
  ];
  assert.equal(openLoadByAccount(issues)['acc-maya'], 2);
  assert.equal(displayNamesOf(issues)['acc-leo'], 'Leo Park');
});

test('adfToText flattens mentions, breaks, and nested lists', () => {
  const text = adfToText({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'mention', attrs: { text: '@Maya' } },
          { type: 'text', text: ' please check' },
          { type: 'hardBreak' },
          { type: 'text', text: 'the annex.' },
        ],
      },
    ],
  });
  assert.match(text, /@Maya please check\nthe annex\./);
  assert.equal(adfToText(null), '');
  assert.equal(adfToText('plain'), 'plain');
});

test('markdownToAdf converts the brief constructs to valid ADF', () => {
  const adf = markdownToAdf(
    [
      '## Handover brief — OPS-42: Renew',
      '',
      '**Owner:** Maya Chen',
      '',
      '### Why this needs cover',
      '- Blocked by OPS-40.',
      '- See [the decision](https://example.atlassian.net/wiki/x)',
      '',
      '1. Read the docs.',
      '2. Post a status comment.',
      '',
      '_No handover notes or resolution steps recorded._',
    ].join('\n'),
  );
  assert.equal(adf.type, 'doc');
  const types = adf.content.map((n) => n.type);
  assert.deepEqual(types, [
    'heading',
    'paragraph',
    'heading',
    'bulletList',
    'orderedList',
    'paragraph',
  ]);
  assert.equal(adf.content[0].attrs.level, 2);
  const ownerPara = adf.content[1].content;
  assert.equal(ownerPara[0].marks[0].type, 'strong');
  const linkItem = adf.content[3].content[1].content[0].content;
  assert.equal(linkItem[1].marks[0].type, 'link');
  assert.equal(adf.content[5].content[0].marks[0].type, 'em');
});

test('sourceMarker labels demo vs live tool results explicitly', () => {
  assert.equal(sourceMarker(true), 'DEMO');
  assert.equal(sourceMarker(false), 'LIVE');
  assert.equal(sourceMarker(undefined), 'LIVE');
});
