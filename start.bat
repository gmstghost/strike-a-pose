@echo off
rem Start a local server at the project root and open the game in the browser.
rem (Keep this file ASCII-only: non-ASCII text breaks cmd batch parsing.)
cd /d "%~dp0"

set "PORT=8000"
set "URL=http://127.0.0.1:%PORT%/"
set "PY=python"
where python >nul 2>nul || set "PY=py"

echo Pose game server: %URL%
echo Close this window to stop the game.
echo.

rem Give the server a second to start, then open the browser
start "" /b cmd /c "ping -n 2 127.0.0.1 >nul & start "" "%URL%""
%PY% -m http.server %PORT% --bind 127.0.0.1
if errorlevel 1 (
  echo.
  echo [ERROR] Could not start the server. Check that Python is installed
  echo         and that port %PORT% is not used by another program.
  pause
)
