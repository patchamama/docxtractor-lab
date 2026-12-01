param([string]$ArgsJson)
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
$dir = Join-Path $a.dxRoot 'System\Config\License'

function Read-License([xml]$x) {
    $l = $x.slascone_license_file
    if (-not $l) { throw 'Not a DocXtractor (SLASCONE) license file' }
    @{ product = [string]$l.product_name; type = [string]$l.license_type_name; key = [string]$l.legacy_license_key
       customer = [string]$l.customer.company_name; customerNumber = [string]$l.customer.customer_number
       starts = [string]$l.start_date_utc; expires = [string]$l.expiration_date_utc; signed = [bool]$l.Signature
       features = @($l.features | Where-Object { $_.is_active -eq 'true' } | ForEach-Object { [string]$_.name })
       limits = @($l.limitations | ForEach-Object { @{ name = [string]$_.name; value = [string]$_.value } }) }
}

if ($a.mode -eq 'inspect' -or $a.mode -eq 'install') {
    $bytes = [Convert]::FromBase64String($a.base64)
    $doc = New-Object Xml.XmlDocument
    $doc.XmlResolver = $null
    $doc.Load((New-Object IO.MemoryStream(, $bytes)))
    $info = Read-License $doc
    $problems = @()
    if ($info.product -ne 'SF6') { $problems += "Product is '$($info.product)', expected SF6" }
    if (-not $info.signed) { $problems += 'The file has no signature' }
    if ([datetime]$info.expires -lt (Get-Date)) { $problems += 'The license is expired' }
    if ($a.mode -eq 'inspect') { @{ candidate = $info; problems = $problems } | ConvertTo-Json -Depth 5 -Compress; return }
    if ($problems.Count) { throw ($problems -join '; ') }
    if ($a.fileName -notmatch '^[\w .-]{1,150}\.xml$') { throw 'Invalid license file name' }
    # A unique folder that must not exist yet, so a backup is never overwritten.
    $backup = "C:\DocXtractorLab-backup\license-$(Get-Date -Format 'yyyyMMdd-HHmmss')-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Path $backup | Out-Null
    $old = @(Get-ChildItem -LiteralPath $dir -File -Filter *.xml)
    $old | Copy-Item -Destination $backup
    $target = Join-Path $dir $a.fileName
    $staged = Join-Path $dir "$($a.fileName).new"
    try {
        # A directory with that name would swallow the moved file and still report success.
        if (Test-Path -LiteralPath $target -PathType Container) { throw "A directory named $($a.fileName) is in the license folder" }
        # Written completely before anything is removed.
        [IO.File]::WriteAllBytes($staged, $bytes)
        $old | Remove-Item
        Move-Item -LiteralPath $staged -Destination $target
        if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw 'The new license file is missing after the move' }
    } catch {
        $failure = $_.Exception.Message
        $notRestored = @()
        foreach ($leftover in $staged, $target) {
            # Only files this run could have created; never a directory.
            if (Test-Path -LiteralPath $leftover -PathType Leaf) { Remove-Item -LiteralPath $leftover -ErrorAction SilentlyContinue }
        }
        foreach ($file in $old) {
            try { Copy-Item -LiteralPath (Join-Path $backup $file.Name) -Destination (Join-Path $dir $file.Name) -Force }
            catch { $notRestored += $file.Name }
        }
        throw "License replacement failed: $failure. Backup: $backup. Not restored: $(if ($notRestored) { $notRestored -join ', ' } else { 'none' })"
    }
    @{ installed = $info; fileName = $a.fileName; backup = $backup } | ConvertTo-Json -Depth 5 -Compress
    return
}

$current = @(Get-ChildItem -LiteralPath $dir -File -Filter *.xml | ForEach-Object {
    [xml]$x = Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8
    $i = Read-License $x
    $i.fileName = $_.Name
    $i.daysLeft = [int](([datetime]$i.expires) - (Get-Date)).TotalDays
    $i
})
@{ directory = $dir; licenses = $current } | ConvertTo-Json -Depth 5 -Compress
