# Privacy Policy — Cover Radar

_Last updated: 2026-12-15_

Cover Radar is an Atlassian Forge app for Jira, published by Isla Wu
for Atlassian Codegeist 2026. This policy describes what the app does
with data. The short version: **the app has no external servers or
third-party APIs, reads Jira data only as the viewing user, keeps data
within Atlassian services (Forge, Jira, and Rovo where you use the
agent), and sells or shares no data with anyone.**

## What the app accesses

When you use Cover Radar on your Jira site, it reads — through
Atlassian's Forge APIs, acting as you, the signed-in user — the open
Jira issues you already have permission to see: summaries, descriptions,
status, assignees, due dates, issue links, and basic user display names
(for listing cover candidates). It can only ever see what the viewing
user can see; your Jira permissions are the ceiling.

The app requests these Forge scopes:

- `read:jira-work` — read issues to score context risk
- `write:jira-work` — post a handover brief as an issue comment, only
  when you explicitly confirm
- `read:jira-user` — resolve a display name to an account id via user
  search when you ask about a person by name

## What the app writes

Exactly one thing, and only on your explicit confirmation: a handover
brief posted as a comment on a Jira issue you choose. The Rovo
Cover Assistant likewise only creates a brief when you explicitly
ask it to.

## Demo Mode

Demo Mode uses a sample dataset bundled inside the app (fictional
people and issues). It reads nothing from your site and writes nothing
to your site.

## Where data goes

Nowhere outside Atlassian services. The app has no external servers,
no analytics, no advertising, and no third-party API calls. Issue data
is processed in memory on the Forge platform to compute risk scores and
briefs; when you use the Rovo Cover Assistant, the action results
(source-marked DEMO or LIVE, with issue keys) are passed to Atlassian's
Rovo service to compose the answer. Nothing is retained by the
publisher, and no data is sold, rented, or shared with third parties.

## Data retention and deletion

Because the publisher stores no copy of your data, there is nothing to
request deletion of on our side. Uninstalling the app from your Jira
site ends its access immediately. Handover-brief comments you chose to
post remain part of your Jira issues under your site's own retention
rules, and you can delete them like any other comment.

## Contact

Questions about this policy: islandwu16@gmail.com
