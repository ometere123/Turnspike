import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export async function verifyLive({base,api,grant,output}){
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    await page.goto(base+"/playground");
    await page.getByLabel("Workspace access grant").fill(grant);
    await page.getByRole("button",{name:"Connect",exact:true}).click();
    await page.getByText("Local chain · mock QUSDC",{exact:false}).waitFor();
    await page.getByLabel("Objective",{exact:true}).fill("Analyze recent QUSDC transfers for wallet 0x90F79bf6EB2c4f870365E785982E1f101E93b906. Use about 100 blocks and one verified report if useful. Summarize inflow, outflow and net movement.");
    await page.getByLabel("Task budget in QUSDC").fill("0.002");
    const response=page.waitForResponse(r=>r.url()===api+"/v1/agent/runs"&&r.request().method()==="POST");
    await page.getByRole("button",{name:"Start run"}).click();
    const {id}=await (await response).json();
    if(!id) throw new Error("run_not_created");
    await page.reload();
    await page.waitForFunction(()=>/Status: (completed|failed|interrupted|timed out|cancelled)/.test(document.body.innerText),null,{timeout:124000}).catch(()=>{});
    const headers={Authorization:"Bearer "+grant};
    const [result,events]=await Promise.all(["result","events"].map(async key=>(await fetch(api+"/v1/agent/runs/"+id+"/"+key,{headers})).json()));
    console.log(JSON.stringify({id,status:result.status,confirmedBase:result.confirmedBase,modelMicroUsd:result.modelMicroUsd,
      purchases:result.purchases,eventTypes:events.events?.map(e=>e.type),tools:events.events?.filter(e=>e.type==="tool_selected").map(e=>e.data.name),evidence:result.evidence,usage:events.events?.filter(e=>e.type==="model_usage").map(e=>e.data),outcome:result.result},null,2));
    mkdirSync(output,{recursive:true});
    await page.screenshot({path:join(output,"phase05-live-desktop.png"),fullPage:true});
    const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:1,hasTouch:true});
    await mobile.addInitScript(token=>sessionStorage.setItem("turnspike.workspace.grant",token),grant);
    await mobile.goto(base+"/playground");
    await mobile.getByText("Status: "+result.status,{exact:true}).waitFor();
    await mobile.screenshot({path:join(output,"phase05-live-mobile.png"),fullPage:true});
    const types=events.events.map(e=>e.type);
    const payment=result.evidence?.find(e=>e.type==="payment_confirmed")?.data;
    if(result.status!=="completed" || result.confirmedBase!==2000 || result.uncertainBase!==0 || result.modelMicroUsd<=0 ||
      !["tool_selected","policy_checked","quote_received","payment_submitted","payment_confirmed","resource_delivered","task_completed"].every(type=>types.includes(type)) ||
      payment?.settlement!=="confirmed" || !/^0x[a-f0-9]{64}$/i.test(payment.txHash) || !Number.isSafeInteger(payment.blockNumber)) throw new Error("live_browser_acceptance_failed");
  } finally {await browser.close();}
}
