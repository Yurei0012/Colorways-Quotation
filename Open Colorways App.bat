@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Open Colorways App.ps1"
if errorlevel 1 (
  echo.
  pause
)
