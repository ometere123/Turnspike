# Run in PowerShell 7 from the repository. The password is sent only via stdin.
$ErrorActionPreference = 'Stop'
$password = Read-Host 'New dedicated signer password (at least 16 characters)' -AsSecureString
$confirmation = Read-Host 'Confirm dedicated signer password' -AsSecureString
$first = ConvertFrom-SecureString -SecureString $password -AsPlainText
$second = ConvertFrom-SecureString -SecureString $confirmation -AsPlainText
try {
    if ($first.Length -lt 16 -or $first -cne $second) {
        throw 'Use a matching password of at least 16 characters.'
    }
    $directory = Join-Path $env:LOCALAPPDATA ('TurnspikeSigner-' + [Guid]::NewGuid())
    New-Item -ItemType Directory -Path $directory | Out-Null
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    icacls $directory /inheritance:r /grant:r "${identity}:(OI)(CI)F" | Out-Null
    if ($LASTEXITCODE) { throw 'Unable to protect signer directory.' }
    $destination = Join-Path $directory 'agent-keystore.json'
    $script = @'
const fs = require("node:fs");
const { Wallet } = require("ethers");
async function generate() {
  const password = JSON.parse(fs.readFileSync(0,"utf8"));
  const wallet = Wallet.createRandom();
  const encrypted = await wallet.encrypt(password);
  fs.writeFileSync(process.argv[1], encrypted, { flag:"wx",mode:0o600 });
  const reopened = await Wallet.fromEncryptedJson(fs.readFileSync(process.argv[1],"utf8"),password);
  if (reopened.address !== wallet.address) throw new Error("address mismatch");
  console.log(reopened.address);
}
generate().catch(()=>{console.error("Keystore generation or verification failed.");process.exitCode=1;});
'@
    Push-Location (Split-Path $PSScriptRoot -Parent)
    try {
        $address = ConvertTo-Json -InputObject $first -Compress | node -e $script $destination
        if ($LASTEXITCODE -ne 0 -or $address -notmatch '^0x[0-9a-fA-F]{40}$') {
            throw 'Signer generation did not complete.'
        }
        Write-Output "Verified signer address: $address"
        Write-Output "Encrypted keystore: $destination"
    } finally { Pop-Location }
} finally {
    Remove-Variable first, second, password, confirmation -ErrorAction SilentlyContinue
}
