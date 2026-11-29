import { expect,test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const api=process.env.E2E_WORKSPACE!;
const alpha="local-fixture-grant-alpha-0000000000000000";
const bravo="local-fixture-grant-bravo-0000000000000000";
const headers=(grant=alpha)=>({Authorization:"Bearer "+grant});
const path=(suffix:string)=>api+"/v1/agent"+suffix;

test("workspace gates execution, isolates grants and rejects malformed tasks",async({request})=>{
  expect((await request.get(path("/runs"))).status()).toBe(401);
  expect((await request.post(path("/runs"),{data:{objective:"unauthorized",budgetBase:1,requestId:crypto.randomUUID()}})).status()).toBe(401);
  expect((await request.get(path("/config"),{headers:{...headers(),Origin:"https://untrusted.example"}})).status()).toBe(403);
  expect((await request.post(path("/runs"),{headers:headers(),data:{objective:"task",budgetBase:-1,requestId:crypto.randomUUID()}})).status()).toBe(400);
  expect((await request.post(path("/runs"),{headers:headers(),data:{objective:"task",budgetBase:0,requestId:crypto.randomUUID(),signer:"untrusted"}})).status()).toBe(400);
  const payload={objective:"Explain settlement and delivery",budgetBase:0,requestId:crypto.randomUUID()};
  const response=await request.post(path("/runs"),{headers:headers(),data:payload});
  expect(response.status()).toBe(202);
  const {id}=await response.json();
  const retry=await request.post(path("/runs"),{headers:headers(),data:payload});
  expect(await retry.json()).toEqual({id});
  expect((await request.post(path("/runs"),{headers:headers(),data:{...payload,budgetBase:1}})).status()).toBe(409);
  for(const suffix of ["","/events","/result"]) expect((await request.get(path("/runs/"+id+suffix),{headers:headers(bravo)})).status()).toBe(404);
  for(const suffix of ["/cancel","/resume"]) expect((await request.post(path("/runs/"+id+suffix),{headers:headers(bravo),data:{}})).status()).toBe(404);
  await expect.poll(async()=> (await (await request.get(path("/runs/"+id),{headers:headers()})).json()).status).toBe("completed");
  const result=await (await request.get(path("/runs/"+id+"/result"),{headers:headers()})).json();
  expect(result.purchases).toEqual([]);
  expect(JSON.stringify(result)).not.toMatch(/OPENAI_API_KEY|privateKey|"sig":/);
});

test("workspace buys on the local chain, survives reload, summarizes automatically and exports evidence",async({page,request},info)=>{
  await page.goto("/playground");
  await page.getByLabel("Workspace access grant").fill(alpha);
  await page.getByRole("button",{name:"Connect",exact:true}).click();
  await expect(page.getByText("Local test environment · deterministic model fixture")).toBeVisible();
  await page.getByLabel("Objective",{exact:true}).fill("Analyze recent QUSDC transfer activity for the local fixture wallet");
  await page.getByLabel("Task budget in QUSDC").fill("0.0020001");
  await page.getByRole("button",{name:"Start run"}).click();
  await expect(page.getByRole("alert").filter({hasText:"six decimal places"})).toBeVisible();
  await page.getByLabel("Task budget in QUSDC").fill("0.002");
  await expect(page.getByText("Local chain · mock QUSDC",{exact:false})).toBeVisible();
  const submitted=page.waitForResponse(r=>r.url()===path("/runs")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Start run"}).click();
  const {id}=await (await submitted).json();
  await page.reload();
  await expect(page.getByText("Status: completed",{exact:true})).toBeVisible({timeout:20000});
  await expect(page.getByText("Fixture summary: 0.575000 QUSDC net",{exact:false})).toBeVisible();
  await expect(page.getByText("Settlement: confirmed · Delivery: delivered")).toBeVisible();
  await expect(page.getByText("Net movement",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Inspect on QIE explorer"})).toHaveCount(0);
  const record=await (await request.get(path("/runs/"+id+"/result"),{headers:headers()})).json();
  expect(record).toMatchObject({confirmedBase:2000,uncertainBase:0,remainingBase:0,modelMicroUsd:0});
  expect(record.purchases).toHaveLength(1);
  expect(record.evidence.some((e:{type:string})=>e.type==="payment_confirmed")).toBe(true);
  const full=await (await request.get(path("/runs/"+id+"/events"),{headers:headers()})).json();
  expect(full.events.map((e:{type:string})=>e.type)).toEqual(expect.arrayContaining(
    ["service_discovered","policy_checked","quote_received","payment_submitted","payment_confirmed","resource_delivered","task_completed"]));
  const resumed=await (await request.get(path("/runs/"+id+"/events?after="+full.events[0].seq),{headers:headers()})).json();
  expect(resumed.events.map((e:{seq:number})=>e.seq)).toEqual(full.events.slice(1).map((e:{seq:number})=>e.seq));
  await page.getByText("Inspect report and provenance").click();
  await expect(page.getByText("snapshotBlockHash",{exact:false})).toBeVisible();
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export JSON"}).click();
  expect((await download).suggestedFilename()).toBe("turnspike-"+id+".json");
  const audit=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
  expect(audit.violations).toEqual([]);
  await page.screenshot({path:info.outputPath("workspace-desktop.png"),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath("workspace-mobile.png"),fullPage:true});
});

test("workspace reports cancellation and model-provider outage without payment",async({request})=>{
  const start=async(objective:string)=>{
    const response=await request.post(path("/runs"),{headers:headers(bravo),data:{objective,budgetBase:0,requestId:crypto.randomUUID()}});
    expect(response.status()).toBe(202);
    return (await response.json()).id as string;
  };
  const id=await start("cancel test");
  expect((await request.post(path("/runs/"+id+"/cancel"),{headers:headers(bravo),data:{}})).status()).toBe(202);
  await expect.poll(async()=> (await (await request.get(path("/runs/"+id),{headers:headers(bravo)})).json()).status).toBe("cancelled");
  const failed=await start("provider failure");
  await expect.poll(async()=> (await (await request.get(path("/runs/"+failed),{headers:headers(bravo)})).json()).result).toBe("model_provider_unavailable");
  const result=await (await request.get(path("/runs/"+failed+"/result"),{headers:headers(bravo)})).json();
  expect(result.purchases).toEqual([]);
});

test("workspace recovers a settled purchase after the gateway data outage",async({page,request})=>{
  await page.goto("/playground");
  await page.getByLabel("Workspace access grant").fill(alpha);
  await page.getByRole("button",{name:"Connect",exact:true}).click();
  await page.getByLabel("Objective",{exact:true}).fill("Analyze recent QUSDC activity and recover delivery");
  await page.getByLabel("Task budget in QUSDC").fill("0.002");
  const posted=page.waitForResponse(r=>r.url()===path("/runs")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Start run"}).click();
  const {id}=await (await posted).json();
  await expect(page.getByText("Settlement: confirmed · Delivery: pending")).toBeVisible({timeout:30000});
  const first=await (await request.get(path("/runs/"+id+"/result"),{headers:headers()})).json();
  await page.getByRole("button",{name:"Recover purchase"}).click();
  await expect(page.getByText("Status: completed",{exact:true})).toBeVisible({timeout:25000});
  await expect(page.getByText("Fixture summary: 0.575000 QUSDC net",{exact:false})).toBeVisible();
  const final=await (await request.get(path("/runs/"+id+"/result"),{headers:headers()})).json();
  expect(final.confirmedBase).toBe(2000);
  expect(final.purchases).toHaveLength(1);
  expect(final.purchases[0].hash).toBe(first.purchases[0].hash);
  expect(final.evidence.filter((e:{type:string})=>e.type==="resource_delivered")).toHaveLength(1);
  const events=await (await request.get(path("/runs/"+id+"/events"),{headers:headers()})).json();
  expect(events.events.filter((e:{type:string})=>e.type==="payment_submitted")).toHaveLength(1);
});

test("rejects expired and revoked grants and foreign origins",async({request})=>{
  const base=process.env.E2E_WORKSPACE!+"/v1/agent/config";
  for(const grant of ["expired","revoked"]){
    expect((await request.get(base,{headers:{Authorization:"Bearer local-fixture-grant-"+grant+"-0000000000000000"}})).status()).toBe(401);
  }
  expect((await request.get(base,{headers:{Authorization:"Bearer local-fixture-grant-alpha-0000000000000000",Origin:"https://foreign.example"}})).status()).toBe(403);
});
