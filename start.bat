@echo off
setlocal
cd /d "%~dp0"
if not exist "logs" mkdir logs

echo === Blender Motion Studio Launcher ===

where python >nul 2>nul
if errorlevel 1 (
  echo Error: Python 3.9+ is required. Download from https://www.python.org/
  pause
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo [1/3] Creating virtual environment ^(.venv^)...
  python -m venv .venv
)

echo [2/3] Installing Python dependencies...
".venv\Scripts\python.exe" -m pip install -q --upgrade pip
".venv\Scripts\python.exe" -m pip install -q -r requirements-local.txt

echo [3/3] Checking Blender 5.0+ and FFmpeg...
".venv\Scripts\python.exe" skill\scripts\doctor.py

if "%PORT%"=="" set PORT=8765
echo.
echo Starting Blender Motion Studio at http://127.0.0.1:%PORT% ^(auto-restart watchdog^)
start "" "http://127.0.0.1:%PORT%"

:loop
".venv\Scripts\python.exe" -m uvicorn server:app --host 127.0.0.1 --port %PORT%
if errorlevel 1 (
  echo [%date% %time%] [WATCHDOG] server stopped unexpectedly; restarting in 2s... >> logs\server.log
  timeout /t 2 /nobreak >nul
  goto loop
)
