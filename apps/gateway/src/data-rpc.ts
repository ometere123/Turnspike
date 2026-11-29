export interface DataConfig {
  urls: string[];
  chainId: number;
  token: string;
  timeoutMs?: number;
  deadlineMs?: number;
}

export class DataUnavailable extends Error {}
export class ReportLimit extends Error {}

export const hex = (n: number) => "0x" + n.toString(16);
export const hash = /^0x[0-9a-f]{64}$/i;
export function quantity(value: unknown): number {
  if (typeof value !== "string" || !/^0x[0-9a-f]{1,64}$/i.test(value)) throw new DataUnavailable("invalid quantity");
  const number = Number(BigInt(value));
  if (!Number.isSafeInteger(number)) throw new DataUnavailable("unsafe quantity");
  return number;
}

export class DataRpc {
  constructor(private url: string, private timeoutMs: number, private deadline: AbortSignal) {}

  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const signal = AbortSignal.any([this.deadline, AbortSignal.timeout(this.timeoutMs)]);
    try {
      const response = await fetch(this.url, {
        method: "POST", redirect: "manual", signal, headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new DataUnavailable("RPC HTTP error");
      }
      const reader = response.body.getReader();
      let bytes = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 4 * 1024 * 1024) {
          await reader.cancel();
          throw new ReportLimit("RPC response byte limit");
        }
        chunks.push(value);
      }
      const payload = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) {
        payload.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const body = JSON.parse(new TextDecoder().decode(payload));
      if (!body || body.id !== 1 || body.error || !("result" in body)) throw new DataUnavailable("JSON-RPC error");
      return body.result as T;
    } catch (error) {
      if (error instanceof ReportLimit || error instanceof DataUnavailable) throw error;
      throw new DataUnavailable(`RPC request failed (${method})`);
    }
  }

  async block(height: number | "latest") {
    const row = await this.call<{ number: string; hash: string; timestamp: string; transactions: string[] } | null>(
      "eth_getBlockByNumber", [height === "latest" ? height : hex(height), false],
    );
    if (!row || typeof row.hash !== "string" || !hash.test(row.hash) || !Array.isArray(row.transactions)) throw new DataUnavailable("invalid block");
    const number = quantity(row.number);
    if (height !== "latest" && number !== height) throw new DataUnavailable("unexpected height");
    return { number, hash: row.hash.toLowerCase(), timestamp: quantity(row.timestamp), txCount: row.transactions.length };
  }
}

/** Each attempt uses one provider. Never mix partial answers from different providers. */
export async function readData<T>(config: DataConfig, read: (rpc: DataRpc) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(config.deadlineMs ?? 25_000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let last: DataUnavailable | ReportLimit = new DataUnavailable("no data RPC");
  for (const url of new Set(config.urls)) {
    if (deadline.aborted) break;
    const rpc = new DataRpc(url, config.timeoutMs ?? 4_000, deadline);
    try {
      if (quantity(await rpc.call("eth_chainId")) !== config.chainId) throw new DataUnavailable("wrong chain");
      return await read(rpc);
    } catch (error) {
      if (!(error instanceof DataUnavailable || error instanceof ReportLimit)) throw error;
      last = error;
    }
  }
  throw last;
}
