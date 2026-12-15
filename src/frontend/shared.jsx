import React from 'react';
import { DynamicTable, Lozenge, Stack, Strong, Text } from '@forge/react';

const LEVEL_APPEARANCE = {
  critical: 'removed',
  high: 'moved',
  watch: 'inprogress',
  healthy: 'success',
  done: 'default',
};

export function RiskLozenge({ score, level }) {
  return (
    <Lozenge appearance={LEVEL_APPEARANCE[level] ?? 'default'}>
      {`${score}/100 ${level}`}
    </Lozenge>
  );
}

// Aligned table: every signal with its +X contribution and a bar scaled
// to the raw total, plus a total row — listed points sum exactly to the
// raw score (cap explained in the Why? heading when raw > 100).
export function ReasonList({ reasons, rawScore, score }) {
  if (!reasons?.length) return <Text>No risk signals detected.</Text>;
  const raw = rawScore ?? reasons.reduce((sum, r) => sum + r.points, 0);
  const bar = (points) => '█'.repeat(Math.max(1, Math.round((points / Math.max(raw, 1)) * 20)));
  return (
    <Stack space="space.100">
      <DynamicTable
        caption="Risk reasons"
        isFixedSize
        head={{
          cells: [
            { key: 'reason', content: 'Signal (proxy, inferred from Jira data)', width: 55 },
            { key: 'bar', content: 'Contribution', width: 30 },
            { key: 'points', content: 'Points', width: 15 },
          ],
        }}
        rows={[
          ...reasons.map((r) => ({
            key: r.code,
            cells: [
              { key: 'reason', content: <Text>{r.message}</Text> },
              { key: 'bar', content: <Text>{bar(r.points)}</Text> },
              { key: 'points', content: <Text>{`+${r.points}`}</Text> },
            ],
          })),
          {
            key: 'total',
            cells: [
              { key: 'reason', content: <Text>{raw > 100 ? `Total ${raw} raw pts, capped at ${score ?? 100}/100` : `Total ${raw}/100`}</Text> },
              { key: 'bar', content: <Text>{bar(raw)}</Text> },
              { key: 'points', content: <Text>{`=${raw}`}</Text> },
            ],
          },
        ]}
      />
    </Stack>
  );
}

// Aligned table like "Who holds the risk?": name and metrics each get a
// column instead of dropping onto the next line mid-sentence.
export function CoverList({ cover }) {
  if (!cover?.length) {
    return <Text>No obvious cover candidate from related-work history — assign explicitly.</Text>;
  }
  return (
    <Stack space="space.100">
    <Text>Cover candidates from visible related-work history (not an assignment; overloaded and away people excluded; availability and suitability are for a human to confirm):</Text>
    <DynamicTable
      caption="Cover candidates"
      isFixedSize
      head={{
        cells: [
          { key: 'person', content: 'Person', width: 34 },
          { key: 'touches', content: 'Related touches', width: 22 },
          { key: 'labels', content: 'Shared labels', width: 20 },
          { key: 'open', content: 'Open work', width: 24 },
        ],
      }}
      rows={cover.map((c) => ({
        key: c.accountId,
        cells: [
          { key: 'person', content: <Text>{c.displayName}</Text> },
          { key: 'touches', content: <Text>{String(c.touches ?? '—')}</Text> },
          { key: 'labels', content: <Text>{String(c.sharedLabels ?? '—')}</Text> },
          {
            key: 'open',
            content: (
              <Text>
                {`${c.openIssues ?? '—'} open issue${c.openIssues === 1 ? '' : 's'}${
                  c.overloaded ? ' (overloaded — not recommended)' : ''
                }`}
              </Text>
            ),
          },
        ],
      }))}
    />
    </Stack>
  );
}

// Cover what-if: hypothetical plan rehearsed in memory, before→after
// for up to two candidates side by side. Nothing written to Jira.
export function WhatIfList({ simulations }) {
  if (!simulations?.length) return null;
  return (
    <Stack space="space.100">
      <Text><Strong>Cover what-if (hypothetical plan — nothing written to Jira; availability and eligibility unknown):</Strong></Text>
      <DynamicTable caption="Cover simulation" isFixedSize
        head={{ cells: [
          { key: 'cand', content: 'If cover is', width: 25 },
          { key: 'risk', content: 'Risk before → after', width: 25 },
          { key: 'load', content: 'Their load after', width: 20 },
          { key: 'left', content: 'Still unresolved', width: 30 },
        ] }}
        rows={simulations.map((s) => ({
          key: s.accountId,
          cells: [
            { key: 'cand', content: <Text>{s.displayName}</Text> },
            { key: 'risk', content: <Text>{`${s.before}/100 → ${s.after}/100 (${s.delta})`}</Text> },
            { key: 'load', content: <Text>{`${s.loadAfter} open${s.overloadWarning ? ' — overload warning' : ''}`}</Text> },
            { key: 'left', content: <Text>{s.unresolved.length ? s.unresolved.map((r) => r.code).join(', ') : 'none'}</Text> },
          ],
        }))} />
    </Stack>
  );
}

export function EvidenceLedger({ evidence }) {
  if (!evidence) return null;
  const block = (title, lines) => (
    <Stack space="space.050">
      <Text><Strong>{title}</Strong></Text>
      {(lines ?? []).map((l, i) => <Text key={i}>{`• ${l}`}</Text>)}
    </Stack>
  );
  return (
    <Stack space="space.100">
      <Text><Strong>Evidence ledger</Strong></Text>
      {block('Observed (in Jira)', evidence.observed)}
      {block('Inferred (proxy signals)', evidence.inferred)}
      {block('Unknown', evidence.unknown)}
      <Text>{`Coverage: ${evidence.coverage}`}</Text>
    </Stack>
  );
}
