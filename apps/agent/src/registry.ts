import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList } from "node:net";
import { getAddress } from "ethers";
import { z } from "zod";
import type { FunctionTool } from "openai/resources/responses/responses";

export const root = resolve(__dirname, "../../..");
const spec = JSON.parse(readFileSync(resolve(root,"docs/qusdc-activity.service.json"),"utf8"));
const operation = spec.paths["/v1/qusdc-activity/{address}"].get["x-turnspike"];
const ajv = new Ajv2020({ strict: false, validateFormats: false });
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform(s => getAddress(s.toLowerCase()));
const amount = z.number().int().positive().max(1_000_000_000);
const identifier = z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/);
const serviceSchema = z.object({
  id: identifier, description: z.string().min(1).max(160), origin: z.string().url(),
  merchant: address, priceBase: amount, kind: z.enum(["activity","address","block","custom"]),
  path: z.string().regex(/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/).optional(),
  resourceId: z.string().min(1).max(160).regex(/^[A-Za-z0-9_./?&=-]+$/).optional(),
  responseKeys: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/)).min(1).max(12).optional(),
}).strict();
export const configSchema = z.object({
  owner: address, agent: address, budgetBase: amount.or(z.literal(0)), maxPriceBase: amount,
  chainId: z.number().int().positive(), contract: address, token: address, rpc: z.string().url(),
  maxGasWei: z.string().regex(/^[1-9]\d{0,17}$/), reserveGasWei: z.string().regex(/^\d{1,18}$/),
  services: z.array(serviceSchema).min(1).max(8),
}).strict();
export type Config = z.infer<typeof configSchema>;
export type Service = Config["services"][number];
export function configFrom(raw: unknown) {
  const config = configSchema.parse(raw);
  if (new Set(config.services.map(s=>s.id)).size !== config.services.length) throw new Error("duplicate_service");
  for (const s of config.services) {
    const url = new URL(s.origin);
    if (url.origin !== s.origin || (url.protocol !== "https:" && !local(url)) || url.username || url.password) throw new Error("invalid_origin");
    if (s.kind === "custom" && (!s.path || !s.resourceId || !s.responseKeys)) throw new Error("invalid_custom_service");
    if (s.kind === "activity" && s.id !== operation.serviceId) throw new Error("invalid_activity_service_id");
  }
  return config;
}
export const local = (url: URL) => url.protocol === "http:" && url.hostname === "127.0.0.1" && !url.username && !url.password;
const denied = new BlockList();
for (const [address, bits] of [["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.168.0.0",16],["198.18.0.0",15],["224.0.0.0",3]] as const) denied.addSubnet(address,bits);

async function bounded(response: Response, maximum: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("empty_response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const item = await reader.read();
    if (item.done) break;
    size += item.value.length;
    if (size > maximum) { await reader.cancel(); throw new Error("response_limit"); }
    chunks.push(item.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function guardedFetch(config: {services:readonly Pick<Service,"origin">[];chainId:number}, maximum=65536): typeof fetch {
  const allowed = new Set(config.services.map(s=>s.origin));
  return async (input, options) => {
    if (typeof input !== "string" && !(input instanceof URL)) throw new Error("unsupported_request");
    const url = new URL(input);
    if (!allowed.has(url.origin) || url.username || url.password || url.hash || (options?.method && options.method !== "GET")) throw new Error("untrusted_destination");
    const timeout = AbortSignal.timeout(8000);
    const signal = options?.signal ? AbortSignal.any([timeout,options.signal]) : timeout;
    if (local(url) && config.chainId === 31337) {
      const response = await fetch(url,{ ...options, signal, redirect: "manual" });
      if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error("redirect_refused"); }
      return new Response(await bounded(response,maximum), { status: response.status, headers: response.headers });
    }
    if (url.protocol !== "https:") throw new Error("untrusted_destination");
    const result = await lookup(url.hostname,{ family:4 });
    if (denied.check(result.address)) throw new Error("private_destination");
    signal.throwIfAborted();
    return new Promise<Response>((res,rej) => {
      const req = httpsRequest(url,{
        method:"GET", headers:Object.fromEntries(new Headers(options?.headers)), signal, agent:false,
        lookup: (_host,_options,callback) => {
          if (typeof _options === "object" && _options.all) (callback as Function)(null,[result]);
          else callback(null,result.address,4);
        },
      }, reply => {
        const status = reply.statusCode ?? 502;
        if (status >= 300 && status < 400) { reply.destroy(); rej(new Error("redirect_refused")); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        reply.on("data",(chunk: Buffer) => {
          size += chunk.length;
          if (size > maximum) { reply.destroy(); rej(new Error("response_limit")); return; }
          chunks.push(chunk);
        });
        reply.on("error",rej);
        reply.on("end",() => {
          const headers = new Headers();
          for (const key of ["content-type","retry-after","x-turnspike-replay"]) {
            const value = reply.headers[key]; if (typeof value === "string") headers.set(key,value);
          }
          try { res(new Response(Buffer.concat(chunks),{ status,headers })); } catch(e){ rej(e); }
        });
        reply.on("aborted",()=>rej(new Error("response_interrupted")));
      });
      req.on("error",rej);
      req.end();
    });
  };
}

const activityInput = ajv.compile(operation.toolInputSchema);
const activityOutput = ajv.compile({ $ref: operation.toolOutputSchema.$ref, components: spec.components });
export function resource(service: Service, args: { address: string | null; blocks: number | null }) {
  let path: string;
  if (service.kind === "activity") {
    const input = { address: args.address?.toLowerCase(), blocks: args.blocks ?? 1000 };
    if (!activityInput(input)) throw new Error("invalid_service_input");
    path = "/v1/qusdc-activity/"+input.address+"?blocks="+input.blocks;
  } else if (service.kind === "address") {
    if (!args.address || args.blocks !== null) throw new Error("invalid_service_input");
    path = "/v1/address/"+address.parse(args.address).toLowerCase();
  } else {
    if (args.address !== null || args.blocks !== null) throw new Error("invalid_service_input");
    path = service.kind === "block" ? "/v1/block-summary" : service.path!;
  }
  return service.origin+path;
}
export function purchaseKey(run: string, url: string) {
  return createHash("sha256").update(JSON.stringify([run,url])).digest("hex");
}
export function expectedResource(service: Service, url: string) {
  if (service.kind === "block") return "block-summary";
  if (service.kind === "custom") return service.resourceId!;
  const target = new URL(url);
  return target.pathname.slice("/v1".length)+target.search;
}
export function dataForModel(service: Service, data: unknown, config: Config, url: string) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid_resource");
  const d = data as Record<string, unknown>;
  if (service.kind === "activity") {
    const request = new URL(url);
    if (!activityOutput(d) || d.chainId !== config.chainId || String(d.token).toLowerCase() !== config.token.toLowerCase() ||
        String(d.address).toLowerCase() !== request.pathname.split("/").at(-1) ||
        (d.coverage as {requestedBlocks:number}).requestedBlocks !== Number(request.searchParams.get("blocks"))) throw new Error("invalid_report");
    const flow = (key: string) => {
      const value = d[key] as {count:number;totalBase:string};
      return { count:value.count,totalBase:value.totalBase };
    };
    return {
      address:d.address,fromBlock:d.fromBlock,toBlock:d.toBlock,reportSnapshotBlock:d.toBlock,decimals:d.decimals,
      incoming:flow("incoming"),outgoing:flow("outgoing"),netBase:d.netBase,mint:flow("mint"),burn:flow("burn"),
      selfTransfers:flow("selfTransfers"),distinctTransactionCount:d.distinctTransactionCount,uniqueCounterparties:d.uniqueCounterparties,
      completeness:"complete_for_rpc_query",
    };
  }
  if (service.kind === "block") return z.object({chainId:z.literal(config.chainId),blockNumber:z.number().int().nonnegative(),txCount:z.number().int().nonnegative(),timestamp:z.number().int().nonnegative()}).parse(d);
  if (service.kind === "address") {
    const result = z.object({address,chainId:z.literal(config.chainId),atBlock:z.number().int().nonnegative(),qieWei:z.string().regex(/^\d+$/),
      qusdcBaseUnits:z.string().regex(/^\d+$/),isContract:z.boolean()}).parse(d);
    if (result.address.toLowerCase() !== new URL(url).pathname.split("/").at(-1)) throw new Error("wrong_resource");
    return result;
  }
  // External services can expose explicitly selected scalar facts. Free-form merchant strings stay outside model context.
  const safe = z.union([z.boolean(),z.number().int().safe(),z.string().regex(/^-?\d{1,80}$/),z.null()]);
  return Object.fromEntries(service.responseKeys!.map(key=>[key,safe.parse(d[key])]));
}
const argumentsSchema = z.object({service:identifier,address:address.nullable(),blocks:z.number().int().min(100).max(50000).nullable()}).strict();
export const schema = {
  discover_services: z.object({}).strict(),
  inspect_service: z.object({ service:identifier }).strict(),
  get_spending_policy: z.object({}).strict(),
  get_service_quote: argumentsSchema,
  purchase_service: argumentsSchema,
  resume_purchase: z.object({key:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
  verify_payment: z.object({key:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
};
const service = {type:"string"};
const params = { service,address:{type:["string","null"]},blocks:{type:["integer","null"]} };
const key = {key:{type:"string"}};
function tool(name: keyof typeof schema, description: string, properties = {}) : FunctionTool {
  return {type:"function",name,description,strict:true,parameters:{type:"object",properties,required:Object.keys(properties),additionalProperties:false}};
}
export const tools = [
  tool("discover_services","List trusted services and prices. Free."),
  tool("inspect_service","Inspect a service schema and provenance. Free.",{service}),
  tool("get_spending_policy","Read wallet policy, gas and run budget. Free."),
  tool("get_service_quote","Validate a real quote without paying. Null for unused parameters.",params),
  tool("purchase_service","Buy a useful trusted resource under policy. Null for unused parameters.",params),
  tool("resume_purchase","Recover the same purchase. Can submit if previously authorized.",key),
  tool("verify_payment","Verify settlement separately from delivery.",key),
];
export function inspect(service: Service) {
  return {
    id:service.id, description:service.description, provider:service.origin, merchant:service.merchant, priceBase:service.priceBase,
    ...(service.kind === "activity" ? {
      input:operation.toolInputSchema, agentDefaultBlocks:1000,
      reportSchema:"docs/qusdc-activity.service.json#/components/schemas/Report",
      modelProjection:{address:"string",fromBlock:"integer",toBlock:"integer",reportSnapshotBlock:"integer",decimals:"integer",netBase:"decimal string",
        incoming:"Flow",outgoing:"Flow",mint:"Flow",burn:"Flow",selfTransfers:"Flow",Flow:{count:"integer",totalBase:"decimal string"},
        distinctTransactionCount:"integer",uniqueCounterparties:"integer",completeness:"string"},
      source:"QUSDC Transfer logs at a fixed RPC snapshot. RPC-scoped coverage.",
    } :
      { input:service.kind==="address" ? { address:"EVM address" } : {}, output:service.kind==="custom" ? service.responseKeys : service.kind==="address" ? "QIE and QUSDC balances and contract flag" : "Latest block, timestamp and transaction count", source:"configured service" }),
  };
}
