# Differentiation (DG-1): DRAFT for the project owner to review and adopt

**Status: draft, revised 2026-11-24. The owner has proposed PASS on the integrated solution; the box below stays unticked until the owner signs.** The hackathon rules (HR-008) and the project docs (02 section 5) require the project owner to author and decide DG-1. This draft was prepared with AI assistance from `docs/research/DG1_RESEARCH_NOTES.md`, from the sources listed at the bottom, and from the code in this repository. It becomes the owner's decision only when the owner checks the sources, edits it, and records PASS or FAIL at the bottom. Nothing below is ticked on the owner's behalf.

## Positioning (candidate, for the owner to accept or rewrite)
> Turnspike lets autonomous agents pay for APIs while their owners keep enforceable control over spending. API providers add payment verification with one middleware, agent developers automate payment with a client SDK and CLI, and owners manage permissions in a web console, all settling through one on-chain allowance contract on QIE.

The claim is the **integrated combination**, not any single ingredient:
1. Owner spending policy enforced by the settlement contract itself (per-call cap, daily cap, merchant allowlist, pause, revoke).
2. Seller-side, request-bound payment verification (signed, expiring challenges bound to method, path, query and optionally body or caller).
3. Durable, recoverable redemption (response stored before it is sent, fenced delivery lease, chain reconciliation for payments made during an outage, restart-safe client journal).
4. Practical interfaces over one protocol: `@turnspike-qie/middleware`, `@turnspike-qie/client`, the `turnspike` CLI and the web console.

Turnspike did **not** invent HTTP 402 payments, agent spending caps, replay prevention or crash recovery. Each is known. See "What Turnspike does not claim".

## Implemented and tested (claims are limited to this table)
| ID | Capability | Evidence |
|---|---|---|
| D1 | Payer limits are enforced by the settlement contract, independently of the agent, the SDK and the seller | `contracts/TurnpikeAllowance.sol`; 15 contract tests; mainnet allowed, over-cap, replay and revoke transactions in `evidence/`; client tests CL-06 and CL-15 |
| D2 | Seller middleware: signed, expiring challenges; proof bound to one resource (method, path, sorted query; optional body and caller identity); invalid input refused before a price is quoted | `packages/middleware`; tests TEST-M04, TEST-BIND-1 and the gateway 400 test; the live gateway returns 400 for an invalid address |
| D3 | Durable delivery: response stored byte-exact before it is sent; lease renewed while the handler runs and fenced by a token; stale holders cannot complete | TEST-SEC-F, TEST-LEASE-1, TEST-LEASE-2, TEST-RESP-1, TEST-M09 (real process crash) |
| D4 | Payment deadline separated from redemption: payment must be mined by expiry + 60 s; an in-time payment can be redeemed later; unpaid rows are purged only after a chain reconciliation past the deadline | TEST-EXP-1, TEST-REC-1, TEST-SEC-J; reconcile ran on mainnet over 50,000 blocks (gateway logs) |
| D5 | Agent SDK refuses untrusted payees, the wrong network, prices above the ceiling, and anything the owner's on-chain policy would reject, before broadcasting; its restart-safe journal does not pay a recorded purchase attempt twice (not guaranteed across reuse of a key whose record was marked failed externally) | `packages/client` 0.1.1 on npm; 32 client tests and 7 journal tests on a local chain with the real middleware |
| D6 | CLI over the same SDK: inspect accounts, probe and pay endpoints with confirmation, verify transactions, JSON output, documented exit codes | `packages/cli` 0.1.1 on npm; 11 tests; read-only commands run against mainnet from a clean registry install on 2026-11-19 |
| D7 | Real two-sided flow on mainnet: the SDK example bought from the hosted gateway; a rerun with the same key replayed without a second payment | `evidence/M8_sdk_mainnet.md` (tx 0x7e41cc…21b7). On 24 November 2026 an owner ran the whole cycle from a browser wallet and an agent paid through the CLI: `evidence/M11_owner_cycle_2026-11-24.md` |
| D8 | No admin, upgrade or rescue function in the contract (the deployed build is coverage-instrumented; see `docs/OWNER_DECISIONS.md` D2) | ABI check in contract tests (SEC-008); Slither, no High or Medium findings |

## Measured, not asserted
| Measure | Value | Source |
|---|---|---|
| Seller integration | 1 middleware mount plus a price map; the example API is about 40 lines | `examples/express-api/src/server.ts` |
| Agent integration | 1 client object (signer, owner, network, policy) and 1 `fetch` call | `examples/node-agent/src/agent.ts` |
| Gas for one payment on QIE | 92,159 to 129,155 gas, 0.000104 to 0.000145 QIE at 1.125 gwei (three payments) | receipts in M8, M10 and M11 |
| Time for one paid call on mainnet | 15 s (quote, pay, 2 confirmations, redeem) | `evidence/M8_sdk_mainnet.md` |
| Recovery cases covered by tests | crash mid-handler, crash between broadcast and journal write, unconfirmed transaction, gateway down after payment, payment never redeemed, reorg, storage failure | test names above |
| External users or merchants | **none yet** (external developer testing deferred by the owner) | not claimed; gateway stats 2026-11-24: 7 deliveries, 0 external |

## Comparison matrix (facts, inference and unknowns are labelled)
| | Turnspike | x402 (spec v2 and extensions) | Agent-wallet platforms (e.g. Coinbase Agentic Wallets) | SpendGrid (QIE Hackathon 2) |
|---|---|---|---|---|
| Where payer limits are enforced | Settlement contract (fact, D1) | Not part of the protocol; the spec defines the payment flow, not payer budgets (fact) | Platform offers spending limits; where they are enforced is not stated in the documentation read (unknown) | Described as enforcing policy "before transactions reach the blockchain" (reported); on-chain enforcement **unverified**, no source code found |
| Resource binding | Method, path, sorted query; optional body and caller (fact, D2) | `payment_identifier` extension: servers should bind the id to a request fingerprint that includes resource path and method (fact; optional extension) | n/a | unknown |
| Idempotency and replay | On-chain `(merchant, requestId)` replay key plus stored-response replay (fact) | Optional `payment_identifier`: cached response on repeat, 409 on a different payload (fact); SDKs audited in May 2026 lacked such protection (paper; scope is the implementations examined then) | n/a | unknown |
| Durable delivery and outage recovery | Stored before send, fenced lease, chain reconciliation (fact, D3 and D4) | The paper proposes two-phase settlement as a mitigation (fact: a proposal); current implementations not checked here (unknown) | n/a | unknown |
| Buyer SDK with payee allowlist and price ceiling | Yes (fact, D5) | Client libraries exist; their default trust policy was not reviewed here (unknown) | Platform-level policies (reported) | unknown |
| Settlement chain | QIE Mainnet, QUSDC | Many chains through schemes; no QIE scheme found (inference from the spec listing) | Platform-specific | QIE |
| Standards compatibility | **Not x402-compatible** (fact) | Is the standard | n/a | unknown |

## What Turnspike does not claim
It did not invent agent spending limits, HTTP 402 payments, idempotency keys or crash recovery. It does not claim to be first, cheapest, audited, trustless, production-ready or x402-compatible. It does not claim exactly-once execution of arbitrary handlers: the response is stored once and replayed, and handlers run at least once. It does not claim any competitor lacks a feature unless a source says so. The academic findings describe the implementations examined in May 2026, not every current implementation. It has no external users yet.

## Open items before this can be called PASS
1. Find SpendGrid's source or contract (searched again on 2026-11-24: no source, contract or project page found), so D1 is compared with a verified fact.
2. Decide whether an x402 adapter is worth building (see `docs/INTEROPERABILITY.md`).
3. Decide whether the combination, rather than any single feature, meets the judges' innovation criterion.
4. Get one independent developer or merchant to run the two-sided flow. Until then, adoption is zero.

## Sources consulted for this revision
- x402 specification folder and extensions, including `payment_identifier.md`: https://github.com/coinbase/x402/tree/main/specs
- "Five Attacks on x402 Agentic Payment Protocol", arXiv 2605.11781 (12 May 2026): https://arxiv.org/html/2605.11781v1
- IETF draft "x402 delegation binding" (May 2026): https://datatracker.ietf.org/doc/html/draft-vauban-x402-delegation-binding-01
- Earlier sources and their labels: `docs/research/DG1_RESEARCH_NOTES.md`

## Recommendation (prepared 2026-11-19, reviewed 2026-11-24; not a decision)
Recommend PASS on the combination claim only, provided the owner has read the sources above and accepts that SpendGrid is unverified and adoption is zero. FAIL is a defensible alternative if the owner judges that the individual ingredients are too well known. See `docs/OWNER_DECISIONS.md` D1. The checkbox below is deliberately left unticked.

## AI re-review on 26 November 2026 (not the owner's adoption)
The integrated product differentiation remains defensible as a **qualified PASS recommendation**: contract-enforced owner limits, resource-bound 402 proof, durable recovery, and seller/agent/owner integration, now including a local MCP tool that requires confirmation in a trusted host. This is an argument for the combination, **not novelty or uniqueness**. The exact Solidity `pay()` and MCP `Payer` were inspected at `2ee3ec0` in [`AI_TECHNICAL_REVIEW_2026-11-26.md`](AI_TECHNICAL_REVIEW_2026-11-26.md). The hosted MCP is read-only and no MCP mainnet payment has been demonstrated. SpendGrid remains unverified. The owner must review the claim and record their own PASS or FAIL below.

## Owner decision
- [ ] PASS   - [ ] FAIL        Decided by: ____________   Date: ____________
Reasoning in the owner's words:

## Phase 09 evidence update

The distinctive product scope is the composition of an on-chain allowance, request-bound HTTP 402 APIs, durable recovery, a verified merchant catalog and an actual model-driven buyer. Phase 05C records genuine model selection and automatic analysis after one local paid purchase. Phase 07 records merchant-authorized wallet repayment and duplicate-safe local recovery. Phase 08 confirms that the custom turnspike/1 payment path does not implement standard x402. Phase 06 documents native wallet fixtures, optional merchant QIE ID and a live official read-only MCP balance check. These evidence scopes support the integrated comparison above without implying that another product lacks any individual capability. Historical adoption figures remain in the dated evidence entries.
