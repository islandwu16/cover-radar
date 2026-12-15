// Cover Radar — Jira issue panel (UI Kit).
// Per-issue context risk with reasons, cover candidates, and one-click
// handover brief: preview first, post as comment only on confirm.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { RiskLozenge, ReasonList, CoverList, WhatIfList, EvidenceLedger } from './shared';

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [brief, setBrief] = useState(null);
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState(false);

  useEffect(() => {
    invoke('getIssueRisk')
      .then(setData)
      .catch((e) => setError(e.message ?? String(e)));
  }, []);

  const previewBrief = () => {
    setBusy(true);
    invoke('generateBrief')
      .then((r) => setBrief(r.brief))
      .catch((e) => setError(e.message ?? String(e)))
      .finally(() => setBusy(false));
  };

  const postBrief = () => {
    setBusy(true);
    invoke('postBrief')
      .then(() => setPosted(true))
      .catch((e) => setError(e.message ?? String(e)))
      .finally(() => setBusy(false));
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="Cover Radar could not load">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!data) return <Spinner label="Scoring context risk" />;

  return (
    <Stack space="space.150">
      <Inline space="space.100">
        <RiskLozenge score={data.score} level={data.level} />
        <Text>{`Owner: ${data.assigneeName}`}</Text>
      </Inline>

      {data.whyTitle && (
        <Text>
          <Strong>{data.whyTitle}</Strong>
        </Text>
      )}
      <ReasonList reasons={data.reasons} rawScore={data.rawScore} score={data.score} />
      {data.truncationNote && (
        <SectionMessage appearance="warning" title="Scan truncated at 300 issues">
          <Text>{data.truncationNote}</Text>
        </SectionMessage>
      )}
      <CoverList cover={data.cover} />
      <WhatIfList simulations={data.simulations} />
      <EvidenceLedger evidence={data.evidence} />

      {!brief && !posted && (
        <Button appearance="primary" isDisabled={busy} onClick={previewBrief}>
          Generate handover brief
        </Button>
      )}

      {brief && !posted && (
        <Stack space="space.100">
          <SectionMessage title="Brief preview — nothing posted yet">
            {brief.split('\n').map((line, i) => (
              <Text key={i}>{line || ' '}</Text>
            ))}
          </SectionMessage>
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy} onClick={postBrief}>
              Post brief as comment
            </Button>
            <Button appearance="subtle" isDisabled={busy} onClick={() => setBrief(null)}>
              Discard
            </Button>
          </Inline>
        </Stack>
      )}

      {posted && (
        <SectionMessage appearance="success" title="Brief posted">
          <Text>The handover brief is now a comment on this issue.</Text>
        </SectionMessage>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
