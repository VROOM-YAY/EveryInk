@echo off
:: Optional: packs EveryInk into dist\EveryInk\EveryInk.exe (no Python needed to run it afterwards).
setlocal
cd /d "%~dp0"
call "%~dp0run.bat" --setup-only
if errorlevel 1 exit /b 1
set "UV_BIN=uv"
if exist "%~dp0tools\uv.exe" set "UV_BIN=%~dp0tools\uv.exe"
if exist "%~dp0..\create-tools-studio\tools\uv.exe" set "UV_BIN=%~dp0..\create-tools-studio\tools\uv.exe"
"%UV_BIN%" run --with pyinstaller pyinstaller --noconfirm EveryInk.spec
echo.
echo  Done. Open dist\EveryInk\EveryInk.exe
pause
