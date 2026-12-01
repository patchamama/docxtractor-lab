param([string]$ArgsJson)
$a = $ArgsJson | ConvertFrom-Json
if ($a.stackId -notmatch '^[A-Za-z0-9_]{1,60}$' -or $a.subsystem -notmatch '^[A-Za-z0-9]{1,40}$') { throw 'Invalid stack or subsystem' }
$exchange = Join-Path $a.dxRoot "$($a.subsystem)\Exchange"
$triggers = @(Get-ChildItem -LiteralPath $exchange -File -Filter "$($a.stackId).sf_*" -ErrorAction SilentlyContinue |
    ForEach-Object { @{ name = $_.Name; state = $_.Extension.TrimStart('.'); time = $_.LastWriteTime.ToString('s') } })
$dir = Join-Path $exchange $a.stackId
$files = @(); $results = @(); $importXml = ''
if (Test-Path -LiteralPath $dir) {
    $files = @(Get-ChildItem -LiteralPath $dir -Recurse -File | ForEach-Object { @{ name = $_.FullName.Substring($dir.Length + 1); bytes = $_.Length; time = $_.LastWriteTime.ToString('s') } })
    $xmlPath = Join-Path $dir 'import.xml'
    if (Test-Path -LiteralPath $xmlPath) { $importXml = [IO.File]::ReadAllText($xmlPath) }
    $candidates = @(Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Name -like 'lab_analysis_*.json' -or $_.Name -like '*export*.xml' })
    $candidates += @(Get-ChildItem -LiteralPath $exchange -File -Filter "$($a.stackId)*export*.xml")
    foreach ($r in $candidates | Where-Object { $_.Length -lt 8MB } | Sort-Object LastWriteTime -Descending) {
        $results += @{ name = $r.Name; path = $r.FullName; base64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($r.FullName)) }
    }
}
@{ stackId = $a.stackId; subsystem = $a.subsystem; directory = $dir; importXml = $importXml; triggers = $triggers; files = $files; results = $results } |
    ConvertTo-Json -Depth 5 -Compress
