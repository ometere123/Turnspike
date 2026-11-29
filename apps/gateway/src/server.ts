import { existsSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { request } from "node:http";
import express from "express";
import { z } from "zod";
import { turnspike, Store } from "../../../packages/middleware/src";
import { ACTIVITY, activityReport, parseActivity } from "./activity";
import { DataConfig, DataUnavailable, ReportLimit, hex, quantity, readData } from "./data-rpc";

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
  OWN_ADDRESSES: z.string().optional(), ALLOWED_ORIGINS: z.string().optional(),
  PAYMENT_CHALLENGES_ENABLED:z.enum(["true","false"]).default("true"),
  PAYMENT_PRIVATE_CHALLENGES:z.enum(["true","false"]).default("false"),
  PAYMENT_CANARY_QUOTE_TOKEN:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  PAYMENT_CHALLENGE_HOLD_FILE:z.preprocess(value=>value===""?undefined:value,z.string().min(1).optional()),
  RECONCILE: z.enum(["true", "false"]).default("true"),
  WORKSPACE_LOOPBACK_PORT: z.coerce.number().int().min(1024).max(65535).optional(),
});
export type GatewayEnv = Record<string, string | undefined>;

/** Validated runtime configuration. Throws with a readable list of problems instead of failing later. */
export function loadEnv(raw: GatewayEnv) {
  const r = envSchema.safeParse(raw);
  if (!r.success) throw new Error("Invalid gateway configuration: " + r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}


function errorTag(error:unknown) {
  const code=(error as {code?:unknown})?.code;
  return typeof code==="string"&&/^[A-Z][A-Z0-9_]{1,40}$/.test(code)?code:"unclassified";
}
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
  const store = new Store(env.DB_PATH);
  const quoteToken = env.PAYMENT_CANARY_QUOTE_TOKEN;
  const mw = turnspike({
    rpcUrls: urls, chainId, contract: env.ALLOWANCE_ADDRESS, token: env.QUSDC_ADDRESS, merchant: env.MERCHANT_ADDRESS,
    hmacSecrets: [env.HMAC_SECRET, ...(env.HMAC_SECRET_PREVIOUS ? [env.HMAC_SECRET_PREVIOUS] : [])], dbPath: env.DB_PATH, store,
    challengesEnabled:req=>{
      if(env.PAYMENT_CHALLENGES_ENABLED!=="true"||(env.PAYMENT_CHALLENGE_HOLD_FILE&&existsSync(env.PAYMENT_CHALLENGE_HOLD_FILE)))return false;
      if(env.PAYMENT_PRIVATE_CHALLENGES!=="true")return true;
      const supplied=req.get("x-turnspike-private-quote");
      return Boolean(quoteToken&&supplied&&/^[a-f0-9]{64}$/.test(supplied)&&
        req.method==="GET"&&/^\/qusdc-activity\/0x[0-9a-fA-F]{40}$/.test(req.path)&&
        timingSafeEqual(Buffer.from(supplied,"hex"),Buffer.from(quoteToken,"hex")));
    },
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
    try { await mw.reconcile(); } catch (e: any) { console.error(JSON.stringify({ evt: "reconcile_failed", code: errorTag(e) })); }
    try { mw.purge(); } catch { /* store closed */ }
  };
  const purge = env.RECONCILE === "true" ? setInterval(() => void housekeeping(), 900_000) : undefined;
  if (purge) {
    void housekeeping();
    purge.unref();
  }

  const origins = (env.ALLOWED_ORIGINS ?? "*").split(",").map((o) => o.trim()).filter(Boolean);
  const app = express();
  // The payment matcher compares literal path segments. Express must use the same path rules.
  app.enable("case sensitive routing");
  app.enable("strict routing");
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  const workspacePort=env.WORKSPACE_LOOPBACK_PORT;
  if(workspacePort) app.use((req,res,next)=>{
    const workspacePath=/^\/v1\/agent\/(?:config|policy|runs(?:\/[a-z0-9-]+(?:\/(?:result|refunds|events|cancel|resume))?)?)$/.test(req.path);
    const catalogPath=/^\/v1\/catalog(?:\/registrations(?:\/[a-z0-9-]+\/wallet)?)?$/.test(req.path);
    if((!workspacePath&&!catalogPath)||!["GET","POST","OPTIONS"].includes(req.method))return next();
    const headers:Record<string,string>={};
    for(const name of ["authorization","content-type","content-length","origin","access-control-request-method","access-control-request-headers"]){
      const value=req.get(name);
      if(value!==undefined)headers[name]=value;
    }
    const upstream=request({hostname:"127.0.0.1",port:workspacePort,path:req.originalUrl,method:req.method,headers,timeout:30_000},response=>{
      res.statusCode=response.statusCode??503;
      for(const name of ["content-type","cache-control","vary","x-content-type-options","access-control-allow-origin","access-control-allow-headers","access-control-allow-methods"]){
        const value=response.headers[name];
        if(value!==undefined)res.setHeader(name,value);
      }
      response.on("error",()=>res.destroy());
      response.pipe(res);
    });
    upstream.on("timeout",()=>upstream.destroy(new Error("workspace_timeout")));
    upstream.on("error",()=>{
      if(res.headersSent)res.destroy();
      else res.status(503).set("Cache-Control","no-store").json({error:"workspace_unavailable"});
    });
    res.once("close",()=>upstream.destroy());
    req.pipe(upstream);
  });
  app.use(express.json({ limit: "10kb" })); // SEC-014 body limit
  app.use((req, res, next) => {
    const o = req.header("origin");
    if (origins.includes("*")) res.setHeader("access-control-allow-origin", "*");
    else if (o && origins.includes(o)) { res.setHeader("access-control-allow-origin", o); res.setHeader("vary", "Origin"); }
    res.setHeader("access-control-allow-headers", "x-payment,content-type,x-correlation-id");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    res.setHeader("access-control-expose-headers", "retry-after,x-correlation-id");
    res.setHeader("x-content-type-options", "nosniff");
    next();
  });
  app.options("*", (_q, res) => res.sendStatus(204));

  app.get("/healthz", (_q, res) => res.json({ ok: true }));
  app.get("/v1/config", (_q, res) => res.json({
    chainId, contract: env.ALLOWANCE_ADDRESS, token: env.QUSDC_ADDRESS, merchant: env.MERCHANT_ADDRESS,
    priceBase: env.PRICE_A_BASE_UNITS, priceAddressBase: env.PRICE_ADDRESS_BASE_UNITS, priceActivityBase: env.PRICE_ACTIVITY_BASE_UNITS, confirmations: env.CONFIRMATIONS,
    activity: ACTIVITY,
    explorer: "https://mainnet.qie.digital",
  }));
  app.get("/v1/payments/:requestId", (req, res) => {
    const row = store.get(String(req.params.requestId).toLowerCase()); // status only, never data
    if (!row) return void res.status(404).json({ error: "unknown_request" });
    res.json({ state: row.state, txHash: row.txHash, expiresAt: row.expiresAt });
  });
  app.get("/v1/stats", (_q, res) => res.json(store.stats((env.OWN_ADDRESSES ?? "").split(",").filter(Boolean))));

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
  app.get("/", (_q, res) => res.json({ service: "turnspike-gateway", endpoints: ["/healthz", "/v1/config", "/v1/stats", "/v1/block-summary (402)", "/v1/address/:address (402)", "/v1/qusdc-activity/:address?blocks=N (402)"] }));

  app.use((err: any, _q: express.Request, res: express.Response, _n: express.NextFunction) => {
    console.error(JSON.stringify({ evt: "unhandled_error", code: errorTag(err) }));
    res.status(500).json({ error: "internal" }); // never echo internals to the caller
  });
  return { app, store, close: () => { clearInterval(purge); mw.close(); store.close(); } };
}

if (require.main === module) {
  if(process.platform!=="win32")process.umask(0o077);
  const { app,close } = createGateway(process.env as GatewayEnv);
  const port = Number(process.env.PORT ?? 8080);
  const server=app.listen(port, () => console.log(`turnspike gateway on :${port}`));
  for (const signal of ["SIGTERM","SIGINT"] as const)process.once(signal,()=>server.close(()=>close()));
}
