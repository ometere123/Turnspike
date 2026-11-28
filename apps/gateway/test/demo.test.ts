import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawn, spawnSync, ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { ContractFactory, HDNodeWallet, JsonRpcProvider, NonceManager, ethers } from "ethers";
import { createGateway, loadEnv } from "../src/server";
import { DemoAgent } from "../src/agent";
import { FileJournal, TurnspikeClient } from "../../../packages/client/src";

// Local Hardhat chain with the real TurnpikeAllowance. MockERC20 is the labelled test double for the token (local chain only).
// The mnemonic is the public Hardhat test phrase; its keys hold no real value.
const PORT = 8602;
const RPC = `http://127.0.0.1:${PORT}`;
const PHRASE = "test test test test test test test test test test test junk";
const art = (p: string) => JSON.parse(readFileSync(join(__dirname, "../../../artifacts/contracts", p), "utf8"));
let node: ChildProcess, provider: JsonRpcProvider;
let owner: NonceManager, agent: NonceManager, vault: ethers.Contract, token: ethers.Contract, merchant: string, ownerAddr: string;
const w = (i: number) => HDNodeWallet.fromPhrase(PHRASE, undefined, `m/44'/60'/0'/0/${i}`).connect(provider);
const servers: { server: Server; close: () => void }[] = [];

const solve = (token: string, bits: number) => {
  const [salt] = token.split(".");
  for (let n = 0; ; n++) {
    const d = createHash("sha256").update(`${salt}:${n}`).digest();
    let z = 0;
    for (const b of d) { if (b === 0) { z += 8; continue; } z += Math.clz32(b) - 24; break; }
    if (z >= bits) return `${token}.${n}`;
  }
};

async function boot(extra: Record<string, string> = {}) {
  const port = 8620 + servers.length; // the demo agent calls the gateway over HTTP, so it needs a known address
  const gw = createGateway({
    RPC_URL_1: RPC, CHAIN_ID: "31337", QUSDC_ADDRESS: await token.getAddress(), ALLOWANCE_ADDRESS: await vault.getAddress(), MERCHANT_ADDRESS: merchant,
    HMAC_SECRET: "d".repeat(40), DB_PATH: join(mkdtempSync(join(tmpdir(), "demo-")), "d.sqlite"), CONFIRMATIONS: "1",
    DEMO_AGENT_KEY: w(1).privateKey, DEMO_OWNER: ownerAddr, DEMO_POW_BITS: "8", DEMO_PER_IP_HOUR: "2", DEMO_PER_IP_DAY: "10", DEMO_TX_PER_DAY: "100",
    DEMO_MIN_AGENT_GAS_WEI: "1", PUBLIC_BASE_URL: `http://127.0.0.1:${port}`, ...extra,
  });
  const server = await new Promise<Server>((r) => { const s = gw.app.listen(port, () => r(s)); });
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  servers.push({ server, close: gw.close });
  return { base, gw };
}
const run = async (base: string, scenario: string, ip: string, bits = 8) => {
  const ch = await (await fetch(`${base}/demo/challenge`, { headers: { "x-forwarded-for": ip } })).json();
  return fetch(`${base}/demo/run/${scenario}`, { method: "POST", headers: { "x-forwarded-for": ip, "x-demo-pow": solve(ch.token, bits) } });
};

beforeAll(async () => {
  process.env.TURNSPIKE_LOG = "off";
  node = spawn("npx", ["hardhat", "node", "--port", String(PORT)], { cwd: join(__dirname, "../../.."), shell: true, stdio: "ignore" });
  provider = new JsonRpcProvider(RPC, 31337, { staticNetwork: true });
  for (let i = 0; ; i++) { try { await provider.getBlockNumber(); break; } catch { if (i >= 240) throw new Error(`local Hardhat chain at ${RPC} did not start within 120 s`); await new Promise((r) => setTimeout(r, 500)); } }
  owner = new NonceManager(w(0)); agent = new NonceManager(w(1));
  merchant = w(2).address; ownerAddr = await owner.getAddress();
  const dep = async (a: any, ...args: any[]) => { const c = await new ContractFactory(a.abi, a.bytecode, owner).deploy(...args); await c.waitForDeployment(); return c as unknown as ethers.Contract; };
  token = await dep(art("test-helpers/MockERC20.sol/MockERC20.json"));
  vault = await dep(art("TurnpikeAllowance.sol/TurnpikeAllowance.json"), await token.getAddress(), 5_000_000n);
  await (await token.mint(ownerAddr, 10_000_000n)).wait();
  await (await (token as any).approve(await vault.getAddress(), 10n ** 9n)).wait();
  await (await (vault as any).deposit(1_000_000n)).wait();
  await (await (vault as any).setPolicy(await agent.getAddress(), 10_000n, 100_000n)).wait();
  await (await (vault as any).setMerchant(merchant, true)).wait();
}, 60_000);

afterAll(() => {
  for (const s of servers) { s.server.close(); try { s.close(); } catch { /* already closed */ } }
  spawnSync("taskkill", ["/pid", String(node.pid), "/T", "/F"], { shell: true, stdio: "ignore" });
  provider.destroy();
});

describe("public demo guard", () => {
  it("rejects runs without a solved puzzle, and a puzzle cannot be reused or moved to another client", async () => {
    const { base } = await boot();
    expect((await fetch(`${base}/demo/run/allowed`, { method: "POST" })).status).toBe(403);
    const ch = await (await fetch(`${base}/demo/challenge`, { headers: { "x-forwarded-for": "10.0.0.1" } })).json();
    const pow = solve(ch.token, 8);
    const wrong = await fetch(`${base}/demo/run/unauthorized-merchant`, { method: "POST", headers: { "x-forwarded-for": "10.0.0.2", "x-demo-pow": pow } });
    expect((await wrong.json()).error).toBe("pow_wrong_client");
    const bad = await fetch(`${base}/demo/run/unauthorized-merchant`, { method: "POST", headers: { "x-forwarded-for": "10.0.0.1", "x-demo-pow": ch.token + ".!!" } });
    expect((await bad.json()).error).toBe("pow_invalid");
    const good = await fetch(`${base}/demo/run/unauthorized-merchant`, { method: "POST", headers: { "x-forwarded-for": "10.0.0.1", "x-demo-pow": pow } });
    expect(good.status).toBe(200);
    const again = await fetch(`${base}/demo/run/unauthorized-merchant`, { method: "POST", headers: { "x-forwarded-for": "10.0.0.1", "x-demo-pow": pow } });
    expect((await again.json()).error).toBe("pow_used");
  });

  it("the unauthorized-merchant scenario shows the contract's real refusal without a transaction", async () => {
    const { base } = await boot();
    const before = await provider.send("eth_blockNumber", []);
    const r = await run(base, "unauthorized-merchant", "10.1.0.1");
    const body: any = await r.json();
    expect(body.steps[0]).toMatchObject({ ok: false, detail: { name: "MerchantNotAllowed", simulated: true } });
    expect(await provider.send("eth_blockNumber", [])).toBe(before); // eth_call only: no block was mined
  });

  it("per-client quota returns 429 with retry-after, while another client is unaffected", async () => {
    const { base } = await boot({ DEMO_PER_IP_HOUR: "2" });
    expect((await run(base, "unauthorized-merchant", "10.2.0.1")).status).toBe(200);
    expect((await run(base, "unauthorized-merchant", "10.2.0.1")).status).toBe(200);
    const third = await run(base, "unauthorized-merchant", "10.2.0.1");
    expect(third.status).toBe(429);
    expect(await third.json()).toMatchObject({ error: "quota_exceeded", scope: "ip_hour" });
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await run(base, "unauthorized-merchant", "10.2.0.2")).status).toBe(200);
  });

  it("the global transaction budget caps total spend across all clients", async () => {
    const { base } = await boot({ DEMO_TX_PER_DAY: "2", DEMO_PER_IP_HOUR: "9" });
    expect((await run(base, "over-cap", "10.3.0.1")).status).toBe(200);
    expect((await run(base, "over-cap", "10.3.0.2")).status).toBe(200);
    const blocked = await run(base, "over-cap", "10.3.0.3");
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).scope).toBe("global_day");
    expect((await run(base, "unauthorized-merchant", "10.3.0.4")).status).toBe(200); // simulations cost no transactions
  });

  it("refuses to run when the agent's gas balance is below the floor", async () => {
    const { base, gw } = await boot({ DEMO_MIN_AGENT_GAS_WEI: "1" + "0".repeat(30) });
    const r = await run(base, "over-cap", "10.4.0.1");
    expect(r.status).toBe(503);
    expect((await r.json()).error).toBe("demo_funds_low");
    expect(gw.guard.status().runsLast24h).toBe(0); // a run refused for lack of gas does not use up the visitor's quota
  });

  it("kill switch: DEMO_ENABLED=false disables every demo route", async () => {
    const { base } = await boot({ DEMO_ENABLED: "false" });
    expect((await fetch(`${base}/demo/challenge`)).status).toBe(404);
    expect((await fetch(`${base}/demo/run/allowed`, { method: "POST" })).status).toBe(404);
    expect(await (await fetch(`${base}/demo/status`)).json()).toEqual({ enabled: false });
  });

  it("rejects unknown scenarios and invalid configuration with readable errors", async () => {
    const { base } = await boot();
    expect((await run(base, "drain-everything", "10.5.0.1")).status).toBe(400);
    expect(() => loadEnv({ RPC_URL_1: "nope" })).toThrow(/Invalid gateway configuration/);
    expect(() => loadEnv({ RPC_URL_1: RPC, CHAIN_ID: "31337", QUSDC_ADDRESS: "0x1", ALLOWANCE_ADDRESS: "0x2", MERCHANT_ADDRESS: "0x3", HMAC_SECRET: "short", DB_PATH: "x" })).toThrow(/HMAC_SECRET/);
  });
});

describe("second paid endpoint: /v1/address/:address", () => {
  it("withholds activity quotes when neither RPC is ready", async () => {
    const { base } = await boot({ DEMO_ENABLED: "false", RECONCILE: "false",
      RPC_URL_1: "http://127.0.0.1:0", RPC_URL_2: "http://127.0.0.1:1" });
    const response = await fetch(`${base}/v1/qusdc-activity/${ownerAddr}?blocks=100`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "rpc_unavailable" });
  });

  it("delivers live balances, and a proof for one address never unlocks another", async () => {
    const { base } = await boot({ DEMO_ENABLED: "false" });
    const target = w(5).address;
    const a1 = new DemoAgent({ baseUrl: base, resourcePath: `/v1/address/${target}`, signer: agent, provider, vault: vault.target as string, owner: ownerAddr, pollMs: 200 });
    const r = await a1.paidCall();
    expect(r.steps.at(-1)).toMatchObject({ step: "delivered", ok: true });
    const d: any = r.data;
    expect(d.address).toBe(target);
    expect(d.qusdcBaseUnits).toBe((await token.balanceOf(target)).toString());
    expect(d.qieWei).toBe((await provider.getBalance(target)).toString());
    expect(d.isContract).toBe(false);
    // present that proof against a different address: refused
    const other = w(6).address;
    const proof = Buffer.from(JSON.stringify(a1.lastProof)).toString("base64");
    const stolen = await fetch(`${base}/v1/address/${other}`, { headers: { "x-payment": proof } });
    expect(stolen.status).toBe(403);
    expect((await fetch(`${base}/v1/address/not-an-address`)).status).toBe(400); // invalid input is refused before a price is quoted, so nobody can pay for it
  });

  it("paid QUSDC activity report matches the token's own Transfer history; the block window is part of the paid resource", async () => {
    const { base } = await boot({ DEMO_ENABLED: "false" });
    expect((await fetch(`${base}/v1/qusdc-activity/${ownerAddr}?blocks=5`)).status).toBe(400);
    const a = new DemoAgent({ baseUrl: base, resourcePath: `/v1/qusdc-activity/${ownerAddr}?blocks=1000`, signer: agent, provider, vault: vault.target as string, owner: ownerAddr, pollMs: 200 });
    const r = await a.paidCall();
    expect(r.steps.at(-1)).toMatchObject({ step: "delivered", ok: true });
    const d: any = r.data;
    const sent = await token.queryFilter(token.filters.Transfer(ownerAddr, null), d.fromBlock, d.toBlock);
    const got = await token.queryFilter(token.filters.Transfer(null, ownerAddr), d.fromBlock, d.toBlock);
    expect(d.outgoing.count).toBe(sent.length);
    expect(d.incoming.count).toBe(got.length);
    expect(d.outgoing.count).toBeGreaterThan(0); // the owner's deposit into the allowance contract
    const proof = Buffer.from(JSON.stringify(a.lastProof)).toString("base64");
    expect((await fetch(`${base}/v1/qusdc-activity/${ownerAddr}?blocks=2000`, { headers: { "x-payment": proof } })).status).toBe(403);
  });

  it("the SDK recovers a paid activity report after a data outage and never charges again", async () => {
    const { base, gw } = await boot({ DEMO_ENABLED: "false" });
    const target = w(7);
    const targetSigner = new NonceManager(target);
    await (await token.mint(target.address, 2n ** 80n)).wait();
    await (await token.connect(targetSigner).getFunction("transfer")(target.address, 20n)).wait();
    await (await token.connect(targetSigner).getFunction("transfer")(w(8).address, 500n)).wait();
    const url = `${base}/v1/qusdc-activity/${target.address}?blocks=100`;
    expect((await fetch(`${url}&blocks=101`)).status).toBe(400);
    expect((await fetch(`${base}/v1/qusdc-activity/bad?blocks=100`)).status).toBe(400);
    expect((await fetch(url, { method: "POST" })).status).toBe(405);
    for (const alias of [url.replace("/v1/", "/V1/"), url.replace("qusdc-activity", "QUSDC-activity"), url.replace("?", "/?")]) {
      expect((await fetch(alias)).status).toBe(404);
    }
    const journal = join(mkdtempSync(join(tmpdir(), "activity-journal-")), "purchases.json");
    const client = () => new TurnspikeClient({
      signer: agent, owner: ownerAddr, confirmations: 1, journal: new FileJournal(journal), redeemTimeoutMs: 800,
      network: { name: "local", chainId: 31337, contract: String(vault.target), token: String(token.target),
        decimals: 6, rpcUrls: [RPC], explorer: "http://localhost" },
      policy: { payees: [{ origin: base, merchant }], maxPriceBase: 2000n },
    });
    const realFetch = globalThis.fetch;
    let failedReads = 0, dataOffline = true, quoteObserved = false;
    const stub = vi.spyOn(globalThis, "fetch").mockImplementation(async (resource, init) => {
      if (resource === RPC && dataOffline && typeof init?.body === "string" && JSON.parse(init.body).method === "eth_getLogs") {
        failedReads++;
        throw new Error("test data RPC outage");
      }
      const response = await realFetch(resource, init);
      if (resource === url && response.status === 402) {
        expect(await response.clone().json()).toMatchObject({ protocol: "turnspike/1", merchant, priceBase: "2000" });
        quoteObserved = true;
      }
      return response;
    });
    const before = (await vault.account(ownerAddr)).balance;
    const key = "phase02-local-activity";
    try {
      const first = await client().fetch(url, {}, { idempotencyKey: key });
      expect(first).toMatchObject({ ok: false, paid: true, error: "redeem_timeout" });
      if (first.ok || !first.payment) throw new Error("expected a paid, undelivered purchase");
      expect(quoteObserved).toBe(true);
      expect(failedReads).toBeGreaterThan(0);
      expect(gw.store.get(first.payment.requestId)?.state).toBe("PAID_CONFIRMED");
      expect((await provider.getTransactionReceipt(first.payment.txHash))?.status).toBe(1);
      expect(before - (await vault.account(ownerAddr)).balance).toBe(2000n);

      dataOffline = false;
      const recovered = await client().resume(key);
      if (!recovered.ok || recovered.kind !== "paid") throw new Error("original purchase did not recover");
      expect(recovered.payment.txHash).toBe(first.payment.txHash);
      const body = await recovered.response.text();
      expect(JSON.parse(body)).toMatchObject({
        schemaVersion: "1.0.0", address: target.address, chainId: 31337,
        incoming: { count: 1, totalBase: String(2n ** 80n) },
        outgoing: { count: 1, totalBase: "500" },
        selfTransfers: { count: 1, totalBase: "20" }, transferEventCount: 3,
        completeness: { status: "complete_for_rpc_query" },
      });
      dataOffline = true;
      const replay = await client().resume(key);
      if (!replay.ok || replay.kind !== "paid") throw new Error("stored response did not replay");
      expect(replay.replayed).toBe(true);
      expect(await replay.response.text()).toBe(body);
      expect(gw.store.get(first.payment.requestId)?.state).toBe("DELIVERED");
      expect(before - (await vault.account(ownerAddr)).balance).toBe(2000n);
    } finally {
      stub.mockRestore();
    }
  }, 30_000);
});
