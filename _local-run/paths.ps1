$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$desktopPaths = & $nodePath (Join-Path $PSScriptRoot 'paths.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Paperclip 路径配置无效。' }
$desktopPaths = $desktopPaths | ConvertFrom-Json
$sourceDir = $desktopPaths.source
$dataDir = $desktopPaths.data
$url = $desktopPaths.url
