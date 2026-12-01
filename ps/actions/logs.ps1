param([string]$ArgsJson)
$a = $ArgsJson | ConvertFrom-Json
$logRoot = Join-Path $a.dxRoot 'System\Log'

# Component traces print configuration values and function results in many layouts, so
# masking works in three layers: known values, whole sensitive lines, and the lines that follow.
$known = @(Get-ChildItem $a.dxRoot -Recurse -File -Filter *.cfg -ErrorAction SilentlyContinue |
    Select-String -Pattern '^\s*\w*(pass|pwd|secret|token|apikey)\w*\s*=\s*(.+?)\s*$' |
    ForEach-Object { $_.Matches[0].Groups[2].Value } | Where-Object { $_.Length -ge 4 } | Select-Object -Unique)
$sensitive = '(?i)(pass(word|wd)?\b|\w*pwd\b|\w*password\w*|kennwort|passwort|authorization|api[-_]?key|secret|token|bearer |basic [A-Za-z0-9+/=]{8}|ticket|JSESSIONID|://[^/\s:@]+:[^/\s@]+@)'

function Protect-Lines($lines) {
    $hideNext = 0
    foreach ($raw in $lines) {
        $s = [string]$raw
        if ($s -match $sensitive) {
            $hideNext = 4
            $stamp = if ($s -match '\d\d:\d\d:\d\d(\.\d+)?') { $matches[0] } else { '' }
            "$stamp [line referencing a credential hidden]"
            continue
        }
        if ($hideNext -gt 0) {
            $hideNext--
            '[line after a credential reference hidden]'
            continue
        }
        foreach ($k in $known) { $s = $s.Replace($k, '***') }
        $s
    }
}

if ($a.file) {
    if ($a.file -notmatch '^[\w .\\-]+\.(sfl|log|txt)$' -or $a.file.Contains('..')) { throw 'Invalid log file' }
    $path = Join-Path $logRoot $a.file
    $take = [Math]::Min([Math]::Max([int]$a.lines, 50), 2000)
    $tail = if ($a.filter) { 30000 } else { $take }
    # Mask before filtering, so a filter cannot be used to probe hidden values.
    # Four extra lines give the follow-line rule its context; they are dropped after masking.
    $read = @(Get-Content -LiteralPath $path -Tail ($tail + 4))
    $lines = @(Protect-Lines $read)
    if ($lines.Count -gt $tail) { $lines = @($lines | Select-Object -Last $tail) }
    if ($a.filter) { $lines = @($lines | Where-Object { $_.IndexOf([string]$a.filter, [StringComparison]::OrdinalIgnoreCase) -ge 0 }) }
    $lines = @($lines | Select-Object -Last $take)
    @{ file = $a.file; lines = @($lines | ForEach-Object { if ($_.Length -gt 600) { $_.Substring(0, 600) + ' ...' } else { $_ } }) } | ConvertTo-Json -Compress
} else {
    $files = @(Get-ChildItem $logRoot -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.sfl', '.log', '.txt' } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 80 |
        ForEach-Object { @{ file = $_.FullName.Substring($logRoot.Length + 1); bytes = $_.Length; time = $_.LastWriteTime.ToString('s') } })
    $events = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'smartFIX' } -MaxEvents 40 -ErrorAction SilentlyContinue |
        ForEach-Object { @{ time = $_.TimeCreated.ToString('s'); level = [string]$_.LevelDisplayName; text = [string](Protect-Lines @((($_.Properties.Value -join ' | ') -replace '\s+', ' '))) } })
    $logging = @(Get-Content (Join-Path $a.dxRoot 'System\Config\Components.cfg') | Where-Object { $_ -match '^\w+=[^;]+;[^;]+\.exe;' } |
        ForEach-Object { @{ component = $_.Split('=')[0]; level = $_.Split(';')[-1].Trim() } })
    @{ root = $logRoot; files = $files; events = $events; logging = $logging } | ConvertTo-Json -Depth 4 -Compress
}
