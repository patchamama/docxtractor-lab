param([string]$ArgsJson)
# SELECT only. Database and table names are accepted only if the server itself lists them.
$ErrorActionPreference = 'Stop'
$a = $ArgsJson | ConvertFrom-Json
$builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$builder['Data Source'] = [string]$a.server
$builder['Initial Catalog'] = 'master'
$builder['User ID'] = [string]$a.user
$builder['Password'] = [string]$a.password
$builder['Connect Timeout'] = 15
$connection = New-Object System.Data.SqlClient.SqlConnection($builder.ConnectionString)
$connection.Open()

function Query([string]$sql, $parameters = @{}) {
    $cmd = $connection.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 60
    foreach ($k in $parameters.Keys) { [void]$cmd.Parameters.AddWithValue($k, $parameters[$k]) }
    $table = New-Object System.Data.DataTable; $table.Load($cmd.ExecuteReader()); , $table
}
function Quote([string]$name) { '[' + $name.Replace(']', ']]') + ']' }

try {
    $databases = @((Query 'SELECT name, HAS_DBACCESS(name) AS access FROM sys.databases WHERE database_id > 4 ORDER BY name').Rows |
        ForEach-Object { @{ name = [string]$_.name; access = ($_.access -eq 1) } })
    if (-not $a.database) { @{ databases = $databases } | ConvertTo-Json -Depth 4 -Compress; return }
    $db = $databases | Where-Object { $_.name -ceq $a.database -and $_.access }
    if (-not $db) { throw "Database '$($a.database)' does not exist or this login cannot access it" }
    $q = Quote $db.name
    $tables = @((Query "SELECT s.name AS [schema], t.name AS [table], SUM(p.rows) AS [rows] FROM $q.sys.tables t JOIN $q.sys.schemas s ON s.schema_id = t.schema_id JOIN $q.sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0,1) GROUP BY s.name, t.name ORDER BY s.name, t.name").Rows |
        ForEach-Object { @{ schema = [string]$_.schema; table = [string]$_.table; rows = [long]$_.rows } })
    if (-not $a.table) { @{ database = $db.name; tables = $tables } | ConvertTo-Json -Depth 4 -Compress; return }
    $target = $tables | Where-Object { "$($_.schema).$($_.table)" -ceq $a.table }
    if (-not $target) { throw "Unknown table '$($a.table)'" }
    $full = "$q.$(Quote $target.schema).$(Quote $target.table)"
    $columns = @((Query "SELECT c.name FROM $q.sys.columns c WHERE c.object_id = OBJECT_ID(@t) ORDER BY c.column_id" @{ '@t' = $full }).Rows | ForEach-Object { [string]$_.name })
    $order = ''
    $by = @($columns | Where-Object { $_ -match '(?i)^(logtime|created|createdate|timestamp|modified|lastchange)' }) | Select-Object -First 1
    if ($by) { $order = " ORDER BY $(Quote $by) DESC" }
    $limit = [Math]::Min([Math]::Max([int]$a.limit, 1), 500)
    $data = Query "SELECT TOP ($limit) * FROM $full$order"
    $secretName = '(?i)pass|pwd|secret|token|kennwort|api[-_]?key|connection_?string|credential|(^|_)dsn$'
    $rows = @()
    foreach ($r in $data.Rows) {
        # Settings tables name the secret in one cell and keep it in another.
        $namedSecret = $false
        foreach ($c in $columns) {
            if ($c -match '(?i)(name|key|entry|parameter|setting|property)$' -and [string]$r[$c] -match $secretName) { $namedSecret = $true }
        }
        $cells = @(foreach ($c in $columns) {
            if ($c -match $secretName) { '***' }
            elseif ($namedSecret -and $c -match '(?i)value|wert|content|data') { '***' }
            else {
                $v = $r[$c]
                if ($v -is [DBNull]) { $null } elseif ($v -is [byte[]]) { "<$($v.Length) bytes>" }
                else {
                    $s = [string]$v
                    $s = $s -replace '(?i)((password|passwd|pwd|kennwort|secret|token|api[-_]?key)\w*["'']?\s*[=:>]\s*["'']?)[^;"''<&\s]+', '$1***'
                    $s = $s -replace '(?i)(://[^/\s:@]+:)[^/\s@]+@', '$1***@'
                    if ($s.Length -gt 300) { $s.Substring(0, 300) + ' ...' } else { $s }
                }
            }
        })
        $rows += , $cells
    }
    @{ database = $db.name; table = $a.table; total = $target.rows; columns = $columns; rows = $rows } | ConvertTo-Json -Depth 5 -Compress
} finally { $connection.Close() }
