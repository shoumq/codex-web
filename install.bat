@echo off
setlocal
cd /d "%~dp0"
echo [1/3] Preparing Python environment...
if exist ".desktop-venv\Scripts\python.exe" goto modules
where py >nul 2>nul
if errorlevel 1 goto python
py -3.13 -m venv .desktop-venv
if not errorlevel 1 goto modules
py -3 -m venv .desktop-venv
if not errorlevel 1 goto modules
:python
python -m venv .desktop-venv
if errorlevel 1 goto fail
:modules
".desktop-venv\Scripts\python.exe" -c "import sys; assert sys.version_info >= (3, 13)"
if errorlevel 1 goto fail
".desktop-venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto fail
echo [2/3] Checking Codex CLI...
".desktop-venv\Scripts\python.exe" -X utf8 -c "from codex_client import executable; executable()"
if errorlevel 1 goto fail
echo [3/3] Checking web application...
if /i "%~1"=="--build" goto build
if exist "frontend\out\index.html" goto ok
:build
call build.bat
if errorlevel 1 goto fail
:ok
echo Relay installed. Run start.bat.
exit /b 0
:fail
echo Installation failed. Check Python 3.13, Codex CLI and network access. See README.md.
pause
exit /b 1

