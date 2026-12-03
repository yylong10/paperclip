$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'paths.ps1')
$binaryRoot = [IO.Path]::GetFullPath((Join-Path $sourceDir 'node_modules')) + [IO.Path]::DirectorySeparatorChar
$workers = Get-CimInstance Win32_Process -Filter "name='postgres.exe'" | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.StartsWith($binaryRoot, [StringComparison]::OrdinalIgnoreCase) -and
    $_.CommandLine -like '*--forkchild*io_worker*' -and
    -not (Get-Process -Id $_.ParentProcessId -ErrorAction SilentlyContinue)
}
foreach ($worker in $workers) { Stop-Process -Id $worker.ProcessId -Force }
