# Instala el autoarranque del bot de Chefsitos al iniciar sesion y crea el
# acceso directo del escritorio. No requiere permisos de administrador.
#
# Uso:
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\Instalar-Autoarranque.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\Instalar-Autoarranque.ps1 -SinIniciar

[CmdletBinding()]
param([switch]$SinIniciar)

$ErrorActionPreference = "Stop"
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
$vbs = Join-Path $base "Iniciar-oculto.vbs"
$ps1 = Join-Path $base "Iniciar-Bot.ps1"

if (-not (Test-Path $vbs)) { Write-Host "Falta Iniciar-oculto.vbs junto a este instalador." -ForegroundColor Red; exit 1 }
if (-not (Test-Path $ps1)) { Write-Host "Falta Iniciar-Bot.ps1 junto a este instalador." -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "Bot de Chefsitos - autoarranque" -ForegroundColor Cyan
Write-Host "===============================" -ForegroundColor Cyan

$ws = New-Object -ComObject WScript.Shell

# Arranque al iniciar sesion: sin ventana de consola.
$inicio = Join-Path ([Environment]::GetFolderPath('Startup')) "Bot Chefsitos.lnk"
$atajoInicio = $ws.CreateShortcut($inicio)
$atajoInicio.TargetPath = Join-Path $env:WINDIR "System32\wscript.exe"
$atajoInicio.Arguments = '"' + $vbs + '"'
$atajoInicio.WorkingDirectory = $base
$atajoInicio.WindowStyle = 7
$atajoInicio.Description = "Bot de WhatsApp de Chefsitos"
$atajoInicio.Save()
Write-Host "Inicio automatico: $inicio"

# Acceso directo del escritorio: con ventana, para ver el estado y el QR.
$escritorio = Join-Path ([Environment]::GetFolderPath('Desktop')) "Bot Chefsitos.lnk"
$atajoEscritorio = $ws.CreateShortcut($escritorio)
$atajoEscritorio.TargetPath = Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"
$atajoEscritorio.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $ps1 + '"'
$atajoEscritorio.WorkingDirectory = $base
$atajoEscritorio.WindowStyle = 1
$atajoEscritorio.Description = "Bot de WhatsApp de Chefsitos"
$atajoEscritorio.Save()
Write-Host "Acceso directo:    $escritorio"

if ($SinIniciar) {
    Write-Host ""
    Write-Host "Listo. El bot arrancara en el proximo inicio de sesion."
    exit 0
}

# Arrancarlo ahora, sin ventana.
Start-Process -FilePath (Join-Path $env:WINDIR "System32\wscript.exe") -ArgumentList ('"' + $vbs + '"') | Out-Null

$instancias = @()
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 1
    $instancias = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "node.exe" -and $_.CommandLine -like "*bot.mjs*" })
    if ($instancias.Count -gt 0) { break }
}

Write-Host ""
if ($instancias.Count -eq 0) {
    Write-Host "El bot no arranco. Revisa el log:" -ForegroundColor Red
    Write-Host (Join-Path $env:LOCALAPPDATA "Chefsy\BotChefsitos\bot-error.log")
    exit 1
}

Write-Host "Bot en ejecucion (PID $($instancias[0].ProcessId))." -ForegroundColor Green
Write-Host "Log: $(Join-Path $env:LOCALAPPDATA 'Chefsy\BotChefsitos\bot.log')"
Write-Host ""
$detener = Join-Path $base 'Detener-Bot.ps1'
Write-Host ('Para detenerlo: powershell -NoProfile -ExecutionPolicy Bypass -File "' + $detener + '"')
