# Phase 07 · Recovery, merchant refunds and reconciliation

## Trust model

The vault settles directly to the merchant. Recover an interrupted purchase with the existing SDK journal and original purchase key. A refund is a separate full ERC-20 transfer from the merchant to the original owner wallet. It does not reverse the original transaction, automatically refill the internal allowance, guarantee compensation, or make payment and delivery atomic. The merchant may reject the request or lack funds.

## Records and lifecycle

Refund rows, nonce reservations, audit events and orphan observations are additive tables in the authoritative merchant SQLite delivery database. Each refund records the purchase key, request ID, chain, contract, token, original owner, agent, merchant and exact base-unit amount. Canonical original transaction, block hash, block number and event index are kept alongside recorded delivery attempts. A refund adds an approval intent, merchant signature, authorized nonce, repayment transaction and verified transfer event. Private workspace views return refund status, audit history and evidence without the approval signature or the delivery proof.

| State | Transition and effect |
|---|---|
| REQUESTED | Owner-scoped workspace request after confirmed payment and a failed handler attempt. Recovery remains available. |
| REJECTED | Merchant-side protected operator decline. No refund funds move and recovery remains available. |
| SUBMISSION_UNCERTAIN | Merchant signature accepted and exact nonce reserved. Delivery is fenced before the CLI prints an unsigned transfer. |
| SUBMISSION_PENDING | Matching wallet transaction found, but canonical confirmation threshold is outstanding. |
| REFUND_CONFIRMED | Successful canonical receipt and exact token Transfer event verified. Delivery stays fenced. |
| FAILED | Canonical revert verified. The record remains fenced for operator review. |

A request is idempotent by original purchase and unique by request ID and original event. The nonce reservation is unique for the merchant and chain in the configured store. A repayment hash can be attached to only one record. An unseen transaction or RPC failure leaves the unresolved refund in place. There is no automatic replacement or unlock. An external transfer outside this operator workflow can still create a duplicate repayment.

## Eligibility and execution

The operator-configured provider verifies chain ID and the vault's token. An original receipt must be successful, canonical and sufficiently confirmed, and must contain exactly one matching Paid event for the trusted contract and registered merchant. Request ownership, signer, amount and request ID are compared with the grant, original run and the shared merchant ledger. The eligible ledger state is paid with at least one recorded failed handler attempt and no active lease or stored response. Overpayments or mismatched ledger amounts are referred for review rather than inferred.

Approval and delivery claim use immediate transactions on the same SQLite database. A DELIVERING row blocks approval, including a stale lease that has not been resolved through normal recovery. If approval wins first, middleware denies a new delivery lease. Completed delivery stays available for ordinary replay. Different SQLite copies, independent merchants and Cloudflare do not share this fence. Enable this workflow only when every delivery process uses the exact authoritative database and refund-aware middleware.

The merchant controls the wallet used for both EIP-191 approval and transaction signing. No private key is stored by this implementation. Authorization binds the refund ID, original event, chain, contract, merchant, nonce, expiry and exact token transfer calldata. Reconciliation verifies the actual transaction target, sender, nonce, value and calldata, and requires a canonical receipt mined after approval's observed block. It confirms repayment only when the exact full token Transfer event matches the merchant, original owner and amount. A later canonicality mismatch returns an operator-review error and does not permit a replacement.

## Workspace and operator CLI

Set AGENT_REFUND_CONFIG to a private JSON file with dbPath, rpc, origin, chainId, contract, token, merchant and confirmations. The origin must exactly match the trusted service's origin. Configure the actual gateway SQLite path, not a backup copy. The feature defaults off. Browser requests require the original run grant and purchase key. The workspace exposes recovery, a reasoned refund request, polling of the refund and original receipt history, and JSON export. On confirmed repayment it shows the original objective as incomplete. The original gross payment and stable purchase evidence remain visible. Refunds never invoke the model.

Run these commands only from a protected merchant operator account with access to its own database and configured network:

```powershell
npm run refunds --prefix apps/agent -- merchant-refund-config.json list
npm run refunds --prefix apps/agent -- merchant-refund-config.json inspect REFUND_ID
npm run refunds --prefix apps/agent -- merchant-refund-config.json intent REFUND_ID
npm run refunds --prefix apps/agent -- merchant-refund-config.json approve REFUND_ID signed-intent.json
npm run refunds --prefix apps/agent -- merchant-refund-config.json reconcile REFUND_ID TRANSACTION_HASH
npm run refunds --prefix apps/agent -- merchant-refund-config.json reject REFUND_ID "Reason for decline"
npm run refunds --prefix apps/agent -- merchant-refund-config.json orphans FIRST_CONFIRMED_BLOCK LAST_CONFIRMED_BLOCK
```

Review the requested reason and failed attempts before signing. The intent command emits an intent object and the exact message to sign. Save the intent object and merchant wallet's signature as fields intent and signature in a private signed-intent.json. Approval freezes delivery and outputs a transaction description. Review the target token, exact recipient, calldata and reserved sender nonce, then submit once from the merchant wallet using a signer that honors the nonce. Do not use a wallet that silently selects a different nonce. Save the transaction hash and reconcile it. The CLI neither signs nor broadcasts. If the wallet rejects the request or the submission is uncertain, retain the record and investigate the reserved nonce before any out-of-band action.

## Orphans and Operations

The operator can inspect a bounded window of up to 256 confirmed blocks and 100 Paid events for its configured merchant. A verified payment without a corresponding challenge is written as INVESTIGATE_MISSING_DELIVERY_RECORD with network, transaction, block and log index. A missing record establishes no delivery outcome. The operator should compare backups and customer evidence. The scanner creates no challenges, proofs or refund approvals. Missing-row repayments require separate operator review outside this fenced workflow. Public Operations remains limited to its existing settlement and merchant-reported delivery views. It does not publish private refund or orphan records or compute net settlement from incomplete coverage.

## Release sequence

Phase 08 should test rollback and backup restore of the delivery database with refund nonce reservations and unresolved rows intact. Probe RPC outage and reorg evidence, attempt cross-merchant access and review operational procedures for failed or unseen transactions. Phase 09 should configure confirmation policy and filesystem isolation, and verify every redemption path runs fence-aware middleware before enabling refunds. The current workspace signer remains local-only. Cloudflare must remain outside the approval boundary until its delivery ledger supports equivalent atomic fencing. Do not use the catalog or QIE identity for financial authorization.

For rollback, disable new workspace requests by removing AGENT_REFUND_CONFIG. Keep the refund-aware middleware active for fenced records. Preserve the authoritative database, backups and operator evidence. Rolling back to middleware that ignores the fence is unsafe while authorized or refunded rows remain.

The operator's wallet may sign the exact approval message using its normal EIP-191 sign-message flow. With a selected EIP-1193 provider and ethers BrowserProvider, the operation is signer.signMessage(message). For the distinct refund transaction, verify the wallet chain and selected merchant address, then review the approved transaction using signer.sendTransaction with the approved chainId, nonce, to, data and zero value. Inspect the wallet confirmation and keep the returned hash for reconcile. These are separate wallet prompts. Do not paste merchant keys or secrets into a browser console or a config file.

## Local acceptance

All four local scenarios passed using the actual local chain 31337, the original vault contract code, mock QUSDC, middleware and SDK. The browser used a deterministic model fixture. No OpenAI request was made.

- Recovery reused the original journal key after a controlled outage. The Chromium assertion found one submission, the same settlement hash, one delivery event and automatic completion.
- The browser refund run settled purchase 0x204a30aafaf84aad7796fb3f71a02992bbe82daeaddec281537e10f37658090d. The merchant authorized and separately sent refund 0x0817a1ff1c0388ce9415eabbb9cf4cd1740c222f51b0fc741359f077d68b329f. The workspace showed confirmed repayment and incomplete objective. Direct balance reads in QUSDC base units were owner 1,875,000 to 1,877,000, merchant 52,000 to 50,000 and internal vault 998,000 to 998,000. The original purchase debited the vault from 1,000,000 to 998,000.
- Owner and grant isolation, an invalid merchant signature, concurrent approval, active lease refusal, pending and unseen submissions, insufficient token balance, canonical revert, successful restart reconciliation and reuse of one repayment as evidence for a different purchase were exercised. Delivered-resource requests were refused.
- The lost-challenge fixture removed the local store row for the verified payment 0x8d647cfff07945cdcb476890a0baf6feb4994e036e89437ba71a20b6b821d0b2. The scanner wrote an investigation observation and did not recreate a challenge or issue another refund.

| Suite | Actual result |
|---|---:|
| Contract | 15 passed |
| Gateway, middleware, SDK and CLI | 103 passed |
| Agent and integration | 22 passed |
| Final focused refund integration | 1 passed |
| Final Chromium workspace, refund, catalog and native wallet selection | 8 passed |
| Strict backend and Next.js build checks | Passed |

An earlier Chromium run had one fixture failure because the simulated permanent outage leaked into the next buyer scenario. The fixture now resets it after repayment. The final run passed. Desktop and mobile screenshots show the genuine local repayment rendered by the workspace. The unchanged ledger accounts for $0.002529, with $0.047471 testing and $0.497471 application remaining. No production deployment or mainnet transfer occurred.
