@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"
set GIT_TERMINAL_PROMPT=0
title PINEAPPLE CRUSHER v2.0 - MASTER LAUNCHER
color 0E

echo ==========================================================
echo    PINEAPPLE CRUSHER v2.0 - PLANT 1 - MASTER LAUNCHER
echo ==========================================================

:: [0.6] DEPENDENCY CHECK (FFMPEG FOR RTSP CAMERAS)
ffmpeg -version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [INSTALL] FFmpeg is missing. Downloading and installing FFmpeg silently for RTSP Camera Support...
    winget install --id Gyan.FFmpeg -e --silent --accept-source-agreements --accept-package-agreements >nul 2>&1
    echo [SUCCESS] FFmpeg installed.
)

:: [0.7] DEPENDENCY CHECK (NODE.JS)
node -v >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [INSTALL] Node.js/npm is missing. Downloading and installing Node.js silently...
    winget install --id OpenJS.NodeJS -e --silent --accept-source-agreements --accept-package-agreements >nul 2>&1
    echo [SUCCESS] Node.js installed. Restarting launcher automatically...
    timeout /t 3 >nul
    start explorer.exe "%~dp0%~nx0"
    exit
)

:: [0.8] OFFLINE ASSETS CHECK
if not exist "assets\" (
    echo [SYNC] Local assets missing. Downloading for offline support...
    mkdir assets >nul 2>&1
    
    powershell -Command "& { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $urls = @{ 'react.min.js'='https://unpkg.com/react@18/umd/react.production.min.js'; 'react-dom.min.js'='https://unpkg.com/react-dom@18/umd/react-dom.production.min.js'; 'babel.min.js'='https://unpkg.com/@babel/standalone/babel.min.js'; 'tailwind.min.js'='https://cdn.tailwindcss.com' }; foreach($name in $urls.Keys) { echo \"Downloading $name...\"; try { Invoke-WebRequest -Uri $urls[$name] -OutFile \"assets\$name\" -TimeoutSec 30 } catch { echo \"Failed to download $name. Check internet.\" } } }"
    
    echo [SUCCESS] Offline assets prepared.
)

:: UPDATE FROM YOUR OWN GITHUB (never overwrites your local edits)
if exist ".git\" (
    set "OLD="
    set "NEW="
    for /f %%i in ('git rev-parse HEAD 2^>nul') do set "OLD=%%i"
    echo [UPDATE] Checking your GitHub...
    git pull --ff-only
    if errorlevel 1 echo [UPDATE] Skipped. Starting with the files on this computer.
    for /f %%i in ('git rev-parse HEAD 2^>nul') do set "NEW=%%i"
    if not "!OLD!"=="!NEW!" (
        start "" "%~f0"
        exit
    )
)

:: [4/5] DEPENDENCIES & CLEANUP
if not exist "node_modules\" (
    echo [INSTALL] Node modules missing. Installing dependencies...
    call npm install --no-audit --no-fund
)

echo [CLEANUP] Freeing up Port 3000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000 ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>&1
timeout /t 1 /nobreak >nul

:: [5/5] EXECUTION
echo [UI] Launching Dashboard...
start "" /b cmd /c "timeout /t 4 /nobreak >nul && start http://localhost:3000"

echo [SERVER] Starting Pineapple Server...
color 0A
echo ----------------------------------------------------------
echo  URL: http://localhost:3000 - PLANT 1 LIVE
echo ----------------------------------------------------------
call npm start

if %ERRORLEVEL% NEQ 0 (
    echo.
    color 0C
    echo [ERROR] Server stopped unexpectedly. Check your .env or COM port.
    pause
)