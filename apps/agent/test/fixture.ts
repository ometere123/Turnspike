import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Contract, ContractFactory, JsonRpcProvider, NonceManager, HDNodeWallet } from "ethers";
import { createGateway } from "../../gateway/src/server";
import { root } from "../src/registry";

async function port() {
  const server = createServer().listen(0,"127.0.0.1");
  await once(server,"listening");
  const {port} = server.address() as {port:number};
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  return port;
}
export async function fixture(options:{minimumHead?:number}={}) {
  const p = await port(), gwPort = await port();
  const rpc = "http://127.0.0.1:"+p, origin = "http://127.0.0.1:"+gwPort;
  const child = spawn(process.execPath,[join(root,"node_modules/hardhat/internal/cli/bootstrap.js"),"node","--hostname","127.0.0.1","--port",String(p)],{cwd:root,stdio:"ignore"});
  const provider = new JsonRpcProvider(rpc,31337,{cacheTimeout:-1});
  const directory = mkdtempSync(join(tmpdir(),"turnspike-agent-fixture-"));
  let close = () => {};
  async function stop() { close(); provider.destroy(); child.kill(); }
  try {
    let ready = false;
    for (let t=0;t<100;t++) {
      try {
        const response = await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_chainId",params:[]}),signal:AbortSignal.timeout(1000)});
        if ((await response.json()).result === "0x7a69") { ready=true;break; }
      } catch { /* starting */ }
      if (child.exitCode !== null) break;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    if (!ready) throw new Error("local_chain_boot_failed");
    const owner = new NonceManager(await provider.getSigner(0));
    // The public local chain accounts are disposable. Use the known Hardhat index 1 key from the standard test mnemonic.
    const localAgent = HDNodeWallet.fromPhrase("test test test test test test test test test test test junk",undefined,"m/44'/60'/0'/0/1").connect(provider);
    const merchant = await (await provider.getSigner(2)).getAddress();
    const target = await (await provider.getSigner(3)).getAddress();
    const artifact = (name:string) => JSON.parse(readFileSync(join(root,"artifacts/contracts",name),"utf8"));
    async function deploy(name:string,...args:unknown[]) {
      const a = artifact(name);
      const result = await new ContractFactory(a.abi,a.bytecode,owner).deploy(...args);
      await result.waitForDeployment();
      return new Contract(await result.getAddress(),a.abi,owner);
    }
    const token = await deploy("test-helpers/MockERC20.sol/MockERC20.json");
    const vault = await deploy("TurnpikeAllowance.sol/TurnpikeAllowance.json",token.target,5_000_000n);
    const ownerAddress = await owner.getAddress();
    await (await token.mint(ownerAddress,3_000_000n)).wait();
    await (await token.mint(target,500_000n)).wait();
    await (await token.transfer(target,125_000n)).wait();
    await (await token.connect(await provider.getSigner(3)).getFunction("transfer")(merchant,50_000n)).wait();
    await (await token.approve(vault.target,1_000_000n)).wait();
    await (await vault.deposit(1_000_000n)).wait();
    await (await vault.setPolicy(localAgent.address,10_000n,30_000n)).wait();
    await (await vault.setMerchant(merchant,true)).wait();
    if(options.minimumHead!==undefined){
      const head=Number(BigInt(await provider.send("eth_blockNumber",[])));
      const additional=options.minimumHead-head;
      if(additional>0) await provider.send("hardhat_mine",["0x"+additional.toString(16)]);
    }
    const gw = createGateway({
      RPC_URL_1:rpc,CHAIN_ID:"31337",QUSDC_ADDRESS:String(token.target),ALLOWANCE_ADDRESS:String(vault.target),MERCHANT_ADDRESS:merchant,
      HMAC_SECRET:"fixture-local-hardhat-only-unsigned-dummy",DB_PATH:join(directory,"gateway.sqlite"),CONFIRMATIONS:"1",
      DEMO_ENABLED:"false",RECONCILE:"false",PAYMENT_CHALLENGE_HOLD_FILE:join(directory,"disable-challenges"),
    });
    const server = gw.app.listen(gwPort,"127.0.0.1");
    close = () => { server.close(); server.closeAllConnections(); gw.close(); };
    await once(server,"listening");
    const config = {
      owner:ownerAddress,agent:localAgent.address,budgetBase:4000,maxPriceBase:2500,chainId:31337,
      contract:String(vault.target),token:String(token.target),rpc,maxGasWei:"2000000000000000",reserveGasWei:"1000000000000000",
      services:[
        {id:"turnspike.qusdc-activity.v1",description:"QUSDC transfer flows, mint and burn, over a wallet block window",origin,merchant,priceBase:2000,kind:"activity"},
        {id:"turnspike.address.v1",description:"Current address balances and contract status",origin,merchant,priceBase:1000,kind:"address"},
        {id:"turnspike.block.v1",description:"Latest block and transaction count",origin,merchant,priceBase:1000,kind:"block"},
      ],
    };
    return { config,target,agent:localAgent,provider,vault,token,gw,directory,stop };
  } catch (e) { await stop(); throw e; }
}
