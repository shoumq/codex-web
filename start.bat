@echo off
setlocal
cd /d "%~dp0"
if exist "dist\Relay\start.bat" if not exist ".desktop-venv\Scripts\python.exe" (
    call "%~dp0dist\Relay\start.bat"
    exit /b 0
)
if not exist ".desktop-venv\Scripts\python.exe" goto install
if not exist "frontend\out\index.html" goto install
goto run
:install
call install.bat
if errorlevel 1 exit /b 1
:run
".desktop-venv\Scripts\python.exe" -X utf8 -u desktop.py
if errorlevel 1 pause

