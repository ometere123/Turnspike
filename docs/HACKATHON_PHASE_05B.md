# Phase 05B · Genuine browser acceptance

## Context diagnosis

Phase 05 stopped at the application input guard before sending its fourth provider request. The earlier calls reported 457, 598 and 933 input tokens. These are three separately billed requests. They do not give the token count of the fourth request. No provider context-window error occurred.

We reconstructed the serialized requests using the recorded objective, validated tool arguments, service definitions and policy snapshot. With representative call IDs and the original configuration, the byte-plus-framing estimates were about 3,729, 4,422, 5,877 and 6,521. The fourth exceeded the 6,000 limit. Exact rejected-request bytes were never stored. The conservative estimator counts UTF-8 JSON bytes and adds 768 units of framing margin. It overestimated the first three observed token counts substantially. The full function schema travels with each action turn. The old inspection result repeated input schema and projection details, and the policy result returned details that the model did not need to decide whether to buy. Each response was retained in its original tool-call pair on successive turns.

Phase 05's fallback dropped earlier pairs before making the next paid request. It addressed the immediate guard failure but could discard the discovery or schema information the model needed. Phase 05B takes less space in the first place. Instructions are shorter. The model gets compact service inspection and policy results, and the operator retains the detailed service definition and policy evidence. The estimator and spending limits remain unchanged. The durable usage events now record the conservative input bound next to provider usage.

The existing final call omits payment tools and uses the objective and verified delivery evidence. This reserves a call for bounded summary work. Within the $0.005 test budget, five calls at up to 6,000 estimated input units and 400 output tokens each have a combined conservative estimate of at most $0.004750 at the configured Luna accounting rates. Post-payment failure still preserves the delivered resource and the journal.

## Offline verification

- Agent and catalog regression passed 15 tests, including context-size refusal, durable budgets and payment recovery.
- A new deterministic test replayed discovery, full service selection, policy and purchase through the real request builder, SDK and local vault. It retained three earlier tool results at the fourth request. The fifth received the verified transfer data and transaction reference without payment tools and completed automatically.
- Five Chromium catalog and workspace checks passed, including explicit dry-run quoting, payment, delivery, page reload, automatic summary and recovery without a second charge.
- Strict backend typecheck and optimized Next.js build passed.

The workspace shows QIE with up to six fractional digits, retaining exact wei in technical details. Service details show configured chain and endpoint and identify loopback gateways as local. The header is in normal document flow at all widths. Workspace and detail page spacing is reduced.

## Genuine execution

Run 81f3f690-cf37-4fb5-bbd9-70222fa58833 used gpt-6-luna and the original persistent ledger. The browser authenticated, submitted the objective and reloaded the same history. The model chose discover_services, inspect_service, get_spending_policy and get_service_quote. The quote for 0.002000 mock QUSDC passed the real SDK preflight. The fourth request's recorded input bound was 5,117, and OpenAI reported 744 input tokens. All five requests completed.

The model used every action turn on read-only tools. The fifth turn finished automatically and said explicitly that no resource had been purchased. There was no payment, settlement, delivery, or analysis of purchased data. The genuine browser acceptance gate therefore remains open. This was a tool-turn scheduling issue, distinct from the previous context guard. The runner now explains the last action turn and, after successful discovery and policy inspection on a funded task, hides standalone quote and inspection tools on that turn. The model still chooses whether to buy, which service to use, or whether to answer directly. The combined purchase operation runs the same quote and policy checks.

| Call | Provider input | Provider output | Conservative input bound |
|---|---:|---:|---:|
| 1 | 403 | 15 | 3,411 |
| 2 | 544 | 27 | 4,120 |
| 3 | 665 | 16 | 4,690 |
| 4 | 744 | 60 | 5,117 |
| 5 | 648 | 79 | 3,860 |
| Total | 3,004 | 197 | |

Phase 05B added $0.000476 in accounted OpenAI cost. The original ledger now records $0.001338 total, leaving $0.048662 testing and $0.498662 application. Nothing was charged in QUSDC. The one-run allowance was consumed. Desktop and mobile screenshots record the real quote-only result. The follow-up scheduling change was tested offline. A further genuine run requires separate authorization.

## Follow-up

[Phase 05C](HACKATHON_PHASE_05C.md) separates objective completion from a quote-only stop and verifies the eight-call runtime.
