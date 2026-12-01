param([string]$ArgsJson)
# Learning test bench. The only writes are: delete or re-insert the rows of ONE learn key in
# SF_LEARN_SAMPLES / SF_LEARN_RULES, and drop a learn file into an AutoVerifier folder.
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
$guidPattern = '^\([0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}\)$'

function Get-VerifierFolder {
    if ([string]$a.subsystem -notmatch '^\w+$') { throw 'Invalid subsystem' }
    $folder = Join-Path ([string]$a.dxRoot) "$($a.subsystem)\AutoVerifier"
    if (-not (Test-Path -LiteralPath $folder)) { throw "Subsystem '$($a.subsystem)' has no AutoVerifier folder" }
    $folder
}

if ($a.mode -eq 'teach') {
    if ([string]$a.guid -notmatch $guidPattern) { throw 'Invalid GUID' }
    $folder = Get-VerifierFolder
    $temp = Join-Path $folder "$($a.guid).tmp"
    $final = Join-Path $folder "$($a.guid).xml"
    if (Test-Path -LiteralPath $final) { throw 'A learn file for this document is already waiting' }
    # Written under another name first, so the AutoVerifier never reads half a file.
    [IO.File]::WriteAllBytes($temp, [Convert]::FromBase64String([string]$a.base64))
    Move-Item -LiteralPath $temp -Destination $final -Force
    @{ file = $final } | ConvertTo-Json -Compress
    return
}

$builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$builder['Data Source'] = [string]$a.server
$builder['Initial Catalog'] = 'master'
$builder['User ID'] = [string]$a.user
$builder['Password'] = [string]$a.password
$builder['Connect Timeout'] = 15
$connection = New-Object System.Data.SqlClient.SqlConnection($builder.ConnectionString)
$connection.Open()
$transaction = $null

# Only blobs and TIME_STAMP can be NULL here, so each gets an explicit SQL type: an untyped
# NULL is sent as nvarchar (no conversion to image), and a DateTime as datetime, which rounds.
function New-Command([string]$sql, $parameters = @{}) {
    $cmd = $connection.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 60
    if ($transaction) { $cmd.Transaction = $transaction }
    foreach ($k in $parameters.Keys) {
        $value = $parameters[$k]
        if ($k -eq '@time') { $p = $cmd.Parameters.Add($k, [Data.SqlDbType]::DateTime2) }
        elseif ($value -is [byte[]] -or $null -eq $value) { $p = $cmd.Parameters.Add($k, [Data.SqlDbType]::VarBinary, -1) }
        else { [void]$cmd.Parameters.AddWithValue($k, $value); continue }
        if ($null -eq $value) { $p.Value = [DBNull]::Value } else { $p.Value = $value }
    }
    $cmd
}
function Query([string]$sql, $parameters = @{}) {
    $table = New-Object System.Data.DataTable; $table.Load((New-Command $sql $parameters).ExecuteReader()); , $table
}

# Column lists of the two learn tables; the blobs differ.
$tables = [ordered]@{ SF_LEARN_SAMPLES = @('LAYOUT_DATA', 'SAMPLE_DATA'); SF_LEARN_RULES = @('DATA') }

try {
    if ($a.mode -eq 'state') {
        if ([string]$a.guid -notmatch $guidPattern) { throw 'Invalid GUID' }
        $folder = Get-VerifierFolder
        $files = @(Get-ChildItem -LiteralPath $folder -File | Where-Object { $_.Name.StartsWith([string]$a.guid) } | ForEach-Object Name)
        $stacks = @((Query 'SELECT s.STACK_ID, s.STATE FROM DocXtractor_Control_DB.dbo.SF_STACK_ATTR t JOIN DocXtractor_Control_DB.dbo.SF_STACKS s ON s.STACK_ID = t.STACK_ID WHERE t.ATTR_VALUE = @g' @{ '@g' = [string]$a.guid }).Rows |
            ForEach-Object { @{ stackId = [string]$_.STACK_ID; state = [string]$_.STATE } })
        @{ files = $files; stacks = $stacks } | ConvertTo-Json -Depth 4 -Compress
        return
    }

    if ([string]$a.database -notmatch '^DocXtractor\w*$') { throw 'Choose a DocXtractor database' }
    if ((Query 'SELECT 1 FROM sys.databases WHERE name = @n AND HAS_DBACCESS(name) = 1' @{ '@n' = [string]$a.database }).Rows.Count -eq 0) { throw "Database '$($a.database)' does not exist or this login cannot access it" }
    $db = "[$($a.database)].dbo"

    if ($a.mode -eq 'list') {
        $entries = @(foreach ($name in $tables.Keys) {
            $size = ($tables[$name] | ForEach-Object { "ISNULL(DATALENGTH($_),0)" }) -join ' + '
            (Query "SELECT DOC_CLASS, LEARN_KEY, LAYOUT_NO, TIME_STAMP, $size AS BYTES FROM $db.$name ORDER BY DOC_CLASS, LEARN_KEY, LAYOUT_NO").Rows | ForEach-Object {
                @{ table = $name; docClass = [string]$_.DOC_CLASS; key = [string]$_.LEARN_KEY; layout = [int]$_.LAYOUT_NO
                   time = $(if ($_.TIME_STAMP -is [datetime]) { $_.TIME_STAMP.ToString('s') } else { [string]$_.TIME_STAMP }); bytes = [long]$_.BYTES }
            }
        })
        @{ database = [string]$a.database; entries = $entries } | ConvertTo-Json -Depth 4 -Compress
        return
    }

    if (-not $a.key -or ([string]$a.key).Trim() -ieq '$Default') { throw 'Choose one specific learn key; $Default is shared by all vendors' }
    # The columns ignore case and trailing spaces; only the exact spelling may match.
    $exact = { param($column, $parameter) "CONVERT(nvarchar(450), $column) COLLATE Latin1_General_BIN2 = $parameter AND DATALENGTH($column) = DATALENGTH($parameter)" }
    $where = "WHERE $(& $exact 'DOC_CLASS' '@class') AND $(& $exact 'LEARN_KEY' '@key')"
    $match = @{ '@class' = [string]$a.docClass; '@key' = [string]$a.key }

    function Get-KeyRows {
        foreach ($name in $tables.Keys) {
            # A column the lab does not know would be missing from the backup.
            $known = @('DOC_CLASS', 'LEARN_KEY', 'LAYOUT_NO', 'TIME_STAMP') + $tables[$name]
            $data = Query "SELECT * FROM $db.$name $where ORDER BY LAYOUT_NO" $match
            $unknown = @($data.Columns | ForEach-Object ColumnName | Where-Object { $known -notcontains $_ })
            if ($unknown.Count) { throw "$name has columns this lab cannot back up: $($unknown -join ', ')" }
            foreach ($r in $data.Rows) {
                $blobs = @{}
                foreach ($c in $tables[$name]) { $blobs[$c] = $(if ($r[$c] -is [byte[]]) { [Convert]::ToBase64String($r[$c]) } else { $null }) }
                @{ table = $name; docClass = [string]$r.DOC_CLASS; key = [string]$r.LEARN_KEY; layout = [int]$r.LAYOUT_NO
                   time = $(if ($r.TIME_STAMP -is [datetime]) { $r.TIME_STAMP.ToString('yyyy-MM-ddTHH:mm:ss.fffffff') } else { $null }); blobs = $blobs }
            }
        }
    }
    # One line per row, to compare the current rows with the backup.
    function Get-Fingerprint($rows) {
        (@($rows | ForEach-Object { $row = $_; (@($row.table, $row.layout, $row.time) + @($tables[[string]$row.table] | ForEach-Object { "$($row.blobs.$_)" })) -join '|' }) | Sort-Object) -join [char]10
    }

    if ($a.mode -eq 'export') {
        @{ rows = @(Get-KeyRows) } | ConvertTo-Json -Depth 6 -Compress
        return
    }

    $transaction = $connection.BeginTransaction([Data.IsolationLevel]::Serializable)
    if ($a.mode -eq 'forget') {
        # Learned again since the export: the backup would be stale, so nothing is removed.
        if ((Get-Fingerprint (Get-KeyRows)) -cne (Get-Fingerprint @($a.rows))) { throw 'The entry changed since the backup was taken; nothing was deleted' }
        $deleted = 0
        foreach ($name in $tables.Keys) { $deleted += (New-Command "DELETE FROM $db.$name $where" $match).ExecuteNonQuery() }
        if ($deleted -ne @($a.rows).Count) { throw "Expected to delete $(@($a.rows).Count) rows, not $deleted; nothing was deleted" }
        $transaction.Commit(); $transaction = $null
        @{ deleted = $deleted } | ConvertTo-Json -Compress
    }
    elseif ($a.mode -eq 'restore') {
        foreach ($name in $tables.Keys) {
            if ((Query "SELECT 1 FROM $db.$name $where" $match).Rows.Count) { throw 'This key has learned data again; forget it before restoring the backup' }
        }
        $inserted = 0
        foreach ($row in @($a.rows)) {
            if (-not $tables.Contains([string]$row.table) -or $row.key -cne $a.key -or $row.docClass -cne $a.docClass) { throw 'The backup does not match this key' }
            $columns = $tables[[string]$row.table]
            $values = @{ '@class' = [string]$row.docClass; '@key' = [string]$row.key; '@layout' = [int]$row.layout; '@time' = $null }
            if ($row.time) { $values['@time'] = [datetime]::Parse([string]$row.time, [Globalization.CultureInfo]::InvariantCulture) }
            foreach ($c in $columns) {
                # Assigned inside each branch: $( ) would unroll the byte array into Object[].
                if ($null -ne $row.blobs.$c) { $values["@$c"] = [Convert]::FromBase64String([string]$row.blobs.$c) } else { $values["@$c"] = $null }
            }
            $sql = "INSERT INTO $db.$($row.table) (DOC_CLASS, LEARN_KEY, LAYOUT_NO, TIME_STAMP, $($columns -join ', ')) VALUES (@class, @key, @layout, @time, $(($columns | ForEach-Object { "@$_" }) -join ', '))"
            $inserted += (New-Command $sql $values).ExecuteNonQuery()
        }
        $transaction.Commit(); $transaction = $null
        @{ restored = $inserted } | ConvertTo-Json -Compress
    }
    else { throw 'Unknown mode' }
} finally {
    if ($transaction) { $transaction.Rollback() }
    $connection.Close()
}
