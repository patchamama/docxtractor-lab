param([string]$ArgsJson)
# Read-only folder listing for the folder picker: directories only, never file names or contents.
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
$path = [string]$a.path
$marker = 'System\bin\CoordinatorKernel.exe'

if ($path -ne '') {
    if ($path -notmatch '^[A-Za-z]:\\' -or $path -match '[<>"|?*\x00]' -or ($path -split '\\') -contains '..') { throw 'Choose a folder on a drive, for example C:\' }
}

if ($path -eq '') {
    $dirs = @(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -eq 3 } | ForEach-Object {
        @{ name = "$($_.DeviceID)\"; marker = [bool](Test-Path -LiteralPath "$($_.DeviceID)\$marker") }
    })
    @{ path = ''; parent = $null; marker = $false; dirs = $dirs } | ConvertTo-Json -Depth 4 -Compress
    return
}

if (-not (Test-Path -LiteralPath $path -PathType Container)) { throw "The folder $path does not exist" }
$item = Get-Item -LiteralPath $path
$parent = if ($item.Parent) { $item.Parent.FullName } else { '' }
$dirs = @(Get-ChildItem -LiteralPath $path -Directory -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
    Sort-Object Name | Select-Object -First 400 | ForEach-Object {
        @{ name = $_.Name; marker = [bool](Test-Path -LiteralPath (Join-Path $_.FullName $marker)) }
    })
@{ path = $item.FullName; parent = $parent; marker = [bool](Test-Path -LiteralPath (Join-Path $item.FullName $marker)); dirs = $dirs } | ConvertTo-Json -Depth 4 -Compress
