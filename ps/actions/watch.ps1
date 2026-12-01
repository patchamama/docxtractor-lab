param([string]$ArgsJson)
# Snapshot of every Exchange directory: recent stacks, their trigger state, files and import.xml.
$a = $ArgsJson | ConvertFrom-Json
$stacks = @()
if (-not (Test-Path -LiteralPath $a.dxRoot -PathType Container)) { throw "The folder $($a.dxRoot) does not exist on this machine. Choose the machine and folder of DocXtractor in the Connection tab." }
foreach ($sub in Get-ChildItem -LiteralPath $a.dxRoot -Directory) {
    $exchange = Join-Path $sub.FullName 'Exchange'
    if (-not (Test-Path -LiteralPath $exchange)) { continue }
    $triggers = @{}
    foreach ($t in Get-ChildItem -LiteralPath $exchange -File -Filter '*.sf*' -ErrorAction SilentlyContinue) {
        $triggers[$t.BaseName] = @{ state = $t.Extension.TrimStart('.'); time = $t.LastWriteTime }
    }
    $dirs = @{}
    foreach ($d in Get-ChildItem -LiteralPath $exchange -Directory) { $dirs[$d.Name] = $d }
    foreach ($id in @($triggers.Keys) + @($dirs.Keys) | Select-Object -Unique) {
        $when = if ($triggers[$id]) { $triggers[$id].time } else { $dirs[$id].LastWriteTime }
        $stacks += @{ subsystem = $sub.Name; stackId = $id; state = [string]$triggers[$id].state; time = $when.ToString('s'); dir = $dirs[$id] }
    }
}
$recent = @($stacks | Sort-Object { $_.time } -Descending | Select-Object -First ([Math]::Min([Math]::Max([int]$a.limit, 1), 100)))
foreach ($s in $recent) {
    $files = @(); $importXml = ''
    if ($s.dir) {
        $base = $s.dir.FullName
        $files = @(Get-ChildItem -LiteralPath $base -Recurse -File | ForEach-Object { @{ name = $_.FullName.Substring($base.Length + 1); bytes = $_.Length } })
        $xml = Join-Path $base 'import.xml'
        if ((Test-Path -LiteralPath $xml) -and (Get-Item -LiteralPath $xml).Length -lt 200KB) { $importXml = [IO.File]::ReadAllText($xml) }
    }
    $s.Remove('dir'); $s.files = $files; $s.importXml = $importXml
}
@{ time = (Get-Date).ToString('s'); stacks = $recent } | ConvertTo-Json -Depth 5 -Compress
