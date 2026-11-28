"use client";
import { useState,type FormEvent } from "react";
import { qieWalletInstall,signQieChallenge } from "@/lib/native-qie";
import { catalogApi,parseQusdc } from "@/lib/catalog";

type Challenge={merchant:string;chainId:number;qieId?:string;id:string;challenge:string;endpointPath:string;endpointToken:string};
async function post(path:string,body:unknown){
  if(!catalogApi) throw new Error("Registration server is unavailable.");
  const result=await fetch(catalogApi+"/v1/catalog/registrations"+path,{method:"POST",headers:{"Content-Type":"application/json"},
    redirect:"error",signal:AbortSignal.timeout(7000),body:JSON.stringify(body)});
  if(!result.ok) throw new Error(result.status===429?"Registration request limit reached. Retry in a minute.":"Request refused. Check the fields or signed challenge.");
  return result.json();
}
const fields=[["qieId","QIE ID (optional)"],["name","Service name"],["slug","Proposed slug"],["description","Description"],["merchantName","Merchant display name"],
  ["merchant","Receiving wallet"],["endpoint","HTTPS API endpoint"],["resourceId","Turnspike challenge resource ID"],["price","Catalog price in QUSDC"],
  ["chainId","Chain ID"],["limitations","Usage limitations"],["documentation","Documentation URL (optional)"]];
export function MerchantRegistration(){
  const [challenge,setChallenge]=useState<Challenge>();
  const [verified,setVerified]=useState(false);
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const data=Object.fromEntries(new FormData(e.currentTarget));
    const {price,output,documentation,chainId,qieId,...other}=data;
    setBusy(true);setStatus("");
    try {
      const priceBase=parseQusdc(String(price));
      if(!priceBase) throw new Error("Enter a positive QUSDC price with up to six decimal places.");
      let schema:unknown;
      try {schema=JSON.parse(String(output));} catch {throw new Error("Enter a JSON object describing response fields.");}
      const registered=await post("",{...other,method:"GET",priceBase,chainId:Number(chainId),output:schema,
        ...(documentation?{documentation}:{}),...(qieId?{qieId}:{})});
      setChallenge({...registered,merchant:String(other.merchant),chainId:Number(chainId),qieId:qieId?String(qieId):undefined});
    } catch(e){setStatus(e instanceof Error?e.message:"Registration failed.");} finally {setBusy(false);}
  }
  async function verify(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    await verifySignature(()=>Promise.resolve(new FormData(e.currentTarget).get("signature")));
  }
  async function verifySignature(get:()=>Promise<FormDataEntryValue|null>){
    setBusy(true);setStatus("");
    try {await post("/"+challenge!.id+"/wallet",{signature:await get()});setVerified(true);}
    catch(e){setStatus(e instanceof Error?e.message:"Verification failed.");} finally {setBusy(false);}
  }
  return <section className="max-w-2xl space-y-4">
    <h2 className="h-card">Register a paid API</h2>
    {!catalogApi&&<p role="status">Registration is unavailable until an operator connects the catalog server.</p>}
    {!challenge?<form className="grid gap-3" onSubmit={submit}>
      {fields.map(([name,label])=><label key={name}>{label}<input className="mt-1 block w-full rounded border bg-background p-2" name={name}
        defaultValue={name==="chainId"?"1990":undefined} maxLength={name==="limitations"?500:300} required={name!=="documentation"&&name!=="qieId"}/></label>)}
      <label>Category<select className="mt-1 block w-full rounded border bg-background p-2" name="category"><option value="finance">Finance</option><option value="network">Network</option><option value="data">Data</option></select></label>
      <p>Supported operation is a fixed GET route with no required request parameters.</p>
      <label>Output fields<textarea className="mt-1 block w-full rounded border bg-background p-2" name="output" rows={4} required placeholder={'{"count":{"type":"integer"}}'}/></label>
      <button className="rounded border bg-card p-2" disabled={!catalogApi||busy}>Submit for ownership verification</button>
    </form>:<div className="space-y-4">
      <p>Save registration <code className="break-all">{challenge.id}</code> for operator review.</p>
      {!verified&&<form onSubmit={verify} className="space-y-3">
        <label className="block">Sign this exact message with the receiving wallet (EIP-191 personal message).
          <textarea className="mt-1 block w-full rounded border bg-background p-2" readOnly rows={8} value={challenge.challenge}/></label>
        <label className="block">Wallet signature<input className="mt-1 block w-full rounded border bg-background p-2" name="signature" required pattern="0x[0-9a-fA-F]{130}"/></label>
        <button className="rounded border bg-card p-2" disabled={busy}>Verify wallet signature</button>
      </form>}
      {!verified&&<div className="flex flex-wrap gap-3">
        <button type="button" className="rounded border bg-card p-2" disabled={busy}
          onClick={()=>void verifySignature(()=>signQieChallenge(challenge.challenge,challenge.merchant,challenge.chainId))}>Sign with QIE Wallet</button>
        <a href={qieWalletInstall} className="self-center underline">Install QIE Wallet</a>
      </div>}
      {challenge.qieId&&<p>QIE ID {challenge.qieId} · Awaiting operator verification.</p>}
      {verified&&<p>Wallet ownership verified. Serve the exact token below as plain text from the registered endpoint’s origin. Give the registration ID to the operator for HTTPS verification and review.</p>}
      <p className="break-all">Path <code>{challenge.endpointPath}</code></p>
      <p className="break-all">Token <code>{challenge.endpointToken}</code></p>
    </div>}
    <p role="status">{status}</p>
  </section>;
}
