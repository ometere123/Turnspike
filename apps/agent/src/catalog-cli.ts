import { existsSync } from "node:fs";
import Database from "better-sqlite3";
import { guardedFetch } from "./registry";
import { Catalog } from "./catalog";
const [file,domain,operation,id,value]=process.argv.slice(2);
if(!file || !domain || !operation || !id) throw new Error("Usage: catalog <sqlite> <web-origin> <review|identity|endpoint|approved|published|rejected|suspended> <registration-id> [review-note]");
if(!existsSync(file)) throw new Error("catalog_database_not_found");
const db=new Database(file,{fileMustExist:true});
db.pragma("busy_timeout = 5000");
async function main(){
 try {
  const catalog=new Catalog(db,new URL(domain).origin);
  if(operation==="review") console.log(JSON.stringify(catalog.review(id),null,2));
  else if(operation==="identity") console.log(JSON.stringify(await catalog.verifyIdentity(id),null,2));
  else if(operation==="endpoint") {
    const row=catalog.review(id);
    if(!row.walletAt || row.status!=="pending ownership verification") throw new Error("wallet_verification_required");
    const url=new URL(row.verificationUrl);
    if(url.protocol!=="https:") throw new Error("https_required");
    const response=await guardedFetch({services:[{origin:url.origin}],chainId:row.definition.chainId},256)(url);
    if(response.status!==200 || !/^text\/plain(?:;|$)/i.test(response.headers.get("content-type")??"")) throw new Error("invalid_endpoint_proof");
    catalog.endpoint(id,(await response.text()).trim());
  }
  else if(operation==="approved" || operation==="published" || operation==="rejected" || operation==="suspended") {
    if(["approved","published"].includes(operation)&&process.env.AGENT_CATALOG_PUBLICATION_ENABLED==="false")
      throw new Error("catalog_publication_disabled");
    catalog.transition(id,operation,value??"");
  }
  else throw new Error("invalid_operation");
 } finally {db.close();}
}
main().catch(error=>{
  const code=error instanceof Error && /^[a-z][a-z0-9_]{1,63}$/.test(error.message)?error.message:"catalog_operation_failed";
  console.error(code);process.exitCode=1;
});
