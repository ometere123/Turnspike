# Judge guide

Turnspike lets an AI agent buy a digital service on demand in QUSDC while the owner’s contract enforces spending limits independently of the model.

## Verify in two minutes

1. Open the public evidence page. The release candidate adds a completed-run section and the actual delivered JSON. The source artifact is available here even before the frontend update. [Production evidence](https://turnspike-qie.vercel.app/evidence) · [Delivered report](../apps/web/public/mainnet-activity-report.json)
2. Verify the owner's dedicated signer and its 0.002 QUSDC per-call and UTC-day caps. [Owner policy transaction](https://mainnet.qie.digital/tx/0xa92366cc8cef5c3f832c38f85ab415b902850b8b4a7bebbac929ebc97379c24a)
3. Open the successful payment. The vault emitted Paid at log 1 and QUSDC emitted the 2,000-unit vault-to-merchant transfer at log 0. [Purchase receipt](https://mainnet.qie.digital/tx/0xef893feaccc976d067dc4352d106d3562a4175701e54a48f45cb6ed79e91efa7) · [Verified contract](https://mainnet.qie.digital/address/0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c#code)
4. Read the model decisions, costs and balance changes. The model selected discovery, policy inspection, service inspection and purchase, then automatically summarized the returned data. The owner, agent and merchant were project-operated. [Mainnet acceptance record](HACKATHON_PHASE_10C.md)

The transaction settled at block **12,255,372**. The delivered report scanned **12,254,375–12,255,374** and its provenance identifies **12,255,374** as the snapshot. The original model summary used the settlement height for the snapshot. The financial totals were correct. The report records a 0.002 QUSDC deposit outflow and zero inflows, mint or burn in its scope.

The run cost **0.002 QUSDC** plus **0.000101410875 QIE** for purchase gas and **$0.000610** accounted model cost. Combined setup and purchase gas was **0.000338673375 QIE**. Five model calls used 3,375 input and 372 output tokens. Funding principal is separate.

## Judge FAQ

- **Why a blockchain?** The merchant receives QUSDC from the vault only if the payment matches on-chain signer authorization, recipient permission, caps and replay checks. Owners can set policy without assigning custody to the model or merchant.
- **Why per-request pricing?** This is useful for sporadic and cross-provider jobs. Subscriptions are a sensible option for predictable high volume.
- **How do agents find and pay for services?** Discovery uses a trusted registry. Merchant approval publishes metadata, while owners separately authorize destinations on chain. Express sellers issue signed, request-bound quotes and the SDK validates policy before payment. [Developer guide](https://turnspike-qie.vercel.app/developers)
- **What if delivery fails?** Resume the same purchase journal. The gateway can return a stored response without charging again. Separate merchant-authorized refunds were tested locally and new production refunds are disabled. [Refund evidence](HACKATHON_PHASE_07.md)
- **Is this x402?** The release uses the custom turnspike/1 HTTP 402 protocol. Standard x402 interoperability remains a NO-GO because ordinary flows have not been shown to preserve this vault's policies. [Decision](X402_DECISION.md)
- **Which QIE capabilities are verified?** Settlement, QUSDC and Explorer evidence are live. Native QIE Wallet support has local provider tests. Merchant QIE ID matching is implemented with upstream limitations, and the project merchant has no established verified ID. Official QIE Wallet MCP reads supplement existing RPC checks. DEX quote feasibility is separate from swap execution. Oracle and production Safe support are deferred. [Exact verification matrix](HACKATHON_PHASE_06.md)
- **Can I run it now?** Public observation requires no grant. A live run requires operator approval, a funded allowance and one short-lived restricted grant. See the Phase 11 proposal. [Agent Workspace](https://turnspike-qie.vercel.app/playground) · [Phase 11](HACKATHON_PHASE_11.md)
- **Is the vault audited?** The verified and reproduced mainnet runtime is coverage-instrumented and unaudited. Review the code and use small amounts. [Security notes](08_SECURITY_PRIVACY_AND_TRUST.md)

## Inspect and reproduce

Start from the release PR head and the acceptance commit recorded in Phase 11. The contract is in `contracts/`, payment boundaries in `packages/client` and `packages/middleware`, the model runtime in `apps/agent`, and hosted delivery in `apps/gateway`. From a lockfile install, run `npm test` for local-chain regression and `npm run build:agent` for agent build. See the recorded local and production evidence. AI coding tools assisted implementation and verification. The founder drove product and security decisions, personally approved wallet actions, staged signer credentials through a hidden prompt, and initiated the production canary. Review the actual history to attribute individual contributions. [Local acceptance](HACKATHON_PHASE_05C.md) · [Production acceptance](HACKATHON_PHASE_10C.md)
