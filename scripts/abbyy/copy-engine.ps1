<#
.SYNOPSIS
  Copies the ABBYY FineReader Engine that ELO installed, with what it needs, into the git-ignored folder vendor-abbyy.

.DESCRIPTION
  Gives the lab a local copy of the engine (start_finereader.bat then converts without any other machine).
  It copies four folders of an ELO installation: the FineReader Engine, the Textreader's OCR worker jars (they hold
  ELO's licence data), ELO's Licensing folder and ELO's Java. About 2 GB. It never prints licence data.

  The engine and the licence are third-party software and an ELO licence: they stay in vendor-abbyy, which git
  ignores. Never add that folder to a repository.

.PARAMETER VmName
  A Hyper-V VM with ELO installed (copied with PowerShell Direct). Without it, ELO is copied from this computer.

.PARAMETER EloRoot
  The ELO folder on that machine. Default C:\ELO.

.EXAMPLE
  $env:VM_USER = 'administrator'; $env:VM_PASSWORD = '...'
  powershell -ExecutionPolicy Bypass -File scripts\abbyy\copy-engine.ps1 -VmName 'Contelo 25'
#>
param(
    [string]$VmName,
    [string]$EloRoot = 'C:\ELO'
)
$ErrorActionPreference = 'Stop'
$destination = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'vendor-abbyy'

$worker = $null
$session = $null
if ($VmName) {
    if (-not $env:VM_USER -or -not $env:VM_PASSWORD) { throw 'Set VM_USER and VM_PASSWORD for the VM first' }
    $credential = New-Object System.Management.Automation.PSCredential($env:VM_USER, (ConvertTo-SecureString $env:VM_PASSWORD -AsPlainText -Force))
    $session = New-PSSession -VMName $VmName -Credential $credential
    $worker = Invoke-Command -Session $session -ScriptBlock {
        param($root)
        (Get-ChildItem -Path (Join-Path $root 'servers\*\prog\ocr-worker') -Directory | Select-Object -First 1).FullName
    } -ArgumentList $EloRoot
} else {
    $worker = (Get-ChildItem -Path (Join-Path $EloRoot 'servers\*\prog\ocr-worker') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
}
if (-not $worker) { throw "No ELO Textreader OCR worker folder was found under $EloRoot" }

$items = @(
    @{ from = (Join-Path $EloRoot 'prog\ocr12\FineReader Engine'); to = 'FineReader Engine' },
    @{ from = (Join-Path $EloRoot 'prog\ocr12\Licensing'); to = 'Licensing' },
    @{ from = $worker; to = 'ocr-worker' },
    @{ from = (Join-Path $EloRoot 'java'); to = 'java' }
)
try {
    foreach ($item in $items) {
        $target = Join-Path $destination $item.to
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
        New-Item -ItemType Directory -Force -Path $destination | Out-Null
        $timer = [Diagnostics.Stopwatch]::StartNew()
        if ($session) { Copy-Item -FromSession $session -LiteralPath $item.from -Destination $target -Recurse -Force }
        else { Copy-Item -LiteralPath $item.from -Destination $target -Recurse -Force }
        $size = (Get-ChildItem -LiteralPath $target -Recurse -File | Measure-Object Length -Sum).Sum
        '{0}: {1:N0} MB in {2} s' -f $item.to, ($size / 1MB), [int]$timer.Elapsed.TotalSeconds
    }
} finally {
    if ($session) { Remove-PSSession $session }
}
"Done: $destination (ignored by git)"
