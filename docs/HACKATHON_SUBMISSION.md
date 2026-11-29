# Copy-ready QIE Hackathon 3.0 submission

The public organizer FAQ requires a mainnet deployment, open-source contract, public live app and repository, demo video, documentation and team presentation. The public quickstart names the repository, live demo URL, contract and track. The editor is behind email OTP. Exact field names, character limits, media hosts and duration limits are pending authenticated verification. The public deadline is November 30, 2026 at 23:59 CET, equivalent to 23:59 WAT. [Official hackathon](https://hackathon.qie.digital/)

| Field | Copy |
| --- | --- |
| Project | Turnspike |
| Track | AI + Autonomous Agents |
| Tagline | Let agents buy useful data within owner-set limits. |
| Short description | Turnspike lets AI agents discover and buy digital services per request in QUSDC, with spending limits and merchant permissions enforced on QIE Mainnet. |
| Live product | https://turnspike-qie.vercel.app |
| Repository | https://github.com/ometere123/Turnspike |
| Mainnet contract | 0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c |
| Purchase evidence | https://mainnet.qie.digital/tx/0xef893feaccc976d067dc4352d106d3562a4175701e54a48f45cb6ed79e91efa7 |
| Demo video | [Insert verified public or unlisted walkthrough URL after uploading] |
| Team | [Founder-approved names, roles and organizer contact details] |
| Documentation | docs/JUDGE_GUIDE.md in the submitted revision |

**Problem.** Agent workflows need occasional access to useful paid data. Giving an agent a general-purpose payment key exposes more money than the individual task requires. An API provider also needs to verify payment and handle retries before charging for a single response.

**Solution and innovation.** Turnspike connects owners, agents and merchants in one paid API workflow. An owner deposits QUSDC and sets signer, merchant and spending policy on chain. An agent discovers trusted typed resources and decides whether information is worth buying. The merchant’s Express middleware issues a signed quote and verifies settlement. Durable delivery records and SDK journals make an interrupted purchase recoverable without authorizing another charge.

**Technical architecture.** A Next.js frontend connects to an Express gateway and an isolated Node agent on Fly. The model chooses tools. The SDK independently validates destination, quote, policy and gas. The Solidity vault enforces signer, pause, limits, recipient and replay rules. QIE RPCs and the gateway respectively verify payment and record delivery. The release uses turnspike/1 HTTP 402.

**QIE integration.** Settlement is live on chain 1990 in QUSDC with Explorer-verifiable evidence. Native QIE Wallet provider support is locally verified. QIE ID matching has upstream limitations and the project merchant has no verified identity claim. The official QIE Wallet MCP supports read-only context. DEX quote feasibility was assessed. Swap execution, oracle and production Safe support are outside this release.

**Real-world use case.** An agent tasked with reviewing a wallet bought its current QUSDC transfer report and automatically summarized inflows, outflows and net movement. The same workflow supports other registered typed data services.

**Traction and validation.** One genuine project-operated production canary paid 0.002 QUSDC, delivered the report and completed analysis in five model calls. This is operational evidence. External usage and revenue are not established by that run.

**Business model and roadmap.** Start with merchant onboarding and controlled independent pilots for QIE analytics. Validate repeat request volume, then test managed merchant subscriptions and hosted agent operation. Day 90 targets include six independent paid services, twelve active independent owner wallets and 300 independently paid and delivered requests. [Commercial plan](COMMERCIAL_ROADMAP.md)

**Team contribution and originality.** The founder directed product scope, chose financial and security constraints, approved the actual mainnet setup, and initiated the production canary. AI coding tools assisted development and verification. Use source history and live evidence to demonstrate actual work. The founder should personally confirm any additional implementation or outreach claims. [Judge guide](JUDGE_GUIDE.md) · [Narration and presentation](DEMO_SCRIPT.md)

## Pitch cards

**30 seconds.** Turnspike lets an AI agent buy a useful API result in QUSDC. The owner controls the signer, merchants and maximum spend on QIE Mainnet. The merchant verifies payment, delivers the data and can replay the response after an interruption. Our production agent spent 0.002 QUSDC on wallet intelligence and explained the actual report automatically.

**Two minutes.** An agent may need fresh data once for a specific task. A subscription is a poor fit for that purchase, and handing the agent a payment credential creates a broader risk. With Turnspike, owners define the spending boundary on chain. Merchants sell a typed API resource, while the model decides whether it needs the data. The SDK validates the quote and the vault enforces the policy. In our production canary the signer paid an authorized merchant 0.002 QUSDC. The gateway saved the report and the model completed analysis in five calls. Both pinned RPCs agreed on settlement. If the response is interrupted, the journal recovers the same purchase. We will start with independent QIE data merchants and agent operators, then test hosted operations and observability as a subscription. Live execution is intentionally permissioned while the vault remains unaudited.

**Five-minute judging presentation.** Use the four-minute walkthrough script, then reserve the final minute for the receipt, duplicate-safe recovery and the 90-day pilot milestones. Keep the explorer and judge FAQ open for follow-up. [Full demo script](DEMO_SCRIPT.md) · [Judge FAQ](JUDGE_GUIDE.md)
