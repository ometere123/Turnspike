import { existsSync,readFileSync } from "node:fs";
import { Store } from "../../../packages/middleware/src/store";
import { Refunds,type RefundNetwork } from "../../../packages/middleware/src/refunds";
import { errorCode } from "./payments";

async function main(){
  const [file,operation,id,value]=process.argv.slice(2);
  if(!file||!operation)throw new Error("refund_operator_arguments_required");
  const config=JSON.parse(readFileSync(file,"utf8")) as RefundNetwork & {dbPath:string};
  if(!existsSync(config.dbPath))throw new Error("authoritative_gateway_database_required");
  const store=new Store(config.dbPath);
  const refunds=new Refunds(store,config);
  try {
    let result:unknown;
    if(operation==="list") result=(store.db.prepare("SELECT id FROM refunds ORDER BY rowid DESC LIMIT 100").all() as {id:string}[])
      .flatMap(({id})=>{try{return [refunds.view(refunds.get(id))];}catch{return [];}});
    else if(operation==="inspect") result=refunds.view(refunds.get(id));
    else if(operation==="intent"){const intent=await refunds.intent(id);result={intent,message:refunds.message(intent)};}
    else if(operation==="approve"){
      const {intent,signature}=JSON.parse(readFileSync(value,"utf8"));
      result=await refunds.approve(id,intent,signature);
    }
    else if(operation==="reject") result=refunds.reject(id,value??"");
    else if(operation==="reconcile") result=await refunds.reconcile(id,value);
    else if(operation==="orphans") result=await refunds.scanOrphans(Number(id),Number(value));
    else throw new Error("invalid_refund_operator_command");
    console.log(JSON.stringify(result,null,2));
  } finally {refunds.close();store.close();}
}
main().catch(error=>{console.error(errorCode(error));process.exitCode=1;});
