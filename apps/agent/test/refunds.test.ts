import {expect,it} from "vitest";
import {HDNodeWallet,Wallet} from "ethers";
import {join} from "node:path";
import {FileJournal} from "../../../packages/client/src";
import {Refunds} from "../../../packages/middleware/src/refunds";
import {Store} from "../../../packages/middleware/src/store";
import {State} from "../src/state";
import {paymentRuntime} from "../src/payments";
import {fixture} from "./fixture";

it("fences delivery, verifies a merchant refund after restart, and finds a lost challenge",async()=>{
  const local=await fixture();
  const state=new State(":memory:");
  const rune=state.start("Recover or refund a report","fixture",4000,"refundable");
  const runtime=paymentRuntime(local.config,local.agent.privateKey,state,new FileJournal(join(local.directory,"refund-test-journal.json")));
  const merchant=HDNodeWallet.fromPhrase("test test test test test test test test test test test junk",undefined,"m/44'/60'/0'/0/2").connect(local.provider);
  const network={...local.config,merchant:merchant.address,confirmations:1};
  const store=local.gw.store;
  const refunds=new Refunds(store,network);
  const originalFetch=globalThis.fetch;
  let failed=true;
  globalThis.fetch=async(input,init)=>{
    if(failed&&String(input)===local.config.rpc&&typeof init?.body==="string"&&JSON.parse(init.body).method==="eth_getLogs") throw new Error("fixture_outage");
    return originalFetch(input,init);
  };
  try{
    const execute=runtime.executor(rune,new AbortController().signal,()=>{});
    const args=JSON.stringify({service:"turnspike.qusdc-activity.v1",address:local.target,blocks:100});
    const initialVault=(await local.vault.account(local.config.owner)).balance;
    const initialOwner=await local.token.balanceOf(local.config.owner), initialMerchant=await local.token.balanceOf(merchant.address);
    await execute("purchase_service",args);
    const purchase=state.purchases(rune)[0];
    expect(purchase.status).toBe("paid_pending");
    const request={requestId:purchase.requestId!,txHash:purchase.hash!,purchaseKey:purchase.key,owner:local.config.owner,
      merchant:merchant.address,agent:local.agent.address,amount:"2000",reason:"Permanent fixture outage"};
    await expect(refunds.request({...request,amount:"1999"})).rejects.toThrow("invalid_refund_request");
    await expect(refunds.request({...request,owner:Wallet.createRandom().address})).rejects.toThrow("invalid_refund_request");
    await expect(refunds.request({...request,merchant:Wallet.createRandom().address})).rejects.toThrow("invalid_refund_request");
    await expect(refunds.request({...request,txHash:"0x"+"f".repeat(64)})).rejects.toThrow("payment_unverified");
    const badNetwork=new Refunds(store,{...network,token:Wallet.createRandom().address});
    try{await expect(badNetwork.request(request)).rejects.toThrow("wrong_refund_network");}finally{badNetwork.close();}
    const buyerRequest=await refunds.request(request);
    expect((await refunds.request(request)).id).toBe(buyerRequest.id);
    const lease=store.claimDelivery(request.requestId,30)!;
    expect(lease).toBeTruthy();
    await expect(refunds.intent(buyerRequest.id)).rejects.toThrow("delivery_not_refundable");
    expect(store.releaseDelivery(request.requestId,lease,"fixture_failed")).toBe(true);
    const intent=await refunds.intent(buyerRequest.id);
    const text=refunds.message(intent);
    await expect(refunds.approve(buyerRequest.id,intent,await Wallet.createRandom().signMessage(text))).rejects.toThrow("refund_authorization_invalid");
    const signature=await merchant.signMessage(text);
    const outcomes=await Promise.allSettled([refunds.approve(buyerRequest.id,intent,signature),refunds.approve(buyerRequest.id,intent,signature)]);
    const approved=outcomes.flatMap(result=>result.status==="fulfilled"?[result.value]:[]);
    expect(approved).toHaveLength(1);
    expect(store.claimDelivery(request.requestId,30)).toBeNull();
    await expect(refunds.reconcile(buyerRequest.id,"0x"+"e".repeat(64))).rejects.toThrow("refund_submission_unseen");
    expect(refunds.get(buyerRequest.id).state).toBe("SUBMISSION_UNCERTAIN");
    await expect(refunds.intent(buyerRequest.id)).rejects.toThrow("refund_not_requestable");
    failed=false;
    await local.provider.send("evm_setAutomine",[false]);
    const sent=await merchant.sendTransaction({to:approved[0].to,data:approved[0].data,nonce:approved[0].nonce,value:0,gasLimit:100000});
    const pending=await refunds.reconcile(buyerRequest.id,sent.hash);
    expect(pending.state).toBe("SUBMISSION_PENDING");
    await local.provider.send("evm_mine",[]);
    await local.provider.send("evm_setAutomine",[true]);
    const restored=new Store(join(local.directory,"gateway.sqlite"));
    const reopened=new Refunds(restored,network);
    try{
      const final=await reopened.reconcile(buyerRequest.id,sent.hash);
      expect(final).toMatchObject({state:"REFUND_CONFIRMED",refundTx:sent.hash,amount:"2000"});
      expect(final.refundLog).toEqual(expect.any(Number));
      expect((await reopened.reconcile(buyerRequest.id,sent.hash)).state).toBe("REFUND_CONFIRMED");
    }finally{reopened.close();restored.close();}
    expect(await local.token.balanceOf(local.config.owner)).toBe(initialOwner+2000n);
    expect(await local.token.balanceOf(merchant.address)).toBe(initialMerchant);
    expect((await local.vault.account(local.config.owner)).balance).toBe(initialVault-2000n);

    const lost="0x"+"ab".repeat(32);
    store.insert({requestId:lost,nonce:"fixture-restore-loss",resourceId:"/lost",merchant:merchant.address,priceBase:"1000",
      chainId:31337,contract:local.config.contract,expiresAt:Math.floor(Date.now()/1000)+60});
    const lostTx=await local.vault.connect(local.agent).getFunction("pay")(local.config.owner,merchant.address,lost,1000n);
    const receipt=await lostTx.wait();
    store.db.prepare("DELETE FROM payments WHERE requestId=?").run(lost);
    const orphan=await refunds.scanOrphans(receipt.blockNumber,receipt.blockNumber);
    expect(orphan).toMatchObject([{requestId:lost,txHash:lostTx.hash,logIndex:expect.any(Number),status:"INVESTIGATE_MISSING_DELIVERY_RECORD"}]);
    expect(store.get(lost)).toBeUndefined();
    expect(store.db.prepare("SELECT count(*) n FROM refunds").get()).toMatchObject({n:1});
    const run2=state.start("Another paid delivery","fixture",4000,"refundable");
    failed=true;
    await runtime.executor(run2,new AbortController().signal,()=>{})("purchase_service",args);
    const secondary=state.purchases(run2)[0];
    expect(secondary.status).toBe("paid_pending");
    const second=await refunds.request({...request,requestId:secondary.requestId!,txHash:secondary.hash!,purchaseKey:secondary.key});
    const heldBalance=await local.token.balanceOf(merchant.address);
    const outgoing=local.token.connect(merchant).getFunction("transfer");
    await (await outgoing(local.config.owner,heldBalance)).wait();
    await expect(refunds.intent(second.id)).rejects.toThrow("merchant_insufficient_token");
    await (await local.token.transfer(merchant.address,heldBalance)).wait();
    const secondIntent=await refunds.intent(second.id);
    const secondTx=await refunds.approve(second.id,secondIntent,await merchant.signMessage(refunds.message(secondIntent)));
    await expect(refunds.reconcile(second.id,sent.hash)).rejects.toThrow("refund_transaction_mismatch");
    await local.provider.send("evm_setAutomine",[false]);
    const reverting=await merchant.sendTransaction({to:secondTx.to,data:secondTx.data,nonce:secondTx.nonce,value:0,gasLimit:22000});
    await local.provider.send("evm_mine",[]);
    await local.provider.send("evm_setAutomine",[true]);
    expect((await refunds.reconcile(second.id,reverting.hash)).state).toBe("FAILED");
    expect(store.claimDelivery(secondary.requestId!,30)).toBeNull();
    failed=false;
    const run3=state.start("Successful delivery","fixture",2000,"refundable");
    await runtime.executor(run3,new AbortController().signal,()=>{})("purchase_service",args);
    const delivered=state.purchases(run3)[0];
    expect(delivered.status).toBe("delivered");
    await expect(refunds.request({...request,requestId:delivered.requestId!,txHash:delivered.hash!,purchaseKey:delivered.key}))
      .rejects.toThrow("delivery_not_refundable");
    console.log(JSON.stringify({original:purchase.hash,refund:sent.hash,orphan:lostTx.hash,ownerBefore:String(initialOwner),
      ownerAfter:String(initialOwner+2000n),merchantBefore:String(initialMerchant),merchantAfter:String(initialMerchant),
      vaultBefore:String(initialVault),vaultAfterRefund:String(initialVault-2000n)}));
  }finally{
    globalThis.fetch=originalFetch;
    await local.provider.send("evm_setAutomine",[true]).catch(()=>{});
    refunds.close();runtime.close();state.db.close();await local.stop();
  }
},95000);
