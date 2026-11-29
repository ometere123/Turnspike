# Phase 09 · Final security and release readiness

## Release decision

**NO-GO for enabling mainnet autonomous purchases or production refunds today.** Proceed into Phase 10 for owner-approved inspection and staging. Keep turnspike/1, keep Cloudflare payments disabled, and retain the existing mainnet vault for this hackathon. The current signer intentionally refuses all chains except loopback Hardhat 31337. There is no verified mainnet agent container, signer policy, private ingress or authorized mainnet test. The current gateway still advertises its legacy demo flag. A gateway update requires authenticated infrastructure access and owner approval.

## Implemented hardening

- Mainnet refund configuration now requires the two pinned QIE HTTPS RPC URLs, distinct hosts and at least 12 confirmations. Both must report the configured chain and vault token. Both canonical observations must agree on the original and refund receipts, their status, block hash, block number, parties and logs. Each endpoint must independently satisfy depth. Pending merchant nonce observations must agree before approval. A disagreement leaves pending requests unresolved. A previously confirmed refund moves to confirmation review without releasing its delivery fence. The two endpoints are distinct hosts, and their backend independence remains an operator question.
- Express can pause fresh challenges using PAYMENT_CHALLENGES_ENABLED or PAYMENT_CHALLENGE_HOLD_FILE. It rechecks the switch after paid-route preflight. Existing verified recovery and stored replay still work unless a refund fence or restore hold applies.
- The authorized workspace can pause new financial broadcasts through AGENT_PURCHASES_ENABLED or the disable-purchases marker. The signer checks before signing and immediately before broadcast. Model-only runs and already-paid redemption can continue when the execution switch allows them. Earlier pending submissions remain in the journal. On-chain pause or agent revocation is the owner's own stronger gate.
- Workspace launch now requires an explicit grant expiry for each configured record. A revoked-grant-GRANT_ID file blocks new access and aborts that grant's active task on the existing watch tick. Logout clears browser storage. The service accepts exact configured origins and bearer grants rather than browser cookies. The frontend still holds grants in session storage, which is accessible to scripts in that origin.
- Public catalog registration and operator publication can be disabled separately. Endpoint inspection still requires a protected operator command. The pinned destination resolver checks the selected IPv4 address and rejects redirects. Wallet, endpoint and QIE ID evidence remain separate from payment authority.
- Workspace launcher accepts process-injected model credentials without a root dotenv file. Unix entry points use a private creation mask. Gateway error logs emit a bounded code instead of raw exceptions. Runtime files and SQLite sidecars have new ignore patterns. Existing volume ACLs must still be verified before deployment.

The existing payment protocol was preserved. Refund approvals and leases use the same Express SQLite transaction boundary. Restore holds still cover quotes, redemption, replay and store writes. Existing refunds can be reconciled with new requests and approvals off. An older gateway can bypass the read-side hold and must never serve paid routes while protected records exist. Deployment must use one authoritative delivery database. Cloudflare standby and independent merchant stores do not share this atomic boundary.

## Vault verification and deployment recommendation

Both official QIE RPCs returned chain ID 1990, QUSDC 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5 and cap 5,000,000 base units for existing vault 0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c. Observations used blocks 0xbacf6d and 0xbacf6f. The verified explorer contract and original deployment receipt remain in the repository evidence. The live runtime hash agrees with Phase 08.

| Artifact | Runtime bytes | Keccak-256 |
|---|---:|---|
| Existing mainnet vault, coverage-instrumented | 9,610 | 0x590c9aefe212464ef0e4a20cb55f6308350cb5e49c23a40d2fb8e188776d0e88 |
| Clean build with matching constructor values on Hardhat | 3,570 | 0xc7087859ae780dffcfc2db0775d2225c619b48b145b42d1564297c18bbb220f1 |

Clean build uses Solidity 0.8.20+commit.a1b79de6, OpenZeppelin 5.1.0, Berlin and optimizer 200. A forced ordinary compile generated the artifact without running coverage. Creation bytecode hash is 0x1a3d9f987ead1648e3f60b850e007ffed107fb5dfe73d0710eaaed1a0617fc57. Local deployment used 848,216 gas and exposed the expected token and cap. The clean artifact is a comparison aid, and no replacement is approved. The differing runtimes do not establish equal security. A read-only mainnet fork was attempted. Hardhat refused historical execution because chain 1990 has no configured hardfork activation history. No behavioural equivalence claim follows.

Slither 0.11.5 analyzed the pinned build with 101 detectors and reported four findings. They concern strict day-index comparisons and timestamp dependence in pay and spentToday. These comparisons implement the UTC-day allowance and make the boundary depend on chain timestamps. The documented consequence remains that adjacent UTC days allow two separate daily allocations. This is an internal review, not an independent audit.

Recommend retaining the verified vault and 5 QUSDC cap for the hackathon. A new deployment would require owners to withdraw and redeposit and reapply policies and merchant permissions. Historical verification would need to retain the old vault address. The existing contract cannot migrate or upgrade accounts.

## Confirmation decision and remaining security work

QIE documents 1–2 second finality. Both RPC hosts returned responses to safe and finalized tags in the sampled sequential checks. Those samples did not establish what those tags guarantee, since the head advanced between calls. The code relies on matching canonical block hashes and separately sampled confirmation depth. At illustrative 1–2 second blocks, twelve confirmations add around 11–22 seconds after inclusion, plus access and provider lag. The adjacent sampled headers were four seconds apart. At that cadence the same wait is around 44 seconds. None is a finality guarantee. Review agreement and timeouts on the real deployment before enabling refunds. Require owner acceptance of the threshold, authoritative store and manual escalation policy.

Production remains blocked on authenticated Fly inspection, verified removal of the legacy demo, release digest and volume/ACL confirmation, and a controlled mainnet signer and budget test approved by the owner. Refunds should remain disabled until each paid ingress owner verifies the fence and restore rehearsal on the target topology. Establish independent operational RPC quorum before treating the two hostnames as provider independence. EIP-1193 native-wallet coverage remains fixture-only. Mainnet identity matching still depends on availability of the official resolver.

## Infrastructure and dependencies

- Public Fly gateway health and config returned 200. The config reported chain, token and vault as expected, confirmations 2 and demoEnabled true. No legacy execution route was invoked. Fly's CLI session expired. The owner must run fly auth login, then verify app status, machine/image identity, release history, persistent volume, free capacity, health, billing and a current rollback candidate. These authenticated details remain unverified.
- Authenticated Vercel inspect showed production deployment dpl_A7rAkGU7q9cz2NfjytkvnYE1ZBkC READY with turnspike-qie.vercel.app and turnpike-qie.vercel.app aliases. Public home returned 200. The deployment API reports source commit metadata 10864006ca0c30412f9ba81008c128710d257218, which resolves to the locally known PR #15 merge. Its separate gitSource field is absent; confirm provenance when preparing the next deployment. Preserve the existing alias and deployment before testing previews.
- Public Cloudflare standby health/config returned 200 with paymentsEnabled false. Published hosted MCP returned its public read-only account, probe and verify tools only. No paid tool or transaction was invoked.
- Registry versions observed: client 0.1.1, CLI 0.1.1, middleware 0.1.1, MCP 0.1.0. No publish is needed for the internal gateway and agent build from pinned repository source. A later seller package publication needs separate approval if distributing new middleware fences externally.

Audited all twelve package lockfiles in production and development modes. Most project lockfiles returned zero advisories. Root default-peer resolution reported 50 findings, including 2 critical and 11 high in developer tooling. The production audit using the Dockerfile's omit-dev and legacy-peer flags reported zero. Cloudflare gateway and MCP workspaces reported 3 high findings each through Miniflare/sharp/undici in local test/build tooling. Those packages do not run in the deployed Worker. Constrain build/test to trusted CI and source. Do not force upgrades across Hardhat, Vite or worker toolchains before a compatibility rerun. No high or critical advisory was established as reachable in the intended checked runtime. No dependencies were forcibly changed.

A pattern scan inspected 1,253 text blobs reachable from Git refs for OpenAI, GitHub, AWS and private-key PEM credentials, with no matches. This is not an exhaustive secret scanner. Root dotenv, SQLite and journal samples were confirmed ignored and untracked. Store operator configs, encrypted keystores, signed intents and backups in protected private storage. Existing Fly volume identities and Windows ACLs were not inspected through authenticated production access.

## Phase 10 manifest

The release candidate is the Git commit containing this document and its reviewed code. Before staging, capture git rev-parse HEAD, lockfile hashes, gateway image digest and Vercel deployment ID together. Pin the Node 22 runtime image by reviewed digest for release. Use the existing compiled Express gateway build and Next.js production build. The go/no-go is for paid mainnet activation, not for read-only checks.

| Service | Configuration and storage | Verification before activation |
|---|---|---|
| Fly Express gateway | RPC_URL_1, RPC_URL_2, CHAIN_ID, QUSDC_ADDRESS, ALLOWANCE_ADDRESS, MERCHANT_ADDRESS, CONFIRMATIONS, CHALLENGE_TTL_SECONDS, DB_PATH, PORT, ALLOWED_ORIGINS, HMAC_SECRET, optional HMAC_SECRET_PREVIOUS, PAYMENT_CHALLENGES_ENABLED, PAYMENT_CHALLENGE_HOLD_FILE, RECONCILE | Require one authoritative fenced volume at /data, no legacy demo route, explicit allowed browser origins and a passing health/config check. Compare stored delivery and orphan records before unholding. |
| Agent workspace | AGENT_WEB_ORIGIN, AGENT_WORKSPACE_CONFIG, AGENT_STATE_DIR, AGENT_PORT, AGENT_WORKSPACE_ENABLED, AGENT_PURCHASES_ENABLED, AGENT_CATALOG_REGISTRATION_ENABLED, AGENT_QIE_PUBLIC_READS, OPENAI_API_KEY, OPENAI_MODEL, optional AGENT_LIMIT_* and operator-only signer password variable | Protected Node host and exact-origin HTTPS ingress. Keep SQLite, catalog and FileJournal on a dedicated durable private volume. Store encrypted signer and passwords separately. Current code remains local-chain only, so this is a staging plan pending implementation and review of explicitly enabled mainnet signing. |
| Refund operator | AGENT_REFUND_CONFIG with protected authoritative dbPath, origin, rpc, witnessRpc, chainId, contract, token, merchant, confirmations, allowRequests and allowApproval | Same authoritative Express volume for all delivery workers. Operator-controlled merchant wallet. New requests and approvals stay disabled pending owner confirmation. |
| Vercel Next.js | NEXT_PUBLIC_CHAIN_ID, NEXT_PUBLIC_RPC_URL, NEXT_PUBLIC_EXPLORER_URL, NEXT_PUBLIC_ALLOWANCE_ADDRESS, NEXT_PUBLIC_QUSDC_ADDRESS, NEXT_PUBLIC_MERCHANT_ADDRESS, NEXT_PUBLIC_DEPLOY_BLOCK, NEXT_PUBLIC_GATEWAY_URL, NEXT_PUBLIC_REPO_URL, NEXT_PUBLIC_AGENT_WORKSPACE_URL | Web-only public config. Leave workspace URL empty until verified private execution service exists. Preview first. No browser model key or signer credentials. |
| Cloudflare | PAYMENTS_ENABLED=false in both checked variants | Health/config and read-only hosted MCP tools/list. No payment failover. |

Existing verified roles: vault 0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c, QUSDC 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5, gateway merchant 0xceeFC1Cf07984D823Db90FaC317069F8BDCDB761. Owner must nominate the exact owner and dedicated signer separately. Keep current test addresses out of production config. Require an on-chain owner-set merchant allowlist, per-call and UTC-day cap, verified funded vault balance and local signer reserve. Release access requires the Fly owner account, Vercel project scope and Cloudflare account for read-only confirmation. npm publication and model expenditure are separate owner decisions.

Proposed sequence, after explicit approvals:

1. Restore Fly authenticated inspection. Snapshot the exact currently serving deployment IDs and rollback candidates. Validate health, disk headroom, permissions, logs and read-only chain evidence. Run a protected restore drill behind blocked ingress.
2. Stage the fence-aware gateway against a non-production DB. Keep new challenges off initially. Verify old authorized redemption if safe. Confirm removed demo endpoints, recovery, backup and reorg handling. Approve production rollout separately. Never roll back paid ingress to a binary that ignores existing fences.
3. Prepare the audited private Node deployment, explicit mainnet signer policy and egress boundary. Keep execution and purchases off. Verify fixture admission, persistent limits, policy reads and revocation. Require approval before staging any real signer or opening paid ingress. Keep refunds off.
4. Preview and verify frontend alias/config with no advertised unavailable workspace. Promote only after the owner approves the exact Git and artifact references. A frontend rollback can reuse the recorded deployment if it does not expose unsafe operations.
5. After separate owner approval, perform one bounded genuine model task for a real wallet on the existing vault. Verify owner grant, merchant and quote, one irreversible debit, canonical receipt, delivery and automatic analysis. Confirm the remaining allowance. Use the official QIE Wallet extension to verify account/network/balances before any separately authorized transaction. Sign a merchant registration challenge for a wallet the operator controls, and recheck an existing genuine QIE ID before claiming a verified match. No refund broadcast is part of default acceptance.
6. Issue judges distinct short-lived revocable grants only after acceptance, with low quotas and no public signup or signer reuse. Mark the project-operated account. Revoke grants after judging. Turn off execution, purchases or challenges independently on incidents. Preserve journal, refund history and budget rows.

Observed gas price on both mainnet RPCs was 1.125 gwei. At that price the clean replacement estimate is 0.000954243 QIE and the historical 146,255-gas successful vault payment projects 0.000164536875 QIE. Retaining the vault requires zero deployment gas. Historical one-time approve/deposit/setPolicy/setMerchant gas sums to 269,679, projecting 0.000303388875 QIE. Setup plus one purchase projects 0.000467925750 QIE. These are arithmetic estimates, not guaranteed transaction limits. The suggested owner proposal is one 0.002000 QUSDC purchase, 0.004000 QUSDC maximum task authorization, 0.002000 QIE gas ceiling and separate verified signer reserve, plus at most $0.005 separately approved for model acceptance. Hosting and billing were not verified and must be reviewed before authorization. No funding is authorized by this phase.

Monitor public gateway health/config and paid-undelivered statistics, grant-scoped workspace run results, private journal and refund CLI evidence, model usage ledger, network and signer gas policy reads, and protected filesystem capacity. On outage, RPC disagreement or suspected storage loss disable affected ingress and preserve financial evidence. Reconcile in a fresh held directory and follow Phase 08's release procedure.

Sources: [QIE network](https://docs.qie.digital/getting-started-with-qie-blockchain/4.-access-mainnet-or-testnet), [QIE consensus and finality information](https://docs.qie.digital/what-is-qie/qie-v3-key-features), [verified vault](https://mainnet.qie.digital/address/0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c), [hosted gateway health](https://turnspike-qie.fly.dev/healthz).

## Verification

The local Windows .env file and .agent-state directory had zero Allow entries for Everyone, Authenticated Users or BUILTIN Users in the inspected ACLs. This limited check does not establish hosted-volume permissions. The existing Dockerfile expects a root-owned Fly mount and runs the gateway as root. Before activation verify the live mount ACLs and approve the service user and ownership plan.

A clean temporary registry install of the four pinned Turnspike packages completed. The client and middleware loaded and the installed turnspike CLI printed usage. Existing release builds remain based on their pinned source.

Vercel listed previous READY production deployment dpl_2fmFAbDsj1tVwMcGXFQch5ikXajk as a frontend rollback candidate. Confirm its backend and visible feature flags before promotion. Check whether pushing a release branch or merging main auto-deploys before any Phase 10 Git publication.

For a later owner-approved judge configuration, use one dedicated project account funded only to an approved small balance. The proposed upper starting allocation is 0.010000 QUSDC internal balance, 0.002000 per call and 0.004000 per UTC day. Use event evidence to verify all caps on chain before issuing a grant. A balance or cap in this document does not authorize a transfer.

| Verification | Observed result |
|---|---|
| Hardhat clean build and contract suite | Passed with 15 tests. No dedicated fuzz campaign was run. |
| Slither 0.11.5 | 101 detectors ran. Four timestamp findings involve UTC-day policy accounting and remain documented. |
| Backend type check and Next.js production build | Passed. |
| Agent offline fixture suite | 23 passed. The separate workspace authorization regression passed. |
| Focused financial controls | Two tests passed. A subsequent targeted quorum and restart test passed with one unrelated test filtered out. |
| Root regression suite | 138 passed and three timed out during concurrent execution. The isolated CLI and gateway rerun passed all 16, including the three initial failures. |
| Cloudflare gateway and hosted MCP | 32 and four passed, respectively. |
| QIE mainnet fork | Blocked by missing Hardhat hardfork activation history for chain 1990. |
| Published packages | Clean temporary install and CLI/import smoke checks passed. |

The exported clean vault artifact has SHA-256 EDCB73298A5FE51F19F78E5A24103B8E22B1DE3AC07BE486B18A2CD53083A6D6. This file's digest describes the artifact export. The runtime Keccak hash above describes the deployed local runtime with the recorded constructor parameters.

The local financial test restored snapshots taken before and after refund approval into fresh directories. It verified the restore hold, surviving purchase journal and missing approval boundary. A corrupted snapshot was rejected on checksum mismatch. The same test exercised a missing delivery challenge, refund confirmation after restart and canonical RPC disagreement while the fence remained in effect. The browser refund run recorded owner balance 1,875,000 to 1,877,000, merchant balance 52,000 to 50,000 and vault balance unchanged at 998,000 base units during repayment. These are local mock-token results.

The target Fly volume, full infrastructure-level continuity and production recovery remain unverified. No OpenAI request, production deployment, package publication or mainnet transaction was made.

All 72 Playwright tests passed in 9.7 minutes. Coverage included desktop and mobile layouts, six site-wide Axe checks, workspace settlement and delivery recovery, browser reload, automatic final analysis with an offline fixture, native wallet fixtures, and cross-origin and grant rejection.
