
@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 (
    echo Could not switch to the backend folder.
    pause
    exit /b 1
)

set "PYTHON_CMD="
where py >nul 2>nul
if not errorlevel 1 (
    py -3 --version >nul 2>nul
    if not errorlevel 1 set "PYTHON_CMD=py -3"
)

if not defined PYTHON_CMD (
    where python >nul 2>nul
    if not errorlevel 1 (
        python --version >nul 2>nul
        if not errorlevel 1 set "PYTHON_CMD=python"
    )
)

if not defined PYTHON_CMD (
    echo Python 3 was not found. Install Python 3 and add it to PATH.
    pause
    exit /b 1
)

echo Starting the Colorways API...
%PYTHON_CMD% app.py

set "API_EXIT=%ERRORLEVEL%"
if not "%API_EXIT%"=="0" echo The API stopped with exit code %API_EXIT%.
pause
exit /b %API_EXIT%
