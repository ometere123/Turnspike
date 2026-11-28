import {once} from "node:events";
import {expect,it} from "vitest";
import {workspace,sha,type Grant} from "../src/workspace";
import {State} from "../src/state";
import {DEFAULT_MODEL} from "../src/model";

it("rejects revoked and expired grants and untrusted browser origins before private handlers",async()=>{
  const state=new State(":memory:");
  const base={label:"fixture",mode:"operator",dailyRuns:1,fingerprint:"fixture",runtime:{} as Grant["runtime"]} as const;
  const token=(id:string)=>"offline-grant-fixture-"+id+"-0000000000000000";
  const grants=[{...base,id:"expired",hash:sha(token("expired")),expiresAt:Date.now()-1000},
    {...base,id:"revoked",hash:sha(token("revoked")),revoked:()=>true}];
  const {app}=workspace({state,grants,origin:"https://trusted.example",model:DEFAULT_MODEL,
    call:async()=>{throw new Error("model_must_not_be_called");},live:false,enabled:()=>true});
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  try{
    const url="http://127.0.0.1:"+(server.address() as {port:number}).port+"/v1/agent/config";
    for(const id of ["expired","revoked"]) expect((await fetch(url,{headers:{Authorization:"Bearer "+token(id)}})).status).toBe(401);
    expect((await fetch(url,{headers:{Origin:"https://foreign.example"}})).status).toBe(403);
  }finally{server.close();server.closeAllConnections();state.db.close();}
});
