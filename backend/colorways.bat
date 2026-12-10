
@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 (
    echo Could not switch to the backend folder.
    pause
    exit /b 1
)

where py >nul 2>nul
if not errorlevel 1 (
    py -3 app.py
) else (
    where python >nul 2>nul
    if errorlevel 1 (
        echo Python 3 was not found. Install Python and add it to PATH.
        pause
        exit /b 1
    )
    python app.py
)

set "API_EXIT=%ERRORLEVEL%"
if not "%API_EXIT%"=="0" echo The API stopped with exit code %API_EXIT%.
pause
exit /b %API_EXIT%
