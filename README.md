# Cover Radar

*Absence risk and cover planning for Jira*

**On-demand absence-impact analysis: name who might be away, see which
approvals and queues carry risk signals associated with a possible
stall — while there is still time to arrange cover.**

Cover Radar is not an offboarding tool and not continuous
monitoring. It is an Atlassian Forge app for Jira, built for customer
support, operations, and HR & finance approval teams. When you specify
an absence scenario, it scores the visible open issues (first 300,
truncation disclosed) with a heuristic 0–100 *context-risk* index (not a
probability) from signals associated with a possible stall — staleness,
blockers, overdue work, single-person knowledge silos, unclaimed queues,
thin documentation, owner overload — explains every point in plain
language, lists cover candidates from visible related-work history
(overloaded and away people excluded; candidates, not assignments, with
no implication about availability or suitability), and generates a
handover brief on request. A Rovo agent, the **Cover Assistant**,
answers questions like "what carries stall risk while Amina is on
leave?" on top of the same deterministic core. Absence is a hypothesis
you supply — there is no calendar sync.

> Atlassian Codegeist 2026 entry — Apps for Business Teams, plus the
> Best Agents (Rovo) bonus track. Solo entry by Isla Wu, built with AI
> assistance.

## How this differs

**Versus the Marketplace app *Handover for Jira*:** Cover Radar is
**not an offboarding tool**. That app (by LineXa) does the
post-departure job well: once someone has left, it transfers their
issues, saved filters, dashboards and component leads, works through
an exit checklist, and outputs an audit CSV — all Runs on Atlassian,
zero external egress. That is execution after the event. Handover
Radar is pre-absence risk planning on the other side of the event:
judgement *before* leave or departure, while cover can still be
arranged, answering "what carries stall risk if this person is away,
and who are the cover candidates?" with an explained risk index — it
does not move work. The two are complementary: **Radar decides who
and what needs cover; Handover for Jira executes the transfer.**

**Versus other Forge + Rovo entries in the same domain (e.g. Relay, which also scores absence risk and suggests owners):** using Rovo,
or drafting a brief automatically, is not the differentiator — the
stack and the domain are shared. The differentiator is the closed
loop: (1) absence scenario simulation — name who is away and for
which window, labelled as an assumption, not calendar-detected;
(2) residual risk after cover — simulate a candidate in memory and
see the index drop (HRD-301: 100 → 67) with the unresolved signals
still listed; (3) candidate evidence comparison — why each candidate,
their load after +1, overload warnings, availability and eligibility
explicitly unknown; (4) known/unknown labelling — every Why? carries
an evidence ledger (Observed / Inferred / Unknown / Coverage); and
(5) a one-page Cover Packet — Known Facts with evidence, Unknowns/Open Questions, suggested cover with first actions, and a Cold-Start Blind-Spot Check (3 deterministic verifications before starting); (6) a confirmation-gated write — the brief posts only after a human
confirms the target issue and full text, with an AI-drafting
disclosure footer. Scenario → simulation → evidence → confirmed
action, in one flow.

## Try the 90-second demo mainline (Demo Mode, works on a blank site)

No Jira projects or issues are needed, and nothing is written to your site:

1. Open **Cover Radar** from the Jira Apps menu. Demo data is
   already loaded (the button reloads it): a sample support /
   operations / HR-approval team where the support lead is on leave,
   the HR approver is leaving, and the operations manager is overloaded.
2. Click **"Why?"** on the top rows (try `HRD-301` payroll approvals and
   `SUPD-101` VIP escalation) for explained risk points, cover
   candidates with why, and a handover-brief preview.
3. **Rovo Cover Assistant:** open Rovo Chat, choose Browse Agents,
   enable "Cover Assistant", then ask *"Using Cover Radar demo
   data, what stalls while Amina Patel is on leave?"*, follow up with
   *"Why not George Liu as cover?"*, then *"Create a handover brief for
   HRD-301"*. Demo briefs are preview-only; on a real
   issue the brief posts as a comment after your confirmation, with a
   footer disclosing it was drafted by Cover Radar and reviewed and
   posted by you. Rovo requires a Jira Standard-or-above site with Rovo
   enabled (not available on Jira Free); without Rovo, the dashboard and
   issue panel cover the scoring/cover/brief flow.
4. Optional live test: enter a project key (blank = all projects you
   can see) and click **"Scan my Jira"**.

## Architecture

```mermaid
flowchart LR
    subgraph Jira["Jira Cloud (installing site)"]
        UI["Global page dashboard<br/>+ issue panel<br/>(Forge UI Kit)"]
        ROVO["Rovo Chat<br/>Cover Assistant agent"]
        DATA[("Jira issues<br/>via REST API v3")]
    end

    subgraph Forge["Forge backend (designed to meet Runs on Atlassian requirements)"]
        RES["UI Kit resolver<br/>getRiskDashboard / getIssueRisk<br/>generateBrief / postBrief"]
        ACT["Rovo actions<br/>get-context-risk<br/>get-person-load<br/>create-handover-brief"]
        CORE["Deterministic core (pure JS)<br/>risk.js · cover.js · brief.js"]
        MAP["jira.js mapping layer<br/>ADF flattening · blocked-by links<br/>JQL builder · markdown to ADF"]
        DEMO["demo.js<br/>bundled one-click sample dataset"]
    end

    UI --> RES
    ROVO --> ACT
    RES --> CORE
    ACT --> CORE
    RES --> MAP
    ACT --> MAP
    MAP -->|"api.asUser().requestJira<br/>enhanced JQL search, capped 300"| DATA
    RES -.->|"Demo Mode"| DEMO
    ACT -.->|"DEMO keys / demo people"| DEMO
    DEMO --> CORE
    CORE -->|"scores + plain-language reasons<br/>+ cover candidates + brief"| UI
    CORE --> ROVO
```

Design choices:

- **Deterministic, explainable scoring.** Every risk point carries a
  plain-language reason, and the Why? view lists each signal's +X
  contribution — the points sum exactly to the raw score. Signals are
  proxies inferred from Jira data; absence is a hypothesis the user
  supplies in their question (no calendar sync). Scans cap at the first
  300 open issues (oldest-updated first) and disclose truncation in the
  UI and agent output whenever the cap cuts a scan short. No black-box
  model, no Forge LLM calls, no additional paid APIs (Forge/Rovo plan
  and quotas apply); the Rovo agent is instructed and constrained to
  use source-marked (DEMO/LIVE) tool evidence, treats Jira content as
  untrusted data rather than instructions, and only writes to a target
  issue the user named and confirmed.
- **Acts as the viewing user.** All Jira reads/writes go through
  `api.asUser().requestJira`, so the app only ever sees what the viewing
  user can see. `read:jira-user` is used to resolve a display name to
  an account id via user search when you ask about a person by name. The only write is posting a handover brief as an issue
  comment, and only after explicit user confirmation; the comment footer
  discloses it was drafted by Cover Radar and reviewed and posted by
  the requesting user. Why an agent: multi-step and counterfactual
  questions ("what if George leaves before Amina returns — who covers,
  and draft the brief") chain person-load, scoring and brief assembly
  in one sentence, which a fixed dashboard cannot answer.
- **Demo Mode is bundled, not seeded.** The sample dataset ships inside
  the app and is scored by the same core engine as live data, so judges
  and evaluators get the full flow on a blank site with zero writes.
- **Pure core, thin adapters.** `risk.js`, `cover.js` and `brief.js` are
  pure functions; `jira.js` maps Jira REST payloads (including ADF) to
  the core shape. That is what the unit tests cover.

## Project layout

```
manifest.yml            Forge modules: jira:globalPage (dashboard),
                        jira:issuePanel, rovo:agent + 3 action modules,
                        function handlers, scopes
src/risk.js             deterministic context-risk scoring (pure)
src/cover.js            cover-candidate ranking (pure)
src/brief.js            handover brief assembly, markdown (pure)
src/jira.js             Jira REST v3 -> core shape mapping (pure)
src/demo.js             bundled one-click demo dataset
src/index.js            Forge backend: UI Kit resolver + Rovo actions
src/frontend/index.jsx  global-page dashboard
src/frontend/panel.jsx  issue panel
src/frontend/shared.jsx shared UI pieces
test/                   node --test unit tests
```

## Develop

Requires Node.js 22+ and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/).

```bash
npm install
npm test                 # unit tests for the core + mapping layer
forge deploy             # deploy to your development environment
forge install            # install on your Jira site
```

If you fork this app, register your own app first (`forge register`) so
the manifest carries your app id, and see `.env.example` for the local
CLI credentials you will need (never commit real values).

## Privacy

See [PRIVACY.md](PRIVACY.md). In short: the app reads Jira issues as
the viewing user, demo data is bundled in the app, there are no
external servers or third-party APIs (data stays within Atlassian
services, including Rovo), and no data is sold or shared.

## License

[MIT](LICENSE) © Isla Wu
