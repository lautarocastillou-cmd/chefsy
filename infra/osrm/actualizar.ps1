# Arma y levanta el OSRM local de Chefsy en Windows, sin Docker.
# Equivalente a actualizar.sh (Linux): descarga Geofabrik, recorta Catamarca
# con Osmium, procesa con OSRM y deja osrm-routed corriendo en 127.0.0.1:5000.
#
# Requisitos locales (ya descargados en la primera puesta en marcha):
#   - Osmium: micromamba en %TEMP%\opencode\osrm-win\osmium-env
#   - Ejecutables OSRM oficiales: %TEMP%\opencode\osrm-win\binding_napi_v8
# Se pueden apuntar con -OsmiumExe / -OsrmBin.
param(
  [string]$OsmiumExe = "$env:TEMP\opencode\osrm-win\osmium-env\Library\bin\osmium.exe",
  [string]$OsrmBin = "$env:TEMP\opencode\osrm-win\binding_napi_v8",
  [switch]$Detener,
  [switch]$SoloLevantar
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force -Path $data | Out-Null
$pidFile = Join-Path $data 'osrm.pid'

function DetenerGestionado {
  if (Test-Path $pidFile) {
    $pidGuardado = (Get-Content $pidFile -Raw).Trim()
    if ($pidGuardado -match '^\d+$') {
      Get-Process -Id ([int]$pidGuardado) -ErrorAction SilentlyContinue | Stop-Process -Force
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  }
}

function IniciarOsrm {
  $base = Join-Path $data 'catamarca.osrm'
  if (-not (Test-Path (Join-Path $data 'catamarca.osrm.properties'))) { throw "Falta procesar el mapa: correr primero sin -SoloLevantar." }
  DetenerGestionado
  $routed = Join-Path $OsrmBin 'osrm-routed.exe'
  $argsSrv = @(
    '--algorithm', 'mld', '--port', '5000',
    '--max-matching-size', '500', '--max-matching-radius', '100',
    '--max-table-size', '200', '--max-trip-size', '100', '--max-viaroute-size', '20',
    $base
  )
  # osrm-routed no tiene flag de host: escucha en todas las interfaces. No abrir
  # el puerto 5000 en el firewall de Windows; el uso previsto es loopback.
  $proc = Start-Process $routed -ArgumentList $argsSrv -WorkingDirectory $data `
    -RedirectStandardOutput (Join-Path $data 'osrm-salida.log') `
    -RedirectStandardError (Join-Path $data 'osrm-error.log') -WindowStyle Hidden -PassThru
  Set-Content $pidFile $proc.Id
  $salud = 'http://127.0.0.1:5000/route/v1/driving/-65.7785,-28.4628;-65.7700,-28.4550?overview=false'
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $null = Invoke-RestMethod $salud -TimeoutSec 3
      Write-Output "OSRM listo en http://127.0.0.1:5000 (PID $($proc.Id))"
      return
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  throw "OSRM no respondió a tiempo. Ver $(Join-Path $data 'osrm-error.log')"
}

if ($Detener) {
  DetenerGestionado
  Write-Output 'OSRM detenido.'
  exit 0
}

foreach ($req in @(
  @{ Nombre = 'Osmium'; Ruta = $OsmiumExe }
  @{ Nombre = 'osrm-extract'; Ruta = (Join-Path $OsrmBin 'osrm-extract.exe') }
  @{ Nombre = 'osrm-routed'; Ruta = (Join-Path $OsrmBin 'osrm-routed.exe') }
)) {
  if (-not (Test-Path $req.Ruta)) { throw "Falta $($req.Nombre) en $($req.Ruta)" }
}

if ($SoloLevantar) {
  IniciarOsrm
  exit 0
}

$bbox = '-65.95,-28.60,-65.65,-28.35'
$argentina = Join-Path $data 'argentina-latest.osm.pbf'
$catamarca = Join-Path $data 'catamarca.osm.pbf'
$perfiles = Join-Path $data 'profiles'

if (-not (Test-Path (Join-Path $perfiles 'car.lua'))) {
  $tarball = Join-Path $data 'osrm-fuente.tar.gz'
  curl.exe -L --fail -o $tarball 'https://github.com/Project-OSRM/osrm-backend/archive/refs/tags/v26.11.0.tar.gz'
  if ($LASTEXITCODE -ne 0) { throw "curl de perfiles salió con código $LASTEXITCODE" }
  tar -xzf $tarball -C $data --strip-components=1 'osrm-backend-26.11.0/profiles'
  if ($LASTEXITCODE -ne 0) { throw "tar de perfiles salió con código $LASTEXITCODE" }
}

$urlArgentina = 'https://download.geofabrik.de/south-america/argentina-latest.osm.pbf'
$cabecera = Invoke-WebRequest -Uri $urlArgentina -Method Head -UseBasicParsing
$longitudRemota = [int64]$cabecera.Headers['Content-Length']
$modificadoRemoto = [string]$cabecera.Headers['Last-Modified']
$sidecar = Join-Path $data 'argentina.origen.txt'
if ((Test-Path $argentina) -and (Test-Path $sidecar) -and ((Get-Content $sidecar -Raw).Trim() -ne $modificadoRemoto)) {
  # El extracto diario cambió: no reanudar sobre un archivo de otra versión.
  Remove-Item $argentina -Force
}
curl.exe -L --fail -C - -o $argentina $urlArgentina
if ($LASTEXITCODE -ne 0) { throw "curl del mapa salió con código $LASTEXITCODE" }
if ((Get-Item $argentina).Length -ne $longitudRemota) {
  throw "descarga incompleta: local $((Get-Item $argentina).Length) bytes, remoto $longitudRemota bytes"
}
Set-Content $sidecar $modificadoRemoto

& $OsmiumExe extract -b $bbox -s complete_ways $argentina -o $catamarca --overwrite
if ($LASTEXITCODE -ne 0) { throw "osmium extract salió con código $LASTEXITCODE" }

# Windows bloquea los .osrm en uso: parar sólo el servidor gestionado.
DetenerGestionado

$extract = Join-Path $OsrmBin 'osrm-extract.exe'
$partition = Join-Path $OsrmBin 'osrm-partition.exe'
$customize = Join-Path $OsrmBin 'osrm-customize.exe'
Push-Location $data
try {
  & $extract -p (Join-Path $perfiles 'car.lua') $catamarca
  if ($LASTEXITCODE -ne 0) { throw "osrm-extract salió con código $LASTEXITCODE" }
  & $partition (Join-Path $data 'catamarca.osrm')
  if ($LASTEXITCODE -ne 0) { throw "osrm-partition salió con código $LASTEXITCODE" }
  & $customize (Join-Path $data 'catamarca.osrm')
  if ($LASTEXITCODE -ne 0) { throw "osrm-customize salió con código $LASTEXITCODE" }
} finally {
  Pop-Location
}

IniciarOsrm