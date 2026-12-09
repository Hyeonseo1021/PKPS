# Puts a "PKPS" shortcut on the desktop that starts everything (Docker, LM Studio server, backend, app).
# Run once: right-click > "Run with PowerShell".
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$desktop = [Environment]::GetFolderPath('Desktop')
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut((Join-Path $desktop 'PKPS.lnk'))
$link.TargetPath = Join-Path $root 'run-app.bat'
$link.WorkingDirectory = $root
$link.WindowStyle = 7  # start minimised
$icon = Join-Path $root 'frontend\node_modules\electron\dist\electron.exe'
if (Test-Path $icon) { $link.IconLocation = "$icon,0" }
$link.Description = 'PKPS 학습 플랫폼 실행'
$link.Save()
Write-Host "바탕화면에 PKPS 바로가기를 만들었습니다: $desktop\PKPS.lnk"
