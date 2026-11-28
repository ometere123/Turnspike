import { config } from "./config";

/**
 * Typed boundary to the Turnspike gateway (apps/gateway). Every call returns a Result so the UI can show a truthful
 * unavailable state. Nothing here fabricates data.
 */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string; status?: number; body?: Record<string, unknown> };

export interface GatewayConfig {
  chainId: number; contract: string; token: string; merchant: string; priceBase: string; priceAddressBase: string;
  confirmations: number; explorer: string;
}
export interface GatewayStats { delivered: number; deliveredOwn: number; deliveredExternal: number; paidUndelivered24h: number }
export interface Challenge {
  error: "payment_required"; requestId: string; sig: string; priceBase: string; token: string; contract: string;
  merchant: string; chainId: number; resourceId: string; expiresAt: number;
  /** Added in turnspike/1; absent on older gateways. */
  protocol?: string; paymentDeadline?: number;
}
async function call<T>(path: string, init?: RequestInit, timeoutMs = 20_000, accept402 = false): Promise<Result<T>> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(config.gatewayUrl + path, { ...init, signal: ctl.signal, cache: "no-store" });
    const text = await r.text(); // a body that never finishes arriving is a lost answer, not an empty one
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (!r.ok && !(accept402 && r.status === 402)) return { ok: false, error: (body as { error?: string } | null)?.error ?? `HTTP ${r.status}`, status: r.status, body: (body as Record<string, unknown> | null) ?? undefined };
    if (typeof body !== "object" || body === null) return { ok: false, error: "The gateway returned an unreadable answer", status: r.status };
    return { ok: true, data: body as T };
  } catch (e) {
    return { ok: false, error: (e as Error)?.name === "AbortError" ? "Gateway timed out" : "Gateway unreachable" };
  } finally { clearTimeout(t); }
}

export const gateway = {
  config: () => call<GatewayConfig>("/v1/config"),
  stats: () => call<GatewayStats>("/v1/stats"),
  health: () => call<{ ok: boolean }>("/healthz"),
  /** An unpaid request: the real 402 challenge. */
  probe: () => call<Challenge>("/v1/block-summary", undefined, 20_000, true),
};
