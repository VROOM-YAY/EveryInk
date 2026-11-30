@echo off
setlocal
title EveryInk
cd /d "%~dp0"
:: Always load the app code from this folder
set "PYTHONPATH=%~dp0src"

:: EveryInk.vbs runs this hidden from the start-up window (EVERYINK_SETUP_ONLY=1) and shows the
:: [1/3] [2/3] [3/3] lines there. Double-clicked, it is the repair console that also starts the app.
echo.
echo  ======================================================
echo   EveryInk  (Desktop Application)
echo  ======================================================
echo.

:: 1. Find uv (the small tool that sets up Python and the libraries EveryInk needs)
set "UV_BIN="
if exist "%~dp0tools\uv.exe" set "UV_BIN=%~dp0tools\uv.exe"
if not defined UV_BIN (
    where uv >nul 2>nul
    if not errorlevel 1 set "UV_BIN=uv"
)
if not defined UV_BIN if exist "%USERPROFILE%\.local\bin\uv.exe" set "UV_BIN=%USERPROFILE%\.local\bin\uv.exe"
if not defined UV_BIN if exist "%LOCALAPPDATA%\bin\uv.exe" set "UV_BIN=%LOCALAPPDATA%\bin\uv.exe"
if not defined UV_BIN if exist "%USERPROFILE%\.cargo\bin\uv.exe" set "UV_BIN=%USERPROFILE%\.cargo\bin\uv.exe"
if not defined UV_BIN if exist "%~dp0..\create-tools-studio\tools\uv.exe" set "UV_BIN=%~dp0..\create-tools-studio\tools\uv.exe"
if not defined UV_BIN if exist "%~dp0..\..\create-tools-studio\tools\uv.exe" set "UV_BIN=%~dp0..\..\create-tools-studio\tools\uv.exe"
if not defined UV_BIN if exist "%~dp0..\..\paint-studio\tools\uv.exe" set "UV_BIN=%~dp0..\..\paint-studio\tools\uv.exe"
if defined UV_BIN goto :uv_found

echo [1/3] Package engine (uv) not found. Downloading it once (needs internet)...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression"
if exist "%USERPROFILE%\.local\bin\uv.exe" set "UV_BIN=%USERPROFILE%\.local\bin\uv.exe"
if exist "%LOCALAPPDATA%\bin\uv.exe" set "UV_BIN=%LOCALAPPDATA%\bin\uv.exe"
if exist "%USERPROFILE%\.cargo\bin\uv.exe" set "UV_BIN=%USERPROFILE%\.cargo\bin\uv.exe"
if not defined UV_BIN (
    echo.
    echo ERROR: Could not get uv. Check your internet connection, or put uv.exe in a "tools" folder next to run.bat.
    echo  Download: https://github.com/astral-sh/uv/releases
    echo.
    pause
    exit /b 1
)

:uv_found
echo [1/3] Package engine ready.

:: 2. First start (or after moving the folder): set up the private Python environment
if not exist "%~dp0.venv\Scripts\python.exe" goto :do_sync
"%~dp0.venv\Scripts\python.exe" -c "import sys; p = r'%~dp0.venv'; sys.exit(0 if sys.prefix.rstrip(r'\/').lower() == p.rstrip(r'\/').lower() else 1)" >nul 2>nul
if errorlevel 1 goto :moved
"%~dp0.venv\Scripts\python.exe" -c "import webview, uvicorn, starlette, pypdfium2, pillow_heif, segno" >nul 2>nul
if not errorlevel 1 goto :venv_ok
echo [!] Some of EveryInk's packages are missing - repairing the Python environment...
goto :do_sync

:moved
echo [!] This folder was moved or copied - rebuilding the Python environment...

:do_sync
echo [2/3] Setting up EveryInk (first start only, this can take a few minutes and needs internet)...
"%UV_BIN%" sync
if errorlevel 1 (
    echo.
    echo ERROR: Setup failed. The first start needs internet to fetch Python libraries.
    echo.
    pause
    exit /b 1
)
echo       Environment ready.
goto :launch

:venv_ok
echo [2/3] Environment verified.

:launch
if /i "%~1"=="--setup-only" exit /b 0
:: Started from the start-up window (launcher\Splash.cs): it starts the app itself
if defined EVERYINK_SETUP_ONLY (
    echo [3/3] Ready to start.
    endlocal
    exit /b 0
)
echo [3/3] Starting EveryInk...
"%~dp0.venv\Scripts\python.exe" -m everyink %*
if errorlevel 1 (
    echo.
    echo  EveryInk closed with an error.
    echo.
    pause
)
endlocal
