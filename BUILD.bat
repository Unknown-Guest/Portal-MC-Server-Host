@echo off
cd /d "%~dp0"
call npm ci || goto :fail
call npm run dist || goto :fail
start "" dist
exit /b
:fail
echo Build failed. Check that Node.js is installed.
pause
