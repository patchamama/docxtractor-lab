param([string]$ArgsJson)
$ErrorActionPreference = 'Stop'
Restart-Service 'smartFIX CoordinatorKernel' -Force -WarningAction SilentlyContinue
@{ status = [string](Get-Service 'smartFIX CoordinatorKernel').Status } | ConvertTo-Json -Compress
