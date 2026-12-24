@echo off
rem PKPS: checks the newer features (time capsules, repair calls, training robot, planet alignment,
rem tables, medals) against the running backend, Neo4j and LM Studio, in a temporary profile.
rem Start the app first (start-dev.bat or run-app.bat). The result goes to logs\feature-test.log.
chcp 65001 >nul
cd /d "%~dp0"
if not exist logs mkdir logs
set PYTHONIOENCODING=utf-8
echo 새 기능 점검 중... (AI 응답 때문에 몇 분 걸릴 수 있어요)
backend\.venv\Scripts\python.exe -u backend\tests\smoke_new_features.py > logs\feature-test.log 2>&1
type logs\feature-test.log | findstr /b /c:"PASS" /c:"FAIL" /c:"FEATURE_TEST"
echo.
echo 전체 기록: logs\feature-test.log
pause
