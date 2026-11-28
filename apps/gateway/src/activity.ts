import { DataConfig, DataRpc, DataUnavailable, ReportLimit, hash, hex, quantity, readData } from "./data-rpc";

export interface PeerFlow { in: bigint; out: bigint; count: number }
export const ACTIVITY = { minBlocks: 100, maxBlocks: 50_000, defaultBlocks: 20_000, chunkBlocks: 5_000, maxEvents: 10_000, maxReferences: 25 } as const;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const ZERO = "0x" + "0".repeat(40);
const topicAddress = (address: string) => "0x" + address.toLowerCase().slice(2).padStart(64, "0");

export function parseActivity(address: unknown, blocks: unknown) {
  if (typeof address !== "string" || !ADDRESS.test(address) || address.toLowerCase() === ZERO) return { error: "invalid_address" } as const;
  if (blocks === undefined) return { address, blocks: ACTIVITY.defaultBlocks } as const;
  if (typeof blocks !== "string" || !/^\d+$/.test(blocks) || Number(blocks) < ACTIVITY.minBlocks || Number(blocks) > ACTIVITY.maxBlocks) {
    return { error: "blocks_out_of_range" } as const;
  }
  return { address, blocks: Number(blocks) } as const;
}

/**
 * Largest counterparties by total volume (in + out), compared as bigint. Converting to Number would lose precision above
 * 2^53 base units and could misorder large holders. Ties keep a stable address order.
 */
export function rankCounterparties(peers: Map<string, PeerFlow>, limit = 10) {
  return [...peers.entries()]
    .sort((x, y) => {
      const d = (y[1].in + y[1].out) - (x[1].in + x[1].out);
      return d > 0n ? 1 : d < 0n ? -1 : x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0;
    })
    .slice(0, limit)
    .map(([address, p]) => ({ address, inBase: p.in.toString(), outBase: p.out.toString(), transfers: p.count }));
}

interface Transfer {
  from: string;
  to: string;
  amount: bigint;
  block: number;
  blockHash: string;
  transactionHash: string;
  index: number;
}

function transfer(log: {
  address: string; topics: string[]; data: string; blockNumber: string; blockHash: string;
  transactionHash: string; logIndex: string; removed?: boolean;
}, token: string, from: number, to: number, filter: (string | null)[]): Transfer {
  if (!log || typeof log.address !== "string" || log.address.toLowerCase() !== token ||
      (log.removed !== undefined && log.removed !== false) || !Array.isArray(log.topics) || log.topics.length !== 3 ||
      !log.topics.every(t => typeof t === "string" && hash.test(t)) ||
      !filter.every((t, i) => t === null || t === log.topics[i]!.toLowerCase()) ||
      !/^0x0{24}[0-9a-f]{40}$/i.test(log.topics[1]!) || !/^0x0{24}[0-9a-f]{40}$/i.test(log.topics[2]!) ||
      typeof log.data !== "string" || !hash.test(log.data) || typeof log.blockHash !== "string" || !hash.test(log.blockHash) ||
      typeof log.transactionHash !== "string" || !hash.test(log.transactionHash)) throw new DataUnavailable("invalid transfer log");
  const block = quantity(log.blockNumber);
  if (block < from || block > to) throw new DataUnavailable("transfer outside query");
  return {
    from: "0x" + log.topics[1]!.slice(-40).toLowerCase(), to: "0x" + log.topics[2]!.slice(-40).toLowerCase(),
    amount: BigInt(log.data), block, blockHash: log.blockHash.toLowerCase(),
    transactionHash: log.transactionHash.toLowerCase(), index: quantity(log.logIndex),
  };
}

async function getTransfers(rpc: DataRpc, token: string, address: string, start: number, end: number, endHash: string) {
  const wallet = topicAddress(address);
  const events = new Map<string, Transfer>();
  const blockHashes = new Map([[end, endHash]]);
  for (let from = start; from <= end; from += ACTIVITY.chunkBlocks) {
    const to = Math.min(end, from + ACTIVITY.chunkBlocks - 1);
    for (const filter of [[TRANSFER, null, wallet], [TRANSFER, wallet, null]]) {
      const logs = await rpc.call<Parameters<typeof transfer>[0][]>("eth_getLogs", [
        { address: token, topics: filter, fromBlock: hex(from), toBlock: hex(to) },
      ]);
      if (!Array.isArray(logs)) throw new DataUnavailable("invalid logs result");
      if (logs.length >= ACTIVITY.maxEvents) throw new ReportLimit("log response at result limit");
      for (const raw of logs) {
        const event = transfer(raw, token, from, to, filter);
        const knownHash = blockHashes.get(event.block);
        if (knownHash && knownHash !== event.blockHash) throw new DataUnavailable("conflicting block hashes");
        blockHashes.set(event.block, event.blockHash);
        const key = `${event.blockHash}:${event.index}`;
        const previous = events.get(key);
        if (previous && (previous.transactionHash !== event.transactionHash || previous.amount !== event.amount ||
            previous.from !== event.from || previous.to !== event.to)) throw new DataUnavailable("conflicting duplicate log");
        events.set(key, event);
        if (events.size > ACTIVITY.maxEvents) throw new ReportLimit("wallet activity exceeds event limit");
      }
    }
  }
  return [...events.values()].sort((a, b) => b.block - a.block || b.index - a.index);
}

const flow = () => ({ count: 0, amount: 0n });
const record = (total: ReturnType<typeof flow>, amount: bigint) => { total.count++; total.amount += amount; };
const serialize = (total: ReturnType<typeof flow>) => ({ count: total.count, totalBase: total.amount.toString() });

function direction(peers: Map<string, PeerFlow>, key: "in" | "out") {
  const total = [...peers.values()].reduce((sum, p) => sum + p[key], 0n);
  const ranked = [...peers.entries()].filter(([, p]) => p[key] > 0n).sort(([a, p], [b, q]) => {
    if (p[key] !== q[key]) return p[key] > q[key] ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const share = (n: bigint) => total ? Number(n * 10_000n / total) : null;
  return {
    largest: ranked.slice(0, 10).map(([address, p]) => ({ address, amountBase: p[key].toString() })),
    concentration: {
      totalBase: total.toString(), top1Bps: share(ranked[0]?.[1][key] ?? 0n),
      top5Bps: share(ranked.slice(0, 5).reduce((sum, [, p]) => sum + p[key], 0n)),
    },
  };
}

function analyze(events: Transfer[], address: string) {
  const incoming = flow(), outgoing = flow(), mint = flow(), burn = flow(), selfTransfers = flow();
  const peers = new Map<string, PeerFlow>();
  const transactions = new Map<string, { hash: string; blockNumber: number }>();
  for (const e of events) {
    if (!transactions.has(e.transactionHash)) transactions.set(e.transactionHash, { hash: e.transactionHash, blockNumber: e.block });
    if (e.from === address && e.to === address) {
      record(selfTransfers, e.amount);
      continue;
    }
    const inbound = e.to === address;
    record(inbound ? incoming : outgoing, e.amount);
    const counterparty = inbound ? e.from : e.to;
    if (counterparty === ZERO) {
      record(inbound ? mint : burn, e.amount);
      continue;
    }
    const peer = peers.get(counterparty) ?? { in: 0n, out: 0n, count: 0 };
    peer[inbound ? "in" : "out"] += e.amount;
    peer.count++;
    peers.set(counterparty, peer);
  }
  const inPeers = direction(peers, "in"), outPeers = direction(peers, "out");
  return {
    incoming: serialize(incoming), outgoing: serialize(outgoing), netBase: (incoming.amount - outgoing.amount).toString(),
    mint: serialize(mint), burn: serialize(burn), selfTransfers: serialize(selfTransfers),
    transferEventCount: events.length, distinctTransactionCount: transactions.size, uniqueCounterparties: peers.size,
    topCounterparties: rankCounterparties(peers), largestIncomingCounterparties: inPeers.largest,
    largestOutgoingCounterparties: outPeers.largest,
    counterpartyConcentration: { incoming: inPeers.concentration, outgoing: outPeers.concentration },
    firstActivityBlock: events.at(-1)?.block ?? null, lastActivityBlock: events[0]?.block ?? null,
    transactionReferences: [...transactions.values()].slice(0, ACTIVITY.maxReferences),
    transactionReferencesTruncated: transactions.size > ACTIVITY.maxReferences,
  };
}

export async function activityReport(config: DataConfig, address: string, blocks: number, signal?: AbortSignal) {
  let snapshot: Awaited<ReturnType<DataRpc["block"]>> | undefined;
  return readData(config, async rpc => {
    if (!snapshot) snapshot = await rpc.block("latest");
    else if ((await rpc.block(snapshot.number)).hash !== snapshot.hash) throw new DataUnavailable("snapshot differs on backup RPC");
    const end = snapshot.number;
    const start = Math.max(0, end - blocks + 1);
    const decimals = quantity(await rpc.call("eth_call", [{ to: config.token, data: "0x313ce567" }, hex(end)]));
    if (decimals !== 6) throw new DataUnavailable("unexpected QUSDC decimals");
    const events = await getTransfers(rpc, config.token.toLowerCase(), address, start, end, snapshot.hash);
    if ((await rpc.block(end)).hash !== snapshot.hash) throw new DataUnavailable("snapshot changed during scan");
    return {
      schemaVersion: "1.0.0", address, chainId: config.chainId, token: config.token, decimals,
      fromBlock: start, toBlock: end, generatedAt: new Date().toISOString(),
      ...analyze(events, address.toLowerCase()),
      source: config.chainId === 1990 ? "QIE RPC Transfer logs (live)" : "Configured chain RPC Transfer logs",
      provenance: { method: "eth_getLogs", event: "Transfer(address,address,uint256)", snapshotBlockHash: snapshot.hash, snapshotBlockTimestamp: snapshot.timestamp },
      completeness: { status: "complete_for_rpc_query", independentlyVerified: false },
      coverage: { requestedBlocks: blocks, scannedBlocks: end - start + 1, chunkBlocks: ACTIVITY.chunkBlocks,
        limitations: ["Inclusive block window, as returned by one RPC", "Latest snapshot may reorganize", "Transfer logs only; no accounting or balance reconciliation"] },
    };
  }, signal);
}
