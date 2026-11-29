# Phase 04 · Agent Workspace

`/playground` is the Agent Workspace. An authorized visitor enters an objective and a QUSDC budget, watches the runtime's real events, and sees the settled payment, delivery evidence and analysis. Public visitors can inspect the existing Evidence and Operations pages. The browser workspace is local development functionality.

## Architecture

The static Next.js frontend talks directly to a dedicated loopback Node process in `apps/agent`. An authorized deployment would put that process behind HTTPS on a persistent host such as Fly.io. Wallet signing, model credentials, the SDK journal and SQLite stay in the Node process. The gateway still issues challenges and verifies and delivers paid resources.

The workspace calls the existing `runAgent`, model and payment adapter. The fifth turn uses a compact objective and the purchased evidence when available, with no payment tools. An earlier context-limit refusal after delivery can use the same compact summary path. Pending payments stop the task and preserve the final call for recovery. After delivery recovery, the server attempts the summary automatically within the existing call and budget limits. If inference fails or the budget is exhausted, the UI shows the delivered data with an incomplete-analysis status. A retry accepts the same purchase key and SDK journal.

## Operator access and setup

This release supports two explicitly configured grant types. A project grant acts for a named project-operated account. An operator grant acts for the owner and signer named in that grant's reviewed server configuration. Each grant has its own history. A linked wallet has no execution authority in this interface. Independent developers can provision their authorized signer locally or use the existing CLI.

1. Use the Node 22 lockfile setup from [Phase 03](HACKATHON_PHASE_03.md). Verify that the existing `.agent-state/agent.sqlite` and journal are on a protected volume. The workspace requires the existing usage ledger. A new installation can initialize its own ledger with the Phase 03 `budget` command. For this worktree retain its current ledger.
2. Generate a high-entropy bearer grant with a cryptographic random generator. Provision its SHA-256 digest in a private operator file and deliver the raw grant privately to the intended operator. Give different owners distinct grant IDs. A token rotation can retain an ID only for the same owner, signer and full configuration.
3. Create the operator JSON file as an array of records shaped like `{id, hash, label, mode, dailyRuns, config, keystore, passwordEnv}`. Use the reviewed [agent config shape](../apps/agent/config.example.json) under `config`. The `keystore` path points to the encrypted agent signer and `passwordEnv` names an operator-only `AGENT_*` variable. The browser never supplies these fields. Execution accepts the local chain configuration from Phase 03.
4. In the root ignored `.env`, set `AGENT_WORKSPACE_CONFIG`, `AGENT_WEB_ORIGIN` and `AGENT_PORT`. Set `AGENT_WORKSPACE_ENABLED=true` only to enable authorized execution. The default localhost frontend origin is `http://localhost:3000`. The backend binds to `127.0.0.1`. Put `NEXT_PUBLIC_AGENT_WORKSPACE_URL=http://127.0.0.1:8780` in the web app's build environment. This value is a public URL.

```powershell
npm run workspace --prefix apps/agent
npm run dev --prefix apps/web
```

The raw grant is kept in browser session storage so reload can reconnect. Disconnect clears it. Use the workspace on a trusted browser. Each private endpoint checks the bearer grant and exact configured browser origin. Run scope further checks both grant ID and configuration fingerprint. The server bounds request size, request rate, and UTC-day start and resume counts per grant. Phase 03 retains one active process lease and the same model and transaction limits. To suspend execution, set the enable flag to false at launch or create `disable-execution` in the state directory. The file also aborts active tasks. A transaction that already entered broadcast can still settle.

## Workspace API

All paths are relative to the authorized Node server under `/v1/agent`. Responses are private and uncached. Mutations accept JSON.

| Route | Contract |
|---|---|
| `GET /config` | Configured owner, signer, chain, service registry, policy ceilings and execution availability. |
| `GET /policy` | Live vault and signer policy. Returns 503 when unavailable. |
| `POST /runs` | Accepts `{objective,budgetBase,requestId}`. Returns 202 with `{id}`. The client UUID binds an identical retry to the same run. Changed data with the same UUID gives 409. |
| `GET /runs` | Latest 50 runs for the grant and configuration. |
| `GET /runs/:id` | Run status, objective, result, purchases and confirmed, uncertain and remaining authorization. Model usage is accounted microdollars. |
| `GET /runs/:id/events?after=N` | Bounded cursor batch `{events,run}`. Treat sequence numbers as opaque monotonic cursors and deduplicate by sequence. Poll after reconnect. |
| `GET /runs/:id/result` | Run summary and permitted receipt and delivered resource evidence. |
| `POST /runs/:id/cancel` | Accepts an empty object and aborts the active operation. A cancellation cannot reverse a payment. |
| `POST /runs/:id/resume` | Pass `{purchaseKey}` for a pending purchase or `{}` to finish a delivered run's summary. Returns 202. Poll the original run. |

Disconnecting the browser does not stop the server. Reopening the tab reloads the grant's history. An uncertain start acknowledgement is retried with the same request UUID. A process interruption marks its active run interrupted when the stale process lease can be reclaimed. The operator can then recover the existing purchase. A summary or payment request already in flight retains its existing conservative reservations.

## Product and scripted removal

The landing and product surfaces link to the workspace. The owner console grants settlement authority. Developers can price an API and configure its trusted resource entry. Operations verifies settlement and delivery. The Evidence page labels historical scripted transactions and retains the verified mainnet history.

The Express scripted routes, signer runner, proof-of-work guard, frontend scenario controls and mainnet demo command were removed. The Worker no longer serves the retired status route. Deterministic payment exercises exist under gateway test fixtures. Historical evidence and release notes retain references to earlier verification. The production deployment was left in place.

## Testing and production gates

The browser harness starts the real local vault, mock token, paid gateway, Node workspace and built Next.js application. Its model is a clearly labelled deterministic fixture. It creates a disposable SQLite ledger and uses public local test accounts. No OpenAI request is made by the harness, startup, install or regression commands. Phase 03 remains the genuine model evidence. A fresh browser run with OpenAI would require separate authorization.

The original model ledger still accounts for $0.000583 from Phase 03, leaving $0.049417 in its testing allocation and $0.499417 in its application allocation. Those are local enforcement allocations.

| Verification | Observed result |
|---|---|
| Hardhat | 15 passed. |
| Existing Vitest regression | 140 passed on the initial run. The CLI uncertain-payment test exceeded its 30-second timeout. The CLI suite rerun passed all 11, including that test. |
| Agent tests | 11 passed, including raw-data access when a final model reservation fails. |
| Cloudflare local regression | 32 passed. |
| Node workspace, web and Worker typechecks | Passed. |
| Focused Chromium workspace run | 4 passed on the final workspace build, including desktop and mobile layouts, an accessibility scan, automatic summary, and recovery without a second settlement. |
| Full Chromium regression on the final implementation | 66 passed. The earlier broad run had two workspace failures before the fixture and workspace fixes. |

The local browser tests can be reproduced with `node apps/web-e2e/run.mjs --grep workspace` after the browser prerequisites and agent lockfile installation in that runner. The first focused runs exposed a fixture evidence-decoding error and two scrollable areas that could not receive keyboard focus. The fixture now reads the evidence text and the report and event areas are keyboard-focusable.

Before a hosted rollout, review the gateway and signer policy for the intended network, obtain mainnet authorization, and provision HTTPS with the exact frontend origin, private server configuration, volume access controls and backups. The browser can render permitted results and export the sanitized evidence. A connection grant does not provision a signer. Local transaction hashes have no public explorer link. Query coverage and provider-data limitations from Phase 02 apply.

For rollback, turn off the execution switch, preserve SQLite and journal data, and let submitted payments resolve. Revert the workspace frontend and Node build only after confirming the recovery path remains available to operators. Keep the retired scripted routes disabled when rolling back any other component.

## Phase 05

Register merchants through a separate authenticated onboarding workflow. Validate merchant identity and ownership of the configured endpoint before approving an origin, resource ID, price and output schema for the trusted registry. The existing SDK and vault enforce payment. Workspace discovery can list approved merchant records through the same registry interface. Private grants, run events and proofs stay outside the public merchant catalog.

## Phase 05B browser verification

The local workspace retains verified settlement and delivery evidence and requires no terminal summary command in the stabilized offline workflow. See [Phase 05B](HACKATHON_PHASE_05B.md) for the latest browser test and accounting.
