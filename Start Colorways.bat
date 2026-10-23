
@echo off
title Colorways Quotation System

cd /d "%~dp0"

echo Starting Colorways Backend...
cd backend

py -m pip install -r requirements.txt
start "Colorways Backend" cmd /k "py app.py"

cd ..

echo Opening Colorways...
timeout /t 3 /nobreak >nul
start "" "html\index.html"

echo.
echo Colorways startup requested.
pause
