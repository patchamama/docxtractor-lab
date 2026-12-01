param([string]$ArgsJson)
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
if ($a.stackId -notmatch '^[A-Za-z0-9_]{1,60}$' -or $a.subsystem -notmatch '^[A-Za-z0-9]{1,40}$') { throw 'Invalid stack or subsystem' }
$exchange = Join-Path $a.dxRoot "$($a.subsystem)\Exchange"
if (-not (Test-Path -LiteralPath $exchange)) { throw "Exchange directory not found: $exchange" }
$dir = Join-Path $exchange $a.stackId
if (Test-Path -LiteralPath $dir) { throw "Stack already exists: $($a.stackId)" }
New-Item -ItemType Directory -Path $dir | Out-Null
$steps = @(@{ step = 'stack-directory'; path = $dir; time = (Get-Date).ToString('s') })
foreach ($file in @($a.files)) {
    if ($file.name -notmatch '^\d{4}\.(pdf|tif|tiff|xml|jpg|png)$') { throw "Invalid file name: $($file.name)" }
    $target = Join-Path $dir $file.name
    [IO.File]::WriteAllBytes($target, [Convert]::FromBase64String($file.base64))
    $steps += @{ step = 'image-file'; path = $target; bytes = (Get-Item -LiteralPath $target).Length; originalName = [string]$file.originalName; time = (Get-Date).ToString('s') }
}
$importXml = Join-Path $dir 'import.xml'
[IO.File]::WriteAllText($importXml, [string]$a.importXml, (New-Object Text.UTF8Encoding $false))
$steps += @{ step = 'import-xml'; path = $importXml; content = [string]$a.importXml; time = (Get-Date).ToString('s') }
# The trigger is created last: the importer must only ever see a complete stack.
$trigger = Join-Path $exchange "$($a.stackId).sf_import_start"
New-Item -ItemType File -Path $trigger | Out-Null
$steps += @{ step = 'trigger-file'; path = $trigger; bytes = 0; content = ''; time = (Get-Date).ToString('s') }
@{ stackId = $a.stackId; directory = $dir; steps = $steps } | ConvertTo-Json -Depth 5 -Compress
