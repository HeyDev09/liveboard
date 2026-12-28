@echo off
rem Starts LiveBoard on http://localhost:4000 (run setup.bat once first).
cd /d "%~dp0"
if not exist server\dist (
  echo Run setup.bat first.
  pause
  exit /b 1
)
rem Open the browser a few seconds later, once the server is up.
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:4000"
call npm start
