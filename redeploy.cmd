@echo off
REM Lie-Down Work Mode - redeploy.
REM
REM Double-click this when you are at the computer to put the latest code live:
REM it stops whatever Lie-Down server is running on port 7878 and starts the
REM current code in a fresh window. A server cannot cleanly restart itself while
REM it is serving the conversation, so this runs as its own detached process.
REM
REM Restarting kills every PTY child session; reconnect each with `claude --resume`.

cd /d "%~dp0"
echo.
echo === Lie-Down Work Mode - redeploy ===
echo Stopping any server on port 7878...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":7878 " ^| findstr LISTENING') do (
  echo   killing PID %%p
  taskkill /F /PID %%p >nul 2>&1
)
timeout /t 2 /nobreak >nul
echo Starting the Lie-Down server with the current code...
start "Lie-Down Work Mode" cmd /k "npm start"
echo.
echo Done - the server is starting in a new window.
echo This window can be closed.
timeout /t 4 /nobreak >nul
