# Phase 02 · QUSDC activity intelligence

The Express gateway serves a versioned wallet-activity report through the existing paid route. The report is derived from ERC-20 `Transfer` logs for the configured QUSDC contract. Express and the Cloudflare Worker share the report implementation. The settlement contract, payment middleware, proof format, buyer SDK, journal and CLI use their existing implementation.

**Release status.** Local feature work based on `15a0e73e0f9606159008ef14b027893def1b14ec`. Cloudflare payments remain disabled in the checked-in environments. The report implementation was exercised against public mainnet RPCs using read-only requests.

## API contract

`GET /v1/qusdc-activity/{address}?blocks=N` accepts a nonzero 20-byte hex wallet address. Supply at most one decimal integer `blocks` from 100 to 50,000 inclusive. The default is 20,000. The server binds the proof to the exact path and canonicalized query. Use the same URL on recovery. Method mismatches return 405. Noncanonical case and trailing slashes on paid route paths are refused by Express routing.

The default price is **2,000 base units (0.002 QUSDC)**. An Express operator may set `PRICE_ACTIVITY_BASE_UNITS`. The signed quote and the configured trusted payee policy govern payment. Discover the configured merchant, chain, vault, token, confirmations and price through `GET /v1/config`. The Worker continues to quote 2,000 when enabled in a local test.

An unpaid valid request receives a signed `turnspike/1` HTTP 402 challenge via the existing middleware. The buyer then presents the existing `X-Payment` proof. The middleware verifies the payment and runs the report handler. A successful 200 is written to durable response storage before delivery. A replay returns the saved body with `X-Turnspike-Replay: 1`.

The [OpenAPI service definition](qusdc-activity.service.json) contains the full request and response schemas, error and recovery metadata, and a complete example generated from actual mainnet data.

| Response fields | Definitions |
|---|---|
| `schemaVersion`, `address`, `chainId`, `token`, `decimals` | Schema version `1.0.0`, requested address, verified chain, configured token, and six decimals checked with `decimals()` at the snapshot. |
| `fromBlock`, `toBlock`, `generatedAt` | Inclusive block numbers. `fromBlock = max(0, toBlock − requestedBlocks + 1)`. Generation time is the server's UTC time at completion. |
| `incoming`, `outgoing`, `netBase` | Counts and base-unit sums of incoming and outgoing events. Inflow includes mints. Outflow includes burns. Both exclude self-transfers. Net is inflow minus outflow. |
| `mint`, `burn`, `selfTransfers` | Counts and base-unit sums. The zero address denotes mint source or burn destination. A self-transfer is counted once here, with zero net balance effect. |
| `transferEventCount`, `distinctTransactionCount`, `uniqueCounterparties` | Deduplicated matching log count, distinct transaction hashes, and distinct nonzero peer addresses. The first two counts include mints, burns, and self-transfers. Unique peers exclude the wallet and the zero address. Zero-amount events still count. |
| `topCounterparties`, `largestIncomingCounterparties`, `largestOutgoingCounterparties` | Up to ten peers per list. The combined list ranks gross volume and includes per-peer event count. Directional lists rank positive directional amount. Equal amounts sort by lowercase address. |
| `counterpartyConcentration` | Directional peer volumes and the top-one and top-five shares in integer basis points. The calculation floors `10,000 × selected peer volume ÷ total peer volume`. Zero denominator returns null. Mint, burn, and self volumes are excluded. |
| `firstActivityBlock`, `lastActivityBlock`, `transactionReferences`, `transactionReferencesTruncated` | Earliest and latest event blocks or null. At most 25 distinct transaction hash/block pairs, newest block and log index first. Truncation affects links only. |
| `source`, `provenance`, `completeness`, `coverage` | RPC source class and event signature, snapshot hash and Unix timestamp in seconds, query-completeness status, and requested/scanned blocks and limitations. Coverage can be shorter than requested if the chain is younger than the window. |

Token amounts use `bigint` internally and decimal strings in JSON. Counts and bounded basis-point outputs are JSON integers. Events are deduplicated by block hash and log index. Conflicting duplicates, malformed events, unexpected token/topics, removed logs, and inconsistent block hashes fail the attempt.

## Data access, bounds and errors

- Every attempt checks the RPC chain ID. The activity scan fixes the latest block number and hash before reading logs. Both directional queries use explicit, inclusive 5,000-block chunks. The handler re-reads the snapshot hash before delivery. A fallback provider must serve the original hash and repeat the scan from the beginning. There is at most one attempt per configured URL per report.
- The public QIE endpoints accepted sparse 5,000, 10,000 and 10,001-block filtered probes during this work. Existing repository evidence records a 10,000-block ceiling under other conditions. This implementation keeps 5,000 as a conservative chunk size. The sparse probe establishes no network-wide limit or guarantee for dense results. [QIE mainnet RPC documentation](https://docs.qie.digital/getting-started-with-qie-blockchain/4.-access-mainnet-or-testnet)
- An RPC payload over 4 MiB, a single log result at or above 10,000 entries, or a report with over 10,000 distinct events fails closed. There is no partial report. The service also bounds total report time and Express concurrent activity scans. Completeness means all of the requested covered window was scanned and processed using one successful RPC's responses. Independent verification of omissions or finality is outside the request path.
- Express uses a shared, short-lived readiness check before issuing new activity quotes. It checks chain identity and the configured token's decimals. It cannot predict result volume or ensure the data will remain available after payment. Previously issued proofs bypass the quote preflight. Cloudflare shares report semantics and errors and keeps its existing quote and storage controls.
- Invalid input gets 400 before challenge creation. A short-lived outage, a snapshot disagreement or a full worker slot returns 503. Express identifies post-payment data failures as `rpc_unavailable`, `report_limit_exceeded` or `report_busy`. The Worker wraps report failure in `delivery_failed` with a corresponding reason. A failed handler releases its lease, leaving the payment confirmed and redeemable.
- Use the existing SDK's journal and `resume(idempotencyKey)` after failed delivery or an uncertain send. Wait for resolution before selecting another query that could charge again. A new delivery attempt may take a newer snapshot until the first successful result is stored. The stored response then remains stable as blocks advance.

## Configuration and rollback

Reuse `RPC_URL_1`, `RPC_URL_2`, `CHAIN_ID`, `QUSDC_ADDRESS`, `ALLOWANCE_ADDRESS`, `MERCHANT_ADDRESS`, existing HMAC settings, and the existing persistent SQLite volume. Express accepts `DATA_RPC_TIMEOUT_MS` (default 4,000, range 100–15,000), `DATA_REPORT_DEADLINE_MS` (default 25,000, range 500–60,000), and `DATA_REPORT_CONCURRENCY` (default four, range 1–16). Keep the deadline compatible with the buyer client timeout and operational latency requirements. The Worker uses the shared defaults and its outer lease deadline.

The response adds fields while retaining existing field names and price. Self-transfers no longer inflate inflow or outflow. Counterparty rankings omit self and zero addresses. The report preserves the address spelling in the request. Previously delivered responses still replay in their original schema because proof recovery returns stored bytes. Buyers should check `schemaVersion`, including for replays. Express now serves literal path spellings to match the middleware.

For an authorized rollback, revert the feature commit or restore the preceding image with the same ledger volume and proof keys. The report introduces no ledger migration. Existing stored reports can replay after rollback. An unresolved proof may be delivered using the restored handler's schema. Preserve the ledger and the buyer journal through a rollback. Keep Cloudflare payments disabled until an operator completes production cutover validation.

## Verification and performance

The test fixtures use a real local Hardhat chain and vault with a labelled mock token. The activity integration test deliberately interrupts log retrieval after settlement, creates a fresh SDK client over the same file journal, resumes the original transaction to a structured report, and replays the saved bytes. Owner balance falls by exactly 2,000 base units across the whole sequence.

| Check | Observed result |
|---|---|
| `npm test -- --silent` | 15 contract tests and 147 Vitest tests passed with the lockfile-pinned dependencies. Includes purchase recovery, spending caps, merchant policy, and middleware, SDK, CLI and MCP regressions. |
| `npm test --prefix apps/gateway-cf` | 32 local workerd tests passed, including protocol compatibility, SDK purchase through the backup RPC, replay, cutover, and crash recovery. The first run failed CF-03. The focused and full reruns passed after the shared RPC request adopted workerd-compatible redirect handling and the report test used the configured 60-second lease. |
| `node examples/end-to-end/run.mjs` | `END-TO-END OK` for the existing, separate example seller workflow. |
| `node apps/web-e2e/run.mjs --grep 'OP-01\|WEB-08'` | Two local Chromium regression checks passed after building the web app. |
| Gateway TypeScript and Worker typecheck | Passed. |
| OpenAPI report example | Validated against the JSON Schema 2020-12 report schema. |

Read-only generation for `0xdf39979eb94630a7031f4562181d3622ea091d53` covered 20,000 QIE Mainnet blocks from 12,213,336 to 12,233,335 in a single **9.04 s** observation. The run found one 150 QUSDC mint and one 150.006618 QUSDC outgoing transfer, for net **−0.006618 QUSDC**. Both public RPCs agreed on the snapshot hash and returned successful receipts with the matching QUSDC log for each transaction reference. Separate 1,000-block runs took **2.07 s** and **3.53 s**. These are sparse, read-only report timings without settlement, concurrency or production load. [Mint transaction](https://mainnet.qie.digital/tx/0x37fb10aef6c7893c2f003a6dd0e535421094c94c89ec5b1f2bf61a3274c35482) · [Outgoing transaction](https://mainnet.qie.digital/tx/0xbe94b2b3a84b2a782ee3e3309e0fe05b8540ddc10ea1bbc57a75f34378337725)

## Remaining limits and security considerations

The report relies on the selected RPC's history and latest chain view. It does not infer owners, counterparties' identities, transaction purpose, fraud, or wallet risk. It cannot certify full accounting reconciliation. A dense query can stay undeliverable within the configured limits even after settlement. Preserve the payment reference and escalate to the operator. An automatic refund and recovery of orphaned on-chain payments after lost challenge rows remain separate workstreams. Proof signatures are bearer capabilities and belong in protected client storage.

## Phase 03 integration

Expose the OpenAPI operation `turnspike_qusdc_activity` as a typed tool with `{ address: string, blocks?: number }`. Resolve the base URL from trusted deployment configuration, encode the path/query, and validate the input schema before requesting a quote. Pin the trusted merchant, chain, vault, token and maximum price in the SDK. The application should enforce its authorization and run budget, generate a stable purchase key, and use a durable journal. Give the model the schema-validated report, receipt references and payment/delivery status. Keep proof signatures, keys and arbitrary destinations outside the tool interface.

## Implementation files

| Files | Change |
|---|---|
| `apps/gateway/src/{activity,data-rpc,server}.ts` | Transfer analytics, bounded RPC reads, readiness, routing and paid handler integration. |
| `apps/gateway-cf/src/{resources,index}.ts` | Shared activity implementation and failure mapping. |
| `apps/gateway/test/{activity-report,demo}.test.ts`, `apps/gateway-cf/test/gateway.test.mjs` | Report calculations, fault handling, paid recovery and local Worker integration. |
| `.env.example`, `README.md`, `docs/HACKATHON_PHASE_02.md`, `docs/qusdc-activity.service.json` | Operation, API and model tool documentation. |
