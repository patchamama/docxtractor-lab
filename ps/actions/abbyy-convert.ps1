param([string]$ArgsJson)
# Converts a document with the ABBYY FineReader Engine that ELO installed on this machine (the one the ELO Textreader uses).
# The engine and the licence stay where ELO put them: a small Java program (sent as data) starts the engine with
# ELO's own licence class. Nothing of the installation is copied.
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
$name = [string]$a.name
$language = [string]$a.language
$formats = @($a.formats | ForEach-Object { [string]$_ })
$extension = [IO.Path]::GetExtension($name).ToLowerInvariant()
# "check" only looks for the engine: it is how a machine is chosen before anything is converted.
if (-not $a.check) {
    if ($language -notin 'German', 'English', 'French', 'Spanish', 'Italian') { throw 'Unknown language' }
    foreach ($f in $formats) { if ($f -notin 'docx', 'html', 'rtf', 'xlsx', 'odt', 'txt', 'xml') { throw "Unknown format $f" } }
    if ($extension -notin '.pdf', '.tif', '.tiff', '.png', '.jpg', '.jpeg', '.bmp') { throw "Unsupported file type $extension" }
}

# Where ELO is installed: the Textreader's OCR worker folder holds the engine's Java library and ELO's licence class.
$eloRoot = @('C:\ELO', 'D:\ELO', 'E:\ELO') | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'servers') } | Select-Object -First 1
if (-not $eloRoot) { throw 'No ELO installation (C:\ELO) was found on this machine' }
$workerDir = Get-ChildItem -Path (Join-Path $eloRoot 'servers\*\prog\ocr-worker') -Directory -ErrorAction SilentlyContinue |
    Where-Object { (Test-Path (Join-Path $_.FullName 'FREngine-*.jar')) -and (Test-Path (Join-Path $_.FullName 'eloixocrsrv-*.jar')) } | Select-Object -First 1
if (-not $workerDir) { throw 'No ELO Textreader with its OCR worker (FineReader Engine) was found on this machine' }
$dllDir = Join-Path $eloRoot 'prog\ocr12\FineReader Engine\Bin64'
$java = Join-Path $eloRoot 'java\bin\java.exe'
if (-not (Test-Path -LiteralPath $dllDir)) { throw 'The FineReader Engine folder was not found' }
if (-not (Test-Path -LiteralPath $java)) { throw 'The Java of the ELO installation was not found' }
if ($a.check) {
    @{ ok = $true; computer = $env:COMPUTERNAME; eloRoot = [string]$eloRoot; worker = $workerDir.Parent.Parent.Name } | ConvertTo-Json -Compress
    return
}

$work = Join-Path ([IO.Path]::GetTempPath()) ('lab-abbyy-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $work | Out-Null
try {
    $inputFile = Join-Path $work ('in' + $extension)
    [IO.File]::WriteAllBytes($inputFile, [Convert]::FromBase64String([string]$a.base64))
    $sourceFile = Join-Path $work 'Convert.java'
    [IO.File]::WriteAllText($sourceFile, [string]$a.source, (New-Object Text.UTF8Encoding $false))
    $outDir = Join-Path $work 'out'
    $classpath = Join-Path $workerDir.FullName '*'

    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = $java
    $start.Arguments = '-Xmx700m -cp "{0}" "{1}" "{2}" "{3}" "{4}" {5} {6}' -f $classpath, $sourceFile, $inputFile, $outDir, $dllDir, $language, ($formats -join ',')
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.CreateNoWindow = $true
    $start.EnvironmentVariables['JAVA_TOOL_OPTIONS'] = ''
    $stopwatch = [Diagnostics.Stopwatch]::StartNew()
    $process = [Diagnostics.Process]::Start($start)
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(280000)) { $process.Kill(); throw 'The conversion took longer than 280 s and was stopped' }
    $log = @(($stdout.Result + "`n" + $stderr.Result) -split "`r?`n" | Where-Object { $_ -match '^(ENGINE|PROCESS|EXPORT)|Exception|Error' } | ForEach-Object { $_.Substring(0, [Math]::Min(300, $_.Length)) })

    # A machine that cannot give the engine its memory only says so in the JVM's own words: translate it.
    if ($log -match 'commit_memory|errno=1455|OutOfMemory') { throw 'The machine has no free memory for the ABBYY engine (it needs about 1 GB). Free memory or restart the ELO Textreader, then try again.' }
    $files = @()
    foreach ($f in $formats) {
        $path = Join-Path $outDir ('result.' + $f)
        if (Test-Path -LiteralPath $path) {
            $bytes = [IO.File]::ReadAllBytes($path)
            $files += @{ format = $f; size = $bytes.Length; base64 = [Convert]::ToBase64String($bytes) }
        }
    }
    @{ files = $files; log = $log; seconds = [int]$stopwatch.Elapsed.TotalSeconds } | ConvertTo-Json -Depth 5 -Compress
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
