# Downloads a portable Node.js into .tools/node and verifies its published SHA-256 checksum.
param([Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$tools = Join-Path (Split-Path $PSScriptRoot -Parent) '.tools'
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$name = "node-v$Version-win-$arch"
$base = "https://nodejs.org/dist/v$Version"
$zip = Join-Path $tools "$name.zip"
New-Item -ItemType Directory -Force -Path $tools | Out-Null

Write-Host "Downloading Node.js $Version ($arch) into $tools ..."
# WebClient takes the path literally; -OutFile would read [ ] in folder names as wildcards.
(New-Object Net.WebClient).DownloadFile("$base/$name.zip", $zip)
$sums = (Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt").Content
$line = $sums -split "`n" | Where-Object { $_.Trim().EndsWith(" $name.zip") } | Select-Object -First 1
if (-not $line) { throw "No published checksum for $name.zip." }
$expected = ($line.Trim() -split '\s+')[0]
# .NET hashing: Get-FileHash is missing in some restricted PowerShell sessions.
$stream = [IO.File]::OpenRead($zip)
try { $actual = -join ([Security.Cryptography.SHA256]::Create().ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) }
finally { $stream.Dispose() }
if ($actual -ne $expected) { Remove-Item -LiteralPath $zip; throw 'Checksum mismatch; the download was discarded.' }

# Windows' own tar copes with paths over 260 characters, which npm's files can reach.
$target = Join-Path $tools 'node'
$partial = Join-Path $tools 'node.partial'
# Delete through .NET so that no shell ever parses the path (an & in it must never split it).
foreach ($dir in $target, $partial) { if ([IO.Directory]::Exists("\\?\$dir")) { [IO.Directory]::Delete("\\?\$dir", $true) } }
New-Item -ItemType Directory -Path $partial | Out-Null
& "$env:SystemRoot\System32\tar.exe" -xf $zip -C $partial --strip-components=1
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the Node.js archive.' }
Rename-Item -LiteralPath $partial -NewName 'node'
Remove-Item -LiteralPath $zip
Write-Host 'Portable Node.js is ready.'
