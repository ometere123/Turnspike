# Run locally in PowerShell 7. No deployment or transaction is performed.
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$directory = Join-Path $env:LOCALAPPDATA ('TurnspikeCanary-' + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $directory | Out-Null
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls $directory /inheritance:r /grant:r "${identity}:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE) { throw 'Unable to protect local canary directory.' }
$secret = Read-Host 'Replacement signer password (hidden, for dormant Fly configuration)' -AsSecureString
$password = ConvertFrom-SecureString -SecureString $secret -AsPlainText
$engine = @'
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {randomBytes,createHash}=require("node:crypto"),{parseEnv}=require("node:util"),{Wallet}=require("ethers");
async function stage(){
  const password=JSON.parse(fs.readFileSync(0,"utf8"));
  const local=path.join(process.env.LOCALAPPDATA,"TurnspikeSigner-ed8ce1f5-4cb6-4537-ac07-07553877f11a","agent-keystore.json");
  const config=JSON.parse(fs.readFileSync("apps/agent/config.mainnet-canary.json","utf8"));
  const wallet=await Wallet.fromEncryptedJson(fs.readFileSync(local,"utf8"),password);
  if(wallet.address!==config.agent)throw new Error("signer_mismatch");
  const modelKey=parseEnv(fs.readFileSync(".env","utf8")).OPENAI_API_KEY?.trim();
  if(!modelKey||!/^sk-[A-Za-z0-9_-]+$/.test(modelKey))throw new Error("invalid_local_model_key");
  const now=Date.now(),expires=Math.min(now+45*60_000,(Math.floor(now/86400000)+1)*86400000-60_000);
  if(expires-now<15*60_000)throw new Error("insufficient_time_before_utc_rollover");
  const quote=randomBytes(32).toString("hex"),grant=randomBytes(32).toString("hex");
  const dir=process.argv[1],passwordEnv="AGENT_CANARY_PASSWORD_BASE64";
  const rows=[{id:"mainnet-canary",hash:createHash("sha256").update(grant).digest("hex"),label:"Authorized mainnet canary",mode:"operator",
    dailyRuns:1,expiresAt:new Date(expires).toISOString(),config,keystore:"/data/agent/canary-keystore.json",passwordEnv}];
  fs.writeFileSync(path.join(dir,"grant"),grant,{mode:0o600,flag:"wx"});
  fs.writeFileSync(path.join(dir,"workspace.json"),JSON.stringify(rows),{mode:0o600,flag:"wx"});
  const secrets={OPENAI_API_KEY:modelKey,[passwordEnv]:Buffer.from(password,"utf8").toString("base64"),
    AGENT_CANARY_QUOTE_TOKEN:quote,PAYMENT_CANARY_QUOTE_TOKEN:quote};
  const input=Object.entries(secrets).map(([name,value])=>name+"="+value).join("\n")+"\n";
  const child=spawnSync("fly.exe",["secrets","import","--stage","--app","turnspike-qie"],{input,stdio:["pipe","ignore","ignore"]});
  if(child.status!==0)throw new Error("stage_failed");
  console.log("Signer verified and protected Fly configuration staged. Production still disabled. Grant expires "+rows[0].expiresAt);
}
stage().catch(error=>{console.error(["signer_mismatch","invalid_local_model_key","insufficient_time_before_utc_rollover","stage_failed"].includes(error.message)?error.message:"canary_configuration_failed");process.exitCode=1;});
'@
Push-Location $repo
try {
    ConvertTo-Json -InputObject $password -Compress | node -e $engine $directory
    if ($LASTEXITCODE) { throw 'Configuration did not complete. Execution is still disabled.' }
} finally {
    Remove-Variable secret, password -ErrorAction SilentlyContinue
    Pop-Location
}
