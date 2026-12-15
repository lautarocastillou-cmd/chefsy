@echo off
setlocal
cd /d "%~dp0"
if not exist ".env" (
  node configurar.mjs
  pause
  exit /b
)
if not exist "node_modules\whatsapp-web.js\package.json" (
  set "PUPPETEER_SKIP_DOWNLOAD=true"
  call npm.cmd install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm.cmd start
pause
