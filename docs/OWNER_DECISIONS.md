# Owner decision register

Prepared 2026-11-19 from a fresh review. **Update, 2026-11-19:** the owner has proposed a choice for every entry (summarised in each section as "Owner's proposal"). Proposals are not adoptions: the owner adopts them by signing that file. Each entry also keeps the original recommendation. Flags: **$** money, **K** keys or secrets, **P** public publishing, **I** irreversible.

| ID | Decision | Flags |
|---|---|---|
| D1 | Differentiation PASS or FAIL | P |
| D2 | Keep the deployed contract; no redeploy for branding | $ I |
| D3 | Turnspike branding except compatibility identifiers | |
| D4 | npm publishing and versions | P I |
| D5 | Hackathon track | P |
| D6 | Mainnet spend | $ |
| D7 | Key custody | K |
| D8 | Legacy Fly infrastructure | I |
| D9 | Protocol changes (deadline, retention, compatibility) | $ I |
| D10 | Video, submission form, disclosure wording | P |
| D11 | Fly or Cloudflare during judging | K $ |
| D12 | Release of the pre-submission fixes | P |

## D1 Differentiation PASS / FAIL
- **Recommendation: PASS on the combination claim only** (contract-enforced owner limits, request-bound verification, durable delivery and recovery, SDK/CLI/console on one protocol), after you read the sources in `docs/DIFFERENTIATION.md` yourself. The checkbox stays unticked.
- Alternatives: FAIL and reposition as reliability tooling; or hold until SpendGrid's source or contract is found.
- Risks: SpendGrid (QIE Hackathon 2) is unverified, so a judge may say "this exists". Each ingredient is known; do not drift to "first". Adoption is zero.
- Approve: your reading of the sources, the final positioning sentence, and ticking the box.
- **Owner's proposal:** PASS on the integrated solution only; no claims of invention, firstness, x402 compatibility or audit; unverified competitors stay "unknown". Box still unticked.

## D2 Keep the deployed `TurnpikeAllowance` (0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c)
- **Recommendation: keep.** The name is cosmetic; the contract has no admin and a 5 QUSDC per-account deposit cap. A redeploy would strand deposits, break evidence links and add new unaudited bytecode days before the deadline.
- Alternative: redeploy as `TurnspikeAllowance` and migrate (gas, re-verification, all evidence references change).
- Risk of keeping: the name mismatch is visible on the explorer; the README explains it.
- Approve: "no redeploy". A redeploy is **$ I** and is not part of this work.
- **Owner's proposal:** keep; no redeploy, no bytecode change. Proposed again on 2026-11-19 after the bytecode verification in `evidence/M9_deployed_bytecode_verification.md`; adoption and signature pending.
- **New fact for this decision:** **Deployed bytecode is a coverage-instrumented build (found 2026-11-19).** The bytecode at `0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c` is 9,610 bytes; a clean optimised compile of `contracts/TurnpikeAllowance.sol` is 3,570 bytes, and the source verified on the explorer contains solidity-coverage probes (functions such as `c_480caa1b` and "modifier-pre/post" markers). The verified deployed source contains coverage instrumentation, and behavioural equivalence of the deployed runtime to the clean build has not been fully established. The 15 contract tests, the Slither analysis and the test gas figures ran against the clean build, so they do not directly validate the exact deployed bytecode. The real mainnet transactions in `evidence/` demonstrate specific behaviours of the deployed contract: an allowed payment, rejections with CapExceeded and RequestAlreadyUsed, and an owner revoke followed by a refused agent payment. Likely cause: the deploy reused artifacts left by `hardhat coverage`. Whether to redeploy a clean build is an owner decision (D2); nothing was redeployed. Options: keep and disclose (current text everywhere), or redeploy a clean build before the deadline (gas, re-verification, new address in every document, evidence links change; flags $ I).
- **Verification (M9):** `evidence/M9_deployed_bytecode_verification.md` reproduces the exact deployed runtime from the verified source (keccak256 `0x590c9aef…6d0e88`), finds the ABI identical to the clean build, runs the clean build's 15 contract tests on the instrumented build (all pass) and 18 behaviour checks against the deployed contract on a local mainnet fork (all pass), and measures +4.5 percent `pay()` gas. It separates verified findings from inferences and lists what is not established (no audit, no exhaustive equivalence, no static analysis of the deployed build). Prepared recommendation: KEEP.

## D3 Branding
- **Recommendation:** keep the current state. Turnspike in product copy. `TurnpikeAllowance`, the `turnpike` export alias, the `TURNPIKE_LOG` fallback and `evidence/` stay as documented compatibility or historical names.
- Risk: a grep finds "Turnpike" leftovers; each is deliberate.
- Approve: that this explanation is acceptable.
- **Owner's proposal:** Turnspike publicly; historical and compatibility names kept.

## D4 npm publishing
- **Done, 2026-11-19:** `@turnspike-qie/client@0.1.1` and `@turnspike-qie/cli@0.1.1` are published (owner's passkey; the CLI was published by the owner from their PC) and verified from clean registry installs; middleware stays at 0.1.0. The rest of this section is the earlier analysis.
- Earlier: verified with `npm view` on 2026-11-19: `@turnspike-qie/client`, `@turnspike-qie/middleware` and `@turnspike-qie/cli` were published at **0.1.0**. A clean `npm i` of all three in an empty directory worked, `turnspike --help` runs, and `require` of client and middleware loads. The `@turnspike` scope belongs to another account.
- **The published client 0.1.0 predates this review's fix** (resuming a never-paid, expired challenge no longer pays it). **Recommendation: publish client 0.1.1** after merging this branch and re-running all tests. Middleware and CLI are unchanged by this review. This branch changes no package versions.
- Alternative: leave 0.1.0. The bug needs a crash between challenge and payment plus a resume after expiry, and costs one wasted micro-payment.
- Flags **P I**: a published version is effectively permanent. Publish only with your 2FA after the final test run.

## D5 Track
- Live tracks (hackathon.qie.digital, fetched 2026-11-19): DeFi & Financial Infrastructure; AI + Autonomous Agents; Consumer Apps & Social; Commerce & Real World; Developer Infrastructure & Tooling.
- **Recommendation: AI + Autonomous Agents.** The headline story is an autonomous agent under an owner-enforced budget, with SDK, CLI and a live mainnet agent purchase.
- Alternative: **Developer Infrastructure & Tooling**: the shipped product is middleware, SDK and CLI. Choose it if you judge the agent framing to look like a wrapper, or if you can credibly argue developer adoption.
- Risk: judging criteria include QIE ecosystem integration and user adoption potential. We use QIE Mainnet, QUSDC and an optional display-only QIE ID lookup; QIE Wallet is untested, and there is no QIEDEX or oracle. State that plainly.
- Approve: the track selected in the form.
- **Owner's proposal:** AI + Autonomous Agents.

## D6 Mainnet spend
- **Recommendation:** none beyond, at most, one fresh recorded purchase if the video needs it. Existing `evidence/` transactions (M4, M5, M7, M8) are real and sufficient for the fallback. The public demo is capped by proof of work, quotas and a daily transaction budget.
- Cost per paid call: 0.001 QUSDC plus about 0.0001 QIE gas (evidence/M8).
- Approve: any top-up of demo wallets.
- **Since then (24 November 2026):** the owner approved one purchase (M10, 0.001 QUSDC) and ran an owner cycle from their own wallet (M11, 0.001 QUSDC). Nothing more is recommended.
- **Owner's proposal:** no new mainnet payments, funding, secret changes or irreversible actions; the video uses existing evidence.

## D7 Key custody
- Demo agent key: Fly secret. SDK and CLI: encrypted keystore. Owner key: never on a server.
- **Recommendation:** keep the demo agent balance small, rotate the key after judging, never reuse it. Use a KMS or remote signer for real deployments (the SDK accepts any ethers Signer).
- Risk: if the Fly secret leaks, loss is bounded by the demo agent's balance and the owner's on-chain caps.
- Approve: rotation timing and who holds backups.

## D8 Legacy Fly app `turnpike-qie`
- Stopped and kept. **Recommendation: keep until after judging (10 Dec), then delete.**
- Deletion is **I** (volume lost). Keeping leaves stale secrets on a stopped app. Not touched by this work.

## D9 Protocol changes
- Current: payment deadline 60 s after expiry, retention 30 days, `turnspike/1`, not x402-compatible.
- **Recommendation: freeze for submission.** Later: per-owner replay key and an x402 adapter (contract change, **$ I**).
- Risk of changing now: invalidates tests, evidence and the published packages.
- **Owner's proposal:** `turnspike/1` frozen; no new features; no x402 claim.

## D10 Public statements
- Video, submission form entry and AI-assistance disclosure wording are yours. The hackathon page lists "AI-Generated Projects" (minimal developer contribution) as zero tolerance. Its FAQ (read 24 November 2026) says AI assistance is encouraged if the team understands, maintains and can explain the code.
- **Recommendation:** keep the accurate disclosure in `docs/HUMAN_REVIEW_LOG.md` and do real, recorded work yourself (review, run the flows, record the video, edit the docs) so the log is true.
- **Owner's proposal:** an evidence-led demo and a short trailer from real UI and existing transactions; external developer testing deferred and stated as not demonstrated; final attestations left to the owner.

## D11 Fly or Cloudflare during judging
- **Recommendation: stay on Fly until 10 December, with Cloudflare refreshed as a standby (payments off).** Cut over only on a trigger.
- **Why not now:** the gateway on Fly is healthy and has served every recorded call. The Playground's paid run exists only there, because the Worker deliberately holds no agent key. A cutover a week before judging trades a working system for a new one to solve a problem that has not happened.
- **Why the standby is credible:** the same protocol, 32 tests in workerd including a full rehearsal of the cutover and rollback with the real Express gateway (`CUT-01`, `CUT-02`), the real records imported, and the chain reconciled to the head. The free plan is enough (`docs/CLOUDFLARE.md`).
- **Unknown to us:** Fly's billing state. Only the owner can see it.
- **Triggers:** the gateway unreachable for 30 minutes, or any Fly billing or suspension notice.
- **What a cutover costs:** the Playground's paid run stops (the rest works); proofs issued by Fly are not redeemable unless the old secret is moved. All 7 payments Fly recorded were delivered to project wallets, so nothing is owed, and **moving the secret is not recommended**.
- Flags **K** (a new `HMAC_SECRET` for the Worker) and **$** (one 0.001 QUSDC check).
- Approve, when wanted: "Yes, refresh the standby" now, and "Yes, cut over" only after a trigger. Exact steps: `docs/CLOUDFLARE.md`.

## D12 Release of the pre-submission fixes
- Site: evidence page gains M10 and M11; two sentences about the gateway's keys and one Node version are corrected. No behaviour change.
- **Recommendation:** merge and deploy.
- **Done 2026-11-24** on the owner's "Yes, merge and deploy": merged as `c63317a`, deployed, 7 of 7 live checks.

## D13 Phase 09 release gate

Owner review pending. Recommendation A retains the existing verified, coverage-instrumented vault and 5 QUSDC cap. The release remains NO-GO for live autonomous or refund activation until authenticated infrastructure and signer review. Explicit approvals are required for the exact gateway and frontend release, the nominated owner and signer, production refund settings, any wallet funding and the maximum mainnet/model acceptance exposure. Standard x402 stays NO-GO. [Phase 09 manifest](HACKATHON_PHASE_09.md)

### Phase 10A hosting correction

Fly remains the primary gateway. The December 5 suspension concerned a different account and Phase 09C was cancelled. Vercel remains the frontend and Cloudflare remains read-only standby. See [Phase 10A](HACKATHON_PHASE_10A.md) for verified infrastructure, the held restore and the paid-activation prerequisites.
