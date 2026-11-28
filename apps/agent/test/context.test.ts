import { expect,it } from "vitest";
import { join } from "node:path";
import { FileJournal } from "../../../packages/client/src";
import { DEFAULT_MODEL,type Model } from "../src/model";
import { paymentRuntime } from "../src/payments";
import { runAgent } from "../src/runner";
import { State,limits } from "../src/state";
import { fixture } from "./fixture";

it("replays the previous pre-purchase history through the real request builder, SDK and finalizer",async()=>{
  const local=await fixture({minimumHead:99});
  const state=new State(":memory:");
  const runtime=paymentRuntime(local.config,local.agent.privateKey,state,new FileJournal(join(local.directory,"context-journal.json")));
  try {
    const actions=["discover_services","inspect_service","get_spending_policy","get_service_quote","purchase_service"];
    const service="turnspike.qusdc-activity.v1";
    let calls=0;
    const call:Model=async request=>{
      expect(Buffer.byteLength(JSON.stringify(request))+768).toBeLessThanOrEqual(state.policy.input);
      const index=calls++;
      const response={model:DEFAULT_MODEL,usage:{input:600,output:30,cached:0,reasoning:0}};
      if(index===5){
        expect(request.tools).toEqual([]);
        expect(JSON.stringify(request.input)).toContain("575000");
        expect(JSON.stringify(request.input)).toMatch(/txHash.*0x[a-f0-9]{64}/i);
        return {...response,text:"0.575000 QUSDC net on the local chain.",calls:[]};
      }
      expect(JSON.stringify(request.input)).toContain(local.target);
      if(index===3) {
        expect((request.input as unknown[]).filter(item=>(item as {type?:string}).type==="function_call_output")).toHaveLength(3);
        expect(request.tools).toEqual(expect.arrayContaining([expect.objectContaining({name:"purchase_service"})]));
        expect(request.tools).toEqual(expect.arrayContaining([expect.objectContaining({name:"get_service_quote"})]));
      }
      const params={service,address:local.target,blocks:100};
      const argumentsByAction=[{}, {service}, {}, params, params];
      return {...response,text:"",calls:[{name:actions[index],id:"call_fixture_accepted_"+index,arguments:JSON.stringify(argumentsByAction[index])}]};
    };
    const result=await runAgent({state,model:DEFAULT_MODEL,call,executor:runtime.executor,live:false,budget:2000,configFingerprint:"context-regression",
      objective:"Analyze the recent QUSDC transfer activity for wallet "+local.target+" over roughly the last 100 blocks. Report inflows, outflows and net movement using verified data if available."});
    expect(result).toMatchObject({status:"completed",result:"0.575000 QUSDC net on the local chain.",spending:{confirmedBase:2000,reservedBase:0}});
    expect(calls).toBe(6);
    const delivered=state.events(result.run).find(e=>e.type==="resource_delivered");
    expect(delivered?.data).toMatchObject({provenance:{requestedBlocks:100,scannedBlocks:100},data:{netBase:"575000"}});
    expect(state.events(result.run).map(e=>e.type)).toEqual(expect.arrayContaining(
      ["service_discovered","policy_checked","quote_received","payment_confirmed","resource_delivered","task_completed"]));
  } finally {runtime.close();state.db.close();await local.stop();}
},35000);

it("separates a normal final response from fulfilled objectives and rejects unverified transaction references",async()=>{
  const {finalOutcome}=await import("../src/model");
  const report=(outcome:string,requiresDelivery:boolean,usesDelivery:boolean,answer:string)=>
    JSON.stringify({outcome,requiresDelivery,usesDelivery,answer});
  expect(finalOutcome(report("fulfilled",true,false,"Only a quote was obtained."),true,[],false).status).toBe("incomplete");
  expect(finalOutcome(report("unresolved",true,false,"Merchant policy refused the purchase."),true,[],true).status).toBe("policy_refused");
  expect(finalOutcome(report("fulfilled",false,false,"A plain explanation."),true,[],false).status).toBe("completed");
  expect(finalOutcome(report("partial",false,false,"Only some questions were answered."),true,[],false).status).toBe("partial");
  expect(finalOutcome(report("fulfilled",false,false,"Transaction 0x"+"1".repeat(64)),true,[],false).status).toBe("incomplete");
  expect(finalOutcome(report("fulfilled",true,true,"The report was delivered."),true,[],false).status).toBe("incomplete");
});

it("atomically protects the final response budget from action calls",()=>{
  const state=new State(":memory:",{...limits,live:1000});
  try{
    const id=state.start("Budget",DEFAULT_MODEL,0,"fixture");
    expect(()=>state.reserve(id,600,500)).toThrow("model_budget_exhausted");
    state.reserve(id,500,500);
    expect(()=>state.reserve(id,1,500)).toThrow("model_budget_exhausted");
    expect(state.reserve(id,500)).toBeTruthy();
  }finally {state.db.close();}
});
