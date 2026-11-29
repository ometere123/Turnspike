import { existsSync,readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { join } from "node:path";
import { FileJournal } from "../../../packages/client/src";
import { fixture } from "./fixture";
import { DEFAULT_MODEL,openAI } from "../src/model";
import { root } from "../src/registry";
import { paymentRuntime } from "../src/payments";
import { State,limits } from "../src/state";
import { sha,workspace } from "../src/workspace";

async function main(){
  if(process.env.PHASE05_LIVE!=="one-browser-run") throw new Error("live_confirmation_required");
  const origin=process.env.WORKSPACE_TEST_ORIGIN!;
  const grant=process.env.PHASE05_LIVE_GRANT!;
  const phase=Number(process.env.PHASE05_LIVE_PHASE);
  if(![5,505,506,507].includes(phase)) throw new Error("invalid_live_phase");
  const grantId="phase"+phase+"-live";
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || !/^[0-9a-f]{64}$/.test(grant)) throw new Error("invalid_live_harness_config");
  const env=parseEnv(readFileSync(join(root,".env"),"utf8"));
  const directory=env.AGENT_STATE_DIR || join(root,".agent-state");
  const ledger=join(directory,"agent.sqlite");
  if(!existsSync(ledger)||!env.OPENAI_API_KEY?.trim()) throw new Error("existing_live_ledger_and_key_required");
  const preflight=new State(ledger);
  const before=preflight.balance().accountedMicroUsd;
  preflight.db.close();
  const state=new State(ledger,{...limits,live:Math.min(limits.live,phase>=506?6338:before+5000),task:5000,output:400});
  state.db.exec("CREATE TABLE IF NOT EXISTS live_acceptance (phase INTEGER PRIMARY KEY)");
  if(state.db.prepare("SELECT phase FROM live_acceptance WHERE phase=?").get(phase)) throw new Error("live_acceptance_consumed");
  if(phase===507 && !state.db.prepare("SELECT phase FROM live_acceptance WHERE phase=506").get()) throw new Error("first_attempt_required");
  const local=await fixture({minimumHead:phase>=506?99:undefined});
  const runtime=paymentRuntime(local.config,local.agent.privateKey,state,new FileJournal(join(directory,"phase"+phase+"-local-journal.json")));
  let selectedRun:string|undefined;
  const call=openAI(env.OPENAI_API_KEY.trim());
  const {app,cancel}=workspace({state,origin, model:DEFAULT_MODEL,live:true,enabled:()=>true,
    call:async (request,signal)=>{
      if(!selectedRun){
        state.db.prepare("INSERT INTO live_acceptance VALUES (?)").run(phase);
        selectedRun=(state.db.prepare("SELECT run FROM workspace_runs WHERE grantId=? ORDER BY created DESC LIMIT 1").get(grantId) as {run:string}).run;
      }
      const current=state.run(selectedRun);
      if(current?.status!=="running") throw new Error("live_acceptance_consumed");
      return call(request,signal);
    },
    grants:[{id:grantId,hash:sha(grant),label:"Project-operated local acceptance",mode:"project",dailyRuns:1,
      runtime,fingerprint:sha(JSON.stringify(runtime.config))}]});
  app.listen(Number(process.env.WORKSPACE_TEST_PORT),"127.0.0.1");
  const stop=async()=>{cancel();runtime.close();await local.stop();state.db.close();};
  process.once("SIGTERM",()=>void stop());process.once("SIGINT",()=>void stop());
}
main().catch(e=>{console.error("live_acceptance_start_failed",e?.code??e?.message);process.exitCode=1;});
