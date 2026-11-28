import { activityReport, parseActivity } from "../../gateway/src/activity";
import { topicAddress, withFailover, type ChainConfig, type Rpc } from "./chain";

type Ctx = ChainConfig & { token: string };
export interface Resource { resourceId: string; priceBase: string; run: (c: Ctx, signal: AbortSignal) => Promise<unknown> }

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOURCE = "QIE RPC (live)";
const dec = (h: string) => BigInt(h).toString();

/** Priced routes. The resource ids are the same as the Express gateway's, so a proof means the same thing on both. */
export function resolve(url: URL): Resource | { invalid: string } | null {
  const path = url.pathname;
  if (path === "/v1/block-summary") return { resourceId: "block-summary", priceBase: "1000", run: blockSummary };
  const a = /^\/v1\/address\/([^/]+)$/.exec(path);
  if (a) {
    if (!ADDRESS.test(a[1]!)) return { invalid: "invalid_address" };
    return { resourceId: withQuery(`/address/${a[1]}`, url), priceBase: "1000", run: (c, s) => addressReport(c, s, a[1]!) };
  }
  const q = /^\/v1\/qusdc-activity\/([^/]+)$/.exec(path);
  if (q) {
    const values = url.searchParams.getAll("blocks");
    const input = parseActivity(q[1], values.length <= 1 ? values[0] : values);
    if (input.error) return { invalid: input.error };
    return { resourceId: withQuery(`/qusdc-activity/${input.address}`, url), priceBase: "2000",
      run: (c, s) => activityReport(c, input.address, input.blocks, s) };
  }
  return null;
}

function withQuery(id: string, url: URL): string {
  const pairs = [...url.searchParams.entries()].sort(([a, x], [c, y]) => (a === c ? (x < y ? -1 : 1) : a < c ? -1 : 1));
  return pairs.length ? `${id}?${new URLSearchParams(pairs).toString()}` : id;
}

const blockSummary = (c: Ctx, signal: AbortSignal) => withFailover(c, async (rpc) => {
  const b = await rpc.block("latest");
  if (!b) throw new Error("no block");
  return { blockNumber: Number(BigInt(b.number)), timestamp: Number(BigInt(b.timestamp)), txCount: b.transactions.length, chainId: c.chainId, source: SOURCE };
}, signal);

const addressReport = (c: Ctx, signal: AbortSignal, a: string) => withFailover(c, async (rpc: Rpc) => {
  const [qie, nonce, code, qusdc, head] = await Promise.all([
    rpc.call<string>("eth_getBalance", [a, "latest"]), rpc.call<string>("eth_getTransactionCount", [a, "latest"]), rpc.call<string>("eth_getCode", [a, "latest"]),
    rpc.call<string>("eth_call", [{ to: c.token, data: "0x70a08231" + topicAddress(a).slice(2) }, "latest"]), rpc.head(),
  ]);
  return { address: a, qieWei: dec(qie), qusdcBaseUnits: dec(qusdc), nonce: Number(BigInt(nonce)), isContract: code !== "0x", atBlock: head, chainId: c.chainId, source: SOURCE };
}, signal);
