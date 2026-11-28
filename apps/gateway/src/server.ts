import express from "express";
import { JsonRpcProvider, NonceManager, Wallet } from "ethers";
import { z } from "zod";
import { turnspike, Store } from "../../../packages/middleware/src";
import { DemoAgent } from "./agent";
import { ACTIVITY, activityReport, parseActivity } from "./activity";
import { DataConfig, DataUnavailable, ReportLimit, hex, quantity, readData } from "./data-rpc";
import { DEFAULT_LIMITS, DemoGuard } from "./demo-guard";

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x address");
const envSchema = z.object({
  RPC_URL_1: z.string().url(), RPC_URL_2: z.string().url().optional(), CHAIN_ID: z.coerce.number().int().positive(),
  QUSDC_ADDRESS: addr, ALLOWANCE_ADDRESS: addr, MERCHANT_ADDRESS: addr,
  HMAC_SECRET: z.string().min(32, "HMAC_SECRET must be at least 32 characters"), HMAC_SECRET_PREVIOUS: z.string().min(32).optional(),
  CONFIRMATIONS: z.coerce.number().int().min(1).default(2), CHALLENGE_TTL_SECONDS: z.coerce.number().int().min(30).default(300),
  DATA_RPC_TIMEOUT_MS: z.coerce.number().int().min(100).max(15_000).default(4_000),
  DATA_REPORT_DEADLINE_MS: z.coerce.number().int().min(500).max(60_000).default(25_000),
  DATA_REPORT_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  DB_PATH: z.string().min(1), PRICE_A_BASE_UNITS: z.string().regex(/^\d+$/).default("1000"), PRICE_ADDRESS_BASE_UNITS: z.string().regex(/^\d+$/).default("1000"),
  PRICE_ACTIVITY_BASE_UNITS: z.string().regex(/^\d+$/).default("2000"),
  OWN_ADDRESSES: z.string().optional(), ALLOWED_ORIGINS: z.string().optional(), PUBLIC_BASE_URL: z.string().url().optional(),
  DEMO_AGENT_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional(), DEMO_OWNER: addr.optional(), DEMO_ENABLED: z.enum(["true", "false"]).default("true"),
  DEMO_POW_BITS: z.coerce.number().int().min(0).max(26).default(DEFAULT_LIMITS.powBits),
  DEMO_PER_IP_HOUR: z.coerce.number().int().min(0).default(DEFAULT_LIMITS.perIpHour),
  DEMO_PER_IP_DAY: z.coerce.number().int().min(0).default(DEFAULT_LIMITS.perIpDay),
  DEMO_TX_PER_DAY: z.coerce.number().int().min(0).default(DEFAULT_LIMITS.globalTxPerDay),
  RECONCILE: z.enum(["true", "false"]).default("true"),
  DEMO_MIN_AGENT_GAS_WEI: z.string().regex(/^\d+$/).default("800000000000000"), // 0.0008 QIE: below this the demo refuses to run
});
export type GatewayEnv = Record<string, string | undefined>;

/** Validated runtime configuration. Throws with a readable list of problems instead of failing later. */
export function loadEnv(raw: GatewayEnv) {
  const r = envSchema.safeParse(raw);
  if (!r.success) throw new Error("Invalid gateway configuration: " + r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}

// Fly's proxy sets fly-client-ip; trust it only when actually running on Fly (otherwise a caller could forge it to dodge quotas).
const onFly = !!process.env.FLY_APP_NAME;
const clientIp = (req: express.Request) => String((onFly ? req.header("fly-client-ip") : undefined) ?? req.ip ?? "unknown");
const KNOWN_SCENARIOS = ["allowed", "over-cap", "replay", "unauthorized-merchant"] as const;

function dataError(res: express.Response, error: string) {
  res.setHeader("retry-after", "4");
  res.status(503).json({ error, retryAfter: 4 });
}

function dataFailure(error: unknown, res: express.Response, next: express.NextFunction) {
  if (error instanceof ReportLimit) return dataError(res, "report_limit_exceeded");
  if (error instanceof DataUnavailable) return dataError(res, "rpc_unavailable");
  next(error);
}

export function createGateway(raw: GatewayEnv) {
  const env = loadEnv(raw);
  const urls = [env.RPC_URL_1, env.RPC_URL_2].filter(Boolean) as string[];
  const chainId = env.CHAIN_ID;
  const data: DataConfig = { urls, chainId, token: env.QUSDC_ADDRESS, timeoutMs: env.DATA_RPC_TIMEOUT_MS, deadlineMs: env.DATA_REPORT_DEADLINE_MS };
  let activeReports = 0;
  let readiness: Promise<boolean> | undefined;
  let readyUntil = 0;
  let lastReady = false;
  const tokenReady = () => {
    if (Date.now() >= readyUntil && !readiness) {
      readiness = readData({ ...data, deadlineMs: 8_000 }, async rpc => {
        if (quantity(await rpc.call("eth_call", [{ to: data.token, data: "0x313ce567" }, "latest"])) !== 6) throw new DataUnavailable("unexpected QUSDC decimals");
        return true;
      })
        .catch(() => false)
        .then(ok => { lastReady = ok; readyUntil = Date.now() + (ok ? 5_000 : 1_000); return ok; })
        .finally(() => { readiness = undefined; });
    }
    return readiness ?? Promise.resolve(lastReady);
  };
  const provider = new JsonRpcProvider(urls[0], chainId, { staticNetwork: true, cacheTimeout: -1 });
  const store = new Store(env.DB_PATH);
  const demoOn = env.DEMO_ENABLED === "true" && !!env.DEMO_AGENT_KEY && !!env.DEMO_OWNER;
  const guard = new DemoGuard(store.db, env.HMAC_SECRET, { powBits: env.DEMO_POW_BITS, powTtlSeconds: DEFAULT_LIMITS.powTtlSeconds, perIpHour: env.DEMO_PER_IP_HOUR, perIpDay: env.DEMO_PER_IP_DAY, globalTxPerDay: env.DEMO_TX_PER_DAY });
  const mw = turnspike({
    rpcUrls: urls, chainId, contract: env.ALLOWANCE_ADDRESS, token: env.QUSDC_ADDRESS, merchant: env.MERCHANT_ADDRESS,
    hmacSecrets: [env.HMAC_SECRET, ...(env.HMAC_SECRET_PREVIOUS ? [env.HMAC_SECRET_PREVIOUS] : [])], dbPath: env.DB_PATH, store,
    confirmations: env.CONFIRMATIONS, challengeTtlSeconds: env.CHALLENGE_TTL_SECONDS,
    prices: {
      "/block-summary": { resourceId: "block-summary", priceBase: env.PRICE_A_BASE_UNITS },
      "/address/:address": { priceBase: env.PRICE_ADDRESS_BASE_UNITS, validate: (req) => (/^0x[0-9a-fA-F]{40}$/.test(req.path.split("/")[2] ?? "") ? null : "invalid_address") }, // resourceId is the concrete path, so a proof for one address never unlocks another; invalid input is refused before any charge
      "/qusdc-activity/:address": {
        priceBase: env.PRICE_ACTIVITY_BASE_UNITS,
        binding: { query: true }, // the window is part of what was bought
        validate: (req) => parseActivity(req.path.split("/")[2], req.query.blocks).error ?? null,
        preflight: async () => {
          if (activeReports >= env.DATA_REPORT_CONCURRENCY) return "report_busy";
          return await tokenReady() ? null : "rpc_unavailable";
        },
      },
    },
  });

  // Reconcile the chain first (recovers payments made during an outage), then purge only what can no longer be paid.
  const housekeeping = async () => {
    try { await mw.reconcile(); } catch (e: any) { console.error(JSON.stringify({ evt: "reconcile_failed", message: String(e?.shortMessage ?? e?.message ?? e) })); }
    try { mw.purge(); } catch { /* store closed */ }
  };
  if (env.RECONCILE !== "false") void housekeeping();
  const purge = setInterval(() => void housekeeping(), 900_000);
  purge.unref();

  const origins = (env.ALLOWED_ORIGINS ?? "*").split(",").map((o) => o.trim()).filter(Boolean);
  const app = express();
  // The payment matcher compares literal path segments. Express must use the same path rules.
  app.enable("case sensitive routing");
  app.enable("strict routing");
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "10kb" })); // SEC-014 body limit
  app.use((req, res, next) => {
    const o = req.header("origin");
    if (origins.includes("*")) res.setHeader("access-control-allow-origin", "*");
    else if (o && origins.includes(o)) { res.setHeader("access-control-allow-origin", o); res.setHeader("vary", "Origin"); }
    res.setHeader("access-control-allow-headers", "x-payment,x-demo-pow,content-type,x-correlation-id");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    res.setHeader("access-control-expose-headers", "retry-after,x-correlation-id");
    res.setHeader("x-content-type-options", "nosniff");
    next();
  });
  app.options("*", (_q, res) => res.sendStatus(204));

  app.get("/healthz", (_q, res) => res.json({ ok: true }));
  app.get("/v1/config", (_q, res) => res.json({
    chainId, contract: env.ALLOWANCE_ADDRESS, token: env.QUSDC_ADDRESS, merchant: env.MERCHANT_ADDRESS,
    priceBase: env.PRICE_A_BASE_UNITS, priceAddressBase: env.PRICE_ADDRESS_BASE_UNITS, priceActivityBase: env.PRICE_ACTIVITY_BASE_UNITS, confirmations: env.CONFIRMATIONS, demoEnabled: demoOn,
    activity: ACTIVITY,
    explorer: "https://mainnet.qie.digital",
  }));
  app.get("/v1/payments/:requestId", (req, res) => {
    const row = store.get(String(req.params.requestId).toLowerCase()); // status only, never data
    if (!row) return void res.status(404).json({ error: "unknown_request" });
    res.json({ state: row.state, txHash: row.txHash, expiresAt: row.expiresAt });
  });
  app.get("/v1/stats", (_q, res) => res.json(store.stats((env.OWN_ADDRESSES ?? "").split(",").filter(Boolean))));

  // ---- demo agent (guarded). See demo-guard.ts for the threat model.
  app.get("/demo/status", async (_q, res) => {
    if (!demoOn) return void res.json({ enabled: false });
    let gas: string | null = null;
    try { gas = (await provider.getBalance(new Wallet(env.DEMO_AGENT_KEY!).address)).toString(); } catch { /* unknown */ }
    res.json({ enabled: true, ...guard.status(), agentGasOk: gas === null ? null : BigInt(gas) >= BigInt(env.DEMO_MIN_AGENT_GAS_WEI) });
  });
  app.get("/demo/challenge", (req, res) => {
    if (!demoOn) return void res.status(404).json({ error: "demo_disabled" });
    res.setHeader("cache-control", "no-store");
    res.json(guard.challenge(clientIp(req)));
  });

  const agentSigner = demoOn ? new NonceManager(new Wallet(env.DEMO_AGENT_KEY!, provider)) : null;
  const agents = new Map<string, DemoAgent>();
  let busy = false;
  app.post("/demo/run/:scenario", async (req, res) => {
    if (!demoOn || !agentSigner) return void res.status(404).json({ error: "demo_disabled" });
    const scenario = String(req.params.scenario);
    if (!(KNOWN_SCENARIOS as readonly string[]).includes(scenario)) return void res.status(400).json({ error: "unknown_scenario" });
    if (busy) return void res.status(429).json({ error: "demo_busy" }); // checked first so a busy answer does not burn a puzzle or quota
    const ip = clientIp(req);
    const pow = guard.consumePow(req.header("x-demo-pow"), ip);
    if (!pow.ok) return void res.status(pow.status).json({ error: pow.error });
    busy = true;
    try {
      const gas = await provider.getBalance(await agentSigner.getAddress());
      if (gas < BigInt(env.DEMO_MIN_AGENT_GAS_WEI)) return void res.status(503).json({ error: "demo_funds_low" }); // protects the key from being run dry; refused runs do not consume quota
      const q = guard.reserve(ip, scenario);
      if (!q.ok) { res.setHeader("retry-after", String(q.retryAfterSeconds)); return void res.status(q.status).json({ error: q.error, scope: q.scope, retryAfterSeconds: q.retryAfterSeconds }); }

      let a = agents.get("a");
      if (!a) {
        a = new DemoAgent({ baseUrl: env.PUBLIC_BASE_URL ?? `http://127.0.0.1:${process.env.PORT ?? 8080}`, resourcePath: "/v1/block-summary", signer: agentSigner, provider, vault: env.ALLOWANCE_ADDRESS, owner: env.DEMO_OWNER! });
        agents.set("a", a);
      }
      const out = scenario === "allowed" ? await a.paidCall() : scenario === "over-cap" ? await a.overCap() : scenario === "replay" ? await a.replay() : await a.unauthorizedMerchant();
      console.log(JSON.stringify({ evt: "demo_run", scenario, client: "redacted", ok: out.steps.every((s) => s.ok) }));
      res.json(out);
    } catch (e: any) {
      res.status(500).json({ error: String(e?.shortMessage ?? e?.message ?? e) });
    } finally { busy = false; }
  });

  // A priced resource must have a handler for the method before a quote can be issued.
  app.all("/v1/qusdc-activity/:address", (req, res, next) => {
    if (req.method !== "GET") {
      res.setHeader("allow", "GET, OPTIONS");
      return void res.status(405).json({ error: "method_not_allowed" });
    }
    next();
  });

  // ---- paid endpoints
  app.use("/v1", mw);
  app.get("/v1/block-summary", async (_q, res, next) => {
    try {
      const b = await readData(data, rpc => rpc.block("latest"));
      res.json({ blockNumber: b.number, timestamp: b.timestamp, txCount: b.txCount, chainId, source: "QIE RPC (live)" });
    } catch (error) { dataFailure(error, res, next); }
  });

  app.get("/v1/address/:address", async (req, res, next) => {
    try {
      const address = req.params.address;
      res.json(await readData(data, async rpc => {
        const block = await rpc.block("latest");
        const tag = hex(block.number);
        const callData = "0x70a08231" + address.slice(2).padStart(64, "0");
        const [qie, nonce, code, qusdc] = await Promise.all([
          rpc.call<string>("eth_getBalance", [address, tag]), rpc.call("eth_getTransactionCount", [address, tag]),
          rpc.call<string>("eth_getCode", [address, tag]), rpc.call<string>("eth_call", [{ to: data.token, data: callData }, tag]),
        ]);
        if (!/^0x[0-9a-f]+$/i.test(qie) || !/^0x[0-9a-f]{64}$/i.test(qusdc) || !/^0x(?:[0-9a-f]{2})*$/i.test(code) ||
            (await rpc.block(block.number)).hash !== block.hash) throw new DataUnavailable("invalid address report");
        return { address, qieWei: BigInt(qie).toString(), qusdcBaseUnits: BigInt(qusdc).toString(),
          nonce: quantity(nonce), isContract: code !== "0x", atBlock: block.number, chainId, source: "QIE RPC (live)" };
      }));
    } catch (error) { dataFailure(error, res, next); }
  });

  app.get("/v1/qusdc-activity/:address", async (req, res, next) => {
    const input = parseActivity(req.params.address, req.query.blocks);
    if (input.error) return void res.status(400).json({ error: input.error });
    if (activeReports >= env.DATA_REPORT_CONCURRENCY) return dataError(res, "report_busy");
    activeReports++;
    try {
      res.json(await activityReport(data, input.address, input.blocks));
    } catch (error) { dataFailure(error, res, next); }
    finally { activeReports--; }
  });

  // The public site is a separate Next.js app (apps/web); the gateway serves the API only.
  app.get("/", (_q, res) => res.json({ service: "turnspike-gateway", endpoints: ["/healthz", "/v1/config", "/v1/stats", "/v1/block-summary (402)", "/v1/address/:address (402)", "/v1/qusdc-activity/:address?blocks=N (402)", "/demo/status"] }));

  app.use((err: any, _q: express.Request, res: express.Response, _n: express.NextFunction) => {
    console.error(JSON.stringify({ evt: "unhandled_error", message: String(err?.message ?? err) }));
    res.status(500).json({ error: "internal" }); // never echo internals to the caller
  });
  return { app, store, guard, close: () => { clearInterval(purge); mw.close(); provider.destroy(); store.close(); } };
}

if (require.main === module) {
  const { app } = createGateway(process.env as GatewayEnv);
  const port = Number(process.env.PORT ?? 8080);
  app.listen(port, () => console.log(`turnspike gateway on :${port}`));
}
