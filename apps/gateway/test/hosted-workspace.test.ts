import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { expect, test } from "vitest";
import { createGateway } from "../src/server";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing TCP address");
  return address.port;
}

test("hosted gateway forwards only application routes to its loopback workspace", async () => {
  const requests: { url?: string; origin?: string; auth?: string; body: string }[] = [];
  const agent = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    requests.push({ url: req.url, origin: req.headers.origin, auth: req.headers.authorization, body });
    res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end('{"error":"workspace_unavailable"}');
  });
  const port = await listen(agent);
  const address = "0x0000000000000000000000000000000000000001";
  const gateway = createGateway({
    WORKSPACE_LOOPBACK_PORT: String(port), RPC_URL_1: "http://127.0.0.1:1", CHAIN_ID: "31337",
    QUSDC_ADDRESS: address, ALLOWANCE_ADDRESS: address, MERCHANT_ADDRESS: address,
    HMAC_SECRET: "fixture-only-for-hosted-workspace-check", DB_PATH: ":memory:",
    RECONCILE: "false", PAYMENT_CHALLENGES_ENABLED: "false",
  });
  const server = createServer(gateway.app);
  const url = "http://127.0.0.1:" + await listen(server);
  try {
    const headers = { Origin: "https://turnspike-qie.vercel.app", Authorization: "Bearer disposable-fixture", "Content-Type": "application/json" };
    const response = await fetch(url + "/v1/agent/runs?limit=1", { method: "POST", headers, body: "{}" });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "workspace_unavailable" });
    for (const path of ["/v1/agent/admin", "/v1/catalog/private", "/fixture/refund/example", "/demo/run/allowed"]) {
      expect((await fetch(url + path, { method: "POST" })).status).toBe(404);
    }
    expect(requests).toEqual([{ url: "/v1/agent/runs?limit=1", origin: headers.Origin, auth: headers.Authorization, body: "{}" }]);
  } finally {
    server.closeAllConnections();
    server.close();
    agent.closeAllConnections();
    agent.close();
    gateway.close();
  }
});

test("opens activity quotes only for the private canary credential", async () => {
  const rpc = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    const {method} = JSON.parse(body);
    res.end(JSON.stringify({jsonrpc:"2.0",id:1,result:method==="eth_chainId"?"0x7a69":"0x06"}));
  });
  const rpcPort = await listen(rpc);
  const address = "0x0000000000000000000000000000000000000001";
  const token = "a".repeat(64);
  const gateway = createGateway({
    RPC_URL_1:"http://127.0.0.1:"+rpcPort,CHAIN_ID:"31337",QUSDC_ADDRESS:address,ALLOWANCE_ADDRESS:address,
    MERCHANT_ADDRESS:address,HMAC_SECRET:"fixture-only-for-private-quote-test",DB_PATH:":memory:",RECONCILE:"false",
    PAYMENT_PRIVATE_CHALLENGES:"true",PAYMENT_CANARY_QUOTE_TOKEN:token,
  });
  const server = createServer(gateway.app);
  const url = "http://127.0.0.1:" + await listen(server);
  try {
    const path=url+"/v1/qusdc-activity/"+address+"?blocks=100";
    const options={headers:{"x-turnspike-private-quote":token}};
    expect((await fetch(path)).status).toBe(503);
    expect((await fetch(path,{headers:{"x-turnspike-private-quote":"b".repeat(64)}})).status).toBe(503);
    expect((await fetch(url+"/v1/block-summary",options)).status).toBe(503);
    expect((await fetch(path,options)).status).toBe(402);
  } finally {
    server.closeAllConnections();
    server.close();
    rpc.closeAllConnections();
    rpc.close();
    gateway.close();
  }
});
