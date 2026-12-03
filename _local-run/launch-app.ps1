param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'paths.ps1')
New-Item -ItemType Directory -Force (Join-Path $dataDir 'logs') | Out-Null
$mutex = New-Object System.Threading.Mutex($false, 'Local\PaperclipLocalLauncher')
$locked = $false
function Test-PaperclipReady {
    try {
        $health = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 2
        return $health.status -eq 'ok'
    } catch { return $false }
}
try {
    $locked = $mutex.WaitOne(0)
    if (-not $locked) { exit 0 }
    if (-not (Test-PaperclipReady)) {
        $alreadyStarting = $false
        $runPath = Join-Path $dataDir 'run.json'
        if (Test-Path -LiteralPath $runPath) {
            try {
                $run = Get-Content -LiteralPath $runPath -Raw | ConvertFrom-Json
                $existing = Get-Process -Id $run.supervisorPid -ErrorAction SilentlyContinue
                $alreadyStarting = $null -ne $existing -and $existing.ProcessName -eq 'node'
            } catch { }
        }
        if (-not $alreadyStarting) {
            $nodePath = (Get-Command node.exe -ErrorAction Stop).Source
            Start-Process -FilePath $nodePath -ArgumentList @(('"' + (Join-Path $sourceDir '_local-run\server.mjs') + '"')) -WorkingDirectory $sourceDir -WindowStyle Hidden | Out-Null
        }
        $deadline = [DateTime]::UtcNow.AddSeconds(90)
        while (-not (Test-PaperclipReady)) {
            if ([DateTime]::UtcNow -ge $deadline) { throw ('Paperclip 启动超时，请查看：' + (Join-Path $dataDir 'logs\server.log')) }
            Start-Sleep -Milliseconds 500
        }
    }
    if ($CheckOnly) { Write-Output 'PAPERCLIP_READY'; exit 0 }
    Start-Process powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ('"' + (Join-Path $sourceDir '_local-run\tray.ps1') + '"')) -WindowStyle Hidden | Out-Null
    $browserPath = @(
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
        'C:\Program Files\Google\Chrome\Application\chrome.exe'
    ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $browserPath) { throw 'Microsoft Edge or Google Chrome is required.' }
    Start-Process -FilePath $browserPath -ArgumentList @("--app=$url") | Out-Null
    Add-Content -LiteralPath (Join-Path $dataDir 'logs\app-launcher.log') -Value ((Get-Date -Format o) + ' app window launched')
} catch {
    Add-Content -LiteralPath (Join-Path $dataDir 'logs\app-launcher.log') -Value ((Get-Date -Format o) + ' ' + $_.Exception.Message)
    if ($CheckOnly) { throw }
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Paperclip') | Out-Null
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
