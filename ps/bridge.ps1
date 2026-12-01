# Long-running bridge between the Node server and a DocXtractor host.
# Reads one JSON request per line on stdin and runs a whitelisted script from ./actions,
# either inside a Hyper-V VM (PowerShell Direct) or on this machine. Arguments travel as data.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$actions = Join-Path $PSScriptRoot 'actions'
$sessions = @{}

function Get-LabCredential {
    if (-not $env:VM_USER -or -not $env:VM_PASSWORD) { throw 'VM_USER and VM_PASSWORD are not set' }
    $secure = ConvertTo-SecureString $env:VM_PASSWORD -AsPlainText -Force
    New-Object System.Management.Automation.PSCredential($env:VM_USER, $secure)
}

function Get-LabSession([string]$vm) {
    $s = $sessions[$vm]
    if ($s -and $s.State -eq 'Opened') { return $s }
    $sessions[$vm] = New-PSSession -VMName $vm -Credential (Get-LabCredential)
    return $sessions[$vm]
}

# Lists local and VM installations. Only running VMs are probed, with the configured credential.
function Find-DocXtractor([string]$root) {
    $probe = {
        param($root)
        $candidates = @($root) + @(Get-ChildItem C:\, D:\ -Directory -Filter 'DocXtractor*' -ErrorAction SilentlyContinue | ForEach-Object FullName)
        $found = $candidates | Where-Object { $_ -and (Test-Path (Join-Path $_ 'System\bin\CoordinatorKernel.exe')) } | Select-Object -First 1
        $svc = Get-Service 'smartFIX CoordinatorKernel' -ErrorAction SilentlyContinue
        @{ computer = $env:COMPUTERNAME; dxRoot = [string]$found; coordinator = [string]$svc.Status }
    }
    $targets = @()
    $local = & $probe $root
    $targets += @{ type = 'local'; name = $env:COMPUTERNAME; state = 'Running'; detected = [bool]$local.dxRoot; dxRoot = $local.dxRoot; coordinator = $local.coordinator }
    $hyperVError = ''
    try {
        foreach ($vm in Get-VM) {
            $t = @{ type = 'vm'; name = $vm.Name; state = [string]$vm.State; detected = $false; dxRoot = ''; coordinator = '' }
            if ($vm.State -eq 'Running') {
                try {
                    $r = Invoke-Command -Session (Get-LabSession $vm.Name) -ScriptBlock $probe -ArgumentList $root
                    $t.detected = [bool]$r.dxRoot; $t.dxRoot = $r.dxRoot; $t.coordinator = $r.coordinator; $t.computer = $r.computer
                } catch { $t.error = $_.Exception.Message }
            }
            $targets += $t
        }
    } catch { $hyperVError = $_.Exception.Message }
    @{ targets = $targets; hyperVError = $hyperVError } | ConvertTo-Json -Depth 5 -Compress
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $request = $null
    try {
        $request = $line | ConvertFrom-Json
        if ($request.deadline -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -gt [long]$request.deadline) {
            throw 'The request expired while queued and was not run'
        }
        if ($request.action -eq 'discover') {
            $out = Find-DocXtractor $request.args.dxRoot
        } else {
            if ($request.action -notmatch '^[a-z0-9-]+$') { throw 'Invalid action name' }
            $file = Join-Path $actions "$($request.action).ps1"
            if (-not (Test-Path -LiteralPath $file)) { throw "Unknown action $($request.action)" }
            $payload = $request.args | ConvertTo-Json -Depth 8 -Compress
            if ($request.target.type -eq 'local') {
                $out = & $file $payload
            } else {
                # A child scope per action: the session is reused, and typed variables
                # such as [xml]$x would otherwise leak into the next action.
                $code = [IO.File]::ReadAllText($file)
                $out = Invoke-Command -Session (Get-LabSession $request.target.name) -ScriptBlock {
                    param($code, $payload)
                    & ([ScriptBlock]::Create($code)) $payload
                } -ArgumentList $code, $payload
            }
        }
        $response = @{ id = $request.id; ok = $true; json = [string]($out -join "`n") }
    } catch {
        $response = @{ id = $request.id; ok = $false; error = $_.Exception.Message }
    }
    [Console]::Out.WriteLine('@@' + ($response | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}
$sessions.Values | Remove-PSSession -ErrorAction SilentlyContinue
