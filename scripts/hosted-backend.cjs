const { spawn } = require("node:child_process");
const { chmodSync, chownSync, lstatSync, mkdirSync, readdirSync } = require("node:fs");

const volume = "/data";
const database = volume + "/turnspike.sqlite";
const state = volume + "/agent";
const gatewayUid = 10001;
const agentUid = 10002;
process.umask(0o077);

// Keep the existing volume and file names so the official gateway retains its ledger and WAL.
// The gateway may create sidecars in /data while the agent can only traverse to its own directory.
mkdirSync(state, { recursive: true, mode: 0o700 });
if (!lstatSync(state).isDirectory()) throw new Error("invalid_agent_state_directory");
chownSync(state, agentUid, agentUid);
chmodSync(state, 0o700);
chownSync(volume, 0, gatewayUid);
chmodSync(volume, 0o771);
for (const file of readdirSync(volume, { withFileTypes: true })) {
  if (!file.isFile()) continue;
  const name = volume + "/" + file.name;
  const gatewayFile = [database, database + "-wal", database + "-shm", database + "-journal"].includes(name);
  chownSync(name, gatewayFile ? gatewayUid : 0, gatewayFile ? gatewayUid : 0);
  chmodSync(name, 0o600);
}
for (const name of [database, database + "-wal", database + "-shm", database + "-journal"]) {
  try { if (!lstatSync(name).isFile()) throw new Error("invalid_gateway_state_file"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

const gatewayNames = /^(?:RPC_URL_[12]|CHAIN_ID|QUSDC_ADDRESS|ALLOWANCE_ADDRESS|MERCHANT_ADDRESS|HMAC_SECRET(?:_PREVIOUS)?|CONFIRMATIONS|CHALLENGE_TTL_SECONDS|DATA_\w+|PRICE_\w+|OWN_ADDRESSES|ALLOWED_ORIGINS|PAYMENT_CHALLENGES_ENABLED|PAYMENT_CHALLENGE_HOLD_FILE|PAYMENT_PRIVATE_CHALLENGES|PAYMENT_CANARY_QUOTE_TOKEN|RECONCILE)$/;
const agentNames = /^(?:AGENT_\w+|OPENAI_API_KEY|OPENAI_MODEL)$/;
function environment(allowed) {
  return { NODE_ENV: "production", ...Object.fromEntries(Object.entries(process.env).filter(([name]) => allowed.test(name))) };
}
const children = new Set();
let stopping = false;
function stop(failed = false) {
  if (stopping) return;
  stopping = true;
  process.exitCode = failed ? 1 : 0;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => { for (const child of children) child.kill("SIGKILL"); }, 10_000).unref();
}
function start(entry, uid, env) {
  const child = spawn(process.execPath, ["--max-old-space-size=128", entry], { env, uid, gid: uid, stdio: ["ignore", "inherit", "inherit"] });
  children.add(child);
  child.once("error", () => { children.delete(child); stop(true); });
  child.once("exit", () => { children.delete(child); if (!stopping) stop(true); });
}
process.on("SIGTERM", () => stop());
process.on("SIGINT", () => stop());
start("dist/apps/gateway/src/server.js", gatewayUid, {
  ...environment(gatewayNames), DB_PATH: database, PORT: "8080", WORKSPACE_LOOPBACK_PORT: "8780",
});
start("dist-agent/apps/agent/src/workspace-main.js", agentUid, {
  ...environment(agentNames), AGENT_STATE_DIR: state, AGENT_PORT: "8780",
});
