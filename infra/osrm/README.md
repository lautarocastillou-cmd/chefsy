# OSRM propio para Chefsy (Catamarca)

Servidor de rutas, matrices y ajuste de trayectorias a calles para uso interno.
Todavía **no** está conectado a la app: es la base medida en
`scripts/medir-trayectorias.mjs`. Recién con esto levantado tiene sentido
calibrar un ETA en el servidor.

## Fuentes oficiales usadas

- OSRM: instalación con Docker y pipeline MLD (`osrm-extract`, `osrm-partition`,
  `osrm-customize`, `osrm-routed`):
  <https://github.com/Project-OSRM/osrm-backend#quick-start>
- Límites del servidor (`--max-matching-size`, `--max-matching-radius`, etc.),
  valores por defecto en el código fuente:
  <https://github.com/Project-OSRM/osrm-backend/blob/master/src/tools/routed.cpp>
- Perfiles de ruta en Lua y su efecto al reprocesar los datos:
  <https://github.com/Project-OSRM/osrm-backend/blob/master/docs/profiles.md>
- Extracto de Argentina (actualización diaria):
  <https://download.geofabrik.de/south-america/argentina.html>
- Recorte por bounding box con Osmium:
  <https://docs.osmcode.org/osmium/latest/osmium-extract.html>
- Datos OpenStreetMap bajo ODbL: mostrar atribución a colaboradores de OSM y
  a OSRM donde se muestren rutas.

El servidor público de demostración no sirve para producción: limita el
ajuste a 10 coordenadas por llamada y el radio a menos de 45 m, sin garantías
de disponibilidad. Por eso el procesamiento va contra esta instancia.

## Primera puesta en marcha

Requisitos en el host: Docker con Compose y `osmium` para el recorte
(Debian/Ubuntu: `sudo apt install osmium-tool`).

```bash
cd infra/osrm
bash actualizar.sh
docker compose logs -f osrm
```

`actualizar.sh` descarga el extracto de Argentina de Geofabrik, lo recorta a
la zona de reparto de la capital catamarqueña, reprocesa con el perfil de
auto oficial de OSRM y levanta el servicio sólo en `127.0.0.1:5000`.

## Servicios y límites configurados

Imagen fijada: `ghcr.io/project-osrm/osrm-backend:v26.11.0` (última estable
al armar esto, 2026-11-01). Algoritmo MLD, el recomendado por el proyecto.

| Parámetro | Valor | Para qué |
|---|---:|---|
| `--max-matching-size` | 500 | Puntos GPS por llamada de ajuste (demo público: 10) |
| `--max-matching-radius` | 100 m | Radio máximo de búsqueda de calle (demo: <45 m) |
| `--max-table-size` | 200 | Matrices origen/destino para asignar cadetes |
| `--max-trip-size` | 100 | Ordenamiento de paradas |
| `--max-viaroute-size` | 20 | Puntos intermedios de una ruta |

Ejemplo de ajuste de una traza:

```bash
curl "http://127.0.0.1:5000/match/v1/driving/-65.7785,-28.4628;-65.7700,-28.4610;…?radiuses=40;40;40&geometries=geojson&overview=full"
```

## Windows local sin Docker (verificado 2026-12-20)

En esta PC no hay Docker: se usa el tarball oficial para Windows
(`node_osrm-v26.11.0-8-win32-x64-Release.tar.gz` de los releases del proyecto),
que trae `osrm-extract/partition/customize/routed.exe`, y Osmium portable vía
micromamba (conda-forge). Todo quedó en `%TEMP%\opencode\osrm-win`.

```powershell
# Primera vez (descarga, recorta, procesa y levanta):
powershell -ExecutionPolicy Bypass -File infra/osrm/actualizar.ps1
# Sólo volver a levantar con el mapa ya procesado:
powershell -ExecutionPolicy Bypass -File infra/osrm/actualizar.ps1 -SoloLevantar
# Detener:
powershell -ExecutionPolicy Bypass -File infra/osrm/actualizar.ps1 -Detener
```

Verificado ese día: Argentina 439.298.659 bytes; recorte Catamarca 1,55 MB;
ruta, tabla y ajuste de 30 puntos con radio 100 m respondiendo en
`127.0.0.1:5000`; medición real contra el servidor local con cobertura 100%.

## Medir contra este servidor

Cuando esté levantado, la medición de trayectorias deja el demo público y usa
esta instancia (con su límite mayor de ajuste):

```bash
OSRM_BASE_URL=http://127.0.0.1:5000 node --env-file=.env.local \
  scripts/medir-trayectorias.mjs --limit=40 --match-chunk=100 --match-radius=100
```

## Actualización del mapa

Geofabrik publica extractos nuevos todos los días. Reprocesar una vez por
semana o cada dos, en horario sin repartos:

```bash
bash actualizar.sh
```

Si se modifica el perfil Lua hay que reprocesar también (extraer, particionar
y personalizar): el perfil se aplica al preparar los datos, no al consultar.
El perfil inicial es el de auto oficial (`/opt/car.lua`); las motos usan las
mismas calles. Un perfil de moto propio —velocidades por tipo de vía, por
ejemplo— es un paso posterior y exige reprocesar.

## Seguridad

El puerto se publica sólo en loopback. Para usarlo desde la app o desde
Vercel hace falta un proxy inverso con TLS y autenticación delante: nunca
exponer OSRM anónimo a internet, porque cualquiera podría consumir CPU de
ruteo con ese servidor.