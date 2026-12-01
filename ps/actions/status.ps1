param([string]$ArgsJson)
$a = $ArgsJson | ConvertFrom-Json
$root = $a.dxRoot
if (-not (Test-Path -LiteralPath $root -PathType Container)) { throw "The folder $root does not exist on this machine. Choose the machine and folder of DocXtractor in the Connection tab." }
$services = @(Get-Service 'smartFIX CoordinatorKernel', 'smartFIX Activator', 'MSSQL$*', 'ELO-Textreader*' -ErrorAction SilentlyContinue |
    ForEach-Object { @{ name = $_.Name; status = [string]$_.Status } })
$components = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$root\*" -and $_.CommandLine -match '-ComponentName (\S+)' } |
    ForEach-Object { $null = $_.CommandLine -match '-ComponentName (\S+)'; @{ name = $matches[1]; pid = $_.ProcessId; since = $_.CreationDate.ToString('s') } })
$subsystems = @(Get-ChildItem $root -Directory | Where-Object { $_.Name -ne 'System' -and (Test-Path "$($_.FullName)\Config\SmartFIX.cfg") } | ForEach-Object {
    $blocks = @(); $categories = @()
    $blocksFile = "$($_.FullName)\Data\Custom\Databases\Blocks.xml"
    if (Test-Path $blocksFile) { [xml]$x = Get-Content $blocksFile -Raw; $blocks = @($x.Selection.Block.Val) }
    $catFile = "$($_.FullName)\Config\Categories.xml"
    if (Test-Path $catFile) { [xml]$c = Get-Content $catFile -Raw; $categories = @($c.CATEGORIES.CATEGORY.Name) }
    $overrides = @(Get-ChildItem "$($_.FullName)\Data\Custom\Databases" -Filter *.spl -ErrorAction SilentlyContinue |
        Select-String -Pattern '^\s*FUNCTION\s+On(Importer|Exporter)\w+' | ForEach-Object Filename | Select-Object -Unique)
    @{ name = $_.Name; blocks = $blocks; categories = $categories; customScripts = $overrides; exchange = "$($_.FullName)\Exchange" }
})
@{ computer = $env:COMPUTERNAME; time = (Get-Date).ToString('s'); dxRoot = $root; services = $services; components = $components; subsystems = $subsystems } |
    ConvertTo-Json -Depth 6 -Compress
