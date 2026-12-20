#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

IMAGEN_OSRM="ghcr.io/project-osrm/osrm-backend:v26.11.0"
ARGENTINA_URL="https://download.geofabrik.de/south-america/argentina-latest.osm.pbf"
# Capital + Valle Viejo/Fray Mamerto Esquiú y margen de reparto.
BBOX="-65.95,-28.60,-65.65,-28.35"

mkdir -p data

if ! command -v osmium >/dev/null 2>&1; then
  echo "Falta osmium en el host (recorta el extracto de Argentina a Catamarca)." >&2
  echo "Debian/Ubuntu: sudo apt install osmium-tool" >&2
  exit 1
fi

# La descarga es del país entero; el procesamiento no: se recorta antes de OSRM.
curl -L --fail --show-error -o data/argentina-latest.osm.pbf "$ARGENTINA_URL"
osmium extract -b "$BBOX" -s complete_ways data/argentina-latest.osm.pbf -o data/catamarca.osm.pbf --overwrite

# OSRM no debe reprocesar archivos que el servidor tiene abiertos.
docker compose stop osrm >/dev/null 2>&1 || true

docker run --rm -v "$PWD/data:/data" "$IMAGEN_OSRM" osrm-extract -p /opt/car.lua /data/catamarca.osm.pbf
docker run --rm -v "$PWD/data:/data" "$IMAGEN_OSRM" osrm-partition /data/catamarca.osrm
docker run --rm -v "$PWD/data:/data" "$IMAGEN_OSRM" osrm-customize /data/catamarca.osrm

docker compose up -d osrm

# Espera activa hasta que responda una ruta local de prueba.
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:5000/route/v1/driving/-65.7785,-28.4628;-65.7700,-28.4550?overview=false" >/dev/null 2>&1; then
    echo "OSRM listo en http://127.0.0.1:5000"
    exit 0
  fi
  sleep 2
done

echo "OSRM no respondió a tiempo; revisar logs con: docker compose logs -f osrm" >&2
exit 1