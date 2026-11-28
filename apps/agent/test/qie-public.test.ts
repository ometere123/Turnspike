import {expect,it,vi} from "vitest";
import {Wallet} from "ethers";
import {Catalog} from "../src/catalog";
import {State} from "../src/state";
import {QIE_MCP,readQie} from "../src/qie-public";

const wallet=Wallet.createRandom();
const match={source:"Official QIE Wallet MCP",chainId:1990,network:"mainnet",status:"resolved",name:"example.qie",address:wallet.address};
it("binds optional identity evidence to the signed merchant without replacing the wallet",async()=>{
  const state=new State(":memory:");
  try {
    const catalog=new Catalog(state.db,"https://example.com");
    const d={slug:"identity",name:"Identity test",description:"Fixture",merchantName:"Fixture",merchant:wallet.address,endpoint:"https://example.com/status",
      method:"GET",priceBase:1000,category:"data",limitations:"Fixture",chainId:1990,resourceId:"status",output:{count:{type:"integer"}},qieId:"example.qie"};
    const row=catalog.submit(d);
    expect(catalog.review(row.id).identity?.status).toBe("awaiting_verification");
    await expect(catalog.verifyIdentity(row.id)).rejects.toThrow("identity_requires_verified");
    catalog.wallet(row.id,await wallet.signMessage(row.challenge));
    const lookup=vi.fn().mockResolvedValue(match);
    expect((await catalog.verifyIdentity(row.id,lookup))?.status).toBe("matched");
    const clock=vi.spyOn(Date,"now").mockReturnValue(Date.now()+86401000);
    expect(catalog.review(row.id).identity?.status).toBe("stale");
    clock.mockRestore();
    lookup.mockResolvedValue({...match,address:Wallet.createRandom().address});
    expect((await catalog.verifyIdentity(row.id,lookup))?.status).toBe("mismatch");
    expect(catalog.review(row.id).definition.merchant).toBe(wallet.address);
    lookup.mockResolvedValue({...match,status:"unresolved",address:null});
    expect((await catalog.verifyIdentity(row.id,lookup))?.status).toBe("unresolved");
    lookup.mockRejectedValue(new Error("outage"));
    expect((await catalog.verifyIdentity(row.id,lookup))?.status).toBe("unavailable");
    const missing=catalog.submit({...d,slug:"without-identity",qieId:undefined});
    expect(catalog.review(missing.id).identity).toBeUndefined();
  } finally {state.db.close();}
});

it("pins the MCP endpoint and validates chain, rate and tool arguments",async()=>{
  const clock=vi.spyOn(Date,"now");
  let now=Date.now();
  clock.mockImplementation(()=>now);
  let result:unknown={...match,status:"ok"};
  const fetch=vi.fn(async (url,options)=>{
    expect(url).toBe(QIE_MCP);
    expect(options.redirect).toBe("error");
    const msg=JSON.parse(options.body);
    if(msg.method==="notifications/initialized") return new Response(null,{status:202});
    const value=msg.method==="initialize"?{protocolVersion:"2025-03-26"}:{structuredContent:result};
    if(msg.method==="tools/call") expect(msg.params.arguments.network).toBe("mainnet");
    return new Response("event: message\ndata: "+JSON.stringify({jsonrpc:"2.0",id:msg.id,result:value})+"\n\n",{headers:{"content-type":"text/event-stream"}});
  }) as unknown as typeof globalThis.fetch;
  try {
    await expect(readQie("qie_resolve_name",{name:"example.qie",url:"https://example.com"},undefined,fetch)).rejects.toThrow();
    await expect(readQie("qie_resolve_name",{name:"example.qie"},undefined,fetch)).resolves.toMatchObject({status:"resolved",chainId:1990});
    await expect(readQie("qie_resolve_name",{name:"example.qie"},undefined,fetch)).rejects.toThrow("qie_mcp_rate_limited");
    now+=1001;result={...match,chainId:31337};
    await expect(readQie("qie_resolve_name",{name:"example.qie"},undefined,fetch)).rejects.toThrow("qie_mcp_wrong_network");
    now+=1001;
    await expect(readQie("qie_resolve_name",{name:"example.qie"},undefined,async()=>new Response(null,{status:429}))).rejects.toThrow("qie_mcp_rate_limited");
  } finally {clock.mockRestore();}
});

it("advertises compact public reads only when enabled and preserves a no-spend outcome",async()=>{
  const {runAgent}=await import("../src/runner");
  const {DEFAULT_MODEL}=await import("../src/model");
  const state=new State(":memory:");
  try {
    for(const publicQie of [false,true]){
      const result=await runAgent({state,publicQie,objective:"Explain what the wallet console does.",model:DEFAULT_MODEL,budget:0,configFingerprint:"fixture",live:false,
        executor:()=>async()=>{throw new Error("No tool should execute");},
        call:async request=>{
          const selected=request.tools?.filter(tool=>tool.type==="function"&&tool.name.startsWith("qie_"))??[];
          expect(selected).toHaveLength(publicQie?2:0);
          expect(Buffer.byteLength(JSON.stringify(selected))).toBeLessThan(600);
          return {model:DEFAULT_MODEL,calls:[],text:"The console manages vault permissions.",usage:{input:100,output:10,cached:0,reasoning:0}};
        }});
      expect(result).toMatchObject({status:"completed",spending:{confirmedBase:0}});
    }
  } finally {state.db.close();}
});
