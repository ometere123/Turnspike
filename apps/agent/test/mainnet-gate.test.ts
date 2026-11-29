import { Wallet } from "ethers";
import { expect, test } from "vitest";
import { FileJournal } from "../../../packages/client/src";
import { paymentRuntime } from "../src/payments";
import { State } from "../src/state";

test("mainnet configuration fails closed before reserving or submitting a purchase", async () => {
  const wallet = Wallet.createRandom();
  const config = {
    owner: Wallet.createRandom().address, agent: wallet.address, chainId: 1990,
    contract: "0xa2f2e042861a593cc582c6d2d43a24457dcf5d9c",
    token: "0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5",
    rpc: "https://rpc1mainnet.qie.digital/", budgetBase: 2000, maxPriceBase: 2000,
    maxGasWei: "2000000000000000", reserveGasWei: "1000000000000000",
    services: [{ id: "turnspike.qusdc-activity.v1", description: "QUSDC activity", kind: "activity",
      origin: "https://turnspike-qie.fly.dev", merchant: "0xceeFC1Cf07984D823Db90FaC317069F8BDCDB761", priceBase: 2000 }],
  };
  const state = new State(":memory:");
  const journal = new FileJournal("unused-mainnet-test-journal.json");
  expect(() => paymentRuntime({ ...config, rpc: "https://other.example/" }, wallet.privateKey, state, journal))
    .toThrow("invalid_mainnet_canary_configuration");
  const runtime = paymentRuntime(config, wallet.privateKey, state, journal);
  try {
    const execute = runtime.executor("test-run", new AbortController().signal, () => {});
    await expect(execute("purchase_service", JSON.stringify({ service: config.services[0].id, address: config.owner, blocks: 1000 })))
      .rejects.toThrow("agent_purchases_disabled");
    expect(state.db.prepare("SELECT COUNT(*) AS count FROM purchases").get()).toEqual({ count: 0 });
  } finally {
    runtime.close();
    state.db.close();
  }
});
