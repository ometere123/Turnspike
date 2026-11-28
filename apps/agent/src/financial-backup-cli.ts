import {readFileSync} from "node:fs";
import {backupFinancialState,restoreFinancialState} from "./financial-backup";
import {errorCode} from "./payments";
async function main(){
  if(process.platform!=="win32")process.umask(0o077);
  const [command,source,target,confirm]=process.argv.slice(2);
  if(!source||!target)throw new Error("financial_backup_arguments_required");
  if(command==="backup"&&confirm==="WRITERS_STOPPED") await backupFinancialState(JSON.parse(readFileSync(source,"utf8")),target);
  else if(command==="restore") await restoreFinancialState(source,target);
  else throw new Error("financial_backup_arguments_required");
  console.log(command==="restore"?"Restored to a fresh directory with financial hold active.":"Backup complete.");
}
main().catch(error=>{console.error(errorCode(error));process.exitCode=1;});
