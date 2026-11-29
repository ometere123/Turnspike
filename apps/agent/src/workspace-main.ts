import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import express from "express";
import { Refunds } from "../../../packages/middleware/src/refunds";
import { Store } from "../../../packages/middleware/src/store";
import { Wallet } from "ethers";
import { z } from "zod";
import { FileJournal } from "../../../packages/client/src";
import { DEFAULT_MODEL, modelId, openAI } from "./model";
import { errorCode, paymentRuntime } from "./payments";
import { configFrom, root } from "./registry";
import { State, limits, type Limits } from "./state";
import { Catalog } from "./catalog";
import { sha, workspace, type Grant } from "./workspace";

const template=z.object({
  id:z.string().regex(/^[a-z0-9_-]{1,64}$/), hash:z.string().regex(/^[a-f0-9]{64}$/),
  label:z.string().min(1).max(80), mode:z.enum(["operator","project"]), dailyRuns:z.number().int().min(1).max(20),
  expiresAt:z.iso.datetime(),
  config:z.unknown(), keystore:z.string().min(1), passwordEnv:z.string().regex(/^AGENT_[A-Z0-9_]+$/),
}).strict();

async function main() {
  if(process.platform!=="win32")process.umask(0o077);
  const localEnv=join(root,".env");
  const env=existsSync(localEnv)?parseEnv(readFileSync(localEnv,"utf8")):{};
  const setting=(name:string)=>process.env[name] ?? env[name];
  const port=z.coerce.number().int().min(1024).max(65535).parse(setting("AGENT_PORT") ?? "8780");
  if(setting("AGENT_HOSTED_STANDBY")==="true"){
    if(["AGENT_WORKSPACE_ENABLED","AGENT_PURCHASES_ENABLED","AGENT_MAINNET_SIGNING_ENABLED","AGENT_CATALOG_REGISTRATION_ENABLED"].some(name=>setting(name)==="true"))
      throw new Error("unsafe_standby_configuration");
    const app=express();
    app.disable("x-powered-by");
    app.use((_req,res,next)=>{res.setHeader("Cache-Control","no-store");next();});
    app.get("/healthz",(_req,res)=>res.json({ok:true,executionEnabled:false}));
    app.use((req,res,next)=>{
      const origin=req.get("Origin");
      if(origin && origin!==setting("AGENT_WEB_ORIGIN"))return void res.sendStatus(403);
      if(origin)res.set("Access-Control-Allow-Origin",origin).set("Vary","Origin")
        .set("Access-Control-Allow-Headers","Authorization, Content-Type").set("Access-Control-Allow-Methods","GET, POST, OPTIONS");
      if(req.method==="OPTIONS")return void res.sendStatus(204);
      next();
    });
    app.use((_req,res)=>res.status(503).json({error:"workspace_unavailable"}));
    const server=app.listen(port,"127.0.0.1");
    for(const signal of ["SIGTERM","SIGINT"] as const)process.once(signal,()=>server.close());
    return;
  }
  const modelKey=setting("OPENAI_API_KEY")?.trim();
  const origin=setting("AGENT_WEB_ORIGIN");
  const file=setting("AGENT_WORKSPACE_CONFIG");
  if (!origin || new URL(origin).origin!==origin || !file || !modelKey) throw new Error("workspace_configuration_required");
  const rows=z.array(template).min(1).max(20).parse(JSON.parse(readFileSync(file,"utf8")));
  if (new Set(rows.map(r=>r.id)).size!==rows.length || new Set(rows.map(r=>r.hash)).size!==rows.length) throw new Error("duplicate_grant");
  const directory=setting("AGENT_STATE_DIR") ?? join(root,".agent-state");
  const ledger=join(directory,"agent.sqlite");
  if (!existsSync(ledger)) throw new Error("existing_usage_ledger_required");
  const policy:Limits={...limits};
  for (const key of Object.keys(limits) as (keyof Limits)[]) {
    const s=setting("AGENT_LIMIT_"+key.toUpperCase());
    if (s) policy[key]=/^\d+$/.test(s)?Number(s):NaN;
  }
  if(setting("AGENT_MAINNET_SIGNING_ENABLED")==="true"){
    const now=new Date();
    const expires=Date.parse(rows[0].expiresAt);
    if(rows.length!==1||rows[0].dailyRuns!==1||expires<=now.getTime()||
      new Date(expires).toISOString().slice(0,10)!==now.toISOString().slice(0,10)||
      policy.purchases!==1||policy.calls!==8||policy.task>5000||policy.live>7529)
      throw new Error("unsafe_mainnet_canary_limits");
  }
  const state=new State(ledger,policy);
  const catalog=new Catalog(state.db,origin);
  const journal=new FileJournal(join(directory,"journal.json"));
  const mayPay=()=>setting("AGENT_PURCHASES_ENABLED")!=="false"&&!existsSync(join(directory,"disable-purchases"));
  const mainnetEnabled=()=>setting("AGENT_MAINNET_SIGNING_ENABLED")==="true" &&
    setting("AGENT_PURCHASES_ENABLED")==="true" && setting("AGENT_WORKSPACE_ENABLED")==="true" &&
    !existsSync(join(directory,"disable-execution")) && !existsSync(join(directory,"disable-mainnet-signing"));
  const grants:Grant[]=[];
  for(const row of rows){
    const secret=setting(row.passwordEnv);
    if (secret===undefined) throw new Error("keystore_password_required");
    const password=row.passwordEnv.endsWith("_BASE64")?Buffer.from(secret,"base64").toString("utf8"):secret;
    const wallet=await Wallet.fromEncryptedJson(readFileSync(row.keystore,"utf8"),password);
    const config=configFrom(row.config);
    grants.push({id:row.id,expiresAt:Date.parse(row.expiresAt),revoked:()=>existsSync(join(directory,"revoked-grant-"+row.id)),label:row.label,mode:row.mode,dailyRuns:row.dailyRuns,hash:row.hash,
      runtime:paymentRuntime(config,wallet.privateKey,state,journal,catalog,mayPay,mainnetEnabled,setting("AGENT_CANARY_QUOTE_TOKEN")),fingerprint:sha(JSON.stringify(config))});
  }
  const refundFile=setting("AGENT_REFUND_CONFIG");
  const refundConfig=refundFile?JSON.parse(readFileSync(refundFile,"utf8")):undefined;
  if(refundConfig && (typeof refundConfig.origin!=="string" || new URL(refundConfig.origin).origin!==refundConfig.origin)) throw new Error("invalid_refund_origin");
  if(refundConfig && !existsSync(refundConfig.dbPath)) throw new Error("authoritative_gateway_database_required");
  const refundStore=refundConfig?new Store(refundConfig.dbPath):undefined;
  const refunds=refundStore?new Refunds(refundStore,refundConfig):undefined;
  const {app,cancel}=workspace({state,registrationsEnabled:()=>setting("AGENT_CATALOG_REGISTRATION_ENABLED")!=="false"&&!existsSync(join(directory,"disable-registration")),refunds,refundOrigin:refundConfig?.origin,grants,origin,catalog,publicQie:setting("AGENT_QIE_PUBLIC_READS")==="true",model:modelId(setting("OPENAI_MODEL")||DEFAULT_MODEL),
    call:openAI(modelKey),live:true,enabled:()=>setting("AGENT_WORKSPACE_ENABLED")==="true" &&
      !existsSync(join(directory,"disable-execution"))});
  const server=app.listen(port,"127.0.0.1",()=>console.log("Turnspike workspace listening on loopback"));
  server.on("error",()=>{console.error("workspace_listener_failed");process.exitCode=1;for(const g of grants)g.runtime.close();state.db.close();});
  const stop=()=>{ cancel();server.close(()=>{refunds?.close();refundStore?.close();}); };
  process.once("SIGTERM",stop);
  process.once("SIGINT",stop);
}
if(require.main===module) main().catch(e=>{console.error(errorCode(e));process.exitCode=1;});
