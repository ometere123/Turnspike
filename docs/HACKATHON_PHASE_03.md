# Phase 03 · Autonomous Turnspike buyer

`apps/agent` is a local Node.js and TypeScript application. The OpenAI Responses API receives an objective and strict function definitions. It decides whether to call a tool and when to answer. The application validates calls, selects trusted endpoints and gives the existing Turnspike SDK its signer, spending policy and purchase journal. The owner vault remains the on-chain spending boundary. The runtime supports local Hardhat settlement on chain 31337 in this phase.

## Model and cost controls

The default is `gpt-6-luna` with reasoning effort `none` and the standard service tier. Published standard rates are **$0.10 per million input tokens and $0.50 per million output tokens**, with $0.01 per million cached input tokens and a published $0.125 cache-write input rate. The ledger conservatively accounts all Luna input at $0.125 per million. The cheaper GPT-5 nano snapshot and GPT-5.4 nano are currently marked deprecated in the model catalog. Both priced snapshot IDs are explicit configurable choices if available to an operator. An unknown model is refused and there is no automatic fallback. [Luna model and pricing](https://developers.openai.com/api/docs/models/gpt-6-luna) · [GPT-5 nano](https://developers.openai.com/api/docs/models/gpt-5-nano) · [GPT-5.4 nano](https://developers.openai.com/api/docs/models/gpt-5.4-nano) · [Responses function calling](https://developers.openai.com/api/docs/guides/function-calling)

| Limit | Default |
|---|---:|
| Application model allocation | $0.50 |
| Phase 03 cumulative live allocation | $0.05 |
| Model allocation per task | $0.01 |
| Model calls per task | 5 |
| Input estimate and output limit per call | 6,000 input, 500 output |
| Live task concurrency | 1 |
| Purchase attempts per task | 2 |
| Task deadline | 120 seconds |

Both input and output limits can be configured up to 12,000 and 1,000 respectively. Other limits may be lowered. `AGENT_LIMIT_*` uses integer microdollars for monetary settings and milliseconds for duration. SQLite transactions reserve credit before inference. The reservation uses UTF-8 bytes for the complete request plus a framing margin and the provider output limit. Reconciliation rounds up to microdollars from provider token counts. Output totals already include reasoning tokens. A missing usage response leaves the reservation in place. The ledger records a conservative accounting estimate. Provider metering, rate changes and external use of the account are outside this local ledger.

The official OpenAI SDK uses the fixed global API URL, no automatic retries, no hosted tools, no provider-stored conversation, and no parallel tool calls. A live run requires explicit flags. Organization usage endpoints use separate administrative credentials and do not establish this project's prepaid balance. The owner confirmed the dashboard balance before live verification. [Usage API](https://developers.openai.com/api/reference/cli/resources/admin/subresources/organization/subresources/usage)

## Tools

| Tool | Interface and permissions |
|---|---|
| `discover_services` | Lists registry entries, price and required inputs. |
| `inspect_service` | Shows the trusted provider, contract schema or projection, limitations and provenance. |
| `get_spending_policy` | Reads vault balance, effective UTC-day cap, pause and signer status, merchant permissions, gas and remaining task allocation. |
| `get_service_quote` | Uses SDK dry-run to quote the canonical resource and estimate gas. |
| `purchase_service` | Accepts a registry ID and typed arguments. Holds task spend before using the existing SDK to buy. |
| `resume_purchase` | Accepts only a recorded purchase key for this run. Reuses the original SDK journal and rechecks authorization on any new send. |
| `verify_payment` | Checks the canonical block and the vault's Paid event for the exact owner, signer, merchant, amount and request. Separately observes gateway delivery. |

The code pins the owner, vault, token, chain, signer, merchant and ceiling. The SDK checks allowance, balance and gas. A signer wrapper checks the exact populated vault transaction and its gas bound before sending. The contract can still refuse a change in state after preflight. Cancellation prevents new sends that have yet to enter broadcast and preserves the journal for recovery. A paid resource can remain pending when its delivery fails. An uncertain purchase blocks new holds until recovery resolves it. Readiness and amount checks happen in the application, independently of model output.

Phase 02 is the schema authority for the activity report. Equivalent window defaults and address spellings map to one URL and one purchase key per run. Before model ingestion, the original response is size-bounded and schema-validated. The model sees a compact projection of typed fields. Merchant strings outside the expected numeric and address fields are discarded. External services expose selected scalar response fields. Operators choose trusted origins and paths. HTTPS DNS resolution is pinned to a checked public IPv4 address for the connection, redirects are refused, and loopback HTTP is confined to local testing.

## Setup and execution

Use Node.js 22 and the repository lockfiles.

```powershell
npm ci --ignore-scripts
npm ci --prefix apps/agent --ignore-scripts
npm run compile
npm test --prefix apps/agent
npm run start --prefix apps/agent -- budget
npm run start --prefix apps/agent -- run --live --billing-confirmed --config C:/local/turnspike-config.json --budget-base 2000 --objective "Summarize recent QUSDC transfers for 0x..."
npm run start --prefix apps/agent -- recover --config C:/local/turnspike-config.json --run RUN_UUID --purchase PURCHASE_KEY
npm run start --prefix apps/agent -- summarize --live --billing-confirmed --run RUN_UUID
npm run start --prefix apps/agent -- events --run RUN_UUID
```

Use the root `.env` for the OpenAI key and the path/password of the encrypted agent keystore, or set keystore values in the operator environment. The key is loaded relative to the agent source, independently of the working directory. Keep config and encrypted keystore in an operator-controlled directory. The authorized owner address and public agent address go in the config. The owner signing key stays outside the runtime. `apps/agent/config.example.json` documents the configuration shape. Supply the actual local vault, token, gateway and authorized accounts. Lower the task budget using `--budget-base`. Include optional report parameters in the objective. For new trusted GET services add a `custom` entry with a fixed path, expected challenge `resourceId`, merchant, expected price and selected scalar `responseKeys`.

`.agent-state` holds the SQLite usage and event ledger and the protected SDK file journal. The journal contains proof signatures and needs operator-only access. On Windows apply appropriate directory ACLs. Retain both files, including SQLite WAL state while the process is running. A recovery command uses the original run, key and configuration fingerprint and makes no OpenAI requests. If delivery completed and the original run still has model allowance, the separate `summarize` command finishes from persisted validated evidence with no payment tools. The deadline stops new model requests and payment broadcasts. Outstanding RPC and redemption work may take its bounded drain time to return. Uncertain settlement survives interruption.

For an explicitly authorized single live verification using the disposable local chain, run `npm run verify:live --prefix apps/agent -- --live --billing-confirmed` after the offline suites pass. This uses the same cumulative usage ledger. The local fixture uses a mock token and public test accounts. It is intended for acceptance evidence. A recoverable long-lived setup uses a persistent local chain and gateway ledger.

## Acceptance evidence

**Offline.** The agent suite passed 10 tests, including competing cross-process reservations, restart accounting, context and output limits, duplicate tool IDs, tool authorization, merchant-content projection, no-purchase completion, cancellation, task timeout, quota failure and exhausted model budget. The deterministic restricted-budget scenario refused a 2,000-base-unit report at a 1,000-base-unit task limit and returned that refusal to the model fixture. The local-chain outage test confirmed one settlement, resumed through the same journal and replayed the report with no second debit. The repository regression suite passed 15 Hardhat and 147 Vitest tests. Agent and live harness TypeScript checks passed.

**Genuine model and local settlement.** Run `a2ee4853-1367-422d-b296-43805660f56f` used the real `gpt-6-luna` Responses API. The model chose discovery, policy inspection, a quote and purchase. It chose the Phase 02 activity service and a 100-block window. The test vault debited 2,000 mock-token base units exactly once. The payment had a matching canonical Paid event and gateway delivery on Hardhat chain 31337 at block 11. Its local transaction hash was `0x2d2cb59a5f1066ee4abe099973f9b73797483dea8e3e90c9e1e0cd7845841d01`.

The full-history input guard blocked the initial final-summary request before sending it. The finishing command made one summary-only request from the saved evidence, under the original run and allocation. It reported blocks 0–11, 0.625 QUSDC inflow, 0.05 outflow, 0.575 net and 0.5 minted, matching the delivered mock-token report. The default final turn now omits tools to reduce context. The finishing command also covers an interrupted summary without a second payment.

| Provider-reported usage | Input | Output |
|---|---:|---:|
| Discovery | 479 | 15 |
| Policy | 620 | 16 |
| Quote | 762 | 60 |
| Purchase selection | 943 | 59 |
| Final summary | 538 | 175 |
| **Total** | **3,342** | **325** |

The provider reported zero cached and reasoning tokens. The standard-rate estimate is **$0.0004967**. The persistent ledger accounted **$0.000583** using conservative input pricing and upward per-request rounding. Remaining allocations after the run were **$0.049417** for Phase 03 and **$0.499417** for the application. No other live-model scenarios were necessary. This phase issued no mainnet payments and made no new mainnet data-verification claims.

## Phase 04 integration

Use `runAgent(options)` from `apps/agent/src/runner.ts` on the trusted server side. Supply the persisted `State`, the trusted `paymentRuntime(...).executor` factory, the model adapter, the task budget and an optional abort signal. `emit` receives durable `{seq, run, at, type, data}` records. Fetch batches with `state.events(run, afterSequence)`. The terminal result includes confirmed and reserved token spend, purchase references and the model budget. Use the receipt and delivery evidence for payment display. The final model text is a summary and should be displayed alongside the validated data. Keep objectives, account details and the event stream scoped to the authorized owner. No public agent route exists in Phase 03.

Replace the scripted `/demo/run/:scenario`, `/demo/challenge` and demo status integration in `apps/gateway/src/server.ts`, `agent.ts`, and `demo-guard.ts` after the new UI has been verified. Update `apps/web/src/lib/gateway.ts`, the Playground components and page, security and developers pages, and related demo references in the README, judge guide, product vision, Cloudflare documentation and browser tests. Preserve deterministic contract and middleware tests as tests. The deployed application and MCP confirmation flow are separate from this runtime.

Production would require a reviewed signer and network policy, persistent protected state, authenticated owner-scoped execution, production gateway verification and explicit mainnet spending authorization. This phase issues transactions only on a loopback local chain.

## Phase 05B context stabilization

The browser runtime now sends compact service and policy summaries and records the input bound beside provider usage. The reserved final call uses verified evidence without payment tools. See [Phase 05B](HACKATHON_PHASE_05B.md) for the genuine browser acceptance record.
