import express from "express";
import { turnspike } from "@turnspike-qie/middleware";

function required(name) {
  if (!process.env[name]) throw new Error("Missing " + name);
  return process.env[name];
}
const app = express();
const paid = turnspike({
  rpcUrls: [required("RPC_URL")],
  chainId: Number(required("CHAIN_ID")),
  token: required("QUSDC_ADDRESS"),
  contract: required("ALLOWANCE_ADDRESS"),
  merchant: required("MERCHANT_ADDRESS"),
  hmacSecrets: [required("HMAC_SECRET")],
  dbPath: required("DB_PATH"),
  prices: { "/status-count": { priceBase: 1000, resourceId: "status-count" } },
});
const verificationId=process.env.TURNSPIKE_VERIFICATION_ID;
const verificationToken=process.env.TURNSPIKE_VERIFICATION_TOKEN;
if(verificationId || verificationToken) {
  if(!/^[0-9a-f-]{36}$/.test(verificationId??"") || !/^[0-9a-f]{48}$/.test(verificationToken??"")) {
    throw new Error("Invalid registration verification values");
  }
  app.get("/.well-known/turnspike/"+verificationId,(_req,res)=>res.type("text/plain").send(verificationToken));
}
app.use(paid);
app.get("/status-count", (_req, res) => res.json({ middlewareProcessUptimeSeconds: Math.floor(process.uptime()) }));
app.get("/healthz", (_req, res) => res.json({ ok: true }));
const reconcile = () => paid.reconcile().then(() => paid.purge()).catch(() => console.error("reconciliation_failed"));
void reconcile();
setInterval(reconcile, 900000).unref();
app.listen(Number(process.env.PORT ?? 3001));
