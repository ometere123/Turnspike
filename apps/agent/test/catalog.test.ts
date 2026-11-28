import { expect,it } from "vitest";
import { Wallet } from "ethers";
import express from "express";
import { once } from "node:events";
import { join } from "node:path";
import { turnspike } from "../../../packages/middleware/src";
import { FileJournal } from "../../../packages/client/src";
import { Catalog } from "../src/catalog";
import { State } from "../src/state";
import { paymentRuntime } from "../src/payments";
import { guardedFetch } from "../src/registry";
import { fixture } from "./fixture";

const domain="https://directory.example.com";
const wallet=Wallet.createRandom();
const definition={slug:"status-count",name:"Status count",description:"Seller process status",merchantName:"Project-operated test merchant",
  merchant:wallet.address,endpoint:"https://merchant.example.com/status-count",method:"GET",priceBase:1000,category:"network",
  limitations:"Process uptime resets on restart.",chainId:1990,resourceId:"status-count",output:{uptime:{type:"integer"}}};

it("binds wallet ownership, reviews endpoint evidence, persists approval history and limits catalog output",async()=>{
  const state=new State(":memory:");
  try {
    const catalog=new Catalog(state.db,domain);
    for(const endpoint of ["https://127.0.0.1/a","https://169.254.169.254/a","http://merchant.example.com/a","https://host.internal/a",
      "https://merchant.example.com/a?forward=x","https://admin@merchant.example.com/a","https://[::1]/a"]) {
      expect(()=>catalog.submit({...definition,endpoint})).toThrow();
    }
    expect(()=>catalog.submit({...definition,output:{x:{type:"object"}}})).toThrow();
    const row=catalog.submit(definition);
    expect(catalog.published()).toEqual([]);
    expect(()=>catalog.submit(definition)).toThrow("duplicate_registration");
    expect(()=>catalog.transition(row.id,"published","Bypass review")).toThrow("invalid_transition");
    const wrong=await Wallet.createRandom().signMessage(row.challenge);
    expect(()=>catalog.wallet(row.id,wrong)).toThrow("wallet_mismatch");
    const sig=await wallet.signMessage(row.challenge);
    expect(()=>catalog.endpoint(row.id,row.endpointToken)).toThrow("endpoint_evidence_mismatch");
    catalog.wallet(row.id,sig);
    expect(()=>catalog.wallet(row.id,sig)).toThrow("challenge_unavailable");
    expect(()=>catalog.endpoint(row.id,"other")).toThrow("endpoint_evidence_mismatch");
    catalog.endpoint(row.id,row.endpointToken);
    catalog.transition(row.id,"approved","Quote fields and verification reviewed");
    expect(catalog.published()).toEqual([]);
    catalog.transition(row.id,"published","Approved service publication");
    expect(catalog.published()[0]).toMatchObject({id:"merchant.status-count",walletVerified:true,endpointVerified:true});
    expect(catalog.review(row.id).history).toHaveLength(5);
    catalog.transition(row.id,"suspended","Operator suspended this service");
    expect(catalog.published()).toEqual([]);
    const expired=catalog.submit({...definition,slug:"expired"});
    const expiredSignature=await wallet.signMessage(expired.challenge);
    const record=catalog.get(expired.id);
    state.db.prepare("UPDATE catalog_registration SET record=? WHERE id=?").run(JSON.stringify({...record,expires:Date.now()-1000}),record.id);
    expect(()=>catalog.wallet(expired.id,expiredSignature)).toThrow("challenge_unavailable");
  } finally {state.db.close();}
});

it("blocks private DNS targets and untrusted origins before sending HTTPS",async()=>{
  const fetch=guardedFetch({chainId:1990,services:[{origin:"https://127.0.0.1"}]},256);
  await expect(fetch("https://127.0.0.1/.well-known/turnspike/x")).rejects.toThrow("private_destination");
  await expect(fetch("https://169.254.169.254/.well-known/turnspike/x")).rejects.toThrow("untrusted_destination");
});

it("discovers a published seller, enforces the vault allowlist, and buys through the existing SDK",async()=>{
  const local=await fixture();
  const state=new State(":memory:");
  const merchant=Wallet.createRandom();
  const seller=express();
  const paid=turnspike({rpcUrls:[local.config.rpc],chainId:31337,contract:local.config.contract,token:local.config.token,
    merchant:merchant.address,hmacSecrets:["project-operated-local-test-secret-only"],dbPath:join(local.directory,"seller.sqlite"),
    confirmations:1,prices:{"/status-count":{priceBase:1000,resourceId:"status-count"}}});
  const challenges=new Map<string,string>();
  seller.get("/.well-known/turnspike/:id",(req,res)=>{
    const token=challenges.get(req.params.id);
    if(!token) return void res.sendStatus(404);
    res.type("text/plain").send(token);
  });
  seller.use(paid);
  seller.get("/status-count",(_req,res)=>res.json({uptime:Math.floor(process.uptime())}));
  const server=seller.listen(0,"127.0.0.1");
  await once(server,"listening");
  const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
  const custom={id:"merchant.status-count",description:"Seller process status",origin,merchant:merchant.address,priceBase:1000,
    kind:"custom",path:"/status-count",resourceId:"status-count",responseKeys:["uptime"]};
  const catalog=new Catalog(state.db,domain,true);
  const runtime=paymentRuntime({...local.config,services:[custom]},local.agent.privateKey,state,new FileJournal(join(local.directory,"seller-journal.json")),catalog);
  try {
    const row=catalog.submit({...definition,merchant:merchant.address,endpoint:origin+"/status-count",chainId:31337});
    const shell=()=>runtime.executor(state.start("Inspect seller uptime","fixture",2000,"catalog"),new AbortController().signal,()=>{});
    expect(await shell()("discover_services","{}")).toEqual([]);
    catalog.wallet(row.id,await merchant.signMessage(row.challenge));
    challenges.set(row.id,row.endpointToken);
    const proof=await fetch(origin+row.endpointPath,{redirect:"error"});
    expect(proof.status).toBe(200);
    catalog.endpoint(row.id,await proof.text());
    catalog.transition(row.id,"approved","Local seller quote and schema reviewed");
    catalog.transition(row.id,"published","Local test catalog publication");
    expect(await shell()("discover_services","{}")).toMatchObject([{id:custom.id}]);
    const args=JSON.stringify({service:custom.id,address:null,blocks:null});
    const denied=await shell()("purchase_service",args);
    expect(denied).toHaveProperty("error","merchant_not_allowed");
    expect((await runtime.readPolicy()).balanceBase).toBe("1000000");
    await (await local.vault.setMerchant(merchant.address,true)).wait();
    const buyer=shell();
    const bought=await buyer("purchase_service",args) as {key:string};
    expect(bought).toMatchObject({amountBase:1000,settlement:{settlement:"confirmed",txHash:expect.stringMatching(/^0x[a-f0-9]{64}$/)},data:{uptime:expect.any(Number)}});
    expect((await runtime.readPolicy()).balanceBase).toBe("999000");
    catalog.transition(row.id,"suspended","Disable new seller purchases");
    expect(await shell()("discover_services","{}")).toEqual([]);
    await expect(shell()("purchase_service",args)).rejects.toThrow("service_unavailable");
    expect(await buyer("resume_purchase",JSON.stringify({key:bought.key}))).toMatchObject({replayed:true,settlement:{settlement:"confirmed"}});
    expect((await runtime.readPolicy()).balanceBase).toBe("999000");
  } finally {runtime.close();server.close();server.closeAllConnections();await local.stop();state.db.close();}
},45000);
