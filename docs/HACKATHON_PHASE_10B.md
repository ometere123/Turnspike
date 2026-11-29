# Phase 10B · Disabled hosted release and mainnet readiness

Baseline df6b76963a84ba323047c0fb3cf83f5fb78c95ce on feat/hackathon-agent-paid-api. Fly remains primary, Vercel remains frontend and Cloudflare remains read-only standby. Settlement stays on turnspike/1 and the current unaudited, coverage-instrumented QIE vault.

## Infrastructure and backups

Fly CLI authenticated and confirmed turnspike-qie version 3 on the existing Amsterdam shared-1x, 512 MiB machine. Sampled Linux memory available was 373,036 of 472,536 kB. Load averages were 0.09, 0.05 and 0.01. The volume had approximately 904 MiB free. These are prior-release samples, not measurements of the candidate. The dashboard confirmed the Free Plan, Good Standing, $5 monthly credit, a three-machine limit and an upcoming account-wide invoice preview of $5.68. The displayed credit counter was $0 of $5 used. The preview and credit counter have different scopes or timing. Fly describes migration to pay-as-you-go at the allowance, so the plan is not a spending cutoff. [Fly pricing](https://fly.io/pricing/)

Phase 10A backup checksum was verified again. A fresh uninterrupted SQLite online backup was downloaded over Fly SFTP, SHA-256 **df484998abcb8d6c81a52ae1eb39fa3468938753baf793bbca52931df0dacf7f**. Host and downloaded hashes matched. SQLite integrity passed. There were seven delivered and 172 issued records and 205 transitions. A fresh local copy retained all seven transaction references, rejected mutation after a financial hold, and retained the hold after reopen. The original backup remains intact. Both local copies are protected outside Git. Temporary Fly backup was removed after successful transfer. No state was reset or overwritten. Take another backup if the window grows materially before rollout.

## QIE Mainnet verification

Both pinned HTTPS RPCs agreed at common height **12,251,631** on chain 1990, token 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5, six decimals, 5 QUSDC cap and vault bytecode Keccak 0x590c9aefe212464ef0e4a20cb55f6308350cb5e49c23a40d2fb8e188776d0e88. The RPCs quoted 1.125 gwei. Latest and pending transaction counts matched on both for all five wallets. This observation cannot exclude transactions outside the providers’ pending view.

| Role | Wallet | QIE | Wallet QUSDC | Nonce |
|---|---|---:|---:|---:|
| Original owner and deployer | 0x77918289D518303DDE4f84098B507bdB1dc73E4C | 0.01119652874747329 | 0.036 | 14 |
| Original demo signer | 0xF35F4facb4c9e0ceb836bF350203F67F290F6433 | 0.004452647249493745 | 0.01 | 31 |
| Merchant | 0xceeFC1Cf07984D823Db90FaC317069F8BDCDB761 | 0 | 0.01 | 0 |
| Selected acceptance owner | 0x23187BF36c9B935189cDa33DEEEc6912bC2A211B | 0.399537976 | 0.003402 | 9 |
| Revoked second signer | 0x8429ACBB9000Ff6a34fC5c452A73961C29B52867 | 0.099854700625 | 0 | 1 |

The original owner had 0.04 QUSDC in its vault, its original signer active, no pause, 0.01 per call, 0.03 per UTC day and 0.029 remaining. The selected owner had no vault balance, no active signer, no pause, 0.001 per call, 0.002 per UTC day and 0.001 remaining. Both owners already allowed the merchant and both had zero ERC-20 approval to the vault. No wallet policy was changed. All supplied historical keystore paths exist. The revoked signer file has matching public address metadata. The three Foundry files lack a public address field, and were not decrypted. Rotations and historical password and key security are owner-confirmed.

## Signer and activation proposal

The protected PowerShell 7 generation script scripts/New-TurnspikeSigner.ps1 prompts the owner locally, creates a fresh key in an ethers-encrypted JSON keystore under private AppData, reopens it and verifies the address. It uses a new unique path and only outputs the encrypted file path and the verified public address. Preserve and do not recover or fund the old signer. No signer is required for the disabled service. The new runtime allowlists specific secret names and excludes DEMO_AGENT_KEY. The old key is unnecessary for the new gateway and agent runtime and should remain untouched until dependencies and rollback plans are reviewed.

The owner completed that prompt and it verified replacement address 0x5E7926E8427c3DfF6Eec82E27dA5D53c6DB28bd4 after decrypting and reopening the encrypted file. apps/agent/config.mainnet-canary.json records the public-only proposed configuration. It is not a hosted workspace grant or authority to spend.

The private file ACL grants access to the local user only. At block 12,251,771 both RPCs reported zero QIE, zero QUSDC, and confirmed and pending nonce zero. Read-only gas estimates agreed on 21,000 for the proposed funding transfer, 46,949 for the exact ERC-20 approval, and 54,903 for the new spending policy. Deposit and payment still require freshly verified prerequisites and estimates.

After verifying the replacement address and zero balance/nonce by both RPCs, propose **0.003 QIE** transfer to the signer, comprising up to 0.002 QIE payment gas plus 0.001 QIE reserve. The transferred reserve is liquidity. At 1.125 gwei, a plain 21,000-gas funding transaction would cost **0.000023625 QIE**. Historical payment gas projects **0.000164536875 QIE**. Confirm the actual fee upper bounds before requesting wallet approval. For the selected owner, separately approve exact 0.002 QUSDC token approval and deposit, set the new signer and 0.002 QUSDC per-call and UTC-day limits, and recheck the existing merchant permission. Wait for an unused UTC-day window or independently verify 0.002 QUSDC remaining after policy setup. Do not assume setPolicy clears spentToday. The maximum proposed signer gas spend is 0.002 QIE. At the Phase 10A proposal, owner setup gas is capped at 0.003 QIE and the combined gas limit is 0.005 QIE. Funding, setup and model execution require separate owner approval. The target independent autonomous purchase is one 0.002 QUSDC report with a $0.005 model budget, preserving original ledger limits.

## Hosted package and controls

The candidate builds pinned production deps and compiled gateway and agent only. The build context is allowlisted. One supervisor starts gateway and loopback workload on separate UIDs with explicit environment allowlists. Gateway keeps /data/turnspike.sqlite and its original HMAC. The agent uses /data/agent for an eventual protected transfer of the existing SQLite and SDK journal. Standby keeps execution, new purchases, mainnet signing, registrations and fresh challenges off. The workspace returns an explicit unavailable status and cannot enter live mode without the existing usage ledger, configured credentials and grant/key setup. Gateway forwards only known workspace and catalog paths to loopback. Administrative and fixture routes are excluded. The existing Fly demo secret is not passed to either child. Historical on-chain permissions remain unchanged. The app can explicitly keep scheduled gateway reconciliation off during staging to avoid pruning challenge evidence. This switch is separate from refund fencing and proof redemption.

The independent agent health check is on loopback and the existing gateway health check remains public. The gateway and refund CLI retain recovery infrastructure but production refund requests and approvals stay off. No independent writable gateway ledger is created. Enabling refund processing from a separate UID requires a reviewed shared-storage operator design. The host transfer of the existing OpenAI state requires a consistent copy of the actual ledger and unresolved reservations. Creating a new production ledger is not acceptable. Baseline accounting remains $0.002529, with $0.047471 testing and $0.497471 application remaining.

## Verification status at candidate commit

Pinned local gateway and agent builds and the Next.js production build were exercised during packaging. The loopback proxy unit/integration test passed. The paid-recovery integration suite did not start on two concurrent Windows runs because its Hardhat setup hook exceeded 60 seconds. The Phase 10A run passed before the package changes. Report additional Linux container, hosting and regression evidence after verification. No mainnet operation or paid model request occurred. A read-only sum of 23 accounting rows is 2,529 microdollars.

### Follow-up validation

Vercel Hobby project turnspike-qie built an authenticated preview from source 599882af79f7e84ff90b65525f0b6713699c2a0e. Deployment dpl_6zfEVx6pKfoDzELfgZfLaSbUcrFg reached Ready. Existing Vercel authentication verified the actual workspace, catalog, merchant and operations HTML at the preview URL. Unauthenticated automation reached the login screen, even with HTTP 200. Do not treat that status alone as application evidence. Preview protection remains in place.

The gateway integration harness now invokes the pinned local Hardhat CLI directly on an ephemeral loopback port instead of using npx with a fixed port and Windows-specific process teardown. It passed all five local recovery tests on rerun, along with the dedicated workspace proxy test. The production Fly configuration passed CLI validation. Hosted legacy gateway Node RSS was about 89 MiB in a read-only sample with 0 percent busy CPU during that brief sample. These are separate from candidate measurements.
