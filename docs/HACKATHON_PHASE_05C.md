# Phase 05C · Autonomous browser execution

## Execution and objective status

Phase 05B finished inference after four read-only actions. The fifth call was already reserved for the final answer, so it could not purchase the quoted resource. Phase 05C defaults to eight calls, with at most seven action turns. The final turn remains tool-free. Tasks can finish earlier. The last action turn still drops redundant inspection and quote tools when discovery and spending policy are known on a funded task.

The product cap remains $0.01 per task, two purchases and one active session. The input guard is 6,000 conservative units and the default output allowance is 500 tokens. The serialized-byte estimate and provider usage are recorded separately. Oversized history is compacted to the latest complete call pair, with an explicit omission marker when that result itself does not fit. A post-delivery context or budget limit can switch directly to the tool-free verified summary. No additional paid model is used to compact history.

The reservation transaction checks that an action request leaves enough room for one conservative maximum-size final response across the task, testing and application caps. The allowance remains in those existing accounts. The final response can use it without a second reservation for unused headroom. Timeouts and payment restrictions are unchanged.

Model responses use a structured objective assessment with an outcome, required and used delivery flags, and answer text. Durable delivered evidence is required for a claimed paid analysis. Transaction references are compared with verified evidence. A quote-only explanation, a partial answer, a policy refusal, pending settlement, pending delivery, a cancellation and an execution failure have distinct run statuses. A task that has no need for a purchase may still finish successfully. The objective assessment does not independently prove every assertion in free-form model text. Verified financial facts and settlement records remain separately inspectable.

The acceptance harness enforces the same cumulative ledger ceiling for both authorized attempts, starting from the recorded $0.001338 baseline. It compares vault balances before and after and requires one confirmed purchase with a matching verified transaction and delivered report. Its setup is local Hardhat with mock QUSDC.

## Verification

Offline results: 18 agent and catalog tests passed. Six Chromium tests passed against the local service stack. The replay selected discovery, inspection, policy, quote and purchase through the real request builder, SDK and vault. Its tool-free answer used the delivered report and transaction reference without a manual completion step. Budget refusal, oversized context, pending delivery recovery and duplicate-payment prevention remained covered. The optimized Next.js build and backend typecheck passed.

### First live attempt

Run 0b522a87-d5cd-45b7-a4d3-6d50d542cb57 selected discovery, inspection, spending policy and purchase. Purchase independently validated the quote, settled once for 0.002000 mock QUSDC and delivered a verified report. The vault balance delta was exactly 2,000 base units. The model summarized the delivered data automatically and correctly marked the objective partial because the local chain had only 12 of the approximately 100 requested blocks. OpenAI reported 3,543 input tokens and 291 output tokens. Accounted cost was $0.000590.

The second fixture mines empty local blocks to head 99 before the task starts. A deterministic verification against that fixture passed all three focused tests and confirmed the report scans 100 blocks while preserving the verified movement totals. This adjustment affects the local acceptance fixture only.

### Second live attempt · acceptance passed

Run 0d6b53f9-de7d-4123-b8a3-51708afa31b3 completed using gpt-6-luna. After signing in through the browser, the model chose discover_services, inspect_service, get_spending_policy and purchase_service. The real SDK validated the quote and merchant, and local chain 31337 recorded one payment for 0.002000 mock QUSDC. The vault debit was exactly 2,000 base units. The independently checked receipt was in block 100, transaction 0x9cb89b19cb1d27af184f5a0f123d17e64310af1f9ed968783dd172bfca9cab96. The paid gateway delivered the activity report. The same browser run survived reload and completed its analysis automatically after five model calls. Desktop and mobile screenshots capture the final state.

The model reported 0.625 QUSDC inflow, 0.050 outflow and +0.575 net across blocks 1–100. It identified one 0.500 QUSDC mint, no burns and no self-transfers. These figures match the verified report for the local wallet. RPC-scoped coverage does not imply broader accounting completeness.

| Live attempt | Input tokens | Output tokens | Accounted USD | Local purchase |
|---|---:|---:|---:|---|
| First | 3,543 | 291 | $0.000590 | 0.002000 mock QUSDC on a separate local fixture. Objective partial. |
| Second | 3,544 | 313 | $0.000601 | 0.002000 mock QUSDC. Objective fulfilled. |
| Total | 7,087 | 604 | $0.001191 | Two separate local runs, one debit per run. |

The existing ledger now accounts for $0.002529, leaving $0.047471 of the original testing allocation and $0.497471 of the application allocation. Both runs fit the combined $0.005 additional cap. There were no further paid tests. Acceptance applies to the authenticated local browser workflow. Production and mainnet settlement remain outside this verification.
