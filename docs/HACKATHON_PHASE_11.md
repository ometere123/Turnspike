# Phase 11 release and submission checklist

## Production verification

On November 29 both pinned QIE RPCs independently returned the same canonical successful receipt, QUSDC Transfer at log 0 and vault Paid at log 1. The chain tip sampled by both was 12,255,528, or 157 confirmations inclusive of settlement block 12,255,372. Both matched the report provenance hash at block 12,255,374. The published candidate JSON came from the authoritative gateway's stored HTTP 200 response. It contains the public project-operated wallet, public transfer information and report metadata. It contains no payment proof, access grant or database content beyond that one response. [Receipt](https://mainnet.qie.digital/tx/0xef893feaccc976d067dc4352d106d3562a4175701e54a48f45cb6ed79e91efa7) · [Report](../apps/web/public/mainnet-activity-report.json)

The owner initially funded the signer with 0.004 QIE and separately confirmed that a 0.040 QIE transfer was intentional. The 0.044 QIE principal funded the signer, while the minimum runtime reserve was 0.004 QIE. Actual purchase gas was 0.000101410875 QIE. Setup and purchase fees combined were 0.000338673375 QIE. Both RPCs returned remaining signer balance of 0.043898589125 QIE and owner wallet balance of 0.001402 QUSDC. There was no corrective transfer or new spending in Phase 11. [Phase 10C receipts and reconciliation](HACKATHON_PHASE_10C.md)

Vercel production deployment dpl_CVQiruudQuJhU4ubBrk8tdtgH1Mj was Ready and held the canonical alias. Chrome Playwright checks passed on 12 production routes at 1440 and 390 pixels, including service details and the public evidence page. The new evidence section and delivered JSON passed locally on a production build at both widths. The currently hosted page still shows the earlier evidence layout. Fly gateway and loopback agent returned 200. Anonymous config returned 401, new quotes 503 and the retired demo path 404. Browser checks exercised read-only pages and layout, with no wallet writes.

Cloudflare gateway health returned 200 and its new paid route returned 503. The hosted Turnspike MCP initialized and listed only account, probe and verify. The developer page documents that MCP separately. No frontend finance path depends on the Worker gateway. Retain the useful MCP and consider decommissioning the gateway only after an owner-approved inventory of consumers, exports and rollback retention. Worker billing and usage counts were not established. The Worker does not share the authoritative payment and refund state.

The release candidate labels settlement block, report coverage and snapshot separately. Future model input includes the deterministic report snapshot block and instructions to omit unavailable confirmation counts. Client rendering displays structured numbers from the stored result. The historical model response remains unchanged.

## Controlled judge access proposal

Default to read-only verification using the [judge guide](JUDGE_GUIDE.md). If separately approved, issue one private grant expiring within 30 minutes and before UTC rollover, with one active run, one purchase and 0.002 QUSDC per run and cumulatively. Pin the current owner, dedicated signer, vault, merchant, origin and activity service. Reserve at least 0.004 QIE at the signer and limit payment fees to 0.002 QIE. Cap all additional model calls against one persistent $0.005 tranche and the existing application/testing allocations, with at most eight calls and no automatic retry. Recheck both RPCs, reserve balances, grant scope and the cumulative caps before launch. Revoke or expire the grant, disable execution, signing and quote creation, and retain receipts, usage and audit events after the demonstration. Do not authorize an anonymous or shared grant.

The owner presently has zero allowance and 0.001402 QUSDC in the wallet, so starting even one 0.002 QUSDC run needs at least 0.000598 additional QUSDC and owner-approved token approval and deposit as applicable. Any top-up source and all setup fees need separate approval. No further signer funding is proposed. Leave production refund creation disabled. No judge grant was activated. Model ledger baseline remains $0.003139 accounted, $0.046861 testing and $0.496861 application remaining.

## Release and submission gates

- [x] Verified historic settlement, report provenance and signer funding.
- [x] Prepared a public completed-run evidence section and real report JSON in the candidate.
- [x] Prepared the [judge FAQ](JUDGE_GUIDE.md), [narration and shot list](DEMO_SCRIPT.md), [pitch and copy-ready submission](HACKATHON_SUBMISSION.md), and [commercial plan](COMMERCIAL_ROADMAP.md).
- [ ] Review and merge the release PR from feat/hackathon-agent-paid-api to main after CI. Preserve PR #22 and the separate design worktree. Review the full diff and compare the chosen candidate SHA with deployed artifacts.
- [ ] Publish the approved frontend candidate to the existing Vercel project with the production gateway and workspace origin. Verify the permanent public evidence anchor and JSON before sharing. Keep the financial switches closed. Only take a backend deployment if the owner approves the grounding-only change and the artifact is built and verified.
- [ ] Sign in to the official organizer dashboard by email OTP and verify field limits and accepted upload formats.
- [ ] Record and upload the actual evidence walkthrough. Check the link while signed out. Review the team presentation and founder attribution.
- [ ] Review the assembled application and obtain owner approval before submitting. No final submission occurred.

GitHub uses main as its default branch. The starting main was 15a0e73e0f9606159008ef14b027893def1b14ec and PR #22 was open. The checked repository had zero configured webhooks visible to the authenticated owner, only a CI Actions workflow, and no Git source link in the inspected Vercel project. These checks show no configured production promotion on merge in the inspected paths. Reconfirm settings before merge, as external automation may exist. Use a normal merge commit, verify the merged SHA and use that SHA in submission links if necessary. If the owner later approves a release tag, create and push an annotated tag on that exact merge commit. Do not publish an npm package or GitHub release from this phase.

## Original model analysis, preserved verbatim

> The authorized QUSDC activity report was purchased for 2,000 base units (0.002 QUSDC, at 6 decimals). The report records confirmed settlement and gateway report delivery. Its coverage is blocks 12,254,375–12,255,374 (1,000 blocks), with the snapshot at block 12,255,372.
>
> For wallet 0x23187BF36c9B935189cDa33DEEEc6912bC2A211B, the report found one outgoing transfer totaling 0.002 QUSDC, no incoming transfers, and net movement of −0.002 QUSDC. The sole counterparty was 0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c (outflow 0.002 QUSDC). It found no mint, burn, or self-transfer activity.
>
> Limitation: these figures cover only the reported 1,000-block range and the report states completeness for its RPC query; they do not establish activity outside that range.

The corrected snapshot is block 12,255,374. The quoted settlement height is 12,255,372.

## Local checks

The release check ran the agent TypeScript build, 15 Hardhat contract tests and 143 root Vitest tests successfully. Next.js type checking, lint and a first production build passed. Chrome Playwright additionally checked 24 production route/viewport combinations and two local candidate evidence views. The root Vitest configuration excludes the agent suite. An initial targeted test invocation using that configuration selected no tests, and the agent package's own config was used for the separate suite. The branch-history secret-pattern scan and tracked-path check had no hits. These are targeted checks rather than an independent security audit.

No paid model calls, mainnet writes, deployment, refund activation, judge grant creation or infrastructure deletion occurred during this phase.

The agent suite completed separately with 25 of 25 tests passing, including real local settlement, recovery, refunds and the snapshot projection regression. The final Next.js production build also passed. Production ledger inspection returned 28 settled usage rows and a total of 3,139 microdollars. All four production kill-switch files were present on the persistent volume.

The release candidate is open for review as [draft PR #23](https://github.com/ometere123/Turnspike/pull/23). The PR initially reported mergeable, and GitHub checks were running. Following review and green checks, mark the PR ready and use GitHub's normal merge option. Preserve the prior Vercel deployment as rollback target and verify the new deployment's evidence anchor and static JSON before changing submission links.
