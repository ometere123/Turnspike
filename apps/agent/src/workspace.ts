import express from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { runAgent, summarizeDelivered } from "./runner";
import { type Model, type ModelId } from "./model";
import { errorCode, type paymentRuntime } from "./payments";
import { inspect } from "./registry";
import type { Catalog } from "./catalog";
import type { Refunds } from "../../../packages/middleware/src/refunds";
import type { State } from "./state";

export type Grant = {
  id: string; expiresAt?:number; revoked?:()=>boolean; hash: string; label: string; mode: "project" | "operator"; dailyRuns: number;
  runtime: ReturnType<typeof paymentRuntime>; fingerprint: string;
};
export const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const startSchema = z.object({objective:z.string().trim().min(1).max(1800),budgetBase:z.number().int().min(0),requestId:z.string().uuid()}).strict();
const resumeSchema = z.object({purchaseKey:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();

export function workspace(options: { state:State; refunds?:Refunds; refundOrigin?:string; catalog?:Catalog; publicQie?:boolean; registrationsEnabled?:()=>boolean; grants:Grant[]; origin:string; model:ModelId; call:Model; live:boolean; enabled:()=>boolean }) {
  const {state}=options;
  const valid=(g:Grant)=>(g.expiresAt===undefined||g.expiresAt>Date.now())&&!g.revoked?.();
  state.db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_runs (run TEXT PRIMARY KEY, grantId TEXT NOT NULL, requestId TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(grantId,requestId));
    CREATE TABLE IF NOT EXISTS workspace_resumes (grantId TEXT NOT NULL, created TEXT NOT NULL);
  `);
  // Recover a stale CLI or server process lease. A live process keeps its lease.
  try { state.acquire()(); } catch (e) { if (!["agent_busy","financial_restore_hold"].includes(errorCode(e))) throw e; }
  const app=express();
  app.disable("x-powered-by");
  app.get("/healthz",(_req,res)=>{
    const storage=state.db.prepare("SELECT 1 AS ok").get();
    res.setHeader("Cache-Control","no-store").json({ok:Boolean(storage)});
  });
  const active=new Map<string,AbortController>();
  const rates=new Map<string,{until:number;count:number}>();
  const reject=(res:express.Response,status:number,error:string)=>res.status(status).json({error});
  app.use((req,res,next)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    const origin=req.get("Origin");
    if (origin && origin!==options.origin) return void reject(res,403,"origin_refused");
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin",origin);
      res.setHeader("Vary","Origin");
      res.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
    }
    if (req.method==="OPTIONS") return void res.sendStatus(204);
    next();
  });
  if (options.catalog) {
    const catalog=options.catalog;
    let window={until:0,count:0};
    app.get("/v1/catalog",(_req,res)=>res.json({services:catalog.published()}));
    app.use("/v1/catalog/registrations",(req,res,next)=>{
      const now=Date.now();
      if(now>window.until) window={until:now+60_000,count:0};
      if(options.registrationsEnabled?.()===false)return void reject(res,503,"registration_disabled");
      if(++window.count>30) return void reject(res,429,"registration_rate_limit");
      next();
    },express.json({limit:"8kb"}));
    app.post("/v1/catalog/registrations",(req,res)=>{
      try { res.status(201).json(catalog.submit(req.body)); }
      catch { reject(res,400,"invalid_or_duplicate_registration"); }
    });
    app.post("/v1/catalog/registrations/:id/wallet",(req,res)=>{
      const signature=z.object({signature:z.string().regex(/^0x[0-9a-fA-F]{130}$/)}).strict().safeParse(req.body);
      if(!signature.success) return void reject(res,400,"invalid_signature");
      try { catalog.wallet(req.params.id,signature.data.signature);res.json({status:"wallet_verified"}); }
      catch { reject(res,400,"wallet_verification_refused"); }
    });
  }
  app.use("/v1/agent",(req,res,next)=>{
    const auth=req.get("Authorization") ?? "";
    if (!/^Bearer [A-Za-z0-9_-]{32,160}$/.test(auth)) return void reject(res,401,"access_grant_required");
    const hash=Buffer.from(sha(auth.slice(7)),"hex");
    const grant=options.grants.find(g=>timingSafeEqual(hash,Buffer.from(g.hash,"hex")));
    if (!grant||!valid(grant)) return void reject(res,401,"access_grant_required");
    const now=Date.now();
    const previous=rates.get(grant.id);
    const rate=previous && previous.until>now ? previous : {until:now+60_000,count:0};
    rates.set(grant.id,rate);
    if (++rate.count>180) return void reject(res,429,"request_rate_limit");
    res.locals.grant=grant;
    next();
  },express.json({limit:"8kb"}));

  const grantFor=(res:express.Response)=>res.locals.grant as Grant;
  const linked=(id:string,grant:Grant)=>!!state.db.prepare("SELECT run FROM workspace_runs JOIN runs ON runs.id=run WHERE run=? AND grantId=? AND runs.config=?")
    .get(id,grant.id,grant.fingerprint);
  const enabled=()=>!state.financialHold()&&options.enabled();
  const watch=(controller:AbortController,grant:Grant)=>setInterval(()=>{if(!enabled()||!valid(grant))controller.abort();},250).unref();
  const quota=(grant:Grant)=>{
    const day=new Date().toISOString().slice(0,10);
    const {n}=state.db.prepare(`SELECT (SELECT count(*) FROM workspace_runs WHERE grantId=? AND created>=?) +
      (SELECT count(*) FROM workspace_resumes WHERE grantId=? AND created>=?) n`).get(grant.id,day,grant.id,day) as {n:number};
    if (n>=grant.dailyRuns) throw new Error("daily_grant_quota");
  };
  function view(id:string) {
    const row=state.run(id)!;
    const purchases=state.purchases(id).map(({url,run,...p})=>p);
    const confirmedBase=purchases.filter(p=>["paid_pending","delivered"].includes(p.status)).reduce((sum,p)=>sum+p.amount,0);
    const uncertainBase=purchases.filter(p=>["held","uncertain"].includes(p.status)).reduce((sum,p)=>sum+p.amount,0);
    const committed=purchases.reduce((sum,p)=>sum+p.amount,0);
    const {cost}=state.db.prepare("SELECT COALESCE(SUM(cost),0) cost FROM calls WHERE run=?").get(id) as {cost:number};
    const refundRecords=options.refunds?purchases.flatMap(p=>{
      const config=options.grants.find(g=>g.fingerprint===row.config)?.runtime.config;
      if(!config)return [];
      const record=options.refunds!.forPurchase(p.key,config.owner,config.agent);
      return record?[record]:[];
    }):[];
    const refunded=refundRecords.some(refund=>refund.state==="REFUND_CONFIRMED");
    const incomplete=refunded&&row.status==="delivery_pending";
    return {originalExecutionStatus:row.status,refundsEnabled:!!options.refunds&&!!options.refundOrigin&&options.refunds.network.allowRequests!==false&&!state.financialHold(),refunds:refundRecords,id:row.id,objective:row.objective,status:incomplete?"incomplete":row.status,result:incomplete?"Delivery failed. The merchant refunded the payment to the owner wallet.":row.result,budgetBase:row.budget,model:row.model,
      confirmedBase,uncertainBase,remainingBase:Math.max(0,row.budget-committed),purchases,modelMicroUsd:cost,active:active.has(id)};
  }
  app.get("/v1/agent/config",(_req,res)=>{
    const g=grantFor(res), c=g.runtime.config;
    res.json({label:g.label,mode:g.mode,chainId:c.chainId,owner:c.owner,agent:c.agent,budgetBase:c.budgetBase,maxPriceBase:c.maxPriceBase,
      maxGasWei:c.maxGasWei,reserveGasWei:c.reserveGasWei,model:options.model,enabled:enabled(),fixture:!options.live,publicQie:!!options.publicQie,
      services:c.services.filter(g.runtime.available).map(inspect)});
  });
  app.get("/v1/agent/policy",async (_req,res)=>{
    try {res.json(await grantFor(res).runtime.readPolicy());}
    catch {reject(res,503,"policy_unavailable");}
  });
  app.get("/v1/agent/runs",(_req,res)=>{
    const grant=grantFor(res);
    const rows=state.db.prepare("SELECT run FROM workspace_runs JOIN runs ON runs.id=run WHERE grantId=? AND runs.config=? ORDER BY workspace_runs.created DESC LIMIT 50")
      .all(grant.id,grant.fingerprint) as {run:string}[];
    res.json(rows.map(r=>view(r.run)));
  });
  app.post("/v1/agent/runs",async (req,res)=>{
    const input=startSchema.safeParse(req.body), grant=grantFor(res);
    if (!input.success || Buffer.byteLength(input.data.objective)>1800 || input.data.budgetBase>grant.runtime.config.budgetBase)
      return void reject(res,400,"invalid_task");
    const {objective,budgetBase,requestId}=input.data;
    const duplicate=state.db.prepare("SELECT run FROM workspace_runs WHERE grantId=? AND requestId=?").get(grant.id,requestId) as {run:string}|undefined;
    if (duplicate) {
      if (!linked(duplicate.run,grant)) return void reject(res,409,"request_id_conflict");
      const prior=state.run(duplicate.run)!;
      if (prior.objective!==objective || prior.budget!==budgetBase) return void reject(res,409,"request_id_conflict");
      return void res.json({id:duplicate.run});
    }
    if (!enabled()) return void reject(res,503,"execution_disabled");
    if (active.size) return void reject(res,409,"agent_busy");
    const controller=new AbortController();
    let id:string|undefined;
    const task=runAgent({state,objective,budget:budgetBase,configFingerprint:grant.fingerprint,call:options.call,
      model:options.model,publicQie:options.publicQie,executor:grant.runtime.executor,live:options.live,signal:controller.signal,register(run){
        quota(grant);
        state.db.prepare("INSERT INTO workspace_runs VALUES (?,?,?,?)").run(run,grant.id,requestId,new Date().toISOString());
        id=run;
      }});
    if (!id) {
      try { await task; } catch (e) {
        return void reject(res,errorCode(e)==="daily_grant_quota"?429:409,errorCode(e));
      }
      return void reject(res,503,"run_unavailable");
    }
    const run=id;
    active.set(run,controller);
    const timer=watch(controller,grant);
    void task.catch(e=>state.finish(run,"failed",errorCode(e))).finally(()=>{clearInterval(timer);active.delete(run);});
    res.status(202).json({id:run});
  });
  const owns:express.RequestHandler=(req,res,next)=>{
    if (!linked(req.params.id,grantFor(res))) return void reject(res,404,"run_not_found");
    next();
  };
  app.get("/v1/agent/runs/:id",owns,(req,res)=>res.json(view(req.params.id)));
  app.get("/v1/agent/runs/:id/result",owns,(req,res)=>{
    const id=req.params.id;
    res.json({...view(id),evidence:state.events(id).filter(e=>["resource_delivered","payment_confirmed","delivery_pending","recovery_initiated","purchase_refused"].includes(e.type))});
  });
  // Cursor polling gives reconnectable, bounded batches without long-lived private sockets.
  app.post("/v1/agent/runs/:id/refunds",owns,async(req,res)=>{
    if(state.financialHold())return void reject(res,503,"financial_restore_hold");
    if(!options.refunds||!options.refundOrigin)return void reject(res,503,"refunds_unavailable");
    const input=z.object({purchaseKey:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().trim().min(1).max(300)}).strict().safeParse(req.body);
    if(!input.success)return void reject(res,400,"invalid_refund_request");
    const {config}=grantFor(res).runtime;
    const p=state.purchases(req.params.id).find(row=>row.key===input.data.purchaseKey);
    const service=config.services.find(row=>row.id===p?.service);
    if(!p?.requestId||!p.hash||!service||service.origin!==options.refundOrigin||p.status!=="paid_pending"||
      config.chainId!==options.refunds.network.chainId||config.contract.toLowerCase()!==options.refunds.network.contract.toLowerCase()||
      config.token.toLowerCase()!==options.refunds.network.token.toLowerCase())return void reject(res,409,"purchase_not_refundable");
    try{
      const refund=await options.refunds.request({purchaseKey:p.key,txHash:p.hash,requestId:p.requestId,
        owner:config.owner,agent:config.agent,merchant:service.merchant,amount:String(p.amount),reason:input.data.reason});
      res.status(201).json(refund);
    }catch(error){reject(res,409,errorCode(error));}
  });
  app.get("/v1/agent/runs/:id/events",owns,(req,res)=>{
    const after=req.query.after===undefined?0:Number(req.query.after);
    if (!Number.isSafeInteger(after)||after<0||Array.isArray(req.query.after)) return void reject(res,400,"invalid_cursor");
    res.json({events:state.events(req.params.id,after),run:view(req.params.id)});
  });
  app.post("/v1/agent/runs/:id/cancel",owns,(req,res)=>{
    if (!z.object({}).strict().safeParse(req.body).success) return void reject(res,400,"invalid_cancellation");
    const controller=active.get(req.params.id);
    if (!controller) return void reject(res,409,"run_not_active");
    controller.abort();
    state.event(req.params.id,"cancellation_requested",{});
    res.status(202).json({id:req.params.id});
  });
  app.post("/v1/agent/runs/:id/resume",owns,(req,res)=>{
    const grant=grantFor(res), id=req.params.id, input=resumeSchema.safeParse(req.body);
    if (!input.success) return void reject(res,400,"invalid_recovery");
    if (!enabled()) return void reject(res,503,"execution_disabled");
    if (active.size) return void reject(res,409,"agent_busy");
    const row=state.run(id)!;
    if (row.config!==grant.fingerprint) return void reject(res,409,"recovery_configuration_mismatch");
    const key=input.data.purchaseKey;
    if (key && !state.purchases(id).some(p=>p.key===key && ["held","uncertain","paid_pending"].includes(p.status)))
      return void reject(res,409,"purchase_not_recoverable");
    const refund=key?options.refunds?.forPurchase(key,grant.runtime.config.owner,grant.runtime.config.agent):null;
    if(refund&&!["REQUESTED","REJECTED"].includes(refund.state))return void reject(res,409,"refund_blocks_delivery");
    if (!key && (row.status==="completed" || !state.purchases(id).some(p=>p.status==="delivered")))
      return void reject(res,409,"no_delivered_resource");
    try {
      quota(grant);
      state.db.prepare("INSERT INTO workspace_resumes VALUES (?,?)").run(grant.id,new Date().toISOString());
    } catch (e) { return void reject(res,429,errorCode(e)); }
    const controller=new AbortController();
    active.set(id,controller);
    const timer=watch(controller,grant);
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(state.policy.duration)]);
    void (async()=>{
      if (key) {
        const release=state.acquire();
        try {
          await grant.runtime.executor(id,signal,()=>{})(
            "resume_purchase",JSON.stringify({key}));
        } finally {release();}
      }
      if (signal.aborted) return;
      if (state.run(id)?.status!=="completed" && state.purchases(id).some(p=>p.status==="delivered")) {
        try { await summarizeDelivered(state,id,options.call,undefined,signal,options.live); }
        catch (e) {state.finish(id,"data_ready",errorCode(e)); state.event(id,"summary_unavailable",{error:errorCode(e)});}
      }
    })().catch(e=>state.event(id,"recovery_failed",{error:errorCode(e)})).finally(()=>{clearInterval(timer);active.delete(id);});
    res.status(202).json({id});
  });
  app.use((_error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>reject(res,400,"invalid_request"));
  return {app,cancel:()=>active.forEach(c=>c.abort())};
}
