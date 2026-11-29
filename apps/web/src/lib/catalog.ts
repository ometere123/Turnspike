import { config } from "@/lib/config";
export type CatalogService={id:string;name:string;description:string;merchantName:string;merchant:string;endpoint:string;method:"GET";
  identity?:{name:string;status:string;checkedAt?:string};priceBase:number;category:string;limitations:string;chainId:number;output:object;input?:object;documentation?:string;walletVerified?:boolean;endpointVerified?:boolean};
const project={merchantName:"Turnspike · project-operated",merchant:config.merchant,method:"GET" as const,chainId:config.chainId};
export const builtins:CatalogService[]=[
  {...project,id:"turnspike.qusdc-activity.v1",name:"QUSDC Activity Intelligence",description:"Summarize QUSDC transfers for a wallet at a fixed block snapshot.",
    endpoint:config.gatewayUrl+"/v1/qusdc-activity/{address}?blocks=1000",priceBase:2000,category:"finance",
    input:{address:"EVM address",blocks:"Optional integer from 100 to 50,000"},output:{schema:"Turnspike QUSDC activity report v1",incoming:"Transfer totals",outgoing:"Transfer totals",netBase:"Decimal integer string",provenance:"RPC snapshot"},
    limitations:"Coverage is limited to QUSDC Transfer events in the requested block window. RPC availability determines delivery."},
  {...project,id:"turnspike.address.v1",name:"Address Intelligence",description:"Read an address’s balances and contract status.",endpoint:config.gatewayUrl+"/v1/address/{address}",
    priceBase:1000,category:"data",input:{address:"EVM address"},output:{atBlock:"integer",qieWei:"integer string",qusdcBaseUnits:"integer string",isContract:"boolean"},
    limitations:"Point-in-time balances and code status on the gateway's chain."},
  {...project,id:"turnspike.block.v1",name:"Block Summary",description:"Read the latest block number, timestamp and transaction count.",endpoint:config.gatewayUrl+"/v1/block-summary",
    priceBase:1000,category:"network",input:{},output:{chainId:"integer",blockNumber:"integer",timestamp:"integer",txCount:"integer"},limitations:"The head block may change or be reorganized."},
];
export const catalogApi=process.env.NEXT_PUBLIC_AGENT_WORKSPACE_URL?.replace(/\/$/,"");
export function formatBase(value:number|string|bigint,decimals=6) {
  const number=BigInt(value), absolute=number<0n?-number:number, scale=10n**BigInt(decimals);
  return (number<0n?"-":"")+String(absolute/scale)+"."+String(absolute%scale).padStart(decimals,"0");
}
export function formatGas(value:string) {
  const wei=BigInt(value);
  if (wei>0n && wei<1_000_000_000_000n) return "<0.000001";
  return formatBase(wei/1_000_000_000_000n).replace(/\.?0+$/, "");
}
export function parseQusdc(value:string) {
  if(!/^\d{1,7}(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole,fraction=""]=value.split(".");
  const units=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,"0"));
  return units<=1_000_000_000n?Number(units):null;
}
