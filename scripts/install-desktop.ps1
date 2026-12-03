param([switch]$CheckOnly, [switch]$SkipInstall, [switch]$SkipBuild, [switch]$CreateShortcut, [switch]$NativeRunner)
$ErrorActionPreference = 'Stop'
$sourceDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$node = (Get-Command node.exe -ErrorAction Stop).Source
. (Join-Path $sourceDir '_local-run\paths.ps1')
$version = & $node -p 'process.versions.node'
$parts = $version.Split('.')
if ([int]$parts[0] -lt 24 -or ([int]$parts[0] -eq 24 -and [int]$parts[1] -lt 11)) { throw '需要 Node.js 24.11 或更高版本。' }
$package = Get-Content -LiteralPath (Join-Path $sourceDir 'package.json') -Raw | ConvertFrom-Json
$expected = $package.packageManager.Replace('pnpm@','')
$toolRoot = Join-Path $dataDir 'tools\pnpm'
$pnpm = Join-Path $toolRoot 'node_modules\.bin\pnpm.cmd'
if (-not (Test-Path -LiteralPath $pnpm)) { $found = Get-Command pnpm.cmd -ErrorAction SilentlyContinue; if ($found) { $pnpm = $found.Source } }
$actual = if (Test-Path -LiteralPath $pnpm) { (& $pnpm --version).Trim() } else { '' }
if ($actual -ne $expected) {
    if ($CheckOnly) { throw "需要 pnpm $expected。正常运行安装脚本会将固定版本安装到实例工具目录，不修改全局 pnpm。" }
    $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
    & $npm install --prefix $toolRoot --no-audit --no-fund --ignore-scripts "pnpm@$expected"
    if ($LASTEXITCODE -ne 0) { throw '固定版本 pnpm 安装失败。' }
    $pnpm = Join-Path $toolRoot 'node_modules\.bin\pnpm.cmd'
    if ((& $pnpm --version).Trim() -ne $expected) { throw 'pnpm 版本校验失败。' }
}
$git = Get-Command git.exe -ErrorAction Stop
$gitRoot = Split-Path (Split-Path $git.Source -Parent) -Parent
$bash = @((Join-Path $gitRoot 'bin\bash.exe'), (Join-Path $gitRoot 'usr\bin\bash.exe')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $SkipBuild -and -not $bash) { throw '源码构建需要 Git for Windows 附带的 Bash。' }
if ($NativeRunner -and -not (Get-Command cargo.exe -ErrorAction SilentlyContinue)) { throw '原生 Runner 构建需要 Rust/MSVC 工具链。详见 README.zh-CN.md。' }
if ($CheckOnly) { Write-Output 'DESKTOP_PREREQUISITES_OK'; exit 0 }
function Invoke-Pnpm([string[]]$CommandArgs) {
    & $pnpm @CommandArgs
    if ($LASTEXITCODE -ne 0) { throw ('安装命令失败：pnpm ' + ($CommandArgs -join ' ')) }
}
$oldShell = $env:npm_config_script_shell
$oldNativeRunner = $env:PAPERCLIP_DESKTOP_NATIVE_RUNNER
$oldPath = $env:PATH
$oldPnpmCli = $env:PAPERCLIP_DESKTOP_PNPM_CLI
$pnpmDir = Split-Path $pnpm -Parent
$pnpmCli = @((Join-Path $toolRoot 'node_modules\pnpm\bin\pnpm.cjs'),(Join-Path $pnpmDir 'node_modules\pnpm\bin\pnpm.cjs'),(Join-Path $pnpmDir '..\pnpm\bin\pnpm.cjs')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $pnpmCli) { throw '未找到所选pnpm的CLI入口，请使用实例工具目录中的固定版本。' }
Push-Location $sourceDir
try {
    if ($bash) { $env:npm_config_script_shell = $bash }
    $env:PATH = (Split-Path $pnpm -Parent) + [IO.Path]::PathSeparator + $oldPath
    $env:PAPERCLIP_DESKTOP_PNPM_CLI = [IO.Path]::GetFullPath($pnpmCli)
    $env:PAPERCLIP_DESKTOP_NATIVE_RUNNER = $(if ($NativeRunner) { '1' } else { '0' })
    if (-not $SkipInstall) { Invoke-Pnpm @('install','--frozen-lockfile') }
    if (-not $SkipBuild) {
        Invoke-Pnpm @('--filter','@paperclipai/server...','--filter','@paperclipai/ui...','--workspace-concurrency=1','-r','exec','node',(Join-Path $sourceDir 'scripts\build-desktop-package.mjs'))
        foreach ($name in @('boardroom','agent-growth','bilibili-inbox')) {
            Push-Location (Join-Path $sourceDir ('_local-run\plugin-sources\' + $name))
            try { & $node 'build.mjs'; if ($LASTEXITCODE -ne 0) { throw "插件构建失败：$name" } } finally { Pop-Location }
        }
    }
    & $node (Join-Path $sourceDir 'scripts\doctor-desktop.mjs')
    if ($LASTEXITCODE -ne 0) { throw '安装检查未通过，未生成任何账号。' }
    if ($CreateShortcut) {
        $desktop = [Environment]::GetFolderPath('Desktop')
        $shell = New-Object -ComObject WScript.Shell
        $shortcut = $shell.CreateShortcut((Join-Path $desktop 'Paperclip.lnk'))
        $shortcut.TargetPath = Join-Path $sourceDir 'Start-Paperclip.cmd'
        $shortcut.WorkingDirectory = $sourceDir
        $shortcut.IconLocation = Join-Path $sourceDir 'ui\public\favicon.ico'
        $shortcut.Save()
    }
    Write-Output '安装检查完成。运行 Start-Paperclip.cmd，在网页中创建本机账号；模型账号与插件配置另行设置。'
} finally { Pop-Location; $env:npm_config_script_shell = $oldShell; $env:PAPERCLIP_DESKTOP_NATIVE_RUNNER = $oldNativeRunner; $env:PATH = $oldPath; $env:PAPERCLIP_DESKTOP_PNPM_CLI = $oldPnpmCli }
