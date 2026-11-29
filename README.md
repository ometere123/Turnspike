# Turnspike

Turnspike lets AI agents discover, buy and use paid digital services in QUSDC on QIE Mainnet. Owners keep spending authority in a contract that checks the signer, merchant and spending limits for each payment. Merchants can charge per API response with Express middleware.

**[Live product](https://turnspike-qie.vercel.app) · [Judge guide](docs/JUDGE_GUIDE.md) · [Verified autonomous mainnet purchase](https://mainnet.qie.digital/tx/0xef893feaccc976d067dc4352d106d3562a4175701e54a48f45cb6ed79e91efa7)**

In a project-operated production run, GPT-6 Luna chose and bought a 0.002 QUSDC wallet activity report, received delivery and automatically summarized 1,000 blocks. Both pinned RPCs verified the payment. [Mainnet acceptance](docs/HACKATHON_PHASE_10C.md)

- **Owners** fund allowances, configure per-call and UTC-day limits, allow merchants, and pause or revoke agents.
- **Agents** discover trusted services, check spending authority, validate signed quotes and recover interrupted purchases through the SDK.
- **Merchants** register services, verify ownership, issue quotes, receive QUSDC and deliver replayable API responses.

Note: the deployed contract is a coverage-instrumented, unoptimised build (9,610 bytes) of the tested source, not the clean 3,570-byte build. Its exact runtime was reproduced and tested in `evidence/M9_deployed_bytecode_verification.md`; that is reproducibility evidence, not an audit. See `docs/OWNER_DECISIONS.md` D2.

Live execution requires an operator grant and is currently disabled. Public contract and transaction evidence remain available. This unaudited release uses turnspike/1, a custom HTTP 402 protocol.

```sh
npm i @turnspike-qie/middleware   # sellers (0.1.1)
npm i @turnspike-qie/client       # agents (0.1.1)
npx @turnspike-qie/cli --help     # operators (0.1.1)
npx -y @turnspike-qie/mcp         # AI apps, over MCP (0.1.0)
```

## Live
- Web app, owner console, operations center, playground, docs and evidence: https://turnspike-qie.vercel.app (Next.js, `apps/web`). Which commit is live, and whether `/operations` is in it, is recorded in [`docs/RELEASE_CANDIDATE.md`](docs/RELEASE_CANDIDATE.md).
- Gateway API (Fly.io): https://turnspike-qie.fly.dev. New production quotes are disabled outside explicitly authorized execution.

## Mainnet deployment (chain 1990)
- Contract: [`0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c`](https://mainnet.qie.digital/address/0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c#code) (source verified on the explorer)
- Token: QUSDC `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` (6 decimals)
- Transaction hashes and run output: [`evidence/`](evidence/)

## Integrate in two lines
```ts
import { turnspike } from "./packages/middleware/src";
app.use("/paid", turnspike({ rpcUrls, chainId: 1990, contract, token, merchant, hmacSecrets: [secret], dbPath, prices: { "/block-summary": 1000 } }));
```
Unpaid requests get HTTP 402 with a signed, expiring, resource-bound `requestId`. The caller pays through the contract, then retries with `X-Payment: base64({requestId, txHash, sig})`. The `sig` comes only from the 402 response and is the secret half of the proof; it is required on every redemption, including replays. The gateway checks the receipt (contract address, chain, merchant, request id, amount, confirmations, canonical block) and stores the response durably before sending it. The same proof returns the stored response. A payment mined before the challenge expired, or within 60 seconds after expiry (chain time), is honoured even if the proof arrives late.

## How it works
- `contracts/TurnpikeAllowance.sol`: multi-tenant vault. No admin, no upgrade, no rescue function. Checks, effects, then transfer; reentrancy guard.
- `packages/middleware`: challenge and HMAC, SQLite state machine (`ISSUED, PAID_PENDING, PAID_CONFIRMED, DELIVERED, EXPIRED, REJECTED`), receipt verification with RPC failover, Express adapter.
- `apps/gateway`: API server with three paid endpoints. `GET /v1/block-summary` and `GET /v1/address/:address` cost 0.001 QUSDC each. `GET /v1/qusdc-activity/:address?blocks=N` costs 0.002 QUSDC by default. Phase 02 adds versioned activity intelligence on the feature branch. See [Phase 02](docs/HACKATHON_PHASE_02.md) and the [machine-readable service definition](docs/qusdc-activity.service.json). The gateway also serves configuration, health and delivery statistics.
- `apps/agent`: Local model-driven buyer using the OpenAI Responses API, a persistent model budget, and the existing Turnspike SDK. See [Phase 03](docs/HACKATHON_PHASE_03.md) for runtime evidence and [Phase 04](docs/HACKATHON_PHASE_04.md) for the authorized browser workspace at `/playground`.
- `examples/express-api`: a runnable integration example that builds against the packaged middleware.
- `packages/middleware`, `packages/client`, `packages/cli`, `packages/mcp`: published on npm as `@turnspike-qie/middleware`, `@turnspike-qie/client`, `@turnspike-qie/cli` and `@turnspike-qie/mcp` (middleware 0.1.1, MCP 0.1.0; client and CLI 0.1.1, with the SDK payment-safety fixes, published 2026-11-19).
- `apps/web`: Next.js site and app (landing, product, owner console, operations, playground, developers, security, evidence, about). Run with `cd apps/web && npm install && npm run dev`.
- `apps/gateway-cf`: the gateway on Cloudflare Workers with a Durable Object ledger (staging only, payments off): [`docs/CLOUDFLARE.md`](docs/CLOUDFLARE.md).
- `apps/web-e2e`: real-browser tests of the production build against a local chain, the real contract, a mock token and a real local gateway.

## Run and test
```
npm ci --legacy-peer-deps
npx hardhat test      # contract tests TEST-C01..C13, fuzz
npx vitest run        # middleware, gateway, demo guard, client SDK, CLI, MCP and web unit tests
node examples/end-to-end/run.mjs   # seller and agent on a local chain, after building packages/middleware and packages/client
node apps/web-e2e/run.mjs          # browser tests (local chain, test token); prerequisites are at the top of the file
```
On Windows without Visual Studio C++ build tools, add `--ignore-scripts` to `npm ci`/`npm install`: better-sqlite3 ships its compiled binary in the package, and npm otherwise tries to rebuild it. Current counts are in [`docs/RELEASE_QA.md`](docs/RELEASE_QA.md) and in CI.
Saved outputs are in `evidence/`. Environment variables: see `.env.example`. Secrets are never committed.

## Limitations and trust assumptions
The vault is unaudited and capped at 5 QUSDC per account. The token issuer can mint and burn. Daily limits reset at midnight UTC. Gateway delivery depends on durable storage and RPC availability. Merchant-authorized refunds were verified locally, and new production refunds are disabled. Restores require reconciliation before reopening affected operations. [Security notes](docs/08_SECURITY_PRIVACY_AND_TRUST.md) · [Operations](docs/OPERATIONS.md)

Build from the locked dependencies and follow the [hosted deployment checks](docs/HACKATHON_PHASE_10B.md). The [commercial roadmap](docs/COMMERCIAL_ROADMAP.md) starts with QIE analytics providers and independent agent operators. Published npm versions above are distinct from newer source changes.

## Docs
Specification and plans are in [`docs/`](docs/).

License: MIT. Uses OpenZeppelin Contracts (MIT).

## More
Owner review: `OWNER_REVIEW_CHECKLIST.md`, `docs/OWNER_DECISIONS.md`. Review and verification results: `docs/CODEBASE_REVIEW.md`. First-time developer guide: `docs/DEVELOPER_ONBOARDING.md` (no external developer has completed it yet). Submission drafts: `docs/submission/`. Screenshots of the deployed site: `docs/screenshots/`.

### Service discovery and merchant onboarding

Use /services to inspect published service definitions and /merchant to register a fixed HTTPS GET resource. Publication requires a wallet signature, endpoint challenge and operator review. Owners authorize the receiving wallet separately, and each agent operator explicitly trusts the reviewed service tuple. See [Phase 05](docs/HACKATHON_PHASE_05.md) and the [seller starter](examples/seller-starter).

### Native QIE tools

The owner console and merchant verification support native QIE Wallet. The operator can verify an optional merchant .qie association separately and enable read-only public QIE Wallet MCP tools for authorized agent sessions. See [Phase 06](docs/HACKATHON_PHASE_06.md) for boundaries and verification.

Merchant-authorized full refunds are available against the authoritative Express delivery store. The workspace requests a refund and the protected merchant CLI verifies a separately signed wallet transfer. See [Phase 07](docs/HACKATHON_PHASE_07.md).

The supported wire protocol is custom HTTP 402 commerce using turnspike/1. See the [Phase 08 standards decision and restore procedure](docs/HACKATHON_PHASE_08.md).
