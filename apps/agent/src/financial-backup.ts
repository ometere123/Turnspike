import { createHash } from "node:crypto";
import { constants, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname,join,resolve } from "node:path";
import Database from "better-sqlite3";
import { Store } from "../../../packages/middleware/src/store";
import { State } from "./state";

const names=["gateway.sqlite","agent.sqlite","journal.json"] as const;
async function digest(path:string){
  const hash=createHash("sha256");
  for await(const part of createReadStream(path))hash.update(part);
  return hash.digest("hex");
}
function opened(path:string){
  return new Database(path,{readonly:true,fileMustExist:true});
}
function check(path:string){
  const db=opened(path);
  try{if(db.pragma("integrity_check",{simple:true})!=="ok")throw new Error("backup_integrity_failed");}
  finally{db.close();}
}
export async function backupFinancialState(source:{gatewayDb:string;stateDb:string;journal:string},target:string){
  if(new Set([source.gatewayDb,source.stateDb,source.journal].map(x=>resolve(x))).size!==3)throw new Error("distinct_backup_sources_required");
  const gateway=opened(source.gatewayDb),state=opened(source.stateDb);
  try{
    if(gateway.prepare("SELECT 1 FROM payments WHERE state='DELIVERING' LIMIT 1").get()||
      state.prepare("SELECT 1 FROM session LIMIT 1").get())throw new Error("backup_writers_active");
    mkdirSync(target,{mode:0o700});
    await gateway.backup(join(target,names[0]));
    await state.backup(join(target,names[1]));
    copyFileSync(source.journal,join(target,names[2]),constants.COPYFILE_EXCL);
    check(join(target,names[0]));check(join(target,names[1]));
    writeFileSync(join(target,"manifest.json"),JSON.stringify({version:1,
      created:new Date().toISOString(),sha256:await Promise.all(names.map(n=>digest(join(target,n))))},null,2),{flag:"wx",mode:0o600});
  }finally{gateway.close();state.close();}
}
export async function restoreFinancialState(backup:string,destination:string){
  const dest=resolve(destination);
  if(existsSync(dest))throw new Error("restore_requires_fresh_directory");
  const manifest=JSON.parse(readFileSync(join(backup,"manifest.json"),"utf8"));
  if(manifest.version!==1||!Array.isArray(manifest.sha256)||manifest.sha256.length!==names.length)throw new Error("invalid_backup_manifest");
  const staged=mkdtempSync(join(dirname(dest),".financial-restore-"));
  for(const [i,n] of names.entries()){
    copyFileSync(join(backup,n),join(staged,n),constants.COPYFILE_EXCL);
    if(await digest(join(staged,n))!==manifest.sha256[i])throw new Error("backup_checksum_mismatch");
  }
  check(join(staged,names[0]));check(join(staged,names[1]));
  const store=new Store(join(staged,names[0]));
  try{store.setMeta("financialRestoreHold",new Date().toISOString());}
  finally{store.close();}
  const agent=new State(join(staged,names[1]));
  try{agent.db.prepare("INSERT OR IGNORE INTO operational_holds VALUES ('restore')").run();}
  finally{agent.db.close();}
  renameSync(staged,dest);
}
