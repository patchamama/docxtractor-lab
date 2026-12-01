param([string]$ArgsJson)
# Read-only. Finds DocXtractor installations and the ELO components of this machine.
# An installation is recognised by its program file, whatever the folder is called.
$ErrorActionPreference = 'SilentlyContinue'
$a = $ArgsJson | ConvertFrom-Json
$marker = 'System\bin\CoordinatorKernel.exe'
$skip = '^(Windows|\$Recycle\.Bin|System Volume Information|Program Files|Program Files \(x86\)|ProgramData|Users|Recovery|PerfLogs|MSOCache)$'

$found = New-Object System.Collections.Generic.List[string]
function Add-Found([string]$path) { if ($path -and -not $found.Contains($path)) { $found.Add($path) } }

if ($a.dxRoot -and (Test-Path -LiteralPath (Join-Path $a.dxRoot $marker))) { Add-Found ([string]$a.dxRoot) }
foreach ($disk in Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -eq 3 }) {
    $root = "$($disk.DeviceID)\"
    if (Test-Path -LiteralPath (Join-Path $root $marker)) { Add-Found $root.TrimEnd('\') }
    foreach ($top in Get-ChildItem -LiteralPath $root -Directory -Force | Where-Object { $_.Name -notmatch $skip }) {
        if (Test-Path -LiteralPath (Join-Path $top.FullName $marker)) { Add-Found $top.FullName; continue }
        foreach ($child in Get-ChildItem -LiteralPath $top.FullName -Directory | Select-Object -First 200) {
            if (Test-Path -LiteralPath (Join-Path $child.FullName $marker)) { Add-Found $child.FullName }
        }
    }
}

$installs = @($found | ForEach-Object {
    $subsystems = @(Get-ChildItem -LiteralPath $_ -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'Config\SmartFIX.cfg') } | ForEach-Object Name)
    $service = Get-Service 'smartFIX CoordinatorKernel'
    @{ path = $_; subsystems = $subsystems; coordinator = [string]$service.Status }
})

# ELO web applications: ports from each Tomcat's server.xml, application names from its webapps folder.
$endpoints = @(Get-CimInstance Win32_Service -Filter "Name LIKE 'ELO-%'" | ForEach-Object {
    if ($_.PathName -match '^"?(.+?\\servers\\[^\\]+)\\') {
        $dir = $matches[1]
        $xml = Join-Path $dir 'conf\server.xml'
        if (Test-Path -LiteralPath $xml) {
            [xml]$x = Get-Content -LiteralPath $xml -Raw
            $connectors = @($x.Server.Service.Connector)
            $http = $connectors | Where-Object { $_.protocol -like 'HTTP/*' } | Select-Object -First 1
            $https = $connectors | Where-Object { $_.scheme -eq 'https' } | Select-Object -First 1
            @{ service = $_.Name; http = $http.port; https = $https.port
               webapps = @(Get-ChildItem -LiteralPath (Join-Path $dir 'webapps') -Directory | ForEach-Object Name) }
        }
    }
} | Where-Object { $_ })

# Web side of DocXtractor: the web clients delivered with it, and the HTTP servers that really listen.
$dx = if ($found.Count) { $found[0] } else { $null }
$www = if ($dx) { Join-Path $dx 'System\www\smartFIX\Clients' } else { '' }
$clients = @(if ($dx -and (Test-Path -LiteralPath $www)) { Get-ChildItem -LiteralPath $www -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'index.html') } | ForEach-Object Name })
# The web clients are served by IIS on port 80 (a login answer, 401, also means that the page exists).
$webClients = @(foreach ($c in $clients) {
    $answers = $false
    try { Invoke-WebRequest -Uri "http://localhost/smartFIX/Clients/$c/" -UseBasicParsing -TimeoutSec 4 -MaximumRedirection 0 -ErrorAction Stop | Out-Null; $answers = $true }
    # Only a redirect or a login request shows that IIS serves the page; 404 or 500 do not.
    catch { $code = [int]$_.Exception.Response.StatusCode; if ($code -in 301, 302, 303, 307, 308, 401, 403) { $answers = $true } }
    if ($answers) { @{ name = $c; port = 80 } }
})
$webProcesses = @(if ($dx) {
    $prefix = "$dx\"
    Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$prefix*" -and $_.Name -match '^(shell2http|WebService|nginx|httpd)' } | ForEach-Object {
        $name = [IO.Path]::GetFileNameWithoutExtension($_.Name)
        $port = (Get-NetTCPConnection -State Listen -OwningProcess $_.ProcessId | Select-Object -First 1).LocalPort
        if ($port) { @{ process = $name; port = $port } }
    }
})
$workbench = [bool]($dx -and (Test-Path -LiteralPath (Join-Path $dx 'System\www\SPL-WB\wwwroot\index.html')))

$eloServices = @(Get-Service 'ELO-*' | ForEach-Object { @{ name = $_.Name; status = [string]$_.Status } })
$repositories = @(Get-CimInstance Win32_Service -Filter "Name LIKE 'ELO-%'" | ForEach-Object {
    if ($_.PathName -match '^"?(.+?\\servers\\[^\\]+)\\') {
        Get-ChildItem -LiteralPath (Join-Path $matches[1] 'webapps') -Directory | Where-Object { $_.Name -like 'ix-*' } | ForEach-Object Name
    }
} | Select-Object -Unique)
$addresses = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object IPAddress)

@{
    computer = $env:COMPUTERNAME
    installs = $installs
    docx = @{ clients = $clients; webClients = $webClients; workbench = $workbench; web = $webProcesses }
    elo = @{ endpoints = $endpoints; services = $eloServices; textreader = [bool]($eloServices | Where-Object { $_.name -like 'ELO-Textreader*' }); ixRepositories = $repositories; addresses = $addresses }
} | ConvertTo-Json -Depth 6 -Compress
