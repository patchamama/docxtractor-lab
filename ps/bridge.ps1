# Long-running bridge between the Node server and a DocXtractor host.
# Reads one JSON request per line on stdin and runs a whitelisted script from ./actions,
# either inside a Hyper-V VM (PowerShell Direct) or on this machine. Arguments travel as data.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$actions = Join-Path $PSScriptRoot 'actions'
$sessions = @{}

# A credential sent with the request wins; the environment is only the default.
function Get-LabCredential($credential) {
    $user = if ($credential.user) { [string]$credential.user } else { $env:VM_USER }
    $password = if ($credential.user) { [string]$credential.password } else { $env:VM_PASSWORD }
    if (-not $user -or -not $password) { throw 'No user and password for this machine: enter them in the Connection tab' }
    $secure = ConvertTo-SecureString $password -AsPlainText -Force
    New-Object System.Management.Automation.PSCredential($user, $secure)
}

function Get-LabSession([string]$vm, $credential) {
    $cred = Get-LabCredential $credential
    # The password is part of the key: a wrong one must not reuse the session of a right one.
    $hash = [Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($cred.GetNetworkCredential().Password)))
    $key = "$vm|$($cred.UserName)|$hash"
    $s = $sessions[$key]
    if ($s -and $s.State -eq 'Opened') { return $s }
    $sessions[$key] = New-PSSession -VMName $vm -Credential $cred
    return $sessions[$key]
}

# Lists this machine and the Hyper-V VMs. Nothing is probed: that needs the credential of one machine.
function Find-Machines {
    $targets = @(@{ type = 'local'; name = $env:COMPUTERNAME; state = 'Running' })
    $hyperVError = ''
    try {
        foreach ($vm in Get-VM) { $targets += @{ type = 'vm'; name = $vm.Name; state = [string]$vm.State } }
    } catch { $hyperVError = $_.Exception.Message }
    @{ targets = $targets; hyperVError = $hyperVError } | ConvertTo-Json -Depth 5 -Compress
}

# Graceful start or shutdown of one VM. A VM that does not answer the shutdown is never forced off.
function Set-VmPower($power) {
    if ([string]$power.name -notmatch '^[\p{L}\p{N} _.()-]{1,100}$') { throw 'Invalid VM name' }
    if ([string]$power.op -notin 'start', 'stop') { throw 'Unknown power operation' }
    $vm = @(Get-VM | Where-Object { $_.Name -ceq [string]$power.name })
    if ($vm.Count -eq 0) { throw "No VM named '$($power.name)'" }
    # Hyper-V allows two VMs with one name: acting on both would be a surprise.
    if ($vm.Count -gt 1) { throw "There are $($vm.Count) VMs named '$($power.name)'; rename one first" }
    $vm = $vm[0]
    if ($power.op -eq 'start') { if ($vm.State -ne 'Running') { Start-VM -VM $vm -ErrorAction Stop } }
    else { if ($vm.State -ne 'Off') { Stop-VM -VM $vm -Confirm:$false -ErrorAction Stop } }
    @{ name = $vm.Name; state = [string](Get-VM -Name $vm.Name).State } | ConvertTo-Json -Compress
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $request = $null
    try {
        $request = $line | ConvertFrom-Json
        if ($request.deadline -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -gt [long]$request.deadline) {
            throw 'The request expired while queued and was not run'
        }
        if ($request.action -eq 'discover') {
            $out = Find-Machines
        } elseif ($request.action -eq 'vm-power') {
            $out = Set-VmPower $request.args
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
                $out = Invoke-Command -Session (Get-LabSession $request.target.name $request.credential) -ScriptBlock {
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
