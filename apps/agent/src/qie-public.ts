import {z} from "zod";
import {formatEther} from "ethers";

export const QIE_MCP="https://mcp.qie.digital/mcp";
export const qieName=z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.qie$/);
const address=z.string().regex(/^0x[a-f0-9]{40}$/i).transform(s=>s.toLowerCase());
export const qieArgs={
  qie_resolve_name:z.object({name:qieName}).strict(),
  qie_get_balances:z.object({address}).strict(),
};
type ReadTool=keyof typeof qieArgs;
const version="2025-03-26";
const object=z.record(z.string(),z.unknown());
let nextRequest=0;
async function body(response:Response){
  const reader=response.body?.getReader();
  if(!reader) throw new Error("qie_mcp_unavailable");
  const chunks:Uint8Array[]=[];
  let size=0;
  try {
    for(;;){
      const r=await reader.read();
      if(r.done) break;
      size+=r.value.length;
      if(size>16384) throw new Error("qie_mcp_response_limit");
      chunks.push(r.value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { await reader.cancel().catch(()=>{}); }
}
export async function readQie(name:ReadTool,input:unknown,signal?:AbortSignal,transport:typeof fetch=fetch){
  if(!Object.hasOwn(qieArgs,name)) throw new Error("unsupported_qie_tool");
  const args=qieArgs[name].parse(input);
  const now=Date.now();
  if(now<nextRequest) throw new Error("qie_mcp_rate_limited");
  nextRequest=now+1000;
  const deadline=AbortSignal.timeout(18000);
  const requestSignal=signal?AbortSignal.any([signal,deadline]):deadline;
  let session:string|undefined;
  async function rpc(method:string,params:unknown,id?:number){
    const response=await transport(QIE_MCP,{method:"POST",redirect:"error",signal:requestSignal,
      headers:{Accept:"application/json, text/event-stream","Content-Type":"application/json",...(session?{"Mcp-Session-Id":session,"MCP-Protocol-Version":version}:{})},
      body:JSON.stringify({jsonrpc:"2.0",method,params,...(id===undefined?{}:{id})})});
    if(!response.ok){await response.body?.cancel();throw new Error(response.status===429?"qie_mcp_rate_limited":"qie_mcp_unavailable");}
    if(id===undefined){await response.body?.cancel();return {};}
    const candidate=response.headers.get("mcp-session-id");
    if(candidate && /^[\x21-\x7e]{1,256}$/.test(candidate)) session=candidate;
    const raw=await body(response);
    const messages=response.headers.get("content-type")?.includes("text/event-stream")?
      raw.split(/\r?\n\r?\n/).map(frame=>frame.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>l.slice(5).trimStart()).join("\n")).filter(Boolean):[raw];
    for(const message of messages){
      const value=object.parse(JSON.parse(message));
      if(value.id===id&&value.jsonrpc==="2.0"&&!value.error) return object.parse(value.result);
    }
    throw new Error("qie_mcp_invalid_response");
  }
  try{
    const init=await rpc("initialize",{protocolVersion:version,capabilities:{},clientInfo:{name:"Turnspike",version:"0.1"}},1);
    if(init.protocolVersion!==version) throw new Error("qie_mcp_invalid_response");
    await rpc("notifications/initialized",{});
    const result=await rpc("tools/call",{name,arguments:{...args,network:"mainnet",...(name==="qie_get_balances"?{include_tokens:false}:{})}},2);
    if(result.isError) throw new Error("qie_mcp_unavailable");
    const data=object.parse(result.structuredContent);
    if(data.chainId!==1990||data.network!=="mainnet") throw new Error("qie_mcp_wrong_network");
    const source={source:"Official QIE Wallet MCP",chainId:1990,network:"mainnet" as const};
    if(name==="qie_resolve_name"&&"name" in args){
      if(data.name!==args.name) throw new Error("qie_mcp_invalid_response");
      if(data.status==="unresolved") return {...source,status:"unavailable",name:args.name,address:null};
      if(data.status!=="ok") throw new Error("qie_mcp_invalid_response");
      const resolved=address.nullable().parse(data.address);
      return {...source,status:resolved?"resolved":"unresolved",name:args.name,address:resolved};
    }
    if(!("address" in args)||data.status!=="ok"||address.parse(data.address)!==args.address) throw new Error("qie_mcp_invalid_response");
    const native=z.object({symbol:z.literal("QIE"),decimals:z.literal(18),wei:z.string().regex(/^\d{1,78}$/)}).parse(data.native);
    return {...source,status:"ok",address:args.address,wei:native.wei,qie:formatEther(native.wei)};
  }catch(e){
    if(e instanceof Error && /^qie_mcp_[a-z_]+$/.test(e.message)) throw e;
    throw new Error("qie_mcp_unavailable");
  }
}
