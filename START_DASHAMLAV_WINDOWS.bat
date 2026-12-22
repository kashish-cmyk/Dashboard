@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Please install Node.js 24 LTS from https://nodejs.org/ and run this file again.
 pause
 exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
 echo Installing dependencies - this may take several minutes.
 call npm ci
 if errorlevel 1 (
  echo Dependency installation failed. Check your internet connection and Node version.
  pause
  exit /b 1
 )
)
echo Open http://127.0.0.1:5173/ in Chrome once the server is ready.
call npm run local
pause
