@echo off
rem One-time setup on Windows: installs packages, creates the database, builds the app.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo LiveBoard needs Node.js 22 or newer. You have:
  node -v
  echo Install the current LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

echo Installing packages...
call npm install || goto :failed

if not exist server\.env (
  call npm run setup
  echo.
  echo Open server\.env in Notepad, replace YOUR_POSTGRES_PASSWORD with your PostgreSQL password,
  echo save it, and run setup.bat again.
  notepad server\.env
  pause
  exit /b 0
)

call npm run setup || goto :failed
echo Building...
call npm run build || goto :failed
echo.
echo Setup finished. Start LiveBoard with run.bat
pause
exit /b 0

:failed
echo.
echo Setup stopped because of the error above.
pause
exit /b 1
