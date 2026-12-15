// Cover Radar — bundled one-click demo data.
//
// Judges may install on a blank Atlassian site with no projects or
// issues. This dataset lets the dashboard and the Rovo Handover
// Assistant run immediately, through exactly the same scoring,
// cover-suggestion and brief code as live Jira data. Nothing is
// written to Jira. Dates are generated relative to "now" so the
// stale / overdue / due-soon signals stay true whenever it is loaded.
//
// Scenario (Business Teams): customer support, operations and
// HR-approval teams facing leave and offboarding — approval
// bottlenecks, unclaimed work, and tacit knowledge that was never
// written down.

const DAY_MS = 24 * 60 * 60 * 1000;

const DEMO_PEOPLE = [
  { accountId: 'demo-amina', displayName: 'Amina Patel', role: 'Customer Support Lead — on leave', status: 'On leave', statusKind: 'onLeave' },
  { accountId: 'demo-ben', displayName: 'Ben Carter', role: 'Support Specialist' },
  { accountId: 'demo-chloe', displayName: 'Chloe Nguyen', role: 'Support Specialist' },
  { accountId: 'demo-diego', displayName: 'Diego Ramos', role: 'Operations Manager' },
  { accountId: 'demo-emma', displayName: 'Emma Wilson', role: 'Operations Coordinator' },
  { accountId: 'demo-farah', displayName: 'Farah Khan', role: 'HR Approvals Partner' },
  { accountId: 'demo-george', displayName: 'George Liu', role: 'HR Operations — leaving the company', status: 'Leaving', statusKind: 'leaving' },
  { accountId: 'demo-hana', displayName: 'Hana Kim', role: 'Finance Approver' },
];

const person = (id) => {
  const p = DEMO_PEOPLE.find((x) => x.accountId === id);
  return p ? { accountId: p.accountId, displayName: p.displayName } : null;
};

// People away in the demo window: Amina is on leave, George is leaving.
const DEMO_ABSENT_IDS = ['demo-amina', 'demo-george'];

function buildDemoIssues(now = new Date()) {
  const at = (offsetDays) => new Date(now.getTime() + offsetDays * DAY_MS).toISOString();
  const issue = (fields) => ({
    statusCategory: 'indeterminate',
    statusName: 'In Progress',
    description: '',
    handoverNotes: '',
    labels: [],
    blockedBy: [],
    linkedIssues: [],
    comments: [],
    contributorIds: [],
    ...fields,
  });

  return [
    // ---- Customer support: the lead is on leave --------------------------
    issue({
      key: 'SUPD-101',
      projectKey: 'SUPD',
      summary: 'VIP customer escalation awaiting support-lead approval',
      assignee: person('demo-amina'),
      updatedAt: at(-18),
      dueDate: at(-2),
      labels: ['support', 'escalation', 'approval'],
      blockedBy: [{ key: 'SUPD-104', summary: 'Refund policy exception sign-off', statusCategory: 'indeterminate' }],
      description: 'Waiting on Amina.',
      contributorIds: ['demo-amina'],
    }),
    issue({
      key: 'SUPD-102',
      projectKey: 'SUPD',
      summary: 'Refund exception queue — nobody claimed the weekend tickets',
      assignee: null,
      statusCategory: 'new',
      statusName: 'To Do',
      updatedAt: at(-9),
      dueDate: at(1),
      labels: ['support', 'refunds', 'unclaimed'],
      description: 'Queue.',
      contributorIds: ['demo-ben'],
    }),
    issue({
      key: 'SUPD-103',
      projectKey: 'SUPD',
      summary: 'Update macros for the new returns policy',
      assignee: person('demo-chloe'),
      updatedAt: at(-1),
      dueDate: at(5),
      labels: ['support', 'macros'],
      description:
        'Rewrite the six returns macros to match the policy that took effect this month, then get one peer review before publishing to the help centre.',
      handoverNotes: 'Owner checklist: update all six macros, get peer review, publish, remove old wording.',
      contributorIds: ['demo-chloe', 'demo-ben'],
      comments: [{ authorId: 'demo-ben', createdAt: at(-1) }],
    }),
    issue({
      key: 'SUPD-104',
      projectKey: 'SUPD',
      summary: 'Refund policy exception sign-off',
      assignee: person('demo-hana'),
      updatedAt: at(-12),
      dueDate: at(2),
      labels: ['approval', 'refunds', 'finance'],
      description: 'Finance to confirm the exception threshold.',
      contributorIds: ['demo-hana'],
    }),
    issue({
      key: 'SUPD-105',
      projectKey: 'SUPD',
      summary: 'Knowledge-base article: password reset edge cases',
      assignee: person('demo-ben'),
      updatedAt: at(-3),
      dueDate: at(6),
      labels: ['support', 'knowledge-base'],
      description:
        'Document the three password-reset edge cases that keep reaching tier 2, with screenshots and the exact wording agents should use with customers.',
      handoverNotes: 'Resolution steps: publish the article, link it from the tier-1 runbook.',
      contributorIds: ['demo-ben', 'demo-chloe'],
    }),
    issue({
      key: 'SUPD-106',
      projectKey: 'SUPD',
      summary: 'Churn-risk account check-in calls',
      assignee: person('demo-amina'),
      updatedAt: at(-15),
      dueDate: at(3),
      labels: ['support', 'retention'],
      description: 'Call the list.',
      contributorIds: ['demo-amina'],
    }),

    // ---- Operations: one overloaded manager ------------------------------
    issue({
      key: 'OPSD-201',
      projectKey: 'OPSD',
      summary: 'Vendor access renewal blocked on security review',
      assignee: person('demo-diego'),
      updatedAt: at(-16),
      dueDate: at(-4),
      labels: ['operations', 'vendor', 'approval'],
      blockedBy: [{ key: 'OPSD-205', summary: 'Security questionnaire from vendor', statusCategory: 'indeterminate' }],
      description: 'Renewal.',
      contributorIds: ['demo-diego'],
    }),
    issue({
      key: 'OPSD-202',
      projectKey: 'OPSD',
      summary: 'Office move: confirm network drop locations',
      assignee: person('demo-diego'),
      updatedAt: at(-8),
      dueDate: at(4),
      labels: ['operations', 'office-move'],
      description: 'Walk the floor with facilities and mark every network drop on the plan before the fit-out crew arrives next week.',
      contributorIds: ['demo-diego', 'demo-emma'],
    }),
    issue({
      key: 'OPSD-203',
      projectKey: 'OPSD',
      summary: 'Quarterly asset audit — laptops unaccounted for',
      assignee: person('demo-diego'),
      updatedAt: at(-22),
      dueDate: at(-1),
      labels: ['operations', 'assets'],
      description: 'Find them.',
      contributorIds: ['demo-diego'],
    }),
    issue({
      key: 'OPSD-204',
      projectKey: 'OPSD',
      summary: 'Onboard new courier supplier',
      assignee: person('demo-emma'),
      updatedAt: at(-2),
      dueDate: at(7),
      labels: ['operations', 'vendor'],
      description:
        'Collect insurance certificates, agree the rate card and set up the supplier in the purchasing system so teams can book collections.',
      handoverNotes: 'Owner checklist: activate supplier in purchasing system, share rate card with office managers.',
      contributorIds: ['demo-emma', 'demo-diego'],
    }),
    issue({
      key: 'OPSD-205',
      projectKey: 'OPSD',
      summary: 'Security questionnaire from vendor',
      assignee: null,
      statusCategory: 'new',
      statusName: 'To Do',
      updatedAt: at(-11),
      labels: ['operations', 'vendor', 'unclaimed'],
      description: '',
      contributorIds: [],
    }),
    // Diego's long tail — this is what makes the overload signal fire.
    ...[
      ['OPSD-206', 'Approve travel bookings for the sales offsite', -5, 6],
      ['OPSD-207', 'Reconcile courier invoices', -6, 8],
      ['OPSD-208', 'Renew parking permits', -4, 9],
      ['OPSD-209', 'Check fire-drill roster for new floor', -7, 5],
      ['OPSD-210', 'Order replacement headsets for support team', -3, 6],
      ['OPSD-211', 'Confirm cleaning contract extension', -9, 10],
      ['OPSD-212', 'Update emergency contact list', -13, 4],
      ['OPSD-213', 'Book meeting rooms for planning week', -2, 12],
    ].map(([key, summary, updated, due]) =>
      issue({
        key,
        projectKey: 'OPSD',
        summary,
        assignee: person('demo-diego'),
        updatedAt: at(updated),
        dueDate: at(due),
        labels: ['operations'],
        description: 'Routine operations task owned by the operations manager.',
        contributorIds: ['demo-diego', 'demo-emma'],
      }),
    ),

    // ---- HR approvals: the approver is leaving ---------------------------
    issue({
      key: 'HRD-301',
      projectKey: 'HRD',
      summary: 'Payroll exception approvals for this month',
      assignee: person('demo-george'),
      updatedAt: at(-24),
      dueDate: at(1),
      labels: ['hr', 'payroll', 'approval'],
      blockedBy: [{ key: 'HRD-304', summary: 'Overtime report from team leads', statusCategory: 'indeterminate' }],
      description: 'George knows the exceptions.',
      contributorIds: ['demo-george'],
    }),
    issue({
      key: 'HRD-302',
      projectKey: 'HRD',
      summary: 'Relocation package approval — new hire starting Monday',
      assignee: person('demo-farah'),
      updatedAt: at(-10),
      dueDate: at(2),
      labels: ['hr', 'approval', 'onboarding'],
      description: 'Needs Farah and finance.',
      contributorIds: ['demo-farah'],
    }),
    issue({
      key: 'HRD-303',
      projectKey: 'HRD',
      summary: 'Document the parental-leave approval checklist',
      assignee: person('demo-george'),
      updatedAt: at(-20),
      labels: ['hr', 'documentation'],
      description: 'In my head.',
      contributorIds: ['demo-george'],
    }),
    issue({
      key: 'HRD-304',
      projectKey: 'HRD',
      summary: 'Overtime report from team leads',
      assignee: null,
      statusCategory: 'new',
      statusName: 'To Do',
      updatedAt: at(-6),
      dueDate: at(0),
      labels: ['hr', 'payroll', 'unclaimed'],
      description: '',
      contributorIds: [],
    }),
    issue({
      key: 'HRD-305',
      projectKey: 'HRD',
      summary: 'Publish updated leave policy FAQ',
      assignee: person('demo-farah'),
      updatedAt: at(-1),
      dueDate: at(4),
      labels: ['hr', 'documentation'],
      description:
        'Turn the approved leave-policy changes into a plain-language FAQ, check it with legal, and publish it on the people portal.',
      handoverNotes: 'Resolution steps: publish FAQ on the people portal, announce in the HR newsletter.',
      contributorIds: ['demo-farah', 'demo-hana'],
      comments: [{ authorId: 'demo-hana', createdAt: at(-1) }],
    }),
    issue({
      key: 'HRD-306',
      projectKey: 'HRD',
      summary: 'Exit-interview notes handover',
      assignee: person('demo-george'),
      updatedAt: at(-14),
      dueDate: at(3),
      labels: ['hr', 'offboarding'],
      description: 'Notes somewhere.',
      contributorIds: ['demo-george'],
    }),
  ];
}

function demoContext(now = new Date()) {
  return {
    now,
    absentAccountIds: [...DEMO_ABSENT_IDS],
    onLeaveAccountIds: DEMO_PEOPLE.filter((p) => p.statusKind === 'onLeave').map((p) => p.accountId),
    leavingAccountIds: DEMO_PEOPLE.filter((p) => p.statusKind === 'leaving').map((p) => p.accountId),
  };
}

function findDemoPerson(displayName) {
  if (!displayName) return null;
  const wanted = String(displayName).trim().toLowerCase();
  return (
    DEMO_PEOPLE.find((p) => p.displayName.toLowerCase() === wanted) ??
    DEMO_PEOPLE.find((p) => p.displayName.toLowerCase().includes(wanted)) ??
    null
  );
}

const isDemoIssueKey = (key) => /^(SUPD|OPSD|HRD)-\d+$/.test(String(key ?? '').trim().toUpperCase());

// Demo issues and people exist only in this bundled dataset, not in Jira.
// Rovo must never turn them into /browse/ URLs, links, or @mentions —
// those render as broken "Can't find link" chips. Plain key + title only.
// (Real Jira issues from live scans may be linked normally.)
const DEMO_PRESENTATION =
  'Demo data presentation: refer to demo issues by key and title as plain text only ' +
  '(e.g. "SUPD-101 — VIP customer escalation awaiting support-lead approval"). ' +
  'Demo issues do not exist in Jira: never construct /browse/ URLs, hyperlinks, or ' +
  '@mentions for demo issues or demo people. Real Jira issues may be linked normally.';

// Seeded Confluence-style decision docs so demo briefs show linked
// decisions instead of an empty state. Titles only — demo docs do not
// exist on the judge's site, so no URLs are ever constructed for them.
const DEMO_RELATED_DOCS = {
  'HRD-301': [
    { title: 'Payroll exception policy (Confluence)' },
    { title: 'Payroll close calendar and approval deadlines (Confluence)' },
  ],
  'SUPD-101': [
    { title: 'VIP Escalation Playbook (Confluence)' },
    { title: 'Refund policy exceptions — decision log (Confluence)' },
  ],
  'SUPD-106': [{ title: 'Churn-risk save playbook (Confluence)' }],
};
const DEMO_DOCS_BY_PROJECT = {
  SUPD: [{ title: 'Support queue handover rota (Confluence)' }],
  OPSD: [{ title: 'Vendor and office operations handbook (Confluence)' }],
  HRD: [{ title: 'HR approvals delegation matrix (Confluence)' }],
};

function demoRelatedDocs(issueKey) {
  const key = String(issueKey ?? '').trim().toUpperCase();
  return DEMO_RELATED_DOCS[key] ?? DEMO_DOCS_BY_PROJECT[key.split('-')[0]] ?? [];
}

module.exports = {
  DEMO_PEOPLE,
  DEMO_ABSENT_IDS,
  DEMO_PRESENTATION,
  demoRelatedDocs,
  buildDemoIssues,
  demoContext,
  findDemoPerson,
  isDemoIssueKey,
};
