# Phase 05 · Merchant onboarding and discovery

## Directory and registration

/services lists the three project-operated services and published merchant entries. /services/[id] shows the expected price, receiving address, chain, method, input and output contract, and SDK request example. Prices are catalog expectations. The SDK validates each actual quote. The directory does not monitor endpoint availability. Opening the workspace adds objective text only.

At /merchant, draft the service details, set a receiving address, set a price in QUSDC, and submit a fixed HTTPS GET route with no input parameters. See the [standalone seller](../examples/seller-starter) for installation, HMAC setup, the SQLite delivery store, and reconciliation. The browser never requests the seller key, HMAC secret, or payment proofs. The form is a draft until submission.

The workspace Node service uses the existing SQLite volume for registrations and append-only review events. The public API serves GET /v1/catalog, POST /v1/catalog/registrations, and POST /v1/catalog/registrations/:id/wallet. Registration IDs are server-generated UUIDs. Slugs are unique across the database. Public responses omit pending registrations and administrative evidence. The HTTP API has no approval or suspension route. Mutation rate is bounded globally on the single workspace process and registration body size is limited.

Submitted definitions are immutable. The record progresses through pending ownership verification, pending review, approved and published. Operators can reject submissions or suspend published entries. Submit a new versioned slug and go through both verifications for a new merchant address, destination, price, or schema. Suspend the superseded entry after reviewing the replacement.

## Ownership and approval

The receiving wallet signs an EIP-191 message binding the configured site origin, registration UUID, chain, wallet, full normalized definition, expiry and nonce. The signature expires after 15 minutes and the verification transition consumes it. This flow supports externally owned wallets. Expired unsigned registrations currently need a fresh slug.

The seller serves the exact public challenge token as a short text/plain HTTPS response at /.well-known/turnspike/{registrationId}. After wallet verification, an operator initiates the endpoint check from the CLI. The CLI requests the exact registered origin and well-known path. The outbound guard pins an IPv4 DNS answer, rejects private and reserved addresses, refuses redirects, keeps TLS hostname verification, and applies request and response size bounds. The public registration process never initiates outbound requests. Verification establishes wallet control and ability to publish at the origin. Review still checks the paid route and response.

Run these commands from the repository root against the actual workspace ledger and configured web origin:

```powershell
npm run catalog --prefix apps/agent -- .agent-state/agent.sqlite http://localhost:3000 review REGISTRATION_ID
npm run catalog --prefix apps/agent -- .agent-state/agent.sqlite http://localhost:3000 endpoint REGISTRATION_ID
npm run catalog --prefix apps/agent -- .agent-state/agent.sqlite http://localhost:3000 approved REGISTRATION_ID "Verified quote, chain, resource binding and schema"
npm run catalog --prefix apps/agent -- .agent-state/agent.sqlite http://localhost:3000 published REGISTRATION_ID "Publish reviewed definition"
npm run catalog --prefix apps/agent -- .agent-state/agent.sqlite http://localhost:3000 suspended REGISTRATION_ID "Suspend new purchases"
```

Before approval, compare a nonpaying quote with the registered chain, merchant, vault, token, resource ID and price. Use the SDK dry run from an operator-reviewed environment. Review a sample response and documentation for schema and data limits. Approval records this manual decision. Keep operator shell and SQLite access restricted.

## Agent integration and payment visibility

Use a merchant.<slug> service entry with kind custom in the operator's agent configuration. Add the approved origin, path, receiving address, price, resourceId and responseKeys. The existing discovery and purchase tools expose only entries matching publication and the operator's static configuration. The executor rechecks publication at approval. Contract merchant allowlisting, price limits, budget, signer and gas policy remain independent. Published services are not copied automatically into any agent configuration. After suspension, existing paid purchases retain their journal recovery path. Preserve the old config and journal until recovery is complete.

Registered outputs use a small schema of named integer, boolean, null or string fields. The runtime checks declared fields before exposing a successful resource. The model sees only selected scalar values. Arbitrary merchant text remains outside model context. Custom routes are currently GET with no query strings or parameters. The workspace signer remains restricted to the existing local-chain configuration.

Merchants inspect settlement through the receipt and Paid event for their receiving address. Check the seller's private SQLite record for resource ID, amount, transaction hash and delivery state. Delivery status is merchant-reported. Inspect only the seller's own store. See the [seller-side inspection commands](../examples/seller-starter/README.md). Refunds remain separate.

## Workspace

Task budgets accept exact six-decimal QUSDC strings and convert to integer base units. Gas uses QIE units, with exact wei under technical details. The report shows flows, transfer and transaction counts, counterparty coverage, provenance and separate payment evidence. The mobile header scrolls out of view. Local results carry a mock-token chain label and omit mainnet explorer links. The site footer describes the product deployment target.

## Verification and ledger

Offline integration used a project-operated Express seller with real Turnspike middleware and a locally deployed mock token and existing vault. Wallet signing, endpoint challenge retrieval, approval, publication, SDK preflight and settlement were exercised. Publication alone left the owner vault balance unchanged. After explicit merchant allowlisting, settlement and resource delivery succeeded for 0.001000 QUSDC. Suspension removed the service from discovery and refused new purchases.

The single authorized OpenAI browser run used gpt-6-luna and run ID 985daa33-04b3-443d-aad8-29187c70e733. Browser access, objective submission, durable history and genuine calls to discover_services, inspect_service and get_spending_policy were verified. A local context guard stopped the run before purchase. No settlement or delivery occurred. Provider usage totaled 1,988 input tokens and 58 output tokens, all uncached and zero reasoning tokens. The existing ledger charged $0.000279 for Phase 05. Overall accounting is $0.000862, with $0.049138 testing and $0.499138 application allocations remaining. The harness spent none of the remaining one-run authorization after the failure.

Offline regression now checks that the runtime compacts earlier tool-call pairs while preserving the original objective, bounded request size, model-call limits and existing cost reservations. The final tool-free summary path remains covered by the local browser fixture. A further paid test requires new authorization. The genuine-model browser acceptance gate is outstanding.

| Test | Result |
|---|---|
| Agent and catalog | 15 passed, including first-payment refusal, settlement after owner authorization, and replay after suspension. |
| Gateway, client, middleware regression | 92 passed. |
| CLI regression | 11 passed. CLI-11 completed in 8.0 seconds in the isolated run with a 60-second test allowance. The earlier timeout did not reproduce. |
| Chromium catalog and workspace | 6 passed on the final build. An earlier run's assertion matched Next.js's route announcer as well as the validation alert. The test now selects the validation alert by its text. |
| Strict backend check and Next.js production build | Passed. |

Desktop and mobile screenshots show both the deterministic local workspace and the failed live-model browser run. The browser artifacts are detached from Git and the ledger remains in the ignored agent state directory.

## Deployment and rollback

Keep the catalog on the existing persistent workspace volume with protected filesystem access and SQLite backups. Deployments require a protected server with exact allowed frontend origin, HTTPS, independent grants and reviewed signer configurations. Use the prior release only after disabling new execution and preserving the SQLite ledger and journal so existing payments can resolve. To withdraw a listing, suspend it before changing the agent configuration. The existing public deployment was left in place.

## Phase 06

Read approved public definitions through GET /v1/catalog. Keep owner and signer authority in the existing grant and vault checks. Any Phase 06 wallet or identity integration should add separately typed, independently verified evidence to registrations while retaining signed wallet control, endpoint control and explicit operator publication. Keep network additions gated by a separately approved settlement plan.

## Follow-up

[Phase 05B](HACKATHON_PHASE_05B.md) reconstructs the input guard failure and records the separately authorized genuine browser run. The original Phase 05 ledger entries remain intact.

The follow-up genuine browser acceptance passed on a local vault with mock QUSDC. See the [Phase 05C evidence](HACKATHON_PHASE_05C.md).
