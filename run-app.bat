@echo off
rem Everyday start: databases, backend and app only (no installs, tests or build).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-dev.ps1" -Quick
