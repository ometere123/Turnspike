import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { LiveStats } from "@/components/evidence-live";
import { SectionHeader } from "@/components/marketing";
import { Address } from "@/components/ui/address";
import { FileLink } from "@/components/content/board";
import { ReceiptRoll } from "@/components/content/receipt";
import { config, deploymentEvidence, repoFile } from "@/lib/config";
import { DEMO_RUN, DEPLOY_TX, OWNER_CYCLE, PLAYGROUND_RUN, LIVE_DEMO, LIVE_DEMO_V2, NOT_YET, SDK_RUN, SMOKE, TESTS } from "@/data/evidence";

export const metadata: Metadata = {
  title: "Evidence",
  description: "The deployed contract, verified source and every recorded mainnet transaction, with the tests that were actually run.",
};

export default function EvidencePage() {
  return (
    <>
      <PageHero eyebrow="Mainnet evidence" title="Verify Turnspike’s mainnet execution"
        lead="Inspect a completed autonomous purchase, the delivered report, and the transactions behind Turnspike’s payment controls." />
      <div className="container space-y-16 py-14 sm:py-16">
        <section id="autonomous-mainnet" className="space-y-5">
          <SectionHeader title="Completed autonomous mainnet purchase" lead="Historical production run · November 29, 2026 · Project-operated owner, signer and merchant." />
          <div className="space-y-4 rounded-2xl border bg-card p-5 text-sm sm:p-6">
            <p>GPT-6 Luna selected service discovery, spending-policy inspection, service inspection and purchase. The SDK validated the quote, settled 0.002 QUSDC and retrieved the report. The model then generated its analysis automatically on call five.</p>
            <ul className="list-disc space-y-2 pl-5">
              <li><a className="link" href={`${config.explorer}/tx/0xef893feaccc976d067dc4352d106d3562a4175701e54a48f45cb6ed79e91efa7`}>Verify the purchase on QIE Explorer</a> · block 12,255,372 · Paid log 1</li>
              <li><a className="link" href={`${config.explorer}/tx/0xa92366cc8cef5c3f832c38f85ab415b902850b8b4a7bebbac929ebc97379c24a`}>Verify the owner’s signer authorization</a> · 0.002 QUSDC per call and per UTC day</li>
              <li><a className="link" href="/mainnet-activity-report.json">Inspect the actual delivered report</a> · blocks 12,254,375–12,255,374 · 1,000 blocks</li>
            </ul>
            <h3 className="font-semibold">Automatic analysis</h3>
            <blockquote className="border-l-2 pl-4">“The report found one outgoing transfer totaling 0.002 QUSDC, no incoming transfers, and net movement of −0.002 QUSDC.”</blockquote>
            <p>The single outflow was the owner’s vault deposit. The report found no mint, burn or self-transfer activity in the scanned window. The original model response called settlement block 12,255,372 the snapshot. The delivered report and both RPCs establish snapshot block 12,255,374.</p>
            <p>Accounted model cost was $0.000610. Purchase gas was 0.000101410875 QIE. This evidence is accessible without a grant. Live execution requires a separate operator-issued grant and funding approval.</p>
          </div>
        </section>
        <section>
          <SectionHeader title="Deployed contract" />
          <div className="mt-6 rounded-2xl border border-t-2 border-t-foreground bg-card">
            <dl className="grid text-sm md:grid-cols-2">
              {[
                [<>TurnpikeAllowance, QIE Mainnet (chain <span className="num">{config.chainId}</span>)</>, <Address key="a" value={config.allowance} full />],
                ["Verified source on the explorer", <a key="v" className="link" href={`${config.explorer}/address/${config.allowance}#code`} target="_blank" rel="noreferrer">Open contract code</a>],
                ["Deployment block", <span key="b" className="num font-mono">{deploymentEvidence.block.toLocaleString("en-US")}</span>],
                ["Deposit cap per account", <span key="c" className="num">5 QUSDC ({deploymentEvidence.depositCapBaseUnits.toLocaleString("en-US")} base units)</span>],
                ["QUSDC token", <Address key="q" value={config.qusdc} full />],
                ["Demo merchant", <Address key="m" value={config.merchant} full />],
              ].map(([t, v], i) => (
                <div key={i} className={`min-w-0 border-b px-5 py-4 sm:px-6 ${i % 2 === 0 ? "md:border-r" : ""}`}>
                  <dt className="text-muted-foreground">{t}</dt>
                  <dd className="mt-1 min-w-0">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="px-5 py-4 text-[13px] text-muted-foreground sm:px-6">The deployed runtime is a coverage-instrumented, unoptimized build (9,610 bytes), not the clean optimized compile (3,570 bytes). The exact deployed runtime was reproduced from verified source in evidence M9; this is not an independent security audit or proof of exhaustive equivalence.</p>
          </div>
        </section>

        <section className="space-y-5">
          <SectionHeader title="Deployment and smoke test" lead="Seven transactions run immediately after deployment: the happy path plus the two refusals." />
          <ReceiptRoll label="Deployment and smoke test transactions" rows={[DEPLOY_TX, ...SMOKE]} />
        </section>

        <section className="space-y-5">
          <p className="mb-4 text-sm">The model-driven workspace uses a separate execution history. The transactions below are historical protocol evidence.</p>
          <SectionHeader title="Historical scripted verification on mainnet" lead="Allowed, over-cap, replay, revoke, restore and withdraw, driven through the real gateway and middleware." />
          <ReceiptRoll label="Full demo sequence transactions" rows={DEMO_RUN} />
        </section>

        <section className="space-y-5">
          <SectionHeader title="Hosted gateway runs" lead="Run through the public gateway after it was deployed, including a purchase made with the agent SDK." />
          <ReceiptRoll label="Hosted gateway transactions" rows={[...PLAYGROUND_RUN, ...SDK_RUN, ...LIVE_DEMO_V2, ...LIVE_DEMO]} />
        </section>

        <section className="space-y-5">
          <SectionHeader title="A full owner cycle, 24 November 2026" lead="Every owner step signed in a browser wallet. Project-operated." />
          <ReceiptRoll label="Owner cycle transactions" rows={OWNER_CYCLE} />
        </section>

        <section className="space-y-5">
          <SectionHeader title="Tests that were actually run" lead="Outputs are saved in the repository." />
          <ul className="divide-y rounded-2xl border border-t-2 border-t-foreground bg-card">
            {TESTS.map((t) => (
              <li key={t.name} className="grid gap-x-6 gap-y-2 px-5 py-4 text-sm sm:px-6 md:grid-cols-[minmax(0,1fr)_16rem]">
                <div className="min-w-0"><p className="font-semibold">{t.name}</p><p className="mt-0.5 text-muted-foreground">{t.result}</p></div>
                <div className="min-w-0 md:text-right"><FileLink href={repoFile(t.file)}>{t.file.replace("evidence/", "")}</FileLink></div>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-5">
          <SectionHeader title="Usage" lead="Live from the gateway database. No external adoption is claimed beyond what these counters show." />
          <LiveStats />
        </section>

        <section className="space-y-4">
          <SectionHeader title="Not yet verified" />
          <ul className="max-w-[72ch] space-y-3 border-l-2 border-foreground pl-5 text-[15px] leading-relaxed text-muted-foreground">{NOT_YET.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      </div>
    </>
  );
}
