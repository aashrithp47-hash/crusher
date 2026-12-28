@echo off
color 0C
title SYSTEM DEACTIVATION IN PROGRESS

echo ===============================================================================
echo WARNING: INITIATING PERMANENT UNINSTALL AND CLEANUP
echo ===============================================================================
echo.

:: Strict Scope Lock (Safety): Strictly confine deletion to the directory the .bat file is located in
cd /d "%~dp0"

:: CRITICAL SAFETY CHECK: Prevent execution in root directory, Windows, or System32
if "%CD%\"=="%SystemDrive%\" goto :unsafe
if /I "%CD%"=="%SystemRoot%" goto :unsafe
if /I "%CD%"=="%SystemRoot%\System32" goto :unsafe
if /I "%CD%"=="%USERPROFILE%" goto :unsafe
goto :safe

:unsafe
echo [ERROR] Unsafe execution directory detected: %CD%
echo Aborting to prevent system damage.
pause
exit /b

:safe
echo [1/4] Terminating all node.exe processes...
taskkill /F /IM node.exe /T >nul 2>&1

echo [2/4] Terminating processes listening on Port 3000...
for /f "tokens=5" %%a in ('netstat -aon ^| find "LISTENING" ^| findstr ":3000 "') do (
    taskkill /F /PID %%a /T >nul 2>&1
)

echo [3/4] Permanently deleting ALL project subdirectories...
:: Loops through and deletes every folder inside the current directory
for /d %%x in (*) do (
    rmdir /s /q "%%x" >nul 2>&1
)

echo [4/4] Permanently deleting ALL files in the Pineapple Worker folder...
:: Loops through and deletes every file in the current directory (except the uninstaller itself)
for %%f in (*) do (
    if not "%%f"=="%~nx0" (
        del /f /q "%%f" >nul 2>&1
    )
)

echo.
echo ===============================================================================
echo SYSTEM SECURELY DEACTIVATED. NO TRACES REMAIN.
echo COMMENCING SELF-DESTRUCT...
echo ===============================================================================

:: Wait a brief moment to allow user to read the message
ping 127.0.0.1 -n 3 >nul

:: Self-Destruction: Delete itself as the absolute final step
(goto) 2>nul & del "%~f0"
