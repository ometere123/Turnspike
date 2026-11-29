import { expect,test } from "@playwright/test";
import { Wallet } from "ethers";

test("lists project-operated services and opens a detail with no execution",async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/services");
  await expect(page.getByRole("link",{name:"QUSDC Activity Intelligence"})).toBeVisible();
  await page.getByLabel("Filter by category").selectOption("network");
  await expect(page.getByRole("link",{name:"Address Intelligence"})).toHaveCount(0);
  await page.getByRole("link",{name:"Block Summary"}).click();
  await expect(page.getByRole("heading",{name:"Block Summary"})).toBeVisible();
  await expect(page.getByText("Live quote required",{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath("phase05-service-mobile.png"),fullPage:true});
  await page.getByRole("link",{name:"Open Agent Workspace"}).click();
  await expect(page.getByRole("heading",{name:"Connect to the workspace"})).toBeVisible();
});

test("submits a merchant service, verifies its wallet, and leaves it private pending review",async({page,request})=>{
  const wallet=Wallet.createRandom();
  await page.goto("/merchant");
  for (const [label,value] of Object.entries({"Service name":"Status count","Proposed slug":"status-count-test","Description":"Test seller uptime",
    "Merchant display name":"Project-operated test seller","Receiving wallet":wallet.address,"HTTPS API endpoint":"https://seller.example.com/status-count",
    "Turnspike challenge resource ID":"status-count","Catalog price in QUSDC":"0.001000","Usage limitations":"Process uptime resets.",
    "Output fields":'{"uptime":{"type":"integer"}}'})) await page.getByLabel(label,{exact:true}).fill(value);
  await page.getByRole("button",{name:"Submit for ownership verification"}).click();
  const challenge=page.getByLabel("Sign this exact message",{exact:false});
  await expect(challenge).toBeVisible();
  await page.getByLabel("Wallet signature").fill(await wallet.signMessage(await challenge.inputValue()));
  await page.getByRole("button",{name:"Verify wallet signature"}).click();
  await expect(page.getByText("Wallet ownership verified.",{exact:false})).toBeVisible();
  const api=process.env.E2E_WORKSPACE!+"/v1/catalog";
  expect((await (await request.get(api)).json()).services).toEqual([]);
  expect((await request.post(api+"/publish",{data:{}})).status()).toBe(404);
  expect((await request.get(api+"/registrations")).status()).toBe(404);
});
