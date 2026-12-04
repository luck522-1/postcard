@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js, then try again.
  pause
  exit /b 1
)
echo Open http://127.0.0.1:4173/ in Edge or Chrome.
echo Keep this window open while using the preview.
node.exe postcard-preview-server.mjs --open
if errorlevel 1 pause

