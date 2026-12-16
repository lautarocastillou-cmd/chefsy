# Detiene el bot de WhatsApp de Chefsitos, tambien cuando se inicio sin ventana.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File .\Detener-Bot.ps1

$ErrorActionPreference = "Stop"
$carpetaDatos = Join-Path $env:LOCALAPPDATA "Chefsy\BotChefsitos"
$archivoPid = Join-Path $carpetaDatos "bot.pid"

$pids = @()
if (Test-Path $archivoPid) {
    $primera = ((Get-Content $archivoPid -TotalCount 1) -as [string]).Trim() -split '\|'
    $id = 0
    if ($primera.Count -ge 1 -and [int]::TryParse($primera[0], [ref]$id) -and $id -gt 0) { $pids += $id }
}
$otros = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like "*bot.mjs*" })
foreach ($otro in $otros) { $pids += [int]$otro.ProcessId }
$pids = @($pids | Select-Object -Unique)

if ($pids.Count -eq 0) {
    Remove-Item $archivoPid -ErrorAction SilentlyContinue
    Write-Host "El bot no esta en ejecucion."
    exit 0
}

foreach ($pidBot in $pids) {
    # /T cierra tambien el navegador que abrio el bot.
    & taskkill.exe /PID $pidBot /T /F 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Bot detenido (PID $pidBot)."
    } else {
        Write-Host "No se pudo detener el PID $pidBot." -ForegroundColor Red
    }
}

Remove-Item $archivoPid -ErrorAction SilentlyContinue
