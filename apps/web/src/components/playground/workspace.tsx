"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { formatBase,formatGas,parseQusdc } from "@/lib/catalog";
import { Button } from "@/components/ui/button";

const api=process.env.NEXT_PUBLIC_AGENT_WORKSPACE_URL?.replace(/\/$/,"");
const grantKey="turnspike.workspace.grant";
type Service={id:string; description:string; priceBase:number; provider:string; source?:string};
type Setup={label:string;mode:"project"|"operator";chainId:number;owner:string;agent:string;budgetBase:number;maxPriceBase:number;
  maxGasWei:string;reserveGasWei:string;model:string;enabled:boolean;fixture:boolean;publicQie?:boolean;services:Service[]};
type Policy={balanceBase:string;perCallCapBase:string;remainingUtcDayBase:string;agentGasWei:string;paused:boolean;agentAuthorized:boolean};
type Purchase={key:string;service:string;amount:number;status:string;requestId:string|null;hash:string|null};
type Refund={id:string;purchaseKey:string;state:string;amount:string;owner:string;refundTx:string|null;refundBlock:number|null;history:{state:string;at:string;note:string}[]};
type Run={refundsEnabled?:boolean;refunds?:Refund[];id:string;objective:string;status:string;result:string|null;budgetBase:number;model:string;confirmedBase:number;
  uncertainBase:number;remainingBase:number;purchases:Purchase[];modelMicroUsd:number;active:boolean};
type Activity={seq:number;at:string;type:string;data:Record<string,unknown>};
type Submission={objective:string;budgetBase:number;requestId:string};
const panel="min-w-0 rounded-[10px] border bg-card p-5 sm:p-6";
const input="w-full rounded-md border bg-background px-3 py-2 text-sm";
const units=formatBase;
const labels:Record<string,string>={
  access_grant_required:"Enter a valid workspace access grant.",execution_disabled:"The operator has suspended execution.",
  daily_grant_quota:"This access grant has reached its daily execution quota.",
  agent_busy:"An execution is already in progress. Try again when it finishes.",
  model_budget_exhausted:"The application’s model budget was exhausted.",
  model_context_limit:"The model context limit was reached.",
  model_quota_exhausted:"The model provider rejected the request because its quota was exhausted.",
  model_provider_unavailable:"The model provider is unavailable.",
  policy_unavailable:"The vault’s live policy is unavailable.",
  timed_out:"The execution reached its time limit.",
  cancelled:"Execution was cancelled. Check any payment that was already submitted.",
  interrupted:"Execution was interrupted. Check the purchase state before recovery.",
  payment_or_delivery_pending:"Settlement or delivery is pending. Recover this purchase to continue.",
  invalid_task:"Review the objective and budget.",
};
const explain=(code:string)=>labels[code] ?? code.replaceAll("_"," ");
const words=(value:string)=>value.replaceAll("_"," ");
class RequestError extends Error { constructor(message:string,readonly status:number){super(message);} }
async function request<T>(grant:string,path:string,body?:unknown):Promise<T> {
  let response:Response;
  try {
    response=await fetch(api+"/v1/agent"+path,{method:body===undefined?"GET":"POST",cache:"no-store",redirect:"error",credentials:"omit",
      headers:{Authorization:"Bearer "+grant,...(body===undefined?{}:{"Content-Type":"application/json"})},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(7000)});
  } catch {throw new Error("Workspace server is unreachable. A submitted run may still be active.");}
  const data=await response.json().catch(()=>null);
  if (!response.ok || data===null) throw new RequestError(explain(data?.error ?? "Workspace returned an unreadable response."),response.status);
  return data as T;
}

export function Workspace() {
  const [grant,setGrant]=useState("");
  const [entry,setEntry]=useState("");
  useEffect(()=>{setGrant(sessionStorage.getItem(grantKey) ?? "");},[]);
  function connect(event:FormEvent) {
    event.preventDefault();
    const next=entry.trim();
    sessionStorage.setItem(grantKey,next);setGrant(next);setEntry("");
  }
  function disconnect() {sessionStorage.removeItem(grantKey);setGrant("");}
  return <div className="container py-8 sm:py-12">
    <div className="max-w-3xl">
      <h1 className="h-section">Agent Workspace</h1>
      <p className="lead mt-4">Give an agent a task and a spending limit. It can buy useful API data within the authority already granted to its signer.</p>
      <p className="mt-4 text-sm"><Link className="underline" href="/app">Configure spending authority</Link> · <Link className="underline" href="/merchant">Monetize an API</Link> · <Link className="underline" href="/operations">Verify a payment</Link> · <Link className="underline" href="/evidence">View public evidence</Link></p>
    </div>
    {!api?<p className="mt-8 rounded-md border p-4" role="status">Agent execution is unavailable on this site. An operator must connect an authorized workspace server.</p>:
    grant?<Connected key={grant} grant={grant} disconnect={disconnect}/>:
    <form onSubmit={connect} className={panel+" mt-8 max-w-xl"}>
      <h2 className="h-card">Connect to the workspace</h2>
      <p className="my-3 text-sm text-muted-foreground">Enter an access grant issued by the operator. A connected wallet alone cannot authorize agent execution. <Link className="underline" href="/evidence#autonomous-mainnet">Inspect the completed mainnet purchase without a grant.</Link></p>
      <label className="block text-sm" htmlFor="workspace-grant">Workspace access grant</label>
      <input id="workspace-grant" className={input+" mt-2"} type="password" autoComplete="off" required value={entry} onChange={e=>setEntry(e.target.value)} />
      <Button className="mt-4" type="submit">Connect</Button>
    </form>}
  </div>;
}

function Connected({grant,disconnect}:{grant:string;disconnect:()=>void}) {
  const [setup,setSetup]=useState<Setup|null>(null);
  const [policy,setPolicy]=useState<Policy|null>(null);
  const [history,setHistory]=useState<Run[]>([]);
  const [selected,setSelected]=useState("");
  const [run,setRun]=useState<Run|null>(null);
  const [events,setEvents]=useState<Activity[]>([]);
  const [objective,setObjective]=useState(()=>typeof window==="undefined"?"":(new URLSearchParams(window.location.search).get("objective")??"").slice(0,1800));
  const [budget,setBudget]=useState("0");
  const [pending,setPending]=useState<Submission|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const generation=useRef(0);
  const identify=useRef("");
  const submitLock=useRef(false);
  const [connectAttempt,reconnect]=useState(0);

  useEffect(()=>{
    let stale=false;
    async function load() {
      try {
        const c=await request<Setup>(grant,"/config");
        if (stale) return;
        // Store only the idempotency key's request body, scoped to a digest of the access grant.
        const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(grant));
        if (stale) return;
        identify.current="turnspike.workspace.pending."+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
        const old=sessionStorage.getItem(identify.current);
        if (old) {
          try { const p=JSON.parse(old) as Submission;setPending(p);setObjective(p.objective);setBudget(units(p.budgetBase)); } catch { /* corrupt browser storage */ }
        }
        setSetup(c);
        const rows=await request<Run[]>(grant,"/runs");
        if (stale) return;
        setHistory(rows);setSelected(current=>current || rows[0]?.id || "");
        try {const p=await request<Policy>(grant,"/policy");if(!stale)setPolicy(p);} catch { /* unavailable is shown in the policy panel */ }
      } catch (e) {if(!stale)setError((e as Error).message);}
    }
    void load();
    return()=>{stale=true;};
  },[grant,connectAttempt]);

  useEffect(()=>{
    if (!selected) return;
    let stale=false, timer:ReturnType<typeof setTimeout>;
    const version=++generation.current;
    let cursor=0;
    setRun(null);setEvents([]);
    async function poll() {
      let interval=2500;
      try {
        const data=await request<{events:Activity[];run:Run}>(grant,"/runs/"+selected+"/events?after="+cursor);
        if(stale||generation.current!==version)return;
        setRun(data.run);
        setHistory(rows=>[data.run,...rows.filter(r=>r.id!==data.run.id)]);
        if (data.events.length) {
          cursor=data.events.at(-1)!.seq;
          setEvents(rows=>[...rows,...data.events]);
        }
        interval=data.run.active?900:5000;
      } catch(e) {if(!stale)setError((e as Error).message);}
      if(!stale)timer=setTimeout(()=>void poll(),interval);
    }
    void poll();
    return()=>{stale=true;clearTimeout(timer);};
  },[grant,selected]);

  async function submit(e:FormEvent) {
    e.preventDefault();
    if(submitLock.current)return;
    const amount=parseQusdc(budget);
    if(!pending && (amount===null || amount>setup!.budgetBase)) {setError("Enter a QUSDC amount within the available task ceiling, with up to six decimal places.");return;}
    submitLock.current=true;
    setBusy(true);setError("");setNotice("");
    const body=pending ?? {objective:objective.trim(),budgetBase:amount!,requestId:crypto.randomUUID()};
    if(identify.current)sessionStorage.setItem(identify.current,JSON.stringify(body));
    setPending(body);
    try {
      const result=await request<{id:string}>(grant,"/runs",body);
      if (!result.id || !/^[a-f0-9-]{36}$/.test(result.id)) throw new Error("The run response was unreadable. Retry the same submission.");
      if(identify.current)sessionStorage.removeItem(identify.current);
      setPending(null);setSelected(result.id);
    } catch(error) {
      if(error instanceof RequestError && error.status===400) {
        sessionStorage.removeItem(identify.current);setPending(null);
      }
      setError((error as Error).message);
    }
    finally {submitLock.current=false;setBusy(false);}
  }
  async function action(path:string,body:unknown) {
    setBusy(true);setError("");setNotice("");
    try {await request(grant,"/runs/"+selected+path,body);setNotice(path==="/cancel"?"Cancellation requested. Submitted payments can still settle.":path==="/refunds"?"Refund request submitted.":"Recovery requested.");}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function exportRun(copy:boolean) {
    try {
      const data=await request(grant,"/runs/"+selected+"/result");
      const text=JSON.stringify(data,null,2);
      if(copy) {await navigator.clipboard.writeText(text);setNotice("Result and evidence copied.");return;}
      const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
      const link=document.createElement("a");link.href=url;link.download="turnspike-"+selected+".json";link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(e){setError((e as Error).message);}
  }
  const delivered=events.filter(e=>e.type==="resource_delivered");
  return <div className="mt-8 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm">{setup?setup.fixture?"Local test environment · deterministic model fixture":setup.mode==="project"?"Authorized project-operated agent":"Authorized operator configuration":"Connecting to the workspace…"}</p>
      <Button variant="secondary" onClick={disconnect}>Disconnect</Button>
    </div>
    {error&&<p role="alert" className="rounded-md border border-danger/50 p-3 text-sm">{error}</p>}
    {notice&& !(notice==="Refund request submitted."&&run?.refunds?.some(refund=>refund.state!=="REQUESTED")) &&<p role="status" className="text-sm">{notice}</p>}
    {!setup&&error&&<Button variant="secondary" onClick={()=>{setError("");reconnect(n=>n+1);}}>Retry connection</Button>}
    {setup&&<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
      <form onSubmit={submit} className={panel+" space-y-4"}>
        <h2 className="h-card">New task</h2>
        <div><label htmlFor="agent-objective" className="text-sm font-medium">Objective</label>
        <textarea id="agent-objective" className={input+" mt-2 min-h-28"} maxLength={1800} required value={objective} disabled={!!pending} onChange={e=>setObjective(e.target.value)} placeholder="Analyze recent QUSDC activity for a wallet…"/></div>
        <details className="text-sm"><summary className="cursor-pointer">Example objectives</summary>
          <ul className="mt-2 list-disc space-y-2 pl-5"><li>Explain the difference between settlement and delivery.</li><li>Summarize recent QUSDC transfers for a wallet I specify.</li></ul>
        </details>
        <div><label htmlFor="agent-budget" className="text-sm font-medium">Task budget in QUSDC</label>
        <input id="agent-budget" className={input+" mt-2"} inputMode="decimal" required value={budget} disabled={!!pending} onChange={e=>setBudget(e.target.value)} />
        <p className="mt-2 text-sm text-muted-foreground">Authorized maximum {units(setup.budgetBase)} QUSDC.</p></div>
        {!setup.enabled&&<p role="status" className="text-sm">Execution is disabled by the operator. Existing results remain available.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy||!setup.enabled||!!run?.active}>{pending?"Retry same submission":"Start run"}</Button>
        </div>
      </form>
      <aside className={panel+" space-y-4 text-sm"}>
        <h2 className="h-card">Authority and services</h2>
        {setup.publicQie&&<p>Optional QIE Wallet MCP reads show public mainnet data separately from purchase settlement.</p>}
        <p><strong>{setup.label}</strong> · {setup.chainId===31337?"Local chain · mock QUSDC":"Chain "+setup.chainId} · {setup.model}</p>
        <dl className="space-y-2">
          <div><dt>Configured owner</dt><dd className="break-all font-mono">{setup.owner}</dd></div>
          <div><dt>Authorized signer</dt><dd className="break-all font-mono">{setup.agent}</dd></div>
          {policy&&<><div><dt>Vault balance</dt><dd>{units(policy.balanceBase)} QUSDC</dd></div>
          <div><dt>Remaining UTC-day allowance</dt><dd>{units(policy.remainingUtcDayBase)} QUSDC</dd></div>
          <div><dt>Contract per-call cap</dt><dd>{units(policy.perCallCapBase)} QUSDC</dd></div>
          <div><dt>Signer gas balance</dt><dd className="break-all">{formatGas(policy.agentGasWei)} QIE</dd></div>
          <div><dt>Contract status</dt><dd>{policy.paused?"Paused":policy.agentAuthorized?"Agent authorized":"Agent authorization missing"}</dd></div></>}
        </dl>
        {!policy&&<p>Live vault policy is unavailable.</p>}
        <p>Application price ceiling {units(setup.maxPriceBase)} QUSDC. Gas ceiling {formatGas(setup.maxGasWei)} QIE.</p>
        <details><summary>Technical policy units</summary><p>Gas balance {policy?.agentGasWei??"unavailable"} wei. Gas ceiling {setup.maxGasWei} wei. Task ceiling {setup.budgetBase} base units.</p></details>
        <ul className="space-y-3">{setup.services.map(s=><li key={s.id} className="break-words border-t pt-2"><strong>{s.id}</strong><br/>{s.description}<br/>{units(s.priceBase)} QUSDC</li>)}</ul>
      </aside>
    </div>}
    {setup&&<section className={panel+" space-y-4"} aria-labelledby="activity-heading">
      <h2 id="activity-heading" className="h-card">Execution history</h2>
      {history.length===0&&!selected?<p className="text-sm text-muted-foreground">No executions for this grant.</p>:
        <div><label htmlFor="agent-history" className="text-sm">Run</label>
          <select id="agent-history" className={input+" mt-2"} value={selected} onChange={e=>setSelected(e.target.value)}>
            {selected&&!history.some(r=>r.id===selected)&&<option value={selected}>Loading run…</option>}
            {history.map(r=><option key={r.id} value={r.id}>{r.objective.slice(0,70)} · {words(r.status)}</option>)}
          </select></div>}
      {run&&<>
        <p role="status" className="text-sm font-medium">Status: {words(run.status)}{run.active?" · execution active":""}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-5">
          {[["Task budget",units(run.budgetBase)+" QUSDC"],["Confirmed",units(run.confirmedBase)+" QUSDC"],["Pending or uncertain",units(run.uncertainBase)+" QUSDC"],
            ["Remaining authorization",units(run.remainingBase)+" QUSDC"],["Accounted model usage","$"+(run.modelMicroUsd/1_000_000).toFixed(6)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd className="font-mono">{v}</dd></div>)}
        </dl>
        <div className="flex flex-wrap gap-2">
          {run.active&&<Button variant="secondary" disabled={busy} onClick={()=>void action("/cancel",{})}>Cancel further actions</Button>}
          {!run.active&&run.status!=="completed"&&delivered.length>0&&<Button disabled={busy||!setup.enabled} onClick={()=>void action("/resume",{})}>Finish analysis</Button>}
          <Button variant="secondary" onClick={()=>void exportRun(true)}>Copy result</Button>
          <Button variant="secondary" onClick={()=>void exportRun(false)}>Export JSON</Button>
        </div>
        {run.purchases.length>0&&<ul aria-label="Purchases" className="space-y-3 text-sm">{run.purchases.map(p=>{
          const refund=run.refunds?.find(r=>r.purchaseKey===p.key);
          return <li key={p.key} className="break-words border-t pt-2">
          <strong>{p.service}</strong> · {units(p.amount)} QUSDC · {refund?.state==="REFUND_CONFIRMED"?"settlement refunded":words(p.status)}
          <div>Settlement: {["delivered","paid_pending"].includes(p.status)?"confirmed":p.status==="refused"?"refused":"unverified"} · Delivery: {refund?.state==="REFUND_CONFIRMED"?"undelivered":p.status==="delivered"?"delivered":p.status==="paid_pending"?"pending":"unverified"}</div>
          {p.hash&&<div className="break-all font-mono">{p.hash}</div>}
          {p.hash&&setup.chainId===1990&&["delivered","paid_pending"].includes(p.status)&&<a className="underline" href={"https://mainnet.qie.digital/tx/"+p.hash} target="_blank" rel="noreferrer">Inspect on QIE explorer</a>}
          {refund&&<div className="mt-2 rounded border p-3">
            <strong>Refund {refund.state==="REFUND_CONFIRMED"?"confirmed":words(refund.state.toLowerCase())}</strong>
            <p>{units(refund.amount)} QUSDC · Original owner <span className="break-all">{refund.owner}</span></p>
            {refund.refundTx&&<p className="break-all font-mono">{refund.refundTx}</p>}
            {refund.state==="REFUND_CONFIRMED"&&<p>Net retained resource charge: 0 QUSDC. Repaid to the owner wallet. The vault allowance was not restored. Gas and model usage are outside this refund.</p>}
            <details><summary>Refund history</summary><ul>{refund.history.map((item,i)=><li key={i}>{item.note}</li>)}</ul></details>
          </div>}
          {!run.active&&run.refundsEnabled&&!refund&&p.status==="paid_pending"&&<form className="my-3 flex flex-wrap items-end gap-2"
            onSubmit={e=>{e.preventDefault();const reason=new FormData(e.currentTarget).get("reason");void action("/refunds",{purchaseKey:p.key,reason});}}>
            <label className="text-sm">Refund reason<input className={input+" mt-1 block"} name="reason" maxLength={300} required/></label>
            <Button type="submit" variant="secondary" disabled={busy}>Request refund</Button>
          </form>}
          {!run.active&&(!refund||["REQUESTED","REJECTED"].includes(refund.state))&&["held","uncertain","paid_pending"].includes(p.status)&&<Button variant="secondary" disabled={busy||!setup.enabled} onClick={()=>void action("/resume",{purchaseKey:p.key})}>Recover purchase</Button>}
        </li>;})}</ul>}
        {run.result&&<div><h3 className="font-semibold">{run.status==="completed"?"AI result":"Execution outcome"}</h3>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">{["completed","incomplete","partial","policy_refused"].includes(run.status)?run.result:explain(run.result)}</p></div>}
        {delivered.length>0&&<div><h3 className="font-semibold">Delivered resource data</h3>
          <p className="mt-1 text-sm text-muted-foreground">Inspect each resource’s available source and coverage below.</p>
          {delivered.map(e=><div key={e.seq}><FinancialReport evidence={e.data}/><details className="mt-2 text-sm"><summary>Inspect report and provenance</summary>
            <pre tabIndex={0} aria-label="Report and provenance" className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all rounded border p-3">{JSON.stringify(e.data,null,2)}</pre></details></div>)}</div>}
        <ul aria-label="Execution milestones" className="space-y-1 text-sm">
          {events.filter(e=>Object.hasOwn(milestones,e.type)).map(e=><li key={e.seq}>{milestones[e.type]}</li>)}
        </ul>
        <details><summary className="font-semibold">Execution events</summary>
          <ol tabIndex={0} className="mt-2 max-h-80 space-y-2 overflow-auto text-sm" aria-label="Execution events">
            {events.map(e=><li key={e.seq} className="border-t py-2"><time className="text-muted-foreground" dateTime={e.at}>{e.at.slice(11,19)} UTC</time>{" · "}{words(e.type)}
              {typeof e.data.name==="string"&&" · "+words(e.data.name)}{typeof e.data.error==="string"&&" · "+explain(e.data.error)}</li>)}
          </ol>
        </details>
      </>}
    </section>}
  </div>;
}

const milestones:Record<string,string>={
  service_discovered:"Trusted services discovered",policy_checked:"Spending authority checked",quote_received:"Quote received",
  purchase_authorized:"Service selected and purchase authorized",payment_submitted:"Payment submitted",payment_confirmed:"Payment confirmed",
  delivery_pending:"Delivery pending",resource_delivered:"Resource delivered",task_completed:"Analysis completed",
};
function FinancialReport({evidence}:{evidence:Record<string,unknown>}) {
  if(evidence.service!=="turnspike.qusdc-activity.v1") return null;
  const data=evidence.data as {decimals:number;incoming:{totalBase:string};outgoing:{totalBase:string};netBase:string;
    mint:{totalBase:string};burn:{totalBase:string};fromBlock:number;toBlock:number;uniqueCounterparties:number;distinctTransactionCount:number};
  const provenance=evidence.provenance as {snapshotBlockHash:string;transferEventCount?:number;topCounterparties?:{address:string}[]};
  const settlement=evidence.settlement as {blockNumber?:number}|undefined;
  const amount=(value:string)=>units(value,data.decimals)+" QUSDC";
  return <div className="mt-3 rounded border p-3 text-sm">
    <dl className="grid gap-3 sm:grid-cols-3">
      {[
        ["Inflows",amount(data.incoming.totalBase)],["Outflows",amount(data.outgoing.totalBase)],["Net movement",amount(data.netBase)],
        ["Minted to wallet",amount(data.mint.totalBase)],["Burned from wallet",amount(data.burn.totalBase)],
        ["Transfer events",provenance?.transferEventCount??"Unavailable in this record"],["Transactions",data.distinctTransactionCount],
        ["Unique counterparties",data.uniqueCounterparties],["Block coverage",data.fromBlock+"–"+data.toBlock],
        ["Report snapshot block",data.toBlock],["Settlement block",settlement?.blockNumber??"Unavailable in this record"],
      ].map(([label,value])=><div key={label}><dt>{label}</dt><dd className="font-mono">{value}</dd></div>)}
    </dl>
    {!!provenance?.topCounterparties?.length&&<p className="mt-3 break-all">Top counterparties {provenance.topCounterparties.map(peer=>peer.address).join(", ")}</p>}
    {provenance&&<p className="mt-3 break-all">RPC snapshot <code>{provenance.snapshotBlockHash}</code></p>}
  </div>;
}
