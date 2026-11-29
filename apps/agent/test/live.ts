// Explicit, single-task live verification. This file is never executed by test discovery.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { createHash } from "node:crypto";
import { FileJournal } from "../../../packages/client/src";
import { fixture } from "./fixture";
import { DEFAULT_MODEL, modelId, openAI } from "../src/model";
import { errorCode, paymentRuntime } from "../src/payments";
import { root } from "../src/registry";
import { runAgent } from "../src/runner";
import { State } from "../src/state";

async function main() {
  if (!process.argv.includes("--live") || !process.argv.includes("--billing-confirmed")) throw new Error("live_confirmation_required");
  const env = parseEnv(readFileSync(join(root,".env"),"utf8"));
  if (!env.OPENAI_API_KEY?.trim()) throw new Error("openai_key_missing");
  const model = modelId(process.env.OPENAI_MODEL || env.OPENAI_MODEL || DEFAULT_MODEL);
  const folder = join(root,".agent-state");
  mkdirSync(folder,{recursive:true,mode:0o700});
  const state = new State(join(folder,"agent.sqlite"));
  if (state.balance().liveRemainingMicroUsd < 1000) throw new Error("model_budget_exhausted");
  const local = await fixture();
  const runtime = paymentRuntime(local.config,local.agent.privateKey,state,new FileJournal(join(folder,"journal.json")));
  const print = (value:unknown) => console.log(JSON.stringify(value));
  try {
    const before = BigInt((await local.vault.account(local.config.owner)).balance);
    const result = await runAgent({state,model,budget:2000,configFingerprint:createHash("sha256").update(JSON.stringify(runtime.config)).digest("hex"),
      objective:"Analyze recent QUSDC transfer activity for wallet "+local.target+". Use a narrow block window covering at least 100 blocks if you need data. Summarize inflow, outflow, net movement and mint activity, with the observed block range. This is a local test chain.",
      call:openAI(env.OPENAI_API_KEY.trim()),executor:runtime.executor,live:true,emit:print});
    const debited = before - BigInt((await local.vault.account(local.config.owner)).balance);
    print({result,localChainId:31337,debitedBase:debited.toString()});
    if (result.status !== "completed" || debited !== 2000n || !result.purchases.some(p=>p.status==="delivered")) process.exitCode=1;
  } finally { runtime.close(); await local.stop(); state.db.close(); }
}
if (require.main===module) main().catch(e=>{console.log(JSON.stringify({error:errorCode(e)}));process.exitCode=1;});
