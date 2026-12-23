# PKPS review reminder: shows a Windows notification with today's review count.
# Started by the "PKPS Review Reminder" scheduled task (through reminder.vbs, so no window flashes).
# Reads only backend\data\review-due.json, which the backend keeps up to date while it runs,
# so Docker and the app can be closed. -Force shows the notification even with nothing due.
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
# This runs hidden, so a failure would leave no trace: note it in logs\reminder.log.
trap {
    try {
        $logDir = Join-Path $root 'logs'
        New-Item -ItemType Directory -Force $logDir | Out-Null
        Add-Content -Path (Join-Path $logDir 'reminder.log') -Value "$(Get-Date -Format s) $_" -Encoding UTF8
    } catch { }
    exit 1
}
$file = Join-Path $root 'backend\data\review-due.json'
$today = (Get-Date).ToString('yyyy-MM-dd')
$yesterday = (Get-Date).AddDays(-1)

function Escape([string]$text) { [System.Security.SecurityElement]::Escape($text) }

$lines = @()
$streakLine = $null
$examLine = $null
$examSoon = $false
$capsules = 0
$total = 0
if (Test-Path $file) {
    $data = Get-Content -Path $file -Raw -Encoding UTF8 | ConvertFrom-Json
    $profiles = @($data.profiles)
    foreach ($entry in $profiles) {
        $notes = 0; $terms = 0
        foreach ($slot in @($entry.due)) {
            if ([string]$slot.date -le $today) { $notes += [int]$slot.records; $terms += [int]$slot.terms }
        }
        $total += $notes + $terms
        $parts = @()
        if ($notes -gt 0) { $parts += "기록 $notes개" }
        if ($terms -gt 0) { $parts += "용어 $terms개" }
        $count = if ($parts.Count -gt 0) { $parts -join ' · ' } else { '복습할 것 없음' }
        $lines += if ($profiles.Count -gt 1) { "$($entry.name): $count" } else { $count }

        # Days studied in a row up to yesterday, when today has not been studied yet.
        $studied = @{}
        foreach ($day in @($entry.studyDays)) { $studied[[string]$day] = $true }
        if (-not $studied.ContainsKey($today)) {
            $streak = 0
            $cursor = $yesterday
            while ($studied.ContainsKey($cursor.ToString('yyyy-MM-dd'))) { $streak++; $cursor = $cursor.AddDays(-1) }
            if ($streak -ge 2 -and -not $streakLine) { $streakLine = "연속 $streak일째 공부 중이에요. 오늘도 이어가요!" }
        }

        # Time capsules that have arrived and wait to be opened.
        foreach ($day in @($entry.capsules)) { if ($day -and [string]$day -le $today) { $capsules++ } }

        # The nearest exam within two weeks (the backend lists them soonest first).
        foreach ($exam in @($entry.exams)) {
            if (-not $exam -or -not $exam.date -or $examLine) { continue }
            $left = ([datetime]::ParseExact([string]$exam.date, 'yyyy-MM-dd', $null) - (Get-Date).Date).Days
            if ($left -lt 0 -or $left -gt 14) { continue }
            $label = if ($left -eq 0) { 'D-day' } else { "D-$left" }
            $examLine = "$($exam.planet) $($exam.name) $label"
            $examSoon = $left -le 3
        }
    }
}

# Nothing due: stay quiet, unless an exam is three days away or less, or a time capsule has arrived.
if ($total -eq 0 -and -not $Force -and -not $examSoon -and $capsules -eq 0) { exit 0 }

$title = if ($total -gt 0) { 'PKPS 오늘의 복습' } else { 'PKPS 복습 알림' }
if ($lines.Count -eq 0) { $lines = @('아직 복습 정보가 없어요. 앱을 한 번 켜 주세요.') }
$body = ($lines -join "`n")
if ($total -eq 0 -and (Test-Path $file)) { $body = '오늘은 복습할 기록이 없어요.' }
$texts = "<text>$(Escape $title)</text><text>$(Escape $body)</text>"
$capsuleLine = if ($capsules -gt 0) { "시간 캡슐 $capsules개 도착" } else { $null }
$extra = @($examLine, $capsuleLine, $streakLine) | Where-Object { $_ }
if ($extra) { $texts += "<text>$(Escape ($extra -join ' · '))</text>" }

# Clicking the notification starts PKPS (the same launcher as the desktop shortcut).
$launch = ''
$app = Join-Path $root 'run-app.bat'
if (Test-Path $app) { $launch = " activationType=""protocol"" launch=""$(Escape ([Uri]$app).AbsoluteUri)""" }

[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast$launch><visual><binding template=""ToastGeneric"">$texts</binding></visual></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
# Shown under Windows PowerShell's name: a script cannot register an app identity of its own.
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
