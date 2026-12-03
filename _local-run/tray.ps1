param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
. (Join-Path $PSScriptRoot 'paths.ps1')
$mutex = New-Object System.Threading.Mutex($false, 'Local\PaperclipLocalTray')
if (-not $mutex.WaitOne(0)) { $mutex.Dispose(); exit 0 }
$script:pending = ''
$script:deadline = [DateTime]::MinValue
$script:ready = $false
$script:testStage = 0
$script:testDeadline = [DateTime]::UtcNow.AddSeconds(150)
function Test-Ready {
    try { return (Invoke-RestMethod "$url/api/health" -TimeoutSec 1).status -eq 'ok' } catch { return $false }
}
function Test-Supervisor {
    try {
        $run = Get-Content (Join-Path $dataDir 'run.json') -Raw | ConvertFrom-Json
        $proc = Get-CimInstance Win32_Process -Filter ('ProcessId=' + [int]$run.supervisorPid)
        return $null -ne $proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -like '*paperclip*_local-run*server.mjs*'
    } catch { return $false }
}
function Invoke-Launcher([switch]$CheckOnly) {
    $argsList = @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File', ('"' + $sourceDir + '\_local-run\launch-app.ps1"'))
    if ($CheckOnly) { $argsList += '-CheckOnly' }
    Start-Process powershell.exe -ArgumentList $argsList -WindowStyle Hidden | Out-Null
}
function Request-Start {
    if ($script:pending) { return }
    $script:pending = 'start'
    $script:deadline = [DateTime]::UtcNow.AddSeconds(100)
    Invoke-Launcher -CheckOnly
}
function Request-Stop([string]$next) {
    if ($script:pending) { return }
    [IO.File]::WriteAllText((Join-Path $dataDir 'stop.request'), 'stop')
    $script:pending = $next
    $script:deadline = [DateTime]::UtcNow.AddSeconds(70)
}
$tray = New-Object System.Windows.Forms.NotifyIcon
$appIcon = New-Object System.Drawing.Icon((Join-Path $sourceDir 'ui\public\favicon.ico'))
$tray.Icon = $appIcon
$tray.Text = 'Paperclip'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$status = $menu.Items.Add('正在检查服务状态…')
$status.Enabled = $false
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$open = $menu.Items.Add('打开 Paperclip')
$start = $menu.Items.Add('启动服务')
$stop = $menu.Items.Add('停止服务')
$restart = $menu.Items.Add('重启服务')
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$quit = $menu.Items.Add('退出 Paperclip（停止服务）')
$open.Add_Click({ Invoke-Launcher })
$tray.Add_DoubleClick({ Invoke-Launcher })
$start.Add_Click({ Request-Start })
$stop.Add_Click({ Request-Stop 'stop' })
$restart.Add_Click({ Request-Stop 'restart' })
$quit.Add_Click({ Request-Stop 'quit' })
$tray.ContextMenuStrip = $menu
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick({
    try {
        $script:ready = Test-Ready
        $alive = Test-Supervisor
        if ($script:pending -eq 'start' -and $script:ready) { $script:pending = '' }
        if ($script:pending -in @('stop','restart','quit') -and -not $script:ready -and -not $alive) {
            $next = $script:pending
            $script:pending = ''
            if ($next -eq 'quit') { [System.Windows.Forms.Application]::Exit(); return }
            if ($next -eq 'restart') { Request-Start }
        }
        if ($script:pending -and [DateTime]::UtcNow -gt $script:deadline) {
            $script:pending = ''
            $tray.ShowBalloonTip(6000,'Paperclip','服务操作超时，请查看本地日志。',[System.Windows.Forms.ToolTipIcon]::Warning)
        }
        $busy = [bool]$script:pending
        $open.Enabled = -not $busy
        $start.Enabled = -not $busy -and -not $script:ready -and -not $alive
        $stop.Enabled = -not $busy -and ($script:ready -or $alive)
        $restart.Enabled = -not $busy -and $script:ready
        $quit.Enabled = -not $busy
        if ($script:pending -eq 'start') { $label = '服务正在启动…' }
        elseif ($busy) { $label = '服务正在停止…' }
        elseif ($script:ready) { $label = ('服务运行中 · 127.0.0.1:' + $desktopPaths.port) }
        elseif ($alive) { $label = '服务启动中或暂不可用' }
        else { $label = '服务已停止' }
        $status.Text = $label
        $tray.Text = 'Paperclip · ' + $label
        if ($SelfTest) {
            if ([DateTime]::UtcNow -gt $script:testDeadline) { throw 'Tray lifecycle test timed out' }
            if ($script:testStage -eq 0 -and $script:ready -and -not $busy) { $script:testStage = 1; $stop.PerformClick() }
            elseif ($script:testStage -eq 1 -and -not $script:ready -and -not $alive -and -not $busy) { $script:testStage = 2; $start.PerformClick() }
            elseif ($script:testStage -eq 2 -and $script:ready -and -not $busy) {
                [IO.File]::WriteAllText((Join-Path $dataDir 'logs\tray-lifecycle.json'), '{"trayMenuStop":true,"supervisorExited":true,"trayMenuStart":true,"healthRestored":true}')
                [System.Windows.Forms.Application]::Exit()
            }
        }
    } catch {
        Add-Content (Join-Path $dataDir 'logs\tray.log') ((Get-Date -Format o) + ' ' + $_.Exception.Message)
        if ($SelfTest) { [System.Windows.Forms.Application]::Exit() }
    }
})
try {
    [IO.File]::WriteAllText((Join-Path $dataDir 'tray.pid'), [string]$PID)
    $tray.Visible = $true
    $timer.Start()
    [System.Windows.Forms.Application]::Run()
} finally {
    $timer.Stop(); $timer.Dispose()
    $tray.Visible = $false; $tray.Dispose(); $menu.Dispose(); $appIcon.Dispose()
    $mutex.ReleaseMutex(); $mutex.Dispose()
}