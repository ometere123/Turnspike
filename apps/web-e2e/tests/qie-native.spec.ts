import {expect,test} from "@playwright/test";
test("chooses native QIE over an alternate injected wallet and responds to chain and disconnect events",async({page},info)=>{
  await page.addInitScript(()=>{
    const events:Record<string,(value:unknown)=>void>={};
    let chain="0x7c6";
    Object.assign(window,{
      qie:{request:async ({method}:{method:string})=>{
        if(method==="eth_requestAccounts"||method==="eth_accounts") return ["0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"];
        if(method==="eth_chainId") return chain;
        throw Object.assign(new Error("Method unavailable"),{code:4200});
      },on:(name:string,fn:(value:unknown)=>void)=>{events[name]=fn;},removeListener:(name:string)=>{delete events[name];}},
      ethereum:{request:async()=>{throw new Error("Wrong provider");}},
      qieFixture:(name:string,value:unknown)=>{if(name==="chainChanged")chain=String(value);events[name]?.(value);},
    });
  });
  await page.goto("/app");
  await page.getByRole("button",{name:"Connect wallet"}).first().click();
  await page.getByRole("button",{name:"Connect QIE Wallet"}).click();
  await expect(page.getByText("Connected wallet").first()).toBeAttached();
  await expect(page.getByText("Local test network",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("phase06-wallet-desktop.png"),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:info.outputPath("phase06-wallet-mobile.png"),fullPage:true});
  await page.evaluate(()=>Reflect.get(window,"qieFixture")("chainChanged","0x1"));
  const network=page.getByRole("button",{name:/switch network/i}).first();
  await expect(network).toBeVisible();
  await network.click();
  await expect(page.getByText("Method unavailable",{exact:true})).toBeVisible();
  await page.evaluate(()=>Reflect.get(window,"qieFixture")("disconnect",{}));
  await expect(page.getByRole("button",{name:"Connect wallet"}).first()).toBeVisible();
});

test("signs a merchant registration with the selected native QIE wallet after a rejected signature",async({page})=>{
  const {Wallet,getBytes}=await import("ethers");
  const wallet=Wallet.createRandom();
  await page.exposeFunction("localQieFixtureSign",(hex:string)=>wallet.signMessage(getBytes(hex)));
  await page.addInitScript(address=>{
    let reject=true;
    Object.assign(window,{qie:{request:async ({method,params}:{method:string;params:string[]})=>{
      if(method==="eth_requestAccounts"||method==="eth_accounts") return [address];
      if(method==="eth_chainId") return "0x7c6";
      if(method==="personal_sign"){
        if(reject){reject=false;throw Object.assign(new Error("Declined"),{code:4001});}
        return Reflect.get(window,"localQieFixtureSign")(params[0]);
      }
      throw Object.assign(new Error("Unsupported"),{code:4200});
    }}});
  },wallet.address);
  await page.goto("/merchant");
  for(const [label,value] of Object.entries({"QIE ID (optional)":"fixture.qie","Service name":"Native wallet fixture","Proposed slug":"native-wallet-fixture","Description":"Test seller uptime",
    "Merchant display name":"Local project fixture","Receiving wallet":wallet.address,"HTTPS API endpoint":"https://seller.example.com/status",
    "Turnspike challenge resource ID":"status","Catalog price in QUSDC":"0.001000","Usage limitations":"Local fixture only.","Output fields":'{"uptime":{"type":"integer"}}'})){
    await page.getByLabel(label,{exact:true}).fill(value);
  }
  await page.getByRole("button",{name:"Submit for ownership verification"}).click();
  const sign=page.getByRole("button",{name:"Sign with QIE Wallet"});
  await sign.click();
  await expect(page.getByText("The wallet signature request was rejected.")).toBeVisible();
  await sign.click();
  await expect(page.getByText("Wallet ownership verified.",{exact:false})).toBeVisible();
  await expect(page.getByText("QIE ID fixture.qie · Awaiting operator verification.")).toBeVisible();
});
