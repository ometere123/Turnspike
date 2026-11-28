// Automated browser harness only. This process never loads the OpenAI key or creates a live adapter.
import express from "express";
import { HDNodeWallet } from "ethers";
import { Refunds } from "../../../packages/middleware/src/refunds";
import { join } from "node:path";
import { FileJournal } from "../../../packages/client/src";
import { Catalog } from "../src/catalog";
import { fixture } from "./fixture";
import { DEFAULT_MODEL, type Model } from "../src/model";
import { paymentRuntime } from "../src/payments";
import { State } from "../src/state";
import { sha,workspace } from "../src/workspace";

async function main() {
  const local=await fixture();
  const state=new State(join(local.directory,"workspace.sqlite"));
  const runtime=paymentRuntime(local.config,local.agent.privateKey,state,new FileJournal(join(local.directory,"purchases.json")));
  const refunds=new Refunds(local.gw.store,{...local.config,merchant:local.config.services[0].merchant,confirmations:1});
  let outageUntil=0;
  const networkFetch=globalThis.fetch;
  globalThis.fetch=async (input,init)=>{
    if(Date.now()<outageUntil && String(input)===local.config.rpc && typeof init?.body==="string" &&
      JSON.parse(init.body).method==="eth_getLogs") throw new Error("fixture_gateway_data_outage");
    return networkFetch(input,init);
  };
  const fixtureModel:Model=async (request,signal)=>{
    const input=Array.isArray(request.input)?request.input.map(item=>"content" in item && typeof item.content==="string"?item.content:"").join("\n"):"";
    const objective=Array.isArray(request.input)&&"content" in request.input[0]?String(request.input[0].content):"";
    if (objective.includes("provider failure")) throw new Error("model_provider_unavailable");
    if (objective.includes("cancel test")) {
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(resolve,10000);
        signal.addEventListener("abort",()=>{clearTimeout(timer);reject(signal.reason);},{once:true});
      });
    }
    const names=["discover_services","get_spending_policy","get_service_quote","purchase_service"];
    const count=Array.isArray(request.input)?request.input.filter(i=>i.type==="function_call").length:0;
    // Keep the first live UI view available for reload and reconnection tests.
    if (!count) await new Promise(resolve=>setTimeout(resolve,1600));
    signal.throwIfAborted();
    const base={model:DEFAULT_MODEL,usage:{input:150,output:30,cached:0,reasoning:0}};
    if (objective.includes("Explain")) return {...base,calls:[],text:"Settlement records the payment. Delivery records access to the resource."};
    if (!request.tools?.length) {
      if (input.includes('"netBase":"575000"') && input.includes('"settlement":"confirmed"')) {
        return {...base,calls:[],text:"Fixture summary: 0.575000 QUSDC net across the verified window. The local payment settled and the report was delivered."};
      }
      return {...base,calls:[],text:"Fixture summary: no verified resource delivered."};
    }
    const name=names[count];
    if(name==="purchase_service" && objective.includes("recover delivery")) outageUntil=Date.now()+13_000;
    if(name==="purchase_service" && objective.includes("permanent failure")) outageUntil=Date.now()+180_000;
    return {...base,text:"",calls:[{name,id:"call_fixture_"+count,arguments:count<2?"{}":JSON.stringify({
      service:"turnspike.qusdc-activity.v1",address:local.target,blocks:100,
    })}]};
  };
  const {app,cancel}=workspace({state,refunds,refundOrigin:local.config.services[0].origin,catalog:new Catalog(state.db,process.env.WORKSPACE_TEST_ORIGIN!),origin:process.env.WORKSPACE_TEST_ORIGIN!, model:DEFAULT_MODEL,call:fixtureModel,live:false,
    enabled:()=>true,grants:["alpha","bravo","expired","revoked"].map(id=>({id,
      ...(id==="expired"?{expiresAt:Date.now()-1000}:id==="revoked"?{revoked:()=>true}:{}),hash:sha("local-fixture-grant-"+id+"-0000000000000000"),
      label:"Local funded fixture",mode:"project",dailyRuns:15,runtime,fingerprint:sha(JSON.stringify(runtime.config))}))});
  // Test harness only. The production workspace exposes no merchant signing endpoint.
  app.post("/fixture/refund/:id",express.json(),async(req,res)=>{
    if(req.get("x-local-fixture")!=="test-refund-operator")return void res.sendStatus(403);
    try{
      const row=refunds.get(req.params.id);
      const merchant=HDNodeWallet.fromPhrase("test test test test test test test test test test test junk",undefined,"m/44'/60'/0'/0/2").connect(local.provider);
      const balances=async()=>({owner:String(await local.token.balanceOf(row.owner)),merchant:String(await local.token.balanceOf(row.merchant)),
        vault:String((await local.vault.account(row.owner)).balance)});
      const before=await balances();
      const intent=await refunds.intent(row.id);
      const tx=await refunds.approve(row.id,intent,await merchant.signMessage(refunds.message(intent)));
      const sent=await merchant.sendTransaction({to:tx.to,data:tx.data,nonce:tx.nonce,value:0});
      await sent.wait();
      const confirmed=await refunds.reconcile(row.id,sent.hash);
      outageUntil=0;
      res.json({before,after:await balances(),confirmed});
    }catch {res.sendStatus(409);}
  });
  const server=app.listen(Number(process.env.WORKSPACE_TEST_PORT),"127.0.0.1");
  const stop=async()=>{cancel();server.close();runtime.close();refunds.close();await local.stop();state.db.close();};
  process.once("SIGTERM",()=>void stop());
  process.once("SIGINT",()=>void stop());
}
main().catch(error=>{
  console.error("local_workspace_fixture_failed", error?.code ?? error?.message?.split("\n")[0]);
  process.exitCode=1;
});
