import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawn, ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import type { Server } from "node:http";
import { ContractFactory, HDNodeWallet, JsonRpcProvider, NonceManager, ethers } from "ethers";
import { createGateway } from "../src/server";
import { DemoAgent } from "./payment-fixture";
import { FileJournal, TurnspikeClient } from "../../../packages/client/src";

// Local Hardhat chain with the real TurnpikeAllowance. MockERC20 is the labelled test double for the token (local chain only).
// The mnemonic is the public Hardhat test phrase; its keys hold no real value.
const root = join(__dirname, "../../..");
let rpc: string;
const PHRASE = "test test test test test test test test test test test junk";
const art = (p: string) => JSON.parse(readFileSync(join(__dirname, "../../../artifacts/contracts", p), "utf8"));
let node: ChildProcess, provider: JsonRpcProvider;
let owner: NonceManager, agent: NonceManager, vault: ethers.Contract, token: ethers.Contract, merchant: string, ownerAddr: string;
const w = (i: number) => HDNodeWallet.fromPhrase(PHRASE, undefined, `m/44'/60'/0'/0/${i}`).connect(provider);
const servers: { server: Server; close: () => void }[] = [];

async function boot(extra: Record<string, string> = {}) {
  const gw = createGateway({
    RPC_URL_1: rpc, CHAIN_ID: "31337", QUSDC_ADDRESS: await token.getAddress(), ALLOWANCE_ADDRESS: await vault.getAddress(), MERCHANT_ADDRESS: merchant,
    HMAC_SECRET: "d".repeat(40), DB_PATH: join(mkdtempSync(join(tmpdir(), "demo-")), "d.sqlite"), CONFIRMATIONS: "1",
    ...extra,
  });
  const server = await new Promise<Server>((r) => { const s = gw.app.listen(0, "127.0.0.1", () => r(s)); });
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  servers.push({ server, close: gw.close });
  return { base, gw };
}
beforeAll(async () => {
  process.env.TURNSPIKE_LOG = "off";
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error("Missing local chain port");
  await new Promise<void>(resolve => listener.close(() => resolve()));
  rpc = "http://127.0.0.1:" + address.port;
  node = spawn(process.execPath, [join(root, "node_modules/hardhat/internal/cli/bootstrap.js"), "node", "--hostname", "127.0.0.1", "--port", String(address.port)], { cwd: root, stdio: "ignore" });
  provider = new JsonRpcProvider(rpc, 31337, { staticNetwork: true, pollingInterval: 200 });
  let ready = false;
  for (let i = 0; i < 160 && node.exitCode === null; i++) {
    try { await provider.getBlockNumber(); ready = true; break; }
    catch { await new Promise(resolve => setTimeout(resolve, 250)); }
  }
  if (!ready) throw new Error("Local Hardhat chain did not start");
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
  node?.kill();
  provider?.destroy();
});

it("retired scripted routes are unavailable", async () => {
  const {base}=await boot();
  for (const path of ["/demo/status","/demo/challenge"]) expect((await fetch(base+path)).status).toBe(404);
  expect((await fetch(base+"/demo/run/allowed",{method:"POST"})).status).toBe(404);
});

describe("second paid endpoint: /v1/address/:address", () => {
  it("withholds activity quotes when neither RPC is ready", async () => {
    const { base } = await boot({ RECONCILE: "false",
      RPC_URL_1: "http://127.0.0.1:0", RPC_URL_2: "http://127.0.0.1:1" });
    const response = await fetch(`${base}/v1/qusdc-activity/${ownerAddr}?blocks=100`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "rpc_unavailable" });
  });

  it("delivers live balances, and a proof for one address never unlocks another", async () => {
    const { base } = await boot();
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
    const { base } = await boot();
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
    const { base, gw } = await boot();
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
      signer: agent, owner: ownerAddr, confirmations: 1, journal: new FileJournal(journal),
      txTimeoutMs: 20_000, redeemTimeoutMs: 800,
      network: { name: "local", chainId: 31337, contract: String(vault.target), token: String(token.target),
        decimals: 6, rpcUrls: [rpc], explorer: "http://localhost" },
      policy: { payees: [{ origin: base, merchant }], maxPriceBase: 2000n },
    });
    const realFetch = globalThis.fetch;
    let failedReads = 0, dataOffline = true, quoteObserved = false;
    const stub = vi.spyOn(globalThis, "fetch").mockImplementation(async (resource, init) => {
      if (resource === rpc && dataOffline && typeof init?.body === "string" && JSON.parse(init.body).method === "eth_getLogs") {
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
    // Hardhat automines transactions but produces no subsequent blocks while idle.
    // Give ethers' block-driven receipt listener a new block during confirmation.
    const miner = setInterval(() => { void provider.send("evm_mine", []).catch(() => {}); }, 250);
    try {
      const first = await client().fetch(url, {}, { idempotencyKey: key });
      clearInterval(miner);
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
      clearInterval(miner);
      stub.mockRestore();
    }
  }, 75_000);
});
