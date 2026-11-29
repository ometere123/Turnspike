# Phase 10C · Mainnet canary preflight

Baseline 29070370037dd3f3295a612962de4a5a449cf813 on feat/hackathon-agent-paid-api. The live baseline is Fly release v4, image sha256:834923f7a658617b4ba3eba72b9f510c0bad3e09385f5bad2989294e276af2fa, and Vercel dpl_CVQiruudQuJhU4ubBrk8tdtgH1Mj. Production gateway health returned 200. Workspace config and new payment quotes returned 503. The legacy demo status route returned 404. The gateway reported seven delivered records and the activity price of 2,000 base units.

## Financial preflight

At QIE block 12,252,618 both pinned RPC endpoints agreed on chain 1990, vault runtime Keccak 0x590c9aefe212464ef0e4a20cb55f6308350cb5e49c23a40d2fb8e188776d0e88, six token decimals, the approved QUSDC contract, five-QUSDC deposit cap and gas price of 1.125 gwei. The latest and pending nonces agreed at the check.

| Wallet | QIE | QUSDC base units | Nonce |
|---|---:|---:|---:|
| Selected owner 0x23187BF36c9B935189cDa33DEEEc6912bC2A211B | 0.399537976 | 3,402 | 9 |
| Replacement signer 0x5E7926E8427c3DfF6Eec82E27dA5D53c6DB28bd4 | 0 | 0 | 0 |
| Merchant 0xceeFC1Cf07984D823Db90FaC317069F8BDCDB761 | 0 | 10,000 | 0 |

The selected owner had zero vault balance, zero approval, zero authorized signer, an existing merchant permission and no pause. The prior policy was 1,000 per call and 2,000 per UTC day. The wallet's 3,402 base units are sufficient to deposit 2,000 without a top-up. The apparent 1,000-unit remaining amount came from subtracting the raw account struct's historical spend without testing dayIndex. On common block 12,252,631 both RPCs returned stored day 20,781, current day 20,786, stored spend 1,000 and the dated spentToday getter returning zero. Effective remaining was 2,000. Both RPCs found the historic 1,000-base-unit Paid event at block 12,142,945 and event index 1. [Historical receipt](https://mainnet.qie.digital/tx/0x6aecd269e16613c2883b44c9ec3f5fd1d121e3b1f1663d0d7fe96c86307441f8)

### Owner review before any transactions

The only signing wallet for setup is the selected owner above, on QIE Mainnet. Refresh these estimates before presenting transactions and enforce one combined 0.005 QIE gas ceiling across setup and payment. The 0.003 QIE signer funding principal is separate.

| Operation | Destination and expected change | Dual-RPC gas estimate at preflight |
|---|---|---:|
| Native transfer | Replacement signer, exactly 0.003 QIE to fund gas and reserve | 21,000 gas, 0.000023625 QIE at observed price |
| Token approve | QUSDC token 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5, approve vault 0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c for 2,000 units | 46,949 gas, 0.000052817625 QIE |
| Deposit | Same vault, deposit 2,000 base units from owner | Re-estimate after exact approval or use a verified state-override simulation |
| Set policy | Same vault, select replacement signer with 2,000 base units each for per-call and UTC-day caps | 54,903 gas, 0.000061765875 QIE |

No merchant permission transaction needed at the observed state. The owner must review and approve every wallet confirmation personally. Leave signer gas funding until the hosted readiness, isolated quote restriction, grant, and ledger gates pass. Confirm actual fees from receipts. The signer may spend at most 0.002 QIE in gas for the payment and must retain the 0.001 QIE reserve at preflight. Allow at most 0.003 QIE for setup gas, including funding gas. Two receipt confirmations are configured for the gateway. Independently verify matching canonical receipts and actual confirmation counts through both RPCs before declaring acceptance. Production refunds remain off.

## Protected state and canary guard

Local SQLite integrity was ok with 23 calls, 2,529 microdollars accounted, no ambiguous cost reservations and no active session. The existing source was put under the application financial hold before taking the online SQLite snapshot and copying its SDK journal. The authoritative snapshot and journal were transferred over authenticated Fly SFTP, matched by SHA-256 on the host and installed with mode 0600 under the agent UID. The hosted copy retained the same financial hold and the local source remained held. No fresh budget rows were created. Use gpt-6-luna, eight calls, one purchase, AGENT_LIMIT_TASK=5000 and AGENT_LIMIT_LIVE=7529 for the absolute cumulative canary cap. Original accounting and availability remain $0.002529 charged, $0.047471 testing and $0.497471 application.

The v4 global quote switch is too broad for the canary. The candidate adds a server-private credential gate for new QUSDC activity quotes only and pins the authorized signer and owner. It preserves turnspike/1 proofs, prior redemption, delivery fences and holds. The candidate requires one expiring grant confined to one UTC day, one intended purchase and bounded model limits. The owner-only local hidden prompt verifies the encrypted signer password and stages configuration without starting a model request. Keep production on disabled controls until the reviewed artifact, protected credential staging and credentialed inactive health have all been independently verified.

## Acceptance status

**FAIL / incomplete pending credentialed readiness and manual owner setup.** The preflight was read only with respect to QIE Mainnet. No signer funding, setup transaction, autonomous payment, report delivery or paid model call occurred. Consequently no new transaction hash, request or log identifier, model tools, usage, generated analysis, objective outcome or execution recording exists. Production stays financially disabled. The desktop and mobile evidence is limited to unauthenticated preflight screenshots in local AppData under Turnspike10C-Evidence. It contains no grant or financial proof.

Phase 11 financial acceptance remains blocked. A later judge proposal requires a separate approval after successful canary closure. Start with one private expiring grant, one task, at most 0.002 QUSDC, a separately reserved signer gas ceiling and a separately approved aggregate model budget. Revoke the grant after judging and keep public browsing read only. No automatic on-chain cleanup is included.

## Follow-up checks

The host API verified the staged encrypted signer against the local checksum and approved public address, with UID 10002 and mode 0600. There was no plaintext unlock in the hosted runtime. The source temporary SFTP directory was root-private. The Fly SSH tunnel intermittently failed DNS and WireGuard service probes. The authenticated Machine Exec API completed the encrypted-file check without opening access.

Both TypeScript builds passed. Three focused tests passed, covering hosted routing, private quote permission, and mainnet signing refusal. A wider gateway run hit a local Hardhat startup failure and skipped its chain integration cases. The private quote test uses an isolated RPC fixture for token readiness and does not produce a payment. The current public transfer sample was independently queried on both RPCs. Address 0x3EcD3b3fa22Cc251301BA78F4Ba014f78B6FE542 appeared in both QUSDC Transfer events within blocks 12,252,851–12,254,650. It is a candidate for the later objective, subject to rechecking a useful current window. The sampled logs were read-only readiness evidence.

## Disabled hosted rollout

Fly release v5 runs manifest sha256:fba3cbcfdc7d01c5c40b08efd82f9eb2f330ea5447675d4714ce2e5987d04062 on the same Amsterdam machine 8514d1a4ee2408. The manifest config digest matched the local tested image cb05fe421da7c385f8ec3ce4468a3fd016677a013f17765f78c7e1c5e07baef7. The image reused the verified v4 production dependencies, replacing compiled gateway and agent files and the supervisor. No new machine or paid capacity was provisioned. The Linux smoke check passed with a 512 MiB limit and one CPU. Vercel was unchanged.

After rollout, both SQLite databases passed quick_check and seven historical deliveries were still present. The refund delivery fence exists, and the agent database, journal and encrypted signer all have mode 0600. The hosted agent ledger still has 23 calls, 2,529 microdollars and no unresolved reservations. Both the local and hosted agent copies remain held. Hosted loopback reported execution disabled. Public gateway health returned 200, workspace returned 503, new quotes returned 503 and the old demo returned 404.

The hidden PowerShell prompt is awaiting the owner. The local protected workspace configuration file has not been created, and the hosted signer cannot start credentialed readiness without it. Enter the replacement signer password only in the local prompt from scripts/Stage-TurnspikeCanary.ps1. Once successful, verify the generated grant configuration and staged secret names without exposing values. Stage a credentialed inactive runtime, verify key isolation, state, hold and scope, then present each wallet confirmation for the owner. Production funds, model calls and refund operations remain at zero for this phase.

## Inactive credentialed readiness

Owner completed the local hidden password prompt. The single grant configuration was verified and installed for UID 10002 with mode 0600. The existing tested image was restarted with the signer and model credentials loaded, with all execution and quote switches closed. The authenticated configuration and read-only policy endpoints returned 200 and matched the approved signer, owner, 2,000-unit task budget and gpt-6-luna. Fixture mode was false. Anonymous configuration returned 401, new quotes returned 503 and the old demo returned 404. Runtime inspection confirmed UID separation, no legacy demo key in either child, OpenAI and signer credentials only in the agent, HMAC only in the gateway, the ledger hold, 2,529 microdollars accounted, seven deliveries and active refund fencing. The cumulative canary limit is 7,529 microdollars including the existing spend and the purchase count limit is one. The current access grant expires November 29 at 11:21:15 WAT.

Both RPCs rechecked at common block 12,254,902. Owner and signer pending nonces still matched confirmed counts of 9 and 0. Approval and vault were zero, token wallet balance was 3,402 and effective day remainder was 2,000. Merchant permission already existed. Estimated gas for exact allowance approval was 46,949 units at a sampled gas price of 1.125 gwei, or 0.000052817625 QIE. The next manual handoff is approve(vault, 2000) only, with a maximum fee of 0.000150000 QIE for this step. Verify its canonical receipt with both RPCs before simulating and presenting the deposit. The signer is still unfunded.

### Owner setup receipts and funding exception

Both pinned QIE RPCs agreed on successful canonical receipts. Approval set 2,000 QUSDC base units at block 12,255,006 and cost 0.000052817625 QIE. The deposit credited 2,000 units to the selected vault account at block 12,255,038 and cost 0.000075429 QIE. Policy authorization at block 12,255,087 cost 0.000061765875 QIE. Both RPCs returned the dedicated signer, 2,000-unit per-call and daily caps, zero effective UTC-day spend, the existing merchant permission and an unpaused owner.

The owner funding transaction at block 12,255,115 transferred 0.004 QIE to the approved signer, exceeding the 0.003 QIE principal ceiling by 0.001 QIE. Both RPCs observed 0.004 QIE and pending nonce zero at the signer. Transfer gas cost 0.000023625 QIE. Total observed setup gas was 0.0002136375 QIE. The principal and gas are separate. Activation stopped at the funding exception. No autonomous payment, paid model call or corrective transaction was initiated. Production remained disabled. The owner must separately resolve the funding exception before canary activation.

[Approval](https://mainnet.qie.digital/tx/0x1fddcc7534fabe0cf4082063c94fd4434842e4e22bfdc0a9ec0c57e4145c11f9) · [Deposit](https://mainnet.qie.digital/tx/0xa18d39b5fdfbb983e6369e5aa1489cd6f69a801ccd848d5f98161f3a8ffe9357) · [Policy](https://mainnet.qie.digital/tx/0xa92366cc8cef5c3f832c38f85ab415b902850b8b4a7bebbac929ebc97379c24a) · [Funding](https://mainnet.qie.digital/tx/0x3994254272cfb71b0c2c66543543727376c448709342127c6cc17eab9f2c0766)

### Production mainnet acceptance

**PASS for the bounded purchase, durable delivery and automatic analysis.** The owner started one genuine gpt-6-luna run from the authenticated production Vercel workspace. It chose discover_services, get_spending_policy, inspect_service and purchase_service, then generated its final analysis on call five. The SDK performed the spending preflight and validated a private, 2,000-unit quote. The independently retained report and completed history survived a browser reload. Desktop and 390-pixel mobile evidence was captured in the acceptance session. No recording was captured.

The Fly machine 8514d1a4ee2408 used the reviewed image sha256:fba3cbcfdc7d01c5c40b08efd82f9eb2f330ea5447675d4714ce2e5987d04062. The single grant retained a 2,000-unit price and task ceiling, eight model calls, a 0.002 QIE payment fee ceiling and a 0.004 QIE signer reserve. The owner confirmed that the separate 0.040 QIE transfer was intentional. Both RPCs verified its receipt and the 0.044 QIE starting signer balance. [Additional owner funding](https://mainnet.qie.digital/tx/0x86748b25e2147964808676b8d4b0345d02aadcc72707b056707b6eef9024fae6)

Both pinned RPCs agreed on the successful canonical receipt in block 12,255,372, hash 0x81239bc7dc3cdd652c7c1ab5ed8c7589ab910d80eaa9a490c32800e3277dbbf0, with ten confirmations at observation. Paid log index 1 matched the selected owner, dedicated signer, merchant, 2,000 base units and request 0x4aa817b9ea6a6c5acdcdeeb06777883c3e069454b6a709dc0052c9187a77c79f. QUSDC log index 0 transferred exactly 2,000 units from the pinned vault to the merchant. Signer pending nonce advanced from zero to one. The gateway independently retained a 200 delivery response and eight delivered records including the seven historical deliveries. [Autonomous payment](https://mainnet.qie.digital/tx/0xef893feaccc976d067dc4352d106d3562a4175701e54a48f45cb6ed79e91efa7)

| Balance | Before autonomous purchase | After autonomous purchase |
| --- | ---: | ---: |
| Owner wallet QUSDC | 0.001402 | 0.001402 |
| Owner allowance QUSDC | 0.002 | 0 |
| Merchant wallet QUSDC | 0.010 | 0.012 |
| Signer QIE | 0.044 | 0.043898589125 |

The payment used 90,143 gas at 1.125 gwei, or 0.000101410875 QIE. Total actual setup and payment fees were 0.000338673375 QIE including both funding transaction fees. QIE funding principal is separate. The model reported 3,375 input and 372 output tokens across five calls, with zero cached and zero reasoning tokens reported. Additional accounted cost was $0.000610. The cumulative ledger is $0.003139, leaving $0.046861 of the original testing allocation, $0.496861 of the application allocation and $0.004390 of the canary ceiling. No retry was initiated.

The report found one outgoing transfer of 0.002 QUSDC from the selected owner to the vault, with no inflows, mint, burn or self-transfers in blocks 12,254,375 through 12,255,374. The model reported those figures and the coverage limitation correctly. It described 12,255,372 as the snapshot block. That was the settlement block. The report provenance hash matched block 12,255,374 on both RPCs and is authoritative for the snapshot.

Persistent production kill switches closed execution, signing, new purchases and new quotes after completion. The one-run grant was consumed and retained read-only evidence access until expiry. Production refunds and Cloudflare payment activation were outside the canary. No on-chain cleanup was initiated. Phase 11 can use this acceptance evidence. Any proposed judge spend still requires separate authorization and a new bounded, revocable grant.
