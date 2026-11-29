import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY, activityReport, parseActivity } from "../src/activity";
import { hex, ReportLimit } from "../src/data-rpc";

const address = (n: number) => "0x" + n.toString(16).padStart(40, "0");
const word = (n: bigint) => "0x" + n.toString(16).padStart(64, "0");
const topic = (a: string) => word(BigInt(a));
const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const [zero, wallet, peer, peer2, token] = [0, 1, 2, 3, 4].map(address);
const config = { urls: ["http://rpc1.test", "http://rpc2.test"], chainId: 31337, token };
const head = 15_000;
const block = (n: number) => ({ number: hex(n), hash: word(BigInt(n)), timestamp: hex(1_800_000_000), transactions: [] });
const event = (from: string, to: string, amount: bigint, index: number, tx = index, height = head - 1) => ({
  address: token, topics: [transfer, topic(from), topic(to)], data: word(amount),
  blockNumber: hex(height), blockHash: block(height).hash, transactionHash: word(BigInt(tx)), logIndex: hex(index),
});

type Query = { method: string; params: any[] };
function rpc(logs: ReturnType<typeof event>[], hook?: (url: string, q: Query, signal: AbortSignal) => unknown) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const q: Query = JSON.parse(init!.body as string);
    const result = await hook?.(String(url), q, init!.signal!);
    if (result !== undefined) return Response.json({ id: 1, result });
    if (q.method === "eth_chainId") return Response.json({ id: 1, result: hex(config.chainId) });
    if (q.method === "eth_call") return Response.json({ id: 1, result: word(6n) });
    if (q.method === "eth_getBlockByNumber") return Response.json({ id: 1, result: block(q.params[0] === "latest" ? head : Number(q.params[0])) });
    if (q.method !== "eth_getLogs") throw new Error("unexpected RPC query");
    const f = q.params[0];
    return Response.json({ id: 1, result: logs.filter(log => Number(log.blockNumber) >= Number(f.fromBlock) &&
      Number(log.blockNumber) <= Number(f.toBlock) && f.topics.every((t: string | null, i: number) => t === null || t === log.topics[i])) });
  });
}

afterEach(() => vi.restoreAllMocks());

describe("activity intelligence report", () => {
  it("validates addresses and block windows without coercing duplicate values", () => {
    expect(parseActivity(wallet, undefined)).toEqual({ address: wallet, blocks: 20_000 });
    for (const bad of ["", "99", "50001", "1e3", ["100"], {}]) expect(parseActivity(wallet, bad).error).toBe("blocks_out_of_range");
    for (const bad of [zero, "0x10", undefined]) expect(parseActivity(bad, "100").error).toBe("invalid_address");
  });

  it("uses exact integer amounts and deduplicates self-transfers and repeated logs", async () => {
    const large = 2n ** 100n;
    const inbound = event(peer, wallet, large, 1);
    rpc([inbound, inbound, event(peer2, wallet, large, 2, 1), event(wallet, peer, 20n, 3),
      event(zero, wallet, 50n, 4), event(wallet, zero, 10n, 5), event(wallet, wallet, 7n, 6)]);
    const report = await activityReport(config, wallet, 100);
    expect(report).toMatchObject({
      schemaVersion: "1.0.0", fromBlock: head - 99, toBlock: head, transferEventCount: 6, distinctTransactionCount: 5,
      incoming: { count: 3, totalBase: String(large * 2n + 50n) }, outgoing: { count: 2, totalBase: "30" },
      netBase: String(large * 2n + 20n), mint: { count: 1, totalBase: "50" }, burn: { count: 1, totalBase: "10" },
      selfTransfers: { count: 1, totalBase: "7" }, uniqueCounterparties: 2,
      largestIncomingCounterparties: [{ address: peer, amountBase: String(large) }, { address: peer2, amountBase: String(large) }],
      largestOutgoingCounterparties: [{ address: peer, amountBase: "20" }],
      counterpartyConcentration: { incoming: { top1Bps: 5000, top5Bps: 10000 }, outgoing: { top1Bps: 10000 } },
    });
    expect(report.transactionReferences.map(r => r.hash)).toEqual([6, 5, 4, 3, 1].map(n => word(BigInt(n))));
  });

  it("reports empty coverage and rejects conflicting duplicate logs", async () => {
    const empty = rpc([]);
    expect(await activityReport(config, wallet, 100)).toMatchObject({
      transferEventCount: 0, firstActivityBlock: null, transactionReferences: [], netBase: "0",
      counterpartyConcentration: { incoming: { top1Bps: null, top5Bps: null } },
    });
    empty.mockRestore();
    rpc([event(peer, wallet, 1n, 1), event(peer, wallet, 2n, 1)]);
    await expect(activityReport(config, wallet, 100)).rejects.toThrow("conflicting duplicate");
  });

  it("keeps the snapshot across failover and rejects a changed hash", async () => {
    const calls: { url: string; query: Query }[] = [];
    let moved = false;
    rpc([event(peer, wallet, 1n, 1)], (url, q) => {
      calls.push({ url, query: q });
      if (q.method === "eth_getLogs" && url.includes("rpc1")) throw new Error("offline mid-scan");
      if (q.method === "eth_getBlockByNumber" && q.params[0] !== "latest" && moved) return { ...block(head), hash: word(123n) };
    });
    const report = await activityReport(config, wallet, 10_001);
    expect(report.toBlock).toBe(head);
    expect(report.transferEventCount).toBe(1);
    const backup = calls.filter(c => c.url.includes("rpc2")).map(c => c.query);
    expect(backup.filter(q => q.method === "eth_getBlockByNumber").map(q => q.params[0])).toEqual([hex(head), hex(head)]);
    const chunks = backup.filter(q => q.method === "eth_getLogs").map(q => [q.params[0].fromBlock, q.params[0].toBlock]);
    expect(chunks).toEqual([[5000, 9999], [5000, 9999], [10000, 14999], [10000, 14999], [15000, 15000], [15000, 15000]].map(r => r.map(hex)));
    moved = true;
    await expect(activityReport(config, wallet, 100)).rejects.toThrow("snapshot differs");
  });

  it("bounds stalled RPC calls, falls back, and errors when both providers are unavailable", async () => {
    const stall = (_: string, q: Query, signal: AbortSignal) => q.method === "eth_getLogs"
      ? new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })) : undefined;
    const first = rpc([], (url, q, signal) => url.includes("rpc1") ? stall(url, q, signal) : undefined);
    expect((await activityReport({ ...config, timeoutMs: 30 }, wallet, 100)).transferEventCount).toBe(0);
    first.mockRestore();
    rpc([], stall);
    await expect(activityReport({ ...config, timeoutMs: 30 }, wallet, 100)).rejects.toThrow("RPC request failed");
  });

  it("rejects dense RPC results instead of returning a partial report", async () => {
    const sample = event(peer, wallet, 1n, 1);
    rpc([], (_url, q) => q.method === "eth_getLogs" ? Array(ACTIVITY.maxEvents).fill(sample) : undefined);
    await expect(activityReport(config, wallet, 100)).rejects.toBeInstanceOf(ReportLimit);
  });

  it("bounds references while counting every event and transaction", async () => {
    const count = 500;
    rpc(Array.from({ length: count }, (_, i) => event(peer, wallet, 2n, i)));
    const report = await activityReport(config, wallet, 100);
    expect(report.transferEventCount).toBe(count);
    expect(report.distinctTransactionCount).toBe(count);
    expect(report.incoming.totalBase).toBe("1000");
    expect(report.transactionReferences).toHaveLength(ACTIVITY.maxReferences);
    expect(report.transactionReferencesTruncated).toBe(true);
  });
});
