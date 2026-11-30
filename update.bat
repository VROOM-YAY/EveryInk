@echo off
setlocal
title EveryInk - Build installer
cd /d "%~dp0"

echo.
echo  ======================================================
echo   EveryInk  -  Build the installer
echo  ======================================================
echo.
echo  Packing the current EveryInk files into:
echo    dist\EveryInk Setup.exe
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer\build.ps1"
if errorlevel 1 goto :failed

echo.
echo  Done! Share or run:  dist\EveryInk Setup.exe
echo  Running it on a PC that already has EveryInk updates it.
echo.
pause
exit /b 0

:failed
echo.
echo  Building the installer FAILED - see the messages above.
echo.
pause
exit /b 1
