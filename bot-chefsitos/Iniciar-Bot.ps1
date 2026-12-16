# Arranca el bot de WhatsApp de Chefsitos.
# Evita dos instancias: comparten el perfil de Chrome y se rompe la vinculacion.
#
# Visible (doble clic en el acceso directo del escritorio o en Iniciar.cmd):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\Iniciar-Bot.ps1
# Al iniciar sesion, sin ventana (lo usa Iniciar-oculto.vbs):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\Iniciar-Bot.ps1 -Oculto

[CmdletBinding()]
param([switch]$Oculto)

$ErrorActionPreference = "Stop"
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $base
$carpetaDatos = Join-Path $env:LOCALAPPDATA "Chefsy\BotChefsitos"
$archivoPid = Join-Path $carpetaDatos "bot.pid"

function Fallar([string]$texto) {
    Write-Host ""
    Write-Host $texto -ForegroundColor Red
    if (-not $Oculto) { Read-Host "Enter para cerrar" | Out-Null }
    exit 1
}

# Proceso anotado al arrancar. Se valida la hora de inicio para no confundirlo
# con otro proceso que reutilice el mismo PID.
function ProcesoAnotado {
    if (-not (Test-Path $archivoPid)) { return $null }
    $partes = ((Get-Content $archivoPid -TotalCount 1) -as [string]).Trim() -split '\|'
    if ($partes.Count -lt 2) { return $null }
    $id = 0
    $ticks = 0L
    if (-not [int]::TryParse($partes[0], [ref]$id)) { return $null }
    if (-not [long]::TryParse($partes[1], [ref]$ticks)) { return $null }
    $proceso = Get-Process -Id $id -ErrorAction SilentlyContinue
    if (-not $proceso) { return $null }
    try {
        if ($proceso.StartTime.Ticks -ne $ticks) { return $null }
    } catch {
        return $null
    }
    return $proceso
}

function PidsBot {
    $pids = @()
    $anotado = ProcesoAnotado
    if ($anotado) { $pids += [int]$anotado.Id }
    $otros = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like "*bot.mjs*" })
    foreach ($otro in $otros) { $pids += [int]$otro.ProcessId }
    return @($pids | Select-Object -Unique)
}

function AnotarPid($proceso) {
    if (-not $proceso) { return }
    try {
        New-Item -ItemType Directory -Force -Path $carpetaDatos | Out-Null
        Set-Content -Path $archivoPid -Value ("{0}|{1}" -f $proceso.Id, $proceso.StartTime.Ticks) -Encoding ASCII
    } catch {
        # Sin archivo se usa la deteccion por linea de comandos.
    }
}

$activas = @(PidsBot)
if ($activas.Count -gt 0) {
    Write-Host "El bot ya esta en ejecucion (PID $($activas[0])). No se inicia otra copia." -ForegroundColor Yellow
    if (-not $Oculto) { Start-Sleep -Seconds 2 }
    exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Fallar "No se encontro Node.js en el PATH. Instala Node 22 o superior."
}

if (-not (Test-Path (Join-Path $base ".env"))) {
    if ($Oculto) {
        Fallar "Falta bot-chefsitos\.env con CHEFSITOS_URL y CHEFSITOS_BOT_TOKEN. Abri Iniciar.cmd una vez para configurarlo."
    }
    Write-Host "Falta .env: se configura ahora." -ForegroundColor Yellow
    & node configurar.mjs
    if (-not (Test-Path (Join-Path $base ".env"))) {
        Fallar "No se creo .env. Revisa la configuracion y volve a intentar."
    }
}

if (-not (Test-Path (Join-Path $base "node_modules\whatsapp-web.js\package.json"))) {
    Write-Host "Instalando dependencias del bot..."
    $env:PUPPETEER_SKIP_DOWNLOAD = "true"
    & npm.cmd install --omit=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { Fallar "No se pudieron instalar las dependencias." }
}

if ($Oculto) {
    New-Item -ItemType Directory -Force -Path $carpetaDatos | Out-Null
    $salida = Join-Path $carpetaDatos "bot.log"
    $errores = Join-Path $carpetaDatos "bot-error.log"
    $opciones = @{
        FilePath = (Get-Command node).Source
        ArgumentList = @("--env-file=.env", "bot.mjs")
        WorkingDirectory = $base
        WindowStyle = "Hidden"
        RedirectStandardOutput = $salida
        RedirectStandardError = $errores
        PassThru = $true
    }
    $proceso = Start-Process @opciones
    AnotarPid $proceso
    Start-Sleep -Seconds 4
    if (@(PidsBot).Count -eq 0) {
        Write-Host "El bot no arranco. Revisa $errores" -ForegroundColor Red
        exit 1
    }
    Write-Host "Bot iniciado sin ventana. Log: $salida"
    exit 0
}

Write-Host "Iniciando bot de Chefsitos. Cerra esta ventana para detenerlo." -ForegroundColor Cyan
$proceso = Start-Process -FilePath (Get-Command node).Source -ArgumentList @("--env-file=.env", "bot.mjs") -WorkingDirectory $base -NoNewWindow -PassThru
AnotarPid $proceso
$proceso.WaitForExit()
Remove-Item $archivoPid -ErrorAction SilentlyContinue
exit $proceso.ExitCode
