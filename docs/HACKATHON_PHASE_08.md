# Phase 08 · Protocol decision and refund resilience

## Release decision

**NO-GO for standard x402 on QIE with the existing Turnspike vault.** Retain turnspike/1 and the existing request binding, journals, recovery and discretionary merchant refund workflow. No experimental release-path adapter was added. Closed PR #7 remains historical research at a92eaaa315f3055daf08b1bada542a50af312b60. Its custom turnspike-allowance scheme required a specially modified client. Other historical local branches were inspected without merging or restoring them.

| Area | Verified finding |
|---|---|
| Specification and versions | x402 v2 uses PAYMENT-REQUIRED, PAYMENT-SIGNATURE and PAYMENT-RESPONSE HTTP headers with encoded payloads and CAIP-2 network identifiers. Examined the published exact EVM specification and upstream revision 0916131ace0c5e12472d09cfc166d35a2ba40a68. npm metadata pins core, evm, express, fetch and extensions to 2.32.0 for this review. No runtime dependency was added. |
| EIP-3009 | The exact scheme can use token-native transferWithAuthorization. The verified QUSDC contract ABI has no transferWithAuthorization or authorizationState. Corresponding read-only calls reverted. |
| EIP-2612 | The exact EVM extension can sponsor a permit that grants approval to Permit2. It does not replace Permit2 or its proxy. QUSDC has no permit, nonces or DOMAIN_SEPARATOR in its verified ABI. Read-only probes reverted. |
| Permit2 | The upstream Exact implementation requires canonical Permit2 at 0x000000000022D473030F116dDEE9F6B43aC78BA3 and Exact proxy at 0x402085c248EeA27D92E8b30b2C58ed07f9E20001. Both had empty code on both QIE RPCs. The upstream Upto proxy 0x4020A4f3b7b90ccA423B9fabCc0CE57C6C240002 also had empty code. There was no deployment at those addresses to match against the reference. |
| ERC-7710 | The published exact specification describes delegated smart-account payments with a deployed compatible delegation manager and opaque permission context. The inspected ordinary TypeScript 2.32.0 Exact client and facilitator dispatch EIP-3009 and Permit2. No usable QIE delegation manager or relevant compatible account was verified. ERC-7710 has no one canonical manager address. |
| Facilitators | The public x402.org facilitator /supported response returned HTTP 200 and did not advertise eip155:1990. The CDP endpoint could not be reached from this environment and its QIE support was not verified. This is not a survey of every provider. The standard documents custom EVM registration and self-hosting, but either would still need a verified QIE settlement path. |

Read-only RPC observations used rpc1mainnet.qie.digital at block 0xbacbc2 and rpc2mainnet.qie.digital at block 0xbacbc4. Both returned chain ID 0x7c6. The QIE explorer marked QUSDC and TurnpikeAllowance verified. Both RPCs returned 6 QUSDC decimals, the configured vault token address, and identical runtime hashes:

| Contract | Bytes | Runtime keccak256 |
|---|---:|---|
| QUSDC 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5 | 6096 | 0x86c3675b798fef82ca801afa2f12eae09dfaa68772389ef78fa33cf18a649510 |
| TurnpikeAllowance 0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c | 9610 | 0x590c9aefe212464ef0e4a20cb55f6308350cb5e49c23a40d2fb8e188776d0e88 |

The vault holds owner deposits and enforces authorization, per-call and UTC-day limits, merchant allowlisting, pause, revocation and per-merchant request replay protection in pay. EIP-3009 and Permit2 withdraw from the token-owning signer. ERC-7710 would use a different smart account and authorized delegation manager. None of the verified standard paths invokes the existing vault pay operation. Wrapper headers or a self-hosted facilitator cannot supply the required authorization as the owner's trusted agent without changing the payment path. Direct signer balances or token approvals would also bypass the vault's policy, Paid event and journal-based recovery, which the current refund workflow relies on.

Future work needs verified QIE contracts and facilitator support for a standard path, an independently reviewed way to preserve all vault restrictions, and an unmodified client-to-merchant proof that covers request binding, receipt verification, recovery and refund eligibility. An owner must separately authorize any infrastructure change. The release has no x402 adapter or standard compatibility claim.

Sources: [x402 v2 specification](https://github.com/x402-foundation/x402/blob/0916131ace0c5e12472d09cfc166d35a2ba40a68/specs/x402-specification-v2.md), [Exact EVM](https://github.com/x402-foundation/x402/blob/0916131ace0c5e12472d09cfc166d35a2ba40a68/specs/schemes/exact/scheme_exact_evm.md), [network support](https://github.com/x402-foundation/x402/blob/main/docs/core-concepts/network-and-token-support.mdx), [QIE developer portal](https://www.qie.digital/developers), [closed PR #7](https://github.com/ometere123/turnspike/pull/7).

## Backup and restore

1. Block external paid ingress and merchant operator commands. Stop new agent runs. Drain all paid delivery workers and stop every writer to SQLite and the journal, including any SDK CLI, housekeeping and refund operators. Record chain, trusted contract, merchant and the last known confirmed checkpoint. Do not reuse a Cloudflare standby as an active payment path.
2. Prepare a protected JSON file with gatewayDb, stateDb and journal as absolute paths to the authoritative Express SQLite, agent SQLite and SDK FileJournal JSON. Preserve the existing HMAC keys and secure signer configuration through the owner's separate secret backup policy. Keep the backup outside any public directory. Apply restrictive Windows ACLs or equivalent filesystem controls, including the parent directories and copied artifacts. Hashes check integrity against the manifest, not authenticity against an attacker with write access.
3. Run the backup command after confirming writers stopped. It refuses active delivery leases and agent process sessions. The two SQLite files use SQLite's online backup API and integrity checks. The journal is copied verbatim. The manifest records SHA-256 for all three. Sequential snapshots are cross-store consistent only while all writers stay stopped.

```powershell
npm run financial-backup --prefix apps/agent -- backup protected-paths.json D:\protected\backup-2026-11-28 WRITERS_STOPPED
npm run financial-backup --prefix apps/agent -- restore D:\protected\backup-2026-11-28 D:\protected\restore-review
```

4. Restore to a fresh directory behind blocked ingress. Checksums and integrity are checked before the completed directory is published. The restored gateway and workspace both start on financial hold. Keep the original stores, HMAC keys and old journal, even if damaged, for comparison. Use the restored journal and stores together. Do not enable any legacy gateway during restore.
5. While held, inspect known payment, journal and refund records and reconcile known refund hashes. Compare the outage interval with canonical Paid logs and merchant token-transfer/nonce history on independent RPCs. Scan bounded orphan windows. Compare newer backups and merchant wallet submissions to identify approvals made after the backup. Missing challenges or lost refund signatures cannot be reconstructed from a receipt. Missing state is a release blocker, not a reason to retry a charge or repayment.
6. Only after independent operator review of the full loss window, with all services stopped and ingress still blocked, can operators remove the gateway meta row keyed financialRestoreHold and the agent operational_holds row named restore. This is a manual release decision. Take a new protected backup first. If the loss window cannot be resolved, keep that copy held. Reopen agent and merchant ingress only after verifying the fence-aware versions and authoritative stores.

## Reorg, uncertainty and rollback

The existing canonical receipt and confirmation checks still gate refund confirmation. A confirmed record whose original settlement or refund receipt is now missing or inconsistent moves to CONFIRMATION_REVIEW on operator reconciliation. Historic hash and block data are retained. A thrown RPC error leaves the record unchanged. The same authorized refund can be reverified if canonical evidence returns. An unseen replacement, dropped transaction, unrelated nonce use or mismatching block does not authorize another transfer. No replacement or automatic unlock is available.

New owner requests and merchant approval may be separately disabled with allowRequests and allowApproval in the protected refund config. Existing reconciliation remains possible. Refund and restore guards are independent of those switches. A SQLite trigger rejects a legacy delivery lease transition for a fenced purchase, and additional restore triggers reject payment writes. A legacy binary can still read and replay stored responses without consulting the hold. A stale copied store may also lack the latest fence rows. Rollback to legacy gateways is therefore unsafe for active payments while relevant records exist. Prefer disable ingress or roll back only to a fence-aware version using the same store. Cloudflare payment standby remains disabled.

The runtime uses one configured refund RPC. Conflicting independent observations require operator review and closed ingress for affected records. Phase 09 should require agreement from distinct trusted endpoints, an operational recheck of potentially reorganized confirmed receipts and a documented confirmation policy. As a conservative starting proposal use at least 12 blocks for mainnet refund review, with fresh canonical receipt and block-hash agreement before acting. Validate this against QIE's actual finality and operational requirements. No fixed confirmation count eliminates reorg risk.

## Verification

| Suite | Result |
|---|---:|
| Agent and catalog, including offline genuine-agent runtime fixtures | 22 passed |
| Gateway, middleware, SDK and CLI | 103 passed |
| Chromium workspace, refund, registration and native wallet | 8 passed |
| Final focused backup, restart, reorg and refund integration | 1 passed |
| Backend type check and Next.js production build | Passed |

The focused integration captured backups before and after refund approval. The older restore lacked the approval, but both restored services were held and the original journal replay key survived. The newer restore retained the same refund ID, append-only history, authorization and nonce reservation. A corrupt journal was refused before publishing its destination. An older-style direct SQL lease update was blocked by the fence. The current HTTP gateway returned 503 while held.

An unmined or unconfirmed refund stayed pending. A controlled contradictory receipt block hash stayed pending against a canonical block lookup. A second configured confirmation was required when the threshold was two. After local reorgs removed the refund and then the original payment, the refund stayed fenced for review. An unrelated transaction consuming the reserved nonce was not accepted. Tests also verified ongoing reconciliation with both new refund switches disabled. Cross-provider production consensus remains a Phase 09 requirement.

The browser verified a local refund of 0.002000 mock QUSDC to the owner wallet and displayed zero net retained resource charge, unchanged original vault debit, an incomplete objective, and no stale approval notice. Model and gas costs were shown as outside the resource refund. Desktop and mobile artifacts were captured from the local fixture run. No mainnet payment, refund or deployment took place. OpenAI expenditure was $0. The original ledger remains $0.002529 accounted, $0.047471 testing remaining and $0.497471 application remaining.
