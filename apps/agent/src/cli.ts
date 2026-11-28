import { createHash } from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { Wallet } from "ethers";
import { FileJournal } from "../../../packages/client/src";
import { DEFAULT_MODEL, modelId, openAI } from "./model";
import { errorCode, paymentRuntime } from "./payments";
import { configFrom, root } from "./registry";
import { runAgent, summarizeDelivered } from "./runner";
import { limits, State, type Limits } from "./state";

const print = (event:unknown) => process.stdout.write(JSON.stringify(event)+"\n");
async function main() {
  const {values,positionals} = parseArgs({
    allowPositionals:true,
    options:{
      config:{type:"string"}, objective:{type:"string"}, "budget-base":{type:"string"},
      live:{type:"boolean"}, "billing-confirmed":{type:"boolean"}, run:{type:"string"}, purchase:{type:"string"},
    },
  });
  const command = positionals[0] ?? "help";
  if (command === "help") {
    print({commands:["run --live --billing-confirmed --config FILE --objective TEXT [--budget-base UNITS]",
      "recover --config FILE --run UUID --purchase KEY","summarize --live --billing-confirmed --run UUID","events --run UUID","budget"]});
    return;
  }
  const env = parseEnv(readFileSync(join(root,".env"),"utf8"));
  const setting = (name:string) => process.env[name] ?? env[name];
  const policy: Limits = {...limits};
  for (const key of Object.keys(limits) as (keyof Limits)[]) {
    const value = setting("AGENT_LIMIT_"+key.toUpperCase());
    if (value !== undefined && value !== "") policy[key] = /^\d+$/.test(value) ? Number(value) : NaN;
  }
  const directory = join(root,".agent-state");
  mkdirSync(directory,{recursive:true,mode:0o700});
  const state = new State(join(directory,"agent.sqlite"),policy);
  try {
    if (command === "budget") { print(state.balance()); return; }
    if (command === "events") {
      if (!values.run) throw new Error("run_required");
      let after = 0;
      for (;;) {
        const page = state.events(values.run,after);
        if (!page.length) break;
        page.forEach(print); after = page.at(-1)!.seq;
      }
      return;
    }
    if (command !== "run" && command !== "recover" && command !== "summarize") throw new Error("unknown_command");
    if (command !== "recover" && (!values.live || !values["billing-confirmed"])) throw new Error("explicit_live_and_billing_confirmation_required");
    // Read the API key only from the root file. Never export it to process.env or child processes.
    const key = env.OPENAI_API_KEY?.trim();
    if (command === "summarize") {
      if (!key || !values.run) throw new Error("summary_configuration_required");
      print(await summarizeDelivered(state,values.run,openAI(key),print));
      return;
    }
    const model = modelId(setting("OPENAI_MODEL") || DEFAULT_MODEL);
    if (command === "run" && (!key || !values.objective)) throw new Error("openai_key_or_objective_missing");
    const keystore = setting("AGENT_KEYSTORE");
    const password = setting("AGENT_KEYSTORE_PASSWORD");
    if (!keystore || password === undefined || !values.config) throw new Error("wallet_configuration_required");
    const raw = JSON.parse(readFileSync(values.config,"utf8"));
    const config = configFrom(raw);
    const identity = createHash("sha256").update(JSON.stringify(config)).digest("hex");
    const budget = values["budget-base"] === undefined ? config.budgetBase : Number(values["budget-base"]);
    if (!Number.isSafeInteger(budget) || budget<0 || budget>config.budgetBase) throw new Error("invalid_task_budget");
    const wallet = await Wallet.fromEncryptedJson(readFileSync(keystore,"utf8"),password);
    const runtime = paymentRuntime(config,wallet.privateKey,state,new FileJournal(join(directory,"journal.json")));
    const cancel = new AbortController();
    const onInterrupt = () => cancel.abort();
    process.on("SIGINT",onInterrupt);
    process.on("SIGTERM",onInterrupt);
    try {
      if (command === "recover") {
        if (!values.run || !values.purchase || state.run(values.run)?.config !== identity) throw new Error("recovery_configuration_mismatch");
        const release = state.acquire();
        try {
          const execute = runtime.executor(values.run,AbortSignal.any([cancel.signal,AbortSignal.timeout(policy.duration)]),print);
          print(await execute("resume_purchase",JSON.stringify({key:values.purchase})));
        } finally { release(); }
      } else {
        const result = await runAgent({state,objective:values.objective!,model,budget,configFingerprint:identity,call:openAI(key!),
          executor:runtime.executor,live:true,signal:cancel.signal,emit:print});
        print(result);
        if (result.status !== "completed") process.exitCode = 1;
      }
    } finally {
      runtime.close();
      process.removeListener("SIGINT",onInterrupt);
      process.removeListener("SIGTERM",onInterrupt);
    }
  } finally { state.db.close(); }
}
if (require.main === module) main().catch(e=>{ print({error:errorCode(e)}); process.exitCode=1; });
