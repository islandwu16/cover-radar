// Cover Radar — Jira global page dashboard (UI Kit).
// For customer support, operations and HR-approval teams facing leave
// and offboarding: approval bottlenecks, unclaimed work and tacit
// knowledge in one head. Ranked risk list, cover candidates, brief
// preview, one-click demo data for blank sites, judge test guide.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Inline, Lozenge, Modal, ModalBody, ModalFooter,
  ModalTransition, SectionMessage, Spinner, Stack, Strong, Text, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { RiskLozenge, ReasonList, CoverList, WhatIfList, EvidenceLedger } from './shared';

const JudgeGuide = () => (
  <SectionMessage title="Judge test guide — 90-second demo mainline, works on a blank site">
    <Stack space="space.100">
      <Text>
        1. Demo data is already loaded when you open this page (the button
        reloads it). You get a sample support / operations / HR-approval
        team: the support lead is on leave, the HR approver is leaving, the
        operations manager is overloaded. No Jira projects or issues are
        needed and nothing is written to your site.
      </Text>
      <Text>
        2. Try the Absence what-if bar (pick Amina Patel), then click
        "Why?" on HRD-301: explained risk points, cover candidates, a
        cover simulation (risk 100 to 67), an evidence ledger, and a
        handover-brief preview.
      </Text>
      <Text>
        3. Rovo Cover Assistant: open Rovo Chat, choose Browse Agents,
        enable "Cover Assistant", then ask "Using Cover Radar demo
        data, what stalls while Amina Patel is on leave?" or "Create a
        handover brief for HRD-301". Demo briefs are preview-only; on a real
        issue the brief posts as a comment after your confirmation.
      </Text>
      <Text>
        4. Optional live test: enter a project key (blank = all projects
        you can see) and click "Scan my Jira", then open an issue panel.
      </Text>
    </Stack>
  </SectionMessage>
);

const TAG_APPEARANCE = { 'On leave': 'moved', Leaving: 'removed', 'High load': 'moved', Away: 'moved' };
const StatusTags = ({ tags }) => (
  <Inline space="space.050">
    {(tags ?? []).map((t) => (
      <Lozenge key={t} appearance={TAG_APPEARANCE[t] ?? 'default'}>{t}</Lozenge>
    ))}
  </Inline>
);
const openIssuesLabel = (n) => `${n} open issue${n === 1 ? '' : 's'}`;

const App = () => {
  const [projectKey, setProjectKey] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [expandedKey, setExpandedKey] = useState(null);
  const [brief, setBrief] = useState(null);
  const [briefBusy, setBriefBusy] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [scenarioPerson, setScenarioPerson] = useState(null);
  const [fromDate, setFromDate] = useState(new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)); // collapsed by default; toggle stays discoverable

  const load = (name, payload) => {
    setLoading(true); setError(null); setBrief(null); setExpandedKey(null);
    invoke(name, payload).then(setData)
      .catch((e) => setError(e.message ?? String(e)))
      .finally(() => setLoading(false));
  };
  const loadDemo = () => load('getDemoDashboard', {});
  const scanJira = () => load('getRiskDashboard', { projectKey: projectKey.trim() || undefined });
  useEffect(loadDemo, []); // fresh installs never see an empty screen

  const previewBrief = (row) => {
    setBriefBusy(true);
    invoke(data?.demo ? 'generateDemoBrief' : 'generateBrief', { issueKey: row.key })
      .then((r) => setBrief({ key: row.key, text: r.brief }))
      .catch((e) => setError(e.message ?? String(e)))
      .finally(() => setBriefBusy(false));
  };

  const rows = (data?.rows ?? []).map((row) => ({
    key: row.key,
    cells: [
      { key: 'issue', content: <Text>{`${row.key} — ${row.summary}`}</Text> },
      { key: 'owner', content: (
        <Inline space="space.100">
          <Text>{row.assigneeName}</Text>
          <StatusTags tags={row.ownerStatusTags} />
        </Inline>) },
      { key: 'risk', content: <RiskLozenge score={row.score} level={row.level} /> },
      { key: 'why', content: (
        <Button onClick={() => { setBrief(null); setExpandedKey(row.key); }}>
          Why?
        </Button>) },
    ],
  }));
  const expanded = data?.rows?.find((r) => r.key === expandedKey);
  const scenarioPeople = (data?.people ?? []).filter((p) => p.accountId !== 'unassigned').slice(0, 8);
  const scen = (() => {
    if (!data || !scenarioPerson) return null;
    const owned = data.rows.filter((r) => r.assigneeId === scenarioPerson);
    const dueIn = owned.filter((r) => r.dueDate && r.dueDate >= fromDate && r.dueDate <= toDate);
    const overdue = owned.filter((r) => r.dueDate && r.dueDate < fromDate);
    const earliest = [...owned].filter((r) => r.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.score - a.score)[0]
      ?? [...owned].sort((a, b) => b.score - a.score)[0];
    return { owned, dueIn, overdue, earliest,
      sole: owned.filter((r) => r.soleOwner).length,
      noBackup: owned.filter((r) => r.noDocumentedBackup).length,
      name: scenarioPeople.find((p) => p.accountId === scenarioPerson)?.displayName };
  })();

  return (
    <Stack space="space.200">
      <Text>
        <Strong>Cover Radar</Strong> — for customer support, operations and
        HR-approval teams: on-demand absence-impact analysis — you name who
        might be away, and it shows which approvals and queues carry risk
        signals associated with a possible stall, while there is still time
        to arrange cover. Not a post-departure checklist and not continuous
        monitoring: it scans when you ask. Every risk point is explained in
        plain language.
      </Text>
      <Inline space="space.100">
        <Button appearance="primary" onClick={loadDemo}>Demo Mode: load one-click sample data</Button>
        <Button onClick={() => setShowGuide(!showGuide)}>
          {showGuide ? 'Hide judge test guide' : 'Judge test guide — 90-second demo'}
        </Button>
      </Inline>
      {showGuide && <JudgeGuide />}
      <Inline space="space.100" alignBlock="end">
        <Textfield label="Project key (blank = all projects you can see)"
          value={projectKey} onChange={(e) => setProjectKey(e.target.value)} placeholder="OPS" />
        <Button onClick={scanJira}>Scan my Jira</Button>
      </Inline>
      {loading && <Spinner label="Scanning open issues" />}
      {error && (
        <SectionMessage appearance="error" title="Could not load the radar">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {data && !loading && (
        <Stack space="space.200">
          {data.truncationNote && (
            <SectionMessage appearance="warning" title="Scan truncated at 300 issues">
              <Text>{data.truncationNote}</Text>
            </SectionMessage>
          )}
          {data.demo && (
            <SectionMessage appearance="information" title="Demo data loaded">
              <Text>
                Sample support / operations / HR-approval team. Amina Patel
                (support lead) is on leave and George Liu (HR operations) is
                leaving — watch their approvals and queues light up. Nothing
                was written to your Jira site.
              </Text>
            </SectionMessage>
          )}
          <Stack space="space.100">
            <Text><Strong>Absence what-if</Strong> — Scenario assumption — not detected from a calendar. Pick a person and window:</Text>
            <Inline space="space.050">
              {scenarioPeople.map((p) => (
                <Button key={p.accountId} appearance={scenarioPerson === p.accountId ? 'primary' : 'default'}
                  onClick={() => setScenarioPerson(p.accountId)}>{p.displayName}</Button>
              ))}
            </Inline>
            <Inline space="space.100" alignBlock="end">
              <Textfield label="Absent from (YYYY-MM-DD)" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <Textfield label="Absent to (YYYY-MM-DD)" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </Inline>
            {scen && (
              <SectionMessage appearance="information" title={`If ${scen.name} is away ${fromDate} → ${toDate}`}>
                <Text>{`${scen.dueIn.length} issue(s) due in window · ${scen.overdue.length} already overdue · ${scen.sole} sole-owner · ${scen.noBackup} with no documented backup (inferred) · of ${scen.owned.length} open.`}</Text>
                {scen.earliest && <Text>{`Earliest at-risk: ${scen.earliest.key} — ${scen.earliest.summary}${scen.earliest.dueDate ? ` (due ${scen.earliest.dueDate})` : ''}, risk ${scen.earliest.score}/100.`}</Text>}
              </SectionMessage>
            )}
          </Stack>
          <Inline space="space.100">
            <Lozenge appearance="removed">{`${data.counts.critical} critical`}</Lozenge>
            <Lozenge appearance="moved">{`${data.counts.high} high`}</Lozenge>
            <Lozenge appearance="inprogress">{`${data.counts.watch} watch`}</Lozenge>
            <Lozenge appearance="success">{`${data.counts.healthy} healthy`}</Lozenge>
            <Text>{`${openIssuesLabel(data.totalOpen)} scanned`}</Text>
          </Inline>
          {data.rows.length === 0 ? (
            <SectionMessage title="Nothing to scan yet">
              <Text>
                No open issues found in this Jira site. Click "Demo Mode" above to see Cover Radar on a realistic sample
                team, or check the project key and scan again.
              </Text>
            </SectionMessage>
          ) : (
            <DynamicTable caption="Open issues by context risk" isFixedSize
              head={{ cells: [
                { key: 'issue', content: 'Issue', width: 52 },
                { key: 'owner', content: 'Owner', width: 23 },
                { key: 'risk', content: 'Context risk', width: 15 },
                { key: 'why', content: '', width: 10 },
              ] }}
              rows={rows} rowsPerPage={15} />
          )}
          {/* Why? detail opens as a Modal right in front of the judge —
              never rendered below the table where nobody sees it change. */}
          <ModalTransition>
            {expanded && (
              <Modal
                onClose={() => setExpandedKey(null)}
                title={expanded.whyTitle ?? `Why ${expanded.key} scores ${expanded.score}/100`}
                width="large">
                <ModalBody>
                  <Stack space="space.150">
                    <Text>{`${expanded.key} — ${expanded.summary} · Owner: ${expanded.assigneeName}`}</Text>
                    <ReasonList reasons={expanded.reasons} rawScore={expanded.rawScore} score={expanded.score} />
                    <CoverList cover={expanded.cover} />
                    <WhatIfList simulations={expanded.simulations} />
                    <EvidenceLedger evidence={expanded.evidence} />
                    {brief?.key === expanded.key && (
                      <Stack space="space.050">
                        <Text><Strong>{data.demo ? 'Handover brief preview (demo — preview only, nothing posted to Jira)' : 'Handover brief preview — nothing posted yet'}</Strong></Text>
                        {brief.text.split('\n').map((line, i) => (
                          <Text key={i}>{line || ' '}</Text>
                        ))}
                      </Stack>
                    )}
                  </Stack>
                </ModalBody>
                <ModalFooter>
                  <Inline space="space.100">
                    <Button appearance="primary" isDisabled={briefBusy}
                      onClick={() => previewBrief(expanded)}>
                      {briefBusy ? 'Drafting…' : data.demo ? `Preview demo brief for ${expanded.key} (preview only)` : `Preview handover brief for ${expanded.key}`}
                    </Button>
                    <Button appearance="subtle" onClick={() => setExpandedKey(null)}>
                      Close
                    </Button>
                  </Inline>
                </ModalFooter>
              </Modal>
            )}
          </ModalTransition>
          <Text>
            <Strong>Who holds the risk?</Strong> Share of total context risk
            that stalls if each person is away:
          </Text>
          <DynamicTable caption="Risk share by person" isFixedSize
            head={{ cells: [
              { key: 'person', content: 'Person', width: 40 },
              { key: 'status', content: 'Status', width: 25 },
              { key: 'share', content: 'Risk share', width: 20 },
              { key: 'open', content: 'Open work', width: 15 },
            ] }}
            rows={data.people.map((p) => ({
              key: p.accountId,
              cells: [
                { key: 'person', content: <Text>{p.displayName}</Text> },
                { key: 'status', content: <StatusTags tags={p.statusTags} /> },
                { key: 'share', content: (
                  <Lozenge appearance={p.riskShare >= 40 ? 'removed' : 'default'}>
                    {`${p.riskShare}% of risk`}
                  </Lozenge>) },
                { key: 'open', content: <Text>{openIssuesLabel(p.openIssues)}</Text> },
              ],
            }))} />
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
