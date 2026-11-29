import { randomUUID } from "node:crypto";
import { Contract, FetchRequest, Interface, JsonRpcProvider, type TransactionReceipt, getAddress, verifyMessage } from "ethers";
import type { Store } from "./store";

const vaultAbi=new Interface([
  "function token() view returns (address)",
  "event Paid(address indexed owner,address indexed agent,address indexed merchant,bytes32 requestId,uint256 amount)",
]);
const tokenAbi=new Interface([
  "function transfer(address to,uint256 value) returns (bool)","function balanceOf(address) view returns(uint256)",
  "event Transfer(address indexed from,address indexed to,uint256 value)",
]);
const hashPattern=/^0x[a-f0-9]{64}$/i;
const eq=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
export type RefundNetwork={rpc:string;witnessRpc?:string;chainId:number;contract:string;token:string;merchant:string;confirmations:number;allowRequests?:boolean;allowApproval?:boolean};
type Paid={chainId:number;contract:string;token:string;merchant:string;owner:string;agent:string;amount:string;requestId:string;txHash:string;logIndex:number;blockNumber:number;blockHash:string};
type Intent={version:1;id:string;chainId:number;contract:string;merchant:string;nonce:number;anchor:number;expires:number;to:string;data:string;originalTx:string;originalLog:number};
export type RefundRecord=Paid & {id:string;purchaseKey:string;reason:string;state:string;delivery:string;created:string;updated:string;
  intent:Intent|null;approvalHead?:number;signature:string|null;refundTx:string|null;refundLog:number|null;refundBlock:number|null;refundBlockHash?:string|null};

export class Refunds {
  private provider:JsonRpcProvider;
  private witness?:JsonRpcProvider;
  constructor(private store:Store,readonly network:RefundNetwork){
    const make=(url:string)=>{
      const rpc=new FetchRequest(url);
      rpc.timeout=6000;rpc.retryFunc=async()=>false;
      return new JsonRpcProvider(rpc,network.chainId,{cacheTimeout:-1,batchMaxCount:1});
    };
    if(!Number.isSafeInteger(network.chainId)||network.chainId<1||!Number.isSafeInteger(network.confirmations)||network.confirmations<1||network.confirmations>100)
      throw new Error("invalid_refund_configuration");
    [network.contract,network.token,network.merchant].forEach(getAddress);
    if(network.witnessRpc&&new URL(network.rpc).hostname===new URL(network.witnessRpc).hostname) throw new Error("refund_rpc_hosts_must_differ");
    if(network.chainId===1990){
      const official=new Set(["https://rpc1mainnet.qie.digital","https://rpc2mainnet.qie.digital"]);
      if(network.confirmations<12||!network.witnessRpc||![network.rpc,network.witnessRpc].every(url=>official.has(url.replace(/\/$/,""))))
        throw new Error("mainnet_refund_dual_rpc_required");
    }
    this.provider=make(network.rpc);
    if(network.witnessRpc)this.witness=make(network.witnessRpc);
  }
  close(){this.provider.destroy();this.witness?.destroy();}
  private async chain(){
    await Promise.all((this.witness?[this.provider,this.witness]:[this.provider]).map(async provider=>{
      if(BigInt(await provider.send("eth_chainId",[]))!==BigInt(this.network.chainId) ||
        !eq(await new Contract(this.network.contract,vaultAbi,provider).token(),this.network.token)) throw new Error("wrong_refund_network");
    }));
  }
  private async canonical(hash:string){
    if(!hashPattern.test(hash)) throw new Error("invalid_transaction_hash");
    const observed=async(provider:JsonRpcProvider)=>{
      const receipt=await provider.getTransactionReceipt(hash);
      if(!receipt)return null;
      const [head,block]=await Promise.all([provider.getBlockNumber(),provider.getBlock(receipt.blockNumber)]);
      return block?.hash===receipt.blockHash && head-receipt.blockNumber+1>=this.network.confirmations?receipt:null;
    };
    if(!this.witness)return observed(this.provider);
    const [primary,secondary]=await Promise.all([observed(this.provider),observed(this.witness)]);
    if(!primary&&!secondary)return null;
    const evidence=(receipt:TransactionReceipt|null)=>receipt&&JSON.stringify({
      hash:receipt.hash,block:receipt.blockNumber,blockHash:receipt.blockHash,status:receipt.status,from:receipt.from,to:receipt.to,
      logs:receipt.logs.map(log=>[log.index,log.address,log.topics,log.data])});
    if(!primary||!secondary||evidence(primary)!==evidence(secondary))throw new Error("refund_rpc_disagreement");
    return primary;
  }
  async original(txHash:string,requestId:string):Promise<Paid>{
    await this.chain();
    if(!hashPattern.test(requestId)) throw new Error("invalid_request_id");
    const receipt=await this.canonical(txHash);
    if(receipt?.status!==1) throw new Error("payment_unverified");
    const matches=receipt.logs.flatMap(log=>{
      if(!eq(log.address,this.network.contract)) return [];
      const event=vaultAbi.parseLog(log);
      if(event?.name!=="Paid"||!eq(event.args[3],requestId)||!eq(event.args[2],this.network.merchant)) return [];
      return [{chainId:this.network.chainId,contract:this.network.contract,token:this.network.token,merchant:event.args[2] as string,
        owner:event.args[0] as string,agent:event.args[1] as string,amount:String(event.args[4]),requestId:requestId.toLowerCase(),
        txHash:receipt.hash.toLowerCase(),logIndex:log.index,blockNumber:receipt.blockNumber,blockHash:receipt.blockHash}];
    });
    if(matches.length!==1||BigInt(matches[0].amount)<=0n) throw new Error("payment_event_unverified");
    return matches[0];
  }
  get(id:string){
    const found=this.store.db.prepare("SELECT record FROM refunds WHERE id=?").get(id) as {record:string}|undefined;
    if(!found) throw new Error("refund_not_found");
    const row=JSON.parse(found.record) as RefundRecord;
    if(!eq(row.merchant,this.network.merchant)||!eq(row.contract,this.network.contract)||!eq(row.token,this.network.token)||
      row.chainId!==this.network.chainId) throw new Error("refund_not_found");
    return row;
  }
  forPurchase(key:string,owner:string,agent:string){
    const rows=this.store.db.prepare("SELECT id FROM refunds WHERE purchaseKey=?").all(key) as {id:string}[];
    for(const {id} of rows){
      try {const row=this.get(id);if(eq(row.owner,owner)&&eq(row.agent,agent))return this.view(row);}catch {/* another scope */}
    }
    return null;
  }
  private audit(id:string,state:string,note:string){
    this.store.db.prepare("INSERT INTO refund_events(refundId,state,at,note) VALUES(?,?,?,?)").run(id,state,new Date().toISOString(),note);
  }
  view(row:RefundRecord){
    const {signature,intent,...safe}=row;
    const deliveryAttempts=this.store.db.prepare("SELECT at,detail FROM events WHERE requestId=? AND fromState='DELIVERING' AND toState='PAID_CONFIRMED' ORDER BY id DESC LIMIT 20").all(row.requestId);
    return {...safe,deliveryAttempts,requestedAmount:row.amount,approvedAmount:intent?row.amount:null,authorization:intent?"merchant_signature_verified":null,
      history:this.store.db.prepare("SELECT state,at,note FROM refund_events WHERE refundId=? ORDER BY seq").all(row.id)};
  }
  private update(row:RefundRecord,target:string,note:string){
    row.state=target;row.updated=new Date().toISOString();
    this.store.db.prepare("UPDATE refunds SET state=?,refundTx=?,record=? WHERE id=?")
      .run(target,row.refundTx,JSON.stringify(row),row.id);
    this.audit(row.id,target,note);
    return row;
  }
  private failedDelivery(paid:Paid){
    const row=this.store.get(paid.requestId);
    if(!row || row.state!=="PAID_CONFIRMED" || !row.txHash || !eq(row.txHash,paid.txHash) ||
      !row.payer || !eq(row.payer,paid.owner) || !row.agent || !eq(row.agent,paid.agent) || !eq(row.merchant,paid.merchant) ||
      row.priceBase!==paid.amount || row.chainId!==paid.chainId || !eq(row.contract,paid.contract) || row.leaseToken || row.responseBody)
      throw new Error("delivery_not_refundable");
    if(!this.store.db.prepare("SELECT 1 FROM events WHERE requestId=? AND fromState='DELIVERING' AND toState='PAID_CONFIRMED' LIMIT 1").get(paid.requestId))
      throw new Error("delivery_attempt_required");
  }
  async request(input:{txHash:string;requestId:string;purchaseKey:string;owner:string;agent:string;merchant:string;amount:string;reason:string}){
    if(this.network.allowRequests===false) throw new Error("refund_requests_disabled");
    if(this.store.financialHold()) throw new Error("financial_restore_hold");
    const paid=await this.original(input.txHash,input.requestId);
    if(!eq(paid.owner,input.owner)||!eq(paid.agent,input.agent)||!eq(paid.merchant,input.merchant)||paid.amount!==input.amount ||
      !/^[a-f0-9]{64}$/.test(input.purchaseKey)||!input.reason.trim()||input.reason.length>300) throw new Error("invalid_refund_request");
    return this.store.db.transaction(()=>{
      if(this.store.financialHold()) throw new Error("financial_restore_hold");
      const existing=this.forPurchase(input.purchaseKey,input.owner,input.agent);
      if(existing)return existing;
      this.failedDelivery(paid);
      const now=new Date().toISOString();
      const row:RefundRecord={...paid,id:randomUUID(),purchaseKey:input.purchaseKey,reason:input.reason,delivery:"failed_attempt_recorded",
        state:"REQUESTED",created:now,updated:now,intent:null,signature:null,refundTx:null,refundLog:null,refundBlock:null};
      this.store.db.prepare("INSERT INTO refunds(id,requestId,purchaseKey,originalTx,originalLog,state,record) VALUES(?,?,?,?,?,?,?)")
        .run(row.id,row.requestId,row.purchaseKey,row.txHash,row.logIndex,row.state,JSON.stringify(row));
      this.audit(row.id,row.state,"Owner-scoped request; no transfer authorized");
      return this.view(row);
    }).immediate();
  }
  async intent(id:string){
    if(this.network.allowApproval===false) throw new Error("refund_approval_disabled");
    if(this.store.financialHold()) throw new Error("financial_restore_hold");
    const row=this.get(id);
    if(row.state!=="REQUESTED") throw new Error("refund_not_requestable");
    await this.original(row.txHash,row.requestId);
    this.failedDelivery(row);
    const balance=await new Contract(row.token,tokenAbi,this.provider).balanceOf(row.merchant);
    if(balance<BigInt(row.amount)) throw new Error("merchant_insufficient_token");
    const [nonce,anchor]=await Promise.all([this.provider.getTransactionCount(row.merchant,"pending"),this.provider.getBlockNumber()]);
    if(this.witness && await this.witness.getTransactionCount(row.merchant,"pending")!==nonce)
      throw new Error("refund_rpc_disagreement");
    const approvalAnchor=this.witness?Math.max(anchor,await this.witness.getBlockNumber()):anchor;
    return {version:1,id,chainId:row.chainId,contract:row.contract,merchant:row.merchant,nonce,anchor:approvalAnchor,expires:Date.now()+15*60000,
      to:row.token,data:tokenAbi.encodeFunctionData("transfer",[row.owner,row.amount]),originalTx:row.txHash,originalLog:row.logIndex} satisfies Intent;
  }
  message(intent:Intent){
    return ["Turnspike full refund approval v1",intent.id,intent.chainId,intent.contract,intent.merchant,intent.nonce,intent.anchor,
      intent.expires,intent.to,intent.data,intent.originalTx,intent.originalLog].join("\n");
  }
  async approve(id:string,intent:Intent,signature:string){
    const expected=await this.intent(id);
    if(!Number.isSafeInteger(intent.anchor)||intent.anchor>expected.anchor||intent.anchor<expected.anchor-256 ||
      !Number.isSafeInteger(intent.expires)||intent.expires<Date.now()||intent.expires>Date.now()+15*60000 ||
      this.message({...expected,anchor:intent.anchor,expires:intent.expires})!==this.message(intent)||
      !eq(verifyMessage(this.message(intent),signature),expected.merchant)) throw new Error("refund_authorization_invalid");
    return this.store.db.transaction(()=>{
      const row=this.get(id);
      if(this.store.financialHold()) throw new Error("financial_restore_hold");
      if(row.state!=="REQUESTED") throw new Error("refund_already_decided");
      this.failedDelivery(row);
      this.store.db.prepare("INSERT INTO refund_nonces(chainId,merchant,nonce,refundId) VALUES(?,?,?,?)")
        .run(row.chainId,row.merchant.toLowerCase(),intent.nonce,id);
      row.intent={...expected,anchor:intent.anchor,expires:intent.expires};row.approvalHead=expected.anchor;row.signature=signature;
      this.update(row,"SUBMISSION_UNCERTAIN","Merchant signature verified; delivery fenced before wallet submission");
      return {chainId:row.chainId,from:row.merchant,to:row.token,nonce:intent.nonce,data:expected.data,value:"0x0"};
    }).immediate();
  }
  reject(id:string,note:string){
    if(!note.trim()||note.length>300)throw new Error("invalid_review_note");
    return this.store.db.transaction(()=>{
      const row=this.get(id);
      if(row.state!=="REQUESTED")throw new Error("refund_already_decided");
      return this.view(this.update(row,"REJECTED",note));
    }).immediate();
  }
  async reconcile(id:string,hash:string){
    const row=this.get(id);
    if(!hashPattern.test(hash)||!row.intent||!row.signature||!["SUBMISSION_UNCERTAIN","SUBMISSION_PENDING","REFUND_CONFIRMED","CONFIRMATION_REVIEW"].includes(row.state)||
      (row.refundTx&&!eq(row.refundTx,hash))) throw new Error("invalid_refund_submission");
    hash=hash.toLowerCase();
    if(row.state==="REFUND_CONFIRMED"){
      const original=await this.original(row.txHash,row.requestId).catch(error=>{
        if(error instanceof Error&&["payment_unverified","payment_event_unverified","refund_rpc_disagreement"].includes(error.message)) return null;
        throw error;
      });
      const current=original?await this.canonical(hash).catch(error=>{
        if(error instanceof Error && error.message==="refund_rpc_disagreement")return null;
        throw error;
      }):null;
      if(current?.status===1 && current.blockHash===row.refundBlockHash) return this.view(row);
      return this.store.db.transaction(()=>{
        const latest=this.get(id);
        if(latest.state==="REFUND_CONFIRMED") this.update(latest,"CONFIRMATION_REVIEW","Previous refund confirmation is no longer supported by the current canonical receipt view");
        return this.view(latest);
      }).immediate();
    }
    await this.original(row.txHash,row.requestId);
    const tx=await this.provider.getTransaction(hash);
    if(!tx)throw new Error("refund_submission_unseen");
    if(tx.chainId!==BigInt(row.chainId)||!tx.to||!eq(tx.to,row.token)||!eq(tx.from,row.merchant)||tx.nonce!==row.intent.nonce||
      tx.value!==0n||tx.data!==row.intent.data)throw new Error("refund_transaction_mismatch");
    const receipt=await this.canonical(hash);
    if(receipt && receipt.blockNumber<=Math.max(row.blockNumber,row.intent.anchor,row.approvalHead??0))throw new Error("refund_transaction_predates_authorization");
    const transfers=receipt?.logs.filter(log=>eq(log.address,row.token)&&log.topics[0]===tokenAbi.getEvent("Transfer")!.topicHash)??[];
    const event=transfers.length===1?tokenAbi.parseLog(transfers[0]):null;
    if(receipt?.status===1 && (!event||!eq(event.args[0],row.merchant)||!eq(event.args[1],row.owner)||String(event.args[2])!==row.amount))
      throw new Error("refund_transfer_unverified");
    return this.store.db.transaction(()=>{
      const current=this.get(id);
      if(current.refundTx&&!eq(current.refundTx,hash))throw new Error("refund_transaction_conflict");
      if(current.state==="REFUND_CONFIRMED"||current.state==="FAILED")return this.view(current);
      if(current.state==="CONFIRMATION_REVIEW"&&(!receipt||receipt.status!==1))return this.view(current);
      current.refundTx=hash;
      current.refundLog=event?transfers[0].index:null;
      current.refundBlock=receipt?.blockNumber??null;
      current.refundBlockHash=receipt?.blockHash??null;
      return this.view(this.update(current,!receipt?"SUBMISSION_PENDING":receipt.status===1?"REFUND_CONFIRMED":"FAILED",
        !receipt?"Matching wallet transaction seen; confirmation outstanding":receipt.status===1?"Canonical full ERC-20 repayment verified":"Canonical transaction reverted; operator review required"));
    }).immediate();
  }
  async scanOrphans(from:number,to:number){
    await this.chain();
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||to-from>=256||
      to>await this.provider.getBlockNumber()-this.network.confirmations+1) throw new Error("invalid_orphan_window");
    const logs=await this.provider.getLogs({address:this.network.contract,fromBlock:from,toBlock:to,
      topics:vaultAbi.encodeFilterTopics("Paid",[null,null,this.network.merchant])});
    if(logs.length>100)throw new Error("orphan_scan_too_dense");
    const missing=[];
    for(const log of logs){
      const requestId=String(vaultAbi.parseLog(log)?.args[3]).toLowerCase();
      if(this.store.get(requestId))continue;
      const payment=await this.original(log.transactionHash,requestId);
      const row={...payment,status:"INVESTIGATE_MISSING_DELIVERY_RECORD"};
      this.store.db.prepare("INSERT OR IGNORE INTO payment_orphans(txHash,logIndex,record) VALUES(?,?,?)")
        .run(row.txHash,row.logIndex,JSON.stringify(row));
      missing.push(row);
    }
    return missing;
  }
}
