"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import { repoFile } from "@/lib/config";
import { builtins,catalogApi,formatBase,type CatalogService } from "@/lib/catalog";

export function Directory({id}:{id?:string}) {
  const [services,setServices]=useState(builtins);
  const [status,setStatus]=useState(catalogApi?"Loading approved merchant registrations…":"Merchant catalog server is unavailable.");
  const [filter,setFilter]=useState("");
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    if(!catalogApi) return;
    const controller=new AbortController();
    fetch(catalogApi+"/v1/catalog",{cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(7000)])})
      .then(async response=>{if(!response.ok) throw new Error();return response.json();})
      .then(data=>{setServices([...builtins,...data.services]);setStatus("");})
      .catch(()=>{if(!controller.signal.aborted)setStatus("Merchant catalog server is unavailable.");});
    return ()=>controller.abort();
  },[]);
  if(!id) return <div className="container py-12">
    <h1 className="h-section">Service directory</h1>
    <p className="lead mt-4">Find APIs that accept Turnspike payments. Check the live quote and authorize the merchant separately before spending.</p>
    <Link className="mt-4 inline-block underline" href="/merchant">Register a service</Link>
    <label className="mt-6 block" htmlFor="catalog-filter">Filter by category</label>
    <select className="mt-2 rounded border bg-background p-2" id="catalog-filter" value={filter} onChange={e=>setFilter(e.target.value)}>
      <option value="">All categories</option><option value="finance">Finance</option><option value="network">Network</option><option value="data">Data</option>
    </select>
    <p role="status" className="mt-3 text-sm">{status}</p>
    <ul className="mt-5 grid gap-4 md:grid-cols-3">{services.filter(s=>!filter||s.category===filter).map(s=><li key={s.id} className="min-w-0 rounded-lg border bg-card p-5">
      <h2 className="h-card"><Link className="underline" href={"/services/"+s.id}>{s.name}</Link></h2>
      <p className="mt-2">{s.description}</p><p className="mt-3 text-sm">{s.merchantName}{s.identity?.status==="matched"?" · "+s.identity.name:""} · {formatBase(s.priceBase)} QUSDC</p>
    </li>)}</ul>
  </div>;
  const service=services.find(s=>s.id===id);
  if(!service) return <div className="container py-12"><h1 className="h-section">Service details</h1><p role="status">{status||"This service is not published."}</p><Link href="/services">Return to directory</Link></div>;
  const exampleEndpoint=service.endpoint.replace("{address}",service.merchant);
  const sample=service.id==="turnspike.qusdc-activity.v1"
    ? {schemaVersion:"1.0.0",decimals:6,incoming:{count:2,totalBase:"625000"},outgoing:{count:1,totalBase:"50000"},netBase:"575000"}
    : service.id==="turnspike.block.v1"?{chainId:service.chainId,blockNumber:10,timestamp:1700000000,txCount:2}
    : service.id==="turnspike.address.v1"?{chainId:service.chainId,address:service.merchant,atBlock:10,qieWei:"0",qusdcBaseUnits:"0",isContract:false}
    : Object.fromEntries(Object.entries(service.output).map(([key,shape])=>[key,
      shape?.type==="integer"?0:shape?.type==="boolean"?false:shape?.type==="string"?"0":null]));
  const example="const result = await client.fetch("+JSON.stringify(exampleEndpoint)+");";
  async function copy(value:string) {
    try { await navigator.clipboard.writeText(value);setNotice("Copied."); } catch {setNotice("Clipboard unavailable. Select the text to copy it.");}
  }
  return <div className="container max-w-4xl space-y-4 py-8">
    <Link className="underline" href="/services">Service directory</Link>
    <h1 className="h-section">{service.name}</h1><p className="lead">{service.description}</p>
    <dl className="grid gap-3 rounded-lg border p-5 sm:grid-cols-2">
      <div><dt>Service identifier</dt><dd className="break-all">{service.id}</dd></div>
      <div><dt>Merchant</dt><dd>{service.merchantName}</dd></div>
      {service.identity&&<div><dt>QIE ID</dt><dd>{service.identity.name} · {service.identity.status==="matched"?"Receiving wallet matched":service.identity.status.replaceAll("_"," ")}</dd></div>}
      <div><dt>Receiving wallet</dt><dd className="break-all">{service.merchant}</dd></div>
      <div><dt>Ownership</dt><dd>{service.walletVerified&&service.endpointVerified?"Wallet signature verified · endpoint attested by operator":"Project-operated service"}</dd></div>
      <div><dt>Catalog price</dt><dd>{formatBase(service.priceBase)} QUSDC · Live quote required</dd></div>
      <div><dt>Chain</dt><dd>{/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(service.endpoint).hostname)?"Local gateway · chain ":"Chain "}{service.chainId}</dd></div>
      <div className="sm:col-span-2"><dt>Endpoint</dt><dd className="break-all">{service.method} {service.endpoint}</dd></div>
    </dl>
    <p>{service.limitations} Live availability has not been checked by this directory.</p>
    <details><summary>Required parameters and response schema</summary><pre tabIndex={0} className="overflow-auto rounded border p-3">{JSON.stringify({input:service.input??{},output:service.output},null,2)}</pre></details>
    <details><summary>Example response fields</summary>
      <p className="mt-1 text-sm">Illustrative response excerpt. Values depend on the requested resource.</p>
      <pre tabIndex={0} className="overflow-auto rounded border p-3">{JSON.stringify(sample,null,2)}</pre>
      {service.id==="turnspike.qusdc-activity.v1"&&<a className="underline" href={repoFile("docs/qusdc-activity.service.json")}>Full activity report contract</a>}
    </details>
    <h2 className="h-card">Use through the SDK</h2>
    <p>Configure a Turnspike client for chain {service.chainId}, then authorize the receiving address in the owner console and request a validated quote before purchase.</p>
    <pre tabIndex={0} className="overflow-auto whitespace-pre-wrap break-all rounded border p-3">{example}</pre>
    <div className="flex flex-wrap gap-3">
      <button className="underline" onClick={()=>void copy(service.id)}>Copy service identifier</button>
      <button className="underline" onClick={()=>void copy(example)}>Copy integration example</button>
      <Link className="underline" href="/developers">Developer documentation</Link>
      <Link className="underline" href={"/playground?objective="+encodeURIComponent("Assess whether "+service.id+" would help with this task: ")}>Open Agent Workspace</Link>
      <Link className="underline" href={"/app?merchant="+encodeURIComponent(service.merchant)+"#merchants"}>Inspect merchant authorization</Link>
      {service.documentation&&<a className="underline" href={service.documentation} rel="noreferrer">Merchant documentation</a>}
    </div>
    <p role="status">{notice}</p>
  </div>;
}
