param([string]$ArgsJson)
# Restarts the ELO Textreader, or the ELO Indexserver (which sends the documents to the Textreader), and waits until it is ready.
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
$role = [string]$a.role
if ($role -notin 'textreader', 'indexserver') { throw 'Unknown role' }

$stopwatch = [Diagnostics.Stopwatch]::StartNew()
$services = @(Get-CimInstance Win32_Service -Filter "Name LIKE 'ELO-%'")
$targets = @()
$readyUrl = $null
if ($role -eq 'textreader') {
    $targets = @($services | Where-Object { $_.Name -match '^ELO-Textreader[\w-]*$' })
} else {
    foreach ($s in $services) {
        if ($s.PathName -match '^"?(.+?\\servers\\[^\\]+)\\') {
            $dir = $matches[1]
            $apps = @(Get-ChildItem -LiteralPath (Join-Path $dir 'webapps') -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'ix-*' })
            if (-not $apps.Count) { continue }
            $targets += $s
            $xml = Join-Path $dir 'conf\server.xml'
            if (Test-Path -LiteralPath $xml) {
                [xml]$x = Get-Content -LiteralPath $xml -Raw
                $port = ($x.Server.Service.Connector | Where-Object { $_.protocol -like 'HTTP/*' } | Select-Object -First 1).port
                if ($port) { $readyUrl = "http://localhost:$port/$($apps[0].Name)/rest/IXServicePortIF/checkoutEsStatus" }
            }
        }
    }
}
if (-not $targets.Count) { throw "No ELO $role service was found on this machine" }

foreach ($t in $targets) { Restart-Service -Name $t.Name -Force -WarningAction SilentlyContinue }
foreach ($t in $targets) {
    while ((Get-Service -Name $t.Name).Status -ne 'Running') {
        if ($stopwatch.Elapsed.TotalSeconds -gt 180) { throw "$($t.Name) did not start within 3 minutes" }
        Start-Sleep -Seconds 2
    }
}

# The Indexserver is running long before its application can answer: wait for the login challenge (401).
$ready = $true
if ($readyUrl) {
    $ready = $false
    while ($stopwatch.Elapsed.TotalSeconds -lt 420) {
        try { $code = [int](Invoke-WebRequest -Uri $readyUrl -Method Post -Body '{}' -ContentType 'application/json' -UseBasicParsing -TimeoutSec 8).StatusCode }
        catch { $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 } }
        if ($code -in 200, 401) { $ready = $true; break }
        Start-Sleep -Seconds 5
    }
}
@{ role = $role; restarted = @($targets | ForEach-Object Name); ready = $ready; seconds = [int]$stopwatch.Elapsed.TotalSeconds } | ConvertTo-Json -Compress
