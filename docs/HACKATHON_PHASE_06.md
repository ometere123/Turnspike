# Phase 06 · QIE ecosystem integration

## Wallet

The owner console discovers the native provider through window.qie, recognizes the documented EIP-6963 identifier, and leaves other injected wallets available. A user can explicitly choose Connect QIE Wallet. The existing account reads, contract review and signer flow handle deposits, withdrawals, limits, agent authorization, merchant permissions, pause and revocation. The native integration handles supported account, chain and disconnect events. Wallet connection grants no workspace access.

Merchant registration can sign its existing EIP-191 challenge using the native provider. The provider's account and chain must match the registration before and after signing. The client checks the recovered signer as well. The catalog independently verifies the nonce, expiry, signature and registered merchant. Pasting a signature remains supported. The native extension was absent from the default local Chrome data checked. Browser tests used an explicitly injected fixture.

## Merchant identity

A merchant may add a .qie name to the signed registration. Operators run the following command after wallet verification for a chain 1990 registration:

```powershell
npm run catalog --prefix apps/agent -- .agent-state/agent.sqlite http://localhost:3000 identity REGISTRATION_ID
```

The CLI resolves the name through the official QIE Wallet MCP. It stores name, resolved receiving address when present, mainnet chain ID, source, checked timestamp and status. Missing identity, awaiting verification, matched, mismatch, unresolved, unavailable and stale have distinct representations. A match becomes stale after 24 hours. Repeating the command updates evidence without changing the merchant wallet, approval or publication. To change the receiving wallet, submit a new reviewed registration version and have the owner authorize it explicitly.

The public directory shows fresh matches on cards and discloses status on details. It carries the receiving address to the existing owner allowlist form for review. The form's existing opt-in QIE ID check remains available alongside the address. Agent service inspection can receive a fresh matched name as display metadata. The registered wallet remains the only allowed payment destination. Name resolution does not establish KYC, merchant reliability or endpoint control.

Live identity resolution was attempted on qie.qie. The official service reported its explorer verification dependency was unavailable, and no address was accepted. The unit suite verifies matching, mismatch, changed records, stale evidence, absence, unresolved and outage using clearly labelled fixtures.

## Official public QIE Wallet MCP

The pinned official endpoint is https://mcp.qie.digital/mcp over Streamable HTTP. Actual initialization and tools/list succeeded. The service advertised qie_get_balances, qie_resolve_name, qie_reverse_lookup, qie_get_tx_status, qie_list_tokens and qie_get_network_info. It does not require an API key. The Turnspike runtime exposes only qie_resolve_name and native-only qie_get_balances. Deployments can opt in with AGENT_QIE_PUBLIC_READS=true on the existing Node workspace. It is disabled by default, including ordinary local tests. Returned data expressly identifies public QIE mainnet chain 1990, independently of the execution chain.

The client uses a narrowly scoped Node fetch transport with fixed protocol version, per-call deadline, response limit, redirect rejection and one-second process-wide spacing. It validates tool arguments and projects only typed, network-checked response fields. Model objectives cannot supply endpoints, network overrides or arbitrary RPCs. The remote service receives only a public name or address and has no access to credentials or purchase state. The workspace preserves the eight-call runtime, settlement evidence, accounting and final summary reservation. Turnspike's separate MCP package still requires human payment confirmation.

Live implemented-client evidence: the official MCP returned mainnet chain 1990 and 1.0 QIE (1000000000000000000 wei) for the public zero address. This was a read-only observation and should not be used as a current balance without rechecking.

## Optional components

- QIEDEX · feasibility verified, no swap integration. The official OpenAPI returned 200 and documents quote and swap construction. A read-only chain 1990 quote for 1 QIE at 50 bps returned 0.168202 QUSDC expected, 0.167360 minimum, over WQIE/QUSDC. The quote supplied a router-checked route and quote timestamp. It is historical evidence. Use the official QIEDEX application for manual acquisition. Before implementing an in-app swap, independently verify the router, calldata, recipient, value, approval requirements, minimum received and an enforced deadline. Wallet confirmation and allowance deposit remain separate.
- Oracle · deferred. Official documentation describes AggregatorV3 and latestRoundData. The deployed contracts page consulted did not supply feed addresses usable to verify the QIE price, network, decimals and freshness. No fiat estimate was added.
- Safe · deferred. The official Safe application returned HTTP 200. The vault's existing owner methods are keyed to msg.sender. A Safe compatibility test should independently verify that the Safe holds the tokens, executes an exact approval and deposit, then proposes owner-policy and withdrawal calls as the actual sender. The current EOA browser signer path does not verify Safe compatibility. No Safe was created or funded.

## Sources

- [QIE developer portal](https://www.qie.digital/developers)
- [QIE Wallet integration guide](https://docs.qie.digital/qie-wallet-integration-guide-for-websites)
- [QIE Wallet and official installation links](https://www.qie.digital/wallet)
- [QIE ID overview](https://www.qie.digital/qie-id) and [QIE ID app](https://id.qie.digital/)
- [QIE Wallet MCP developer guide](https://mcp.qie.digital/developers)
- [QIEDEX OpenAPI](https://api.dex.qie.digital/openapi.json)
- [QIE Oracle deployed contracts documentation](https://docs.qie.digital/qie-oracle/deployed-contracts)
- [QIE Safe](https://safe.qie.digital/)

## Release and Phase 07 handoff

Phase 10 owner check: install the official extension, open the local or separately approved preview owner console, explicitly select QIE Wallet, approve account access, and verify account, chain and read-only balances. On a separate authorized test, sign the merchant challenge with the registered wallet and inspect the resulting server verification. Financial transaction verification requires separate authorization. Recheck a genuine merchant's existing .qie identity after the official resolver can verify its upstream records.

Roll back the workspace, CLI and frontend together if necessary. Disable AGENT_QIE_PUBLIC_READS to remove the optional agent tools without affecting the payment stack. Preserve SQLite and the payment journals, including identity audit history. No migrations affect the payment schema.

Phase 07 refund work should consume independently verified settlement, delivery and journal records. Keep identity, MCP observations, DEX quotes and optional oracle values outside refund eligibility or authorization. Retain stable purchase identifiers and the original merchant destination. Require a separate authorization and deployment review for any new financial flow.

## Verification summary

| Component | Classification | Evidence |
|---|---|---|
| Native QIE Wallet | Implemented and locally verified | Browser fixture exercised explicit selection, wrong-chain signalling, disconnect and real EIP-191 verification after a rejected signature. |
| Merchant QIE ID | Implemented and locally verified | Catalog tests covered matching, mismatch, stale evidence and unavailable records. A live positive match remains pending. |
| Official MCP reads | Implemented and live-verified | Official handshake and six-tool discovery, plus mainnet native balance through the shipped client. |
| QIEDEX | Feasibility verified but not implemented | Read-only route and router-checked quote. |
| QIE Oracle | Deferred | Feed contract and freshness unverified. |
| Safe | Deferred | Official app reachable, allowance workflow unverified. |

Contract regression passed 15 tests. Agent and catalog regression passed 20, followed by three passing focused QIE tests with one additional case. Gateway, middleware and SDK regression passed 92. Sixteen Chromium checks passed in the broader local selection and four passed in the final native/catalog selection. Backend type checking and the Next.js build passed. Desktop and mobile screenshots were captured with the injected native wallet fixture.

OpenAI expenditure was $0. The existing ledger verified $0.002529 accounted, $0.047471 testing remaining and $0.497471 application remaining. No production deployment or mainnet transaction occurred.

An independent read against rpc1mainnet.qie.digital returned chain ID 0x7c6 and the same zero-address balance, 0xde0b6b3a7640000 wei.

The Cloudflare gateway dry-run build and workerd regression also passed all 32 tests. This verification used local fixtures.
