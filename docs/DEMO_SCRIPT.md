# 4-minute demo recording plan

Record a new walkthrough of the real product, clearly labeling the historical production run. No continuous recording of the Phase 10C execution exists. Use the completed-run section once deployed or open the judge guide and the original report from the release PR. No paid rerun is needed.

| Time | Shot | On-screen caption |
| --- | --- | --- |
| 0:00–0:30 | Homepage and three participants | Owners set policy · Agents buy · Merchants deliver |
| 0:30–1:00 | Owner console, then owner policy receipt | 0.002 QUSDC per call and per UTC day |
| 1:00–1:50 | Completed-run evidence and original analysis | Completed production execution · 29 Nov 2026 |
| 1:50–2:25 | Explorer receipt, log 1 and QUSDC log 0 | 0.002 QUSDC · settlement block 12,255,372 |
| 2:25–3:05 | Actual report JSON, service directory, merchant onboarding | Snapshot block 12,255,374 · 1,000 blocks scanned |
| 3:05–3:40 | Developer guide and security notes | Duplicate-safe recovery · refunds verified locally |
| 3:40–4:05 | Homepage and repository | turnspike-qie.vercel.app · github.com/ometere123/Turnspike |

## Narration

**Opening.** “An AI agent can decide which information it needs. Buying that information is harder. If every API requires a subscription, occasional calls are difficult to justify. If an agent can spend without limits, a bad decision becomes a real charge. Turnspike gives owners a way to authorize small purchases ahead of time.”

**Owner console.** “There are three participants. The owner funds a QUSDC allowance, sets a per-call and daily cap, and chooses the signer and permitted merchants. The agent chooses a useful service. The merchant quotes and delivers it. Here is the owner console, and here is the actual policy transaction. Both caps for this run were 0.002 QUSDC.”

**Completed run.** “This is a walkthrough of a completed production execution from November twenty-ninth. The model was asked to analyze a wallet’s recent QUSDC activity. It chose to discover services, check spending authority, inspect the activity service and buy the report. The SDK checked the quote and the contract enforced the policy. The agent received the report and completed its analysis automatically on the fifth model call. Model use accounted for just over six ten-thousandths of a dollar.”

**Explorer.** “The explorer shows the independent payment record. In settlement block twelve million, two hundred fifty-five thousand, three hundred seventy-two, the vault’s Paid event records the owner, signer, merchant and exact amount. The token transfer shows 0.002 QUSDC moving from the vault to the merchant. Both pinned RPCs agreed on that receipt.”

**Report and merchant.** “Here is the actual report the gateway stored. The queried wallet had one outgoing transfer for 0.002 QUSDC, the owner’s deposit into the vault, and no other observed transfer in the thousand-block window. The model cited the settlement block as the report snapshot. The report’s independently checked snapshot ends two blocks later. Merchants can use the directory and middleware to offer other typed resources.”

**Reliability.** “If delivery is interrupted after payment, the SDK resumes the existing purchase. It does not need to buy the resource again. A separate merchant-authorized refund was verified locally. Production refund creation stays disabled. This release uses Turnspike’s own HTTP 402 protocol.”

**Closing.** “Our first target is QIE analytics providers and agent developers who need occasional paid data. We will measure completed requests and repeat use with independent merchants and operators. Start at the public Turnspike website, inspect this transaction, then use the guide in the repository to reproduce the local flow.”

## Recording checklist

- Use a clean browser profile at 1080p with notifications or private windows hidden. Rehearse the browser sequence before recording.
- Keep the explorer and report legible and subtitle the exact amounts. Treat any recording of today’s evidence views as a retrospective walkthrough.
- Use read-only navigation. Keep login, grant entry, signing, terminal secrets and private histories off screen.
- Export the walkthrough, review its audio, check link sharing in a private window, and insert the actual video URL in the submission. Confirm the authenticated form’s length and host requirements before export.
