import { randomBytes, randomUUID } from "node:crypto";
import { getAddress, verifyMessage } from "ethers";
import { z } from "zod";
import type Database from "better-sqlite3";
import { qieName,readQie } from "./qie-public";
import type { Service } from "./registry";

const field=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/);
const properties=z.record(field,z.object({type:z.enum(["integer","boolean","string","null"])}).strict());
const definition=z.object({
  slug:z.string().regex(/^[a-z][a-z0-9-]{2,43}$/), name:z.string().trim().min(3).max(80),
  description:z.string().trim().min(3).max(160), merchantName:z.string().trim().min(2).max(80),
  merchant:z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform(x=>getAddress(x.toLowerCase())),
  endpoint:z.string().url().max(300), method:z.literal("GET"), priceBase:z.number().int().min(1).max(1_000_000_000),
  category:z.enum(["finance","network","data"]), limitations:z.string().trim().min(3).max(500),
  chainId:z.number().int().positive(), resourceId:z.string().regex(/^[A-Za-z0-9_./?&=-]{1,160}$/),
  output:properties.refine(x=>Object.keys(x).length>0&&Object.keys(x).length<=12),
  qieId:qieName.optional(),
  documentation:z.string().url().max(300).optional(),
}).strict();
type Definition=z.infer<typeof definition>;
type Status="pending ownership verification"|"pending review"|"approved"|"published"|"rejected"|"suspended";
type Identity={name:string;address:string|null;chainId:1990;source:string;checkedAt:string;status:"matched"|"mismatch"|"unresolved"|"unavailable"};
type Registration={identity?:Identity;id:string; definition:Definition; status:Status; nonce:string; expires:number; walletAt:string|null; walletSignature?:string; endpointAt:string|null};
const verificationPath=(id:string)=>"/.well-known/turnspike/"+id;
function publicUrl(value:string, pathRequired=false) {
  const url=new URL(value);
  if(url.protocol!=="https:" || url.username || url.password || url.hash || url.search || url.port ||
    !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(url.hostname) ||
    /\.(localhost|local|internal|test|invalid|onion)$/i.test(url.hostname) ||
    (pathRequired&&!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(url.pathname))) throw new Error("invalid_endpoint");
  return url;
}
export class Catalog {
  constructor(private db:Database.Database,private domain:string, private readonly fixtureLoopback=false) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS catalog_registration(id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, record TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS catalog_history(seq INTEGER PRIMARY KEY, id TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL, note TEXT);
    `);
  }
  get(id:string):Registration {
    const row=this.db.prepare<[string],{record:string}>("SELECT record FROM catalog_registration WHERE id=?").get(id);
    if(!row) throw new Error("registration_unknown");
    return JSON.parse(String(row.record));
  }
  private all() {return this.db.prepare<[],{record:string}>("SELECT record FROM catalog_registration ORDER BY slug").all().map(row=>JSON.parse(String(row.record)) as Registration);}
  private update(id:string, action:string, fn:(row:Registration)=>void, note?:string) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row=this.get(id);
      fn(row);
      this.db.prepare("UPDATE catalog_registration SET record=? WHERE id=?").run(JSON.stringify(row),id);
      this.audit(id,action,note);
      this.db.exec("COMMIT");
      return row;
    } catch(e){this.db.exec("ROLLBACK");throw e;}
  }
  private audit(id:string,action:string,note?:string) {
    this.db.prepare("INSERT INTO catalog_history(id,action,at,note) VALUES(?,?,?,?)").run(id,action,new Date().toISOString(),note??null);
  }
  challenge(row:Registration) {
    return ["Turnspike merchant wallet control", "Domain: "+this.domain, "Registration: "+row.id,
      "Chain: "+row.definition.chainId,"Wallet: "+row.definition.merchant,"Nonce: "+row.nonce,
      "Expires: "+new Date(row.expires).toISOString(),"Definition: "+JSON.stringify(row.definition)].join("\n");
  }
  submit(input:unknown) {
    const d=definition.parse(input);
    if(d.merchant==="0x0000000000000000000000000000000000000000") throw new Error("invalid_merchant");
    const endpoint=new URL(d.endpoint);
    const localFixture=this.fixtureLoopback && d.chainId===31337 && endpoint.protocol==="http:" && endpoint.hostname==="127.0.0.1" &&
      !endpoint.username && !endpoint.password && !endpoint.hash && !endpoint.search && /^\/[A-Za-z0-9_-]+$/.test(endpoint.pathname);
    if(!localFixture) publicUrl(d.endpoint,true);
    if(d.documentation) publicUrl(d.documentation);
    const row:Registration={id:randomUUID(),definition:d,status:"pending ownership verification",
      nonce:randomBytes(24).toString("hex"),expires:Date.now()+15*60_000,walletAt:null,endpointAt:null};
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const {count}=this.db.prepare("SELECT COUNT(*) count FROM catalog_registration").get() as {count:number};
      if(count>=2000) throw new Error("catalog_capacity");
      if(this.db.prepare("SELECT id FROM catalog_registration WHERE slug=?").get(d.slug)) throw new Error("duplicate_registration");
      this.db.prepare("INSERT INTO catalog_registration VALUES(?,?,?)").run(row.id,d.slug,JSON.stringify(row));
      this.audit(row.id,"submitted");
      this.db.exec("COMMIT");
    } catch(e){this.db.exec("ROLLBACK");throw e;}
    return {id:row.id,challenge:this.challenge(row),endpointPath:verificationPath(row.id),endpointToken:row.nonce};
  }
  wallet(id:string, signature:string) {
    return this.update(id,"wallet_verified",row=>{
      if(row.walletAt || row.status!=="pending ownership verification" || row.expires<=Date.now()) throw new Error("challenge_unavailable");
      if(verifyMessage(this.challenge(row),signature)!==row.definition.merchant) throw new Error("wallet_mismatch");
      row.walletAt=new Date().toISOString();
      row.walletSignature=signature;
    });
  }
  endpoint(id:string, observed:string) {
    return this.update(id,"endpoint_attested",row=>{
      if(!row.walletAt || row.status!=="pending ownership verification" || observed!==row.nonce) throw new Error("endpoint_evidence_mismatch");
      row.endpointAt=new Date().toISOString();
      row.status="pending review";
    }, "Operator recorded endpoint challenge match");
  }
  transition(id:string, status:"approved"|"published"|"rejected"|"suspended", note:string) {
    if(note.trim().length<5 || note.length>500) throw new Error("review_note_required");
    return this.update(id,status,row=>{
      const allowed={approved:["pending review"],published:["approved"],rejected:["pending ownership verification","pending review","approved"],suspended:["published"]};
      if(!allowed[status].includes(row.status)) throw new Error("invalid_transition");
      row.status=status;
    },note);
  }
  async verifyIdentity(id:string,lookup:typeof readQie=readQie){
    const row=this.get(id);
    const name=row.definition.qieId;
    if(!name || !row.walletAt || row.definition.chainId!==1990) throw new Error("identity_requires_verified_mainnet_wallet");
    const result=await lookup("qie_resolve_name",{name}).catch(()=>null);
    const address=result?.status==="resolved"?result.address:null;
    const status=address ? address.toLowerCase()===row.definition.merchant.toLowerCase()?"matched":"mismatch":
      result?.status==="unresolved"?"unresolved":"unavailable";
    return this.update(id,"identity_"+status,current=>{
      current.identity={name,address,chainId:1990,source:"Official QIE Wallet MCP",checkedAt:new Date().toISOString(),status};
    }).identity;
  }
  private identity(row:Registration) {
    if(!row.identity) return row.definition.qieId?{name:row.definition.qieId,status:"awaiting_verification"}:undefined;
    const stale=Date.now()-Date.parse(row.identity.checkedAt)>86400000;
    return {...row.identity,status:stale && row.identity.status==="matched"?"stale":row.identity.status};
  }
  review(id:string) {
    const row=this.get(id);
    return {...row,identity:this.identity(row),walletChallenge:this.challenge(row),verificationUrl:new URL(verificationPath(id),row.definition.endpoint).href,
      history:this.db.prepare("SELECT action,at,note FROM catalog_history WHERE id=? ORDER BY seq").all(id)};
  }
  published() {
    return this.all().filter(r=>r.status==="published").map(r=>({
      ...r.definition,identity:this.identity(r),id:"merchant."+r.definition.slug,walletVerified:!!r.walletAt,endpointVerified:!!r.endpointAt
    }));
  }
  validateOutput(service:Service, raw:unknown) {
    if(!service.id.startsWith("merchant.")) return;
    const entry=this.all().find(row=>"merchant."+row.definition.slug===service.id);
    if(!entry || !raw || typeof raw!=="object" || Array.isArray(raw)) throw new Error("invalid_merchant_output");
    const data=raw as Record<string,unknown>;
    for(const [key,{type}] of Object.entries(entry.definition.output)) {
      const value=data[key];
      if(!Object.hasOwn(data,key) || !(type==="integer"?Number.isSafeInteger(value):type==="null"?value===null:typeof value===type)) throw new Error("invalid_merchant_output");
    }
  }
  permits(service:Service,chainId:number) {
    if(!service.id.startsWith("merchant.")) return true;
    return this.published().some(d=>d.id===service.id && d.chainId===chainId && d.merchant===service.merchant &&
      d.priceBase===service.priceBase && d.resourceId===service.resourceId && service.kind==="custom" &&
      service.origin+service.path===d.endpoint && service.responseKeys?.every(k=>Object.hasOwn(d.output,k)));
  }
}
