import { Contract, FetchRequest, Interface, JsonRpcProvider, Wallet, keccak256, type TransactionRequest } from "ethers";
import { ALLOWANCE_ABI, FileJournal, TurnspikeClient, type Quote, type PaidFetchResult } from "../../../packages/client/src";
import { configFrom, dataForModel, expectedResource, guardedFetch, inspect, local, purchaseKey, resource, schema, type Service } from "./registry";
import { type Event, type Purchase, type State } from "./state";

import type { Catalog } from "./catalog";

const abi = new Interface(ALLOWANCE_ABI);
const same = (a: string,b: string) => a.toLowerCase() === b.toLowerCase();
const number = (value: bigint) => value.toString();
export const errorCode = (error: unknown) => error instanceof Error && /^[a-z][a-z0-9_]{1,63}$/.test(error.message) ? error.message : "operation_failed";

export function paymentRuntime(raw: unknown, key: string, state: State, journal: FileJournal, catalog?:Catalog,mayPay:()=>boolean=()=>true,mainnetEnabled:()=>boolean=()=>false,quoteToken?:string) {
  const config = configFrom(raw);
  const available=(service:Service)=>catalog?.permits(service,config.chainId) ?? !service.id.startsWith("merchant.");
  const rpc = new URL(config.rpc);
  const mainnet=config.chainId===1990;
  const pinned=["https://rpc1mainnet.qie.digital/","https://rpc2mainnet.qie.digital/"];
  if(mainnet){
    if(!pinned.includes(rpc.href) || !same(config.contract,"0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c") ||
      !same(config.token,"0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5") ||
      config.maxPriceBase!==2000 || config.budgetBase>2000 || BigInt(config.maxGasWei)>2_000_000_000_000_000n ||
      BigInt(config.reserveGasWei)===0n || config.services.length!==1 ||
      config.services[0].kind!=="activity" || config.services[0].priceBase!==2000 ||
      config.services[0].origin!=="https://turnspike-qie.fly.dev" ||
      !same(config.services[0].merchant,"0xceeFC1Cf07984D823Db90FaC317069F8BDCDB761")) throw new Error("invalid_mainnet_canary_configuration");
  } else if (config.chainId !== 31337 || !local(rpc) || rpc.pathname !== "/" || rpc.search || rpc.hash) throw new Error("local_chain_required");
  const privateQuotes=mainnet&&!!quoteToken&&/^[a-f0-9]{64}$/.test(quoteToken);
  const canSign=()=>mayPay()&&(!mainnet||(privateQuotes&&mainnetEnabled()&&
    same(config.owner,"0x23187BF36c9B935189cDa33DEEEc6912bC2A211B")&&
    same(config.agent,"0x5E7926E8427c3DfF6Eec82E27dA5D53c6DB28bd4")));
  const request = new FetchRequest(rpc.href);
  request.timeout = 5000;
  const provider = new JsonRpcProvider(request, config.chainId, { cacheTimeout: -1, batchMaxCount: 1 });
  const guarded=guardedFetch(config);
  const fetchResource:typeof fetch=(input,options)=>{
    if(!privateQuotes || (typeof input!=="string"&&!(input instanceof URL)))return guarded(input,options);
    const url=new URL(input);
    if(url.origin!==config.services[0].origin||!/^\/v1\/qusdc-activity\/0x[0-9a-fA-F]{40}$/.test(url.pathname))return guarded(input,options);
    const headers=new Headers(options?.headers);
    if(!headers.has("x-payment"))headers.set("x-turnspike-private-quote",quoteToken!);
    return guarded(url,{...options,headers});
  };
  const ceiling = BigInt(config.maxGasWei), reserve = BigInt(config.reserveGasWei);
  let authorized: { quote: Quote; signal: AbortSignal } | undefined;
  class GuardedWallet extends Wallet {
    override async sendTransaction(tx: TransactionRequest) {
      if(!canSign())throw new Error("agent_purchases_disabled");
      const action = authorized;
      if (!action) throw new Error("payment_not_authorized");
      action.signal.throwIfAborted();
      if(mainnet){
        await chainCheck();
        const account=await vault.account(config.owner);
        if(!same(account.agent,config.agent)||account.paused||account.perCallCap!==2000n||account.dailyCap!==2000n)
          throw new Error("mainnet_canary_policy_mismatch");
      }
      const populated = await this.populateTransaction(tx);
      const parsed = abi.parseTransaction({ data: populated.data ?? "0x" });
      if (populated.chainId !== BigInt(config.chainId) || String(populated.to).toLowerCase() !== config.contract.toLowerCase() ||
          (populated.value ?? 0n) !== 0n || parsed?.name !== "pay" || !same(parsed.args[0],config.owner) ||
          !same(parsed.args[1],action.quote.merchant) || parsed.args[2] !== action.quote.requestId || parsed.args[3] !== action.quote.priceBase) {
        throw new Error("unexpected_payment_transaction");
      }
      const fee = populated.maxFeePerGas ?? populated.gasPrice;
      if (fee == null || populated.gasLimit == null) throw new Error("gas_budget_exceeded");
      const maximum = BigInt(fee)*BigInt(populated.gasLimit);
      if (maximum > ceiling || await provider.getBalance(this.address) < maximum + reserve) throw new Error("gas_budget_exceeded");
      const signed = await this.signTransaction(populated);
      action.signal.throwIfAborted();
      if(!canSign())throw new Error("agent_purchases_disabled");
      return provider.broadcastTransaction(signed);
    }
  }
  const signer = new GuardedWallet(key, provider);
  if (!same(signer.address, config.agent)) { provider.destroy(); throw new Error("signer_mismatch"); }
  const vault = new Contract(config.contract, ALLOWANCE_ABI, provider);
  const network = { name:mainnet?"QIE Mainnet":"Local Hardhat", chainId:config.chainId, contract:config.contract,token:config.token,decimals:6,rpcUrls:[rpc.href],explorer:mainnet?"https://mainnet.qie.digital":"http://localhost" };
  const policy = { payees:config.services.map(s=>({origin:s.origin,merchant:s.merchant,maxPriceBase:BigInt(config.maxPriceBase)})),
    maxPriceBase:BigInt(config.maxPriceBase),maxGasCostWei:ceiling,minGasReserveWei:reserve };

  async function chainCheck() {
    if (BigInt(await provider.send("eth_chainId",[])) !== BigInt(config.chainId) || !same(await vault.token(),config.token)) throw new Error("wrong_network");
    if(mainnet && keccak256(await provider.getCode(config.contract))!=="0x590c9aefe212464ef0e4a20cb55f6308350cb5e49c23a40d2fb8e188776d0e88")
      throw new Error("unexpected_mainnet_vault_runtime");
  }
  async function readPolicy() {
    await chainCheck();
    const [a,spent,gas,...permissions] = await Promise.all([vault.account(config.owner),vault.spentToday(config.owner),
      provider.getBalance(config.agent),...config.services.map(s=>vault.allowedMerchant(config.owner,s.merchant))]);
    return { balanceBase:number(a.balance), perCallCapBase:number(a.perCallCap), dailyCapBase:number(a.dailyCap),
      remainingUtcDayBase:number(BigInt(a.dailyCap)>BigInt(spent)?BigInt(a.dailyCap)-BigInt(spent):0n),paused:a.paused,
      agentAuthorized:same(a.agent,config.agent),agentGasWei:number(gas),merchants:config.services.map((s,i)=>({service:s.id,allowed:permissions[i]})) };
  }
  async function verify(p: Purchase) {
    await chainCheck();
    const stored = await journal.get(p.key);
    const txHash = stored?.txHash ?? p.hash;
    const requestId = stored?.challenge?.requestId ?? p.requestId;
    if (!requestId) return { settlement:"unsubmitted_or_unknown", delivery:"unverified" };
    const svc = config.services.find(x=>x.id===p.service);
    if (!svc) throw new Error("unknown_service");
    const receipt = txHash ? await provider.getTransactionReceipt(txHash) : null;
    const block = receipt ? await provider.getBlock(receipt.blockNumber) : null;
    const paid = receipt && block?.hash === receipt.blockHash && receipt.status === 1 && receipt.logs.some(log=>{
      if (!same(log.address,config.contract)) return false;
      try {
        const event = abi.parseLog(log);
        return event?.name === "Paid" && same(event.args[0],config.owner) && same(event.args[1],config.agent) &&
          same(event.args[2],svc.merchant) && event.args[3] === requestId && event.args[4] === BigInt(p.amount);
      } catch { return false; }
    });
    const settlement = paid ? "confirmed" : receipt?.status === 0 && block?.hash === receipt.blockHash ? "reverted" : "unverified";
    let delivery = "unverified";
    try {
      const response = await fetchResource(svc.origin+"/v1/payments/"+requestId);
      if (response.ok) {
        const row = await response.json();
        if (paid && row.txHash === txHash && row.state === "DELIVERED") delivery = "gateway_reports_delivered";
        else if (paid && row.txHash === txHash && ["PAID_CONFIRMED","DELIVERING"].includes(row.state)) delivery = "pending";
      }
    } catch { /* chain result is still usable */ }
    return { settlement, delivery, txHash, requestId, blockNumber: paid ? receipt!.blockNumber : undefined };
  }
  function executor(run: string, signal: AbortSignal, publish: (event: Event)=>void) {
    const event = (type: string, data: unknown) => publish(state.event(run,type,data));
    const service = (id: string) => {
      const entry = config.services.find(s=>s.id===id);
      if (!entry) throw new Error("unknown_service");
      return entry;
    };
    const owned = (key: string) => {
      const p = state.purchase(key);
      if (!p || p.run !== run) throw new Error("unknown_purchase");
      return p;
    };
    const client = (svc: Service, url: string, p?: Purchase) => new TurnspikeClient({
      network, signer, owner:config.owner, confirmations:mainnet?2:1, txTimeoutMs:12_000, redeemTimeoutMs:12_000, journal,
      policy:{ ...policy, payees:[{origin:svc.origin,merchant:svc.merchant,maxPriceBase:BigInt(Math.min(config.maxPriceBase,svc.priceBase))}] },
      fetch: (input,options) => fetchResource(input,{ ...options, signal }),
      approve: async quote => {
        signal.throwIfAborted();
        await chainCheck();
        if (!available(svc) || !p || quote.url !== url || !same(quote.owner,config.owner) || !same(quote.agent,config.agent) ||
            !same(quote.merchant,svc.merchant) || !same(quote.contract,config.contract) || !same(quote.token,config.token) ||
            quote.chainId !== config.chainId || quote.resourceId !== expectedResource(svc,url) ||
            quote.priceBase !== BigInt(p.amount) || quote.priceBase > BigInt(config.maxPriceBase)) return false;
        if (p.requestId && p.requestId !== quote.requestId) return false;
        if (!["held","uncertain"].includes(p.status)) return false;
        // The SDK calls approve only after its live chain, wallet, merchant, cap and gas preflight.
        event("policy_checked",{service:svc.id,source:"sdk_preflight",eligible:true});
        event("quote_received",{service:svc.id,merchant:quote.merchant,resource:quote.resourceId,priceBase:p.amount,expiresAt:quote.expiresAt});
        state.payment(p.key,"held",quote.requestId);
        event("purchase_authorized",{ key:p.key, requestId:quote.requestId, amountBase:p.amount });
        authorized = { quote, signal };
        return !signal.aborted;
      },
      onEvent: e => {
        if (e.evt === "payment_broadcast") event("payment_submitted",{ key:p?.key, requestId:e.requestId, txHash:e.txHash });
      },
    });
    async function deliver(p: Purchase, svc: Service, resume: boolean) {
      const sdk = client(svc,p.url,p);
      let result: PaidFetchResult;
      try {
        result = resume ? await sdk.resume(p.key) : await sdk.fetch(p.url,{}, {idempotencyKey:p.key,maxPriceBase:BigInt(p.amount)});
      } catch {
        const saved = await journal.get(p.key);
        state.payment(p.key,"uncertain",saved?.challenge?.requestId,saved?.txHash);
        event("delivery_pending",{ key:p.key, settlement:"uncertain" });
        return { key:p.key, error:"purchase_outcome_unknown" };
      } finally { authorized = undefined; }
      if (!result.ok) {
        const saved = await journal.get(p.key);
        const pending = result.maybePaid || ["paying","broadcast","confirmed","delivered"].includes(saved?.state ?? "");
        let status = result.paid || pending ? "uncertain" : "refused";
        state.payment(p.key,status,result.payment?.requestId ?? saved?.challenge?.requestId,result.payment?.txHash ?? saved?.txHash);
        if (result.paid) {
          const proof = await verify(state.purchase(p.key)!).catch(()=>null);
          if (proof?.settlement === "confirmed") {
            status = "paid_pending";
            state.payment(p.key,status);
            event("payment_confirmed",{key:p.key,...proof});
          }
        }
        event(status === "refused" ? "purchase_refused":"delivery_pending",{key:p.key,status,error:result.error});
        return { key:p.key, status, error:result.error };
      }
      if (result.kind !== "paid") {
        state.payment(p.key,"refused");
        return {key:p.key,error:"expected_paid_resource"};
      }
      state.payment(p.key,"uncertain",result.payment.requestId,result.payment.txHash);
      const proof = await verify(state.purchase(p.key)!);
      if (proof.settlement !== "confirmed") {
        event("delivery_pending",{key:p.key,settlement:proof.settlement});
        return {key:p.key,status:"settlement_unverified"};
      }
      state.payment(p.key,"paid_pending");
      event("payment_confirmed",{key:p.key,...proof});
      const raw = await result.response.json();
      catalog?.validateOutput(svc,raw);
      const data = dataForModel(svc,raw,config,p.url);
      state.payment(p.key,"delivered");
      const value = {key:p.key, service:svc.id, amountBase:p.amount, replayed:result.replayed, settlement:proof, data};
      event("resource_delivered",{...value,...(svc.kind==="activity" ? { provenance:{
        snapshotBlockHash:raw.provenance.snapshotBlockHash,snapshotBlockTimestamp:raw.provenance.snapshotBlockTimestamp,
        requestedBlocks:raw.coverage.requestedBlocks, scannedBlocks:raw.coverage.scannedBlocks,
        transferEventCount:raw.transferEventCount, topCounterparties:raw.topCounterparties,
      }} : {})});
      return value;
    }
    return async (name: string, json: string): Promise<unknown> => {
      signal.throwIfAborted();
      if (!Object.hasOwn(schema,name) || Buffer.byteLength(json)>2048) throw new Error("invalid_tool");
      const args = schema[name as keyof typeof schema].safeParse(JSON.parse(json));
      if (!args.success) throw new Error("invalid_tool_arguments");
      const input = args.data;
      event("tool_validated",{ name, input });
      if (name === "discover_services") {
        const services = config.services.filter(available).map(s=>({ id:s.id, description:s.description, priceBase:s.priceBase,
          input:s.kind === "activity" ? "address and optional block window (100–50000)" : s.kind === "address" ? "address" : "none" }));
        event("service_discovered",{ids:services.map(s=>s.id)});
        return services;
      }
      if (name === "get_spending_policy") {
        const policy = await readPolicy();
        const purchases = state.purchases(run);
        const result = { ...policy, taskRemainingBase:state.run(run)!.budget-purchases.reduce((sum,p)=>sum+p.amount,0) };
        event("policy_checked",result);
        const {balanceBase,perCallCapBase,remainingUtcDayBase,paused,agentAuthorized}=result;
        return {balanceBase,perCallCapBase,remainingUtcDayBase,paused,agentAuthorized,taskRemainingBase:result.taskRemainingBase,
          unavailableServices:result.merchants.filter(x=>!x.allowed).map(x=>x.service)};
      }
      if ("key" in input) {
        const p = owned(input.key);
        if (name === "verify_payment") return verify(p);
        if (p.status === "refused") return {key:p.key,error:"purchase_refused"};
        event("recovery_initiated",{key:p.key});
        return deliver(p,service(p.service),true);
      }
      if (!("service" in input)) throw new Error("invalid_tool");
      const svc = service(input.service);
      if (!available(svc)) throw new Error("service_unavailable");
      if (name === "inspect_service") {
        const info=inspect(svc);
        return {id:svc.id, priceBase:svc.priceBase, input:svc.kind==="activity"?"wallet address; blocks 100–50000 (default 1000)":info.input,
          output:svc.kind==="activity"?"QUSDC inflow, outflow, net and transfer counts at a fixed block snapshot":("output" in info?info.output:undefined),
          source:info.source,merchantQieId:catalog?.published().find(d=>d.id===svc.id&&d.identity?.status==="matched")?.identity?.name};
      }
      if (name !== "get_service_quote" && name !== "purchase_service") throw new Error("invalid_tool");
      const url = resource(svc,schema.purchase_service.parse(input));
      if (name === "get_service_quote") {
        await chainCheck();
        const response = await client(svc,url).fetch(url,{}, {dryRun:true,maxPriceBase:BigInt(svc.priceBase)});
        if (!response.ok) return {error:response.error};
        if (response.kind !== "dry_run") return {error:"expected_paid_quote"};
        const q = response.quote;
        if (q.resourceId !== expectedResource(svc,url) || q.priceBase !== BigInt(svc.priceBase)) return {error:"unexpected_quote"};
        const quote = {service:svc.id,merchant:q.merchant,resource:q.resourceId,priceBase:number(q.priceBase),expiresAt:q.expiresAt,estimatedGasWei:number(q.gasCostWei)};
        event("quote_received",quote);
        return quote;
      }
      const key = purchaseKey(run,url);
      const prior = state.purchase(key);
      if (prior) return prior.status === "refused" ? {key,error:"purchase_refused"} : deliver(prior,svc,true);
      if(!canSign())throw new Error("agent_purchases_disabled");
      if (svc.priceBase > config.maxPriceBase) throw new Error("price_above_max");
      await chainCheck();
      signal.throwIfAborted();
      state.hold({key,run,url,service:svc.id,amount:svc.priceBase});
      return deliver(state.purchase(key)!,svc,false);
    };
  }
  return { config, executor, readPolicy, available, close:()=>provider.destroy() };
}
