param([string]$ArgsJson)
# Returns one file of an Exchange stack, e.g. to keep a sample of what ELO sent.
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
if ($a.stackId -notmatch '^[A-Za-z0-9_.-]{1,80}$' -or $a.stackId.Contains('..') -or $a.stackId.EndsWith('.') -or $a.subsystem -notmatch '^[A-Za-z0-9]{1,40}$') { throw 'Invalid stack or subsystem' }
$dir = [IO.Path]::GetFullPath((Join-Path $a.dxRoot "$($a.subsystem)\Exchange\$($a.stackId)"))
$path = [IO.Path]::GetFullPath((Join-Path $dir ([string]$a.name)))
if (-not $path.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'File is outside the stack directory' }
$item = Get-Item -LiteralPath $path
if ($item.Length -gt 15MB) { throw 'File is larger than 15 MB' }
@{ name = $item.Name; base64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($path)) } | ConvertTo-Json -Compress
