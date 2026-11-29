import { BrowserProvider, type Eip1193Provider, verifyMessage } from "ethers";

export const qieWalletInstall="https://www.qie.digital/wallet";
export function nativeQieWallet(){
  const provider=typeof window==="undefined"?undefined:(window as Window & {qie?:Eip1193Provider}).qie;
  return typeof provider?.request==="function"?provider:undefined;
}
export async function signQieChallenge(message:string,merchant:string,chainId:number){
  const provider=nativeQieWallet();
  if(!provider) throw new Error("Install QIE Wallet or paste a signature from another wallet.");
  const accounts=await provider.request({method:"eth_requestAccounts"}) as string[];
  const matches=()=>provider.request({method:"eth_chainId"}).then(value=>Number(value)===chainId);
  if(accounts[0]?.toLowerCase()!==merchant.toLowerCase()) throw new Error("Select the registered receiving wallet.");
  if(!await matches()) throw new Error("Select the registration network in QIE Wallet.");
  let signature:string;
  try { signature=await (await new BrowserProvider(provider).getSigner(merchant)).signMessage(message); }
  catch(error) {
    const code=(error as {code?:string|number})?.code;
    if(code===4001||code==="ACTION_REJECTED") throw new Error("The wallet signature request was rejected.");
    throw new Error("QIE Wallet could not sign this message. You can paste a signature from another wallet.");
  }
  const current=await provider.request({method:"eth_accounts"}) as string[];
  if(!await matches() || current[0]?.toLowerCase()!==merchant.toLowerCase() ||
    verifyMessage(message,signature).toLowerCase()!==merchant.toLowerCase()) throw new Error("Wallet or network changed while signing.");
  return signature;
}
