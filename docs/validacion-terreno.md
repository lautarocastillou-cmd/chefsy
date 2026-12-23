# Validación de terreno — Bloque 9C

Documento experimental del plan de tracking. No activa ETA productivo, no modifica tracking público, torre ni /repartos, no agrega SQL/migraciones, no activa el perfil GPS 0.80 y no consulta Supabase ni OSRM por sí mismo.

## 9C.1 — Auditoría de datos disponibles

Script offline: `node scripts/auditar-datos-terreno.mjs` (o `--json`). Lee `datos/esquema-verificado.json` y los datasets privados locales de `~/.chefsy/historial-local`, sin mostrar coordenadas ni identificadores.

Hallazgos verificados en `datos/esquema-verificado.json` (31 tablas):

| Campo | Disponibilidad | Uso en validación |
|---|---|---|
| `pedidos.ruta_historial` | sí | Muestras GPS observadas `{t, lat, lng, speed?}`, con máximo persistido de 500 puntos |
| `pedidos.coordenadas` | sí | Destino del pedido; permite verificar proximidad real |
| `pedidos.en_camino_at` | sí | Inicio observado de la ventana de viaje |
| `pedidos.entregado_at` | sí | Hora administrativa; comparación secundaria únicamente |
| `pedidos.orden_entrega` | sí | Secuencia operativa; puede cambiar en vida |
| `pedidos.cadete_id` | sí | Sólo agrupación anónima y transitoria en el dataset v2 |
| precisión GPS histórica | no | `ruta_historial` no guarda accuracy; `cadetes.accuracy` es estado actual y no histórico |
| pedidos simultáneos | indirecto | Ventanas `en_camino_at`–`entregado_at` solapadas por cadete; quedan etiquetados |

Dataset local existente `recorridos-2026-12-22-001.json`: formato v1, 10 recorridos, 543 muestras, sin destinos verificables, sin `entregado_at`, sin precisión GPS. Por lo tanto la ETA debe mostrarse **N/D** hasta contar con un dataset v2 o una extracción piloto autorizada. No se usa el último GPS como destino ni `entregado_at` como verdad física.

## 9C.2 — Dataset histórico privado v2

Formato `chefsy.historial-recorridos` versión 2, compatible con v1 en el parser:

- Conserva los campos observados de v1: `id` anónimo, `observado`, `reconstruido`, `etiquetas`, `muestras`.
- Agrega opcionales observados: `destino` (coordenadas del pedido), `enCaminoMs`, `entregadoMs` (administrativo), `ordenEntrega` y `grupoTrayectoria` anónimo (`grupo-...`) para detectar simultaneidad sin guardar `cadete_id`.
- No guarda nombres, teléfonos, direcciones textuales, importes, credenciales ni IDs originales. Las coordenadas siguen siendo privadas.
- El archivo se escribe con permisos privados (`0o600`), directorio `0o700`, nombre fechado `recorridos-YYYY-MM-DD-NNN.json` y exclusión de sobrescritura (`flag: wx`), fuera del repositorio y de `public/`.
- `node scripts/preparar-recorridos-historicos.mjs --entrada=<filas.json> --version=2` prepara localmente.
- v1 sigue siendo válido y se prepara igual que antes por defecto.

### Extracción piloto preparada (no ejecutada)

Máximo **20 pedidos**, una única consulta de lectura, sin N+1, columnas mínimas:

```
pedidos
  .select('cadete_id,ruta_historial,coordenadas,en_camino_at,entregado_at,orden_entrega')
  .eq('estado','entregado').eq('tipoEntrega','delivery')
  .not('entregado_at','is',null)
  .order('entregado_at',{ascending:false}).limit(20)
```

Plan sin red ni credenciales: `node scripts/preparar-recorridos-historicos.mjs --version=2 --planificar-extraccion --limite=20`. Tamaño previsto orientativo: ~54 muestras/pedido × ~70 bytes ≈ 3,98 KB por pedido → **~79,6 KB de JSON crudo** para 20 pedidos, sin compresión. Requiere autorización e informe previo; no se ejecutó contra producción en esta etapa.

## 9C.3 — Banco offline de validación

Módulo: `lib/validacion-terreno.ts`. CLI: `node scripts/evaluar-validacion-terreno.mjs [--archivo=<dataset.json>] [--json]`. Sin red ni Supabase.

### Separación de eventos por recorrido

- **Entrada al radio de destino:** primera muestra observada a ≤ 90 m.
- **Primera detención compatible:** referencia retrospectiva independiente (aproximación etiquetada): intervalos quietos consecutivos (≤ 20 m y ≤ 1,8 m/s, hueco ≤ 60 s, compatible con latidos de 45 s), ≥ 3 muestras, ≥ 15 s, dispersión ≤ 28 m respecto de la mediana, desplazamiento neto ≤ 18 m y centro ≤ 60 m del destino.
- **Llegada confirmada:** salida causal del detector/estimador 9A.1 reutilizado sin cambios.
- **Entrega administrativa:** `entregado_at` observado, mostrado aparte; no es verdad física ni calibración.
- **Permanencia física estimada:** duración observada del tramo quieto; se avisa si la parada llega hasta la última muestra (mínimo) o si está cerca del umbral de 15 s.
- **Casos indeterminados / señal insuficiente:** < 3 muestras, cadencia mediana > 45 s o hueco > 120 s; no se cuentan como falsos positivos ni llegadas perdidas.

La referencia retrospectiva no invoca al detector evaluado ni reutiliza su salida: es un algoritmo distinto sobre evidencia posterior, explícitamente aproximado. Los casos ambiguos quedan marcados para **revisión manual** (múltiples paradas compatibles, falso positivo, llegada perdida, permanencia cercana al umbral, parada truncada, etc.).

### Métricas

- MAE, mediana, P90 y P95 de ETA de entrada y confirmación; sesgo medio firmado; adelanto y retraso medios y porcentajes; cobertura de intervalos de confirmación.
- Falsos positivos (detector confirma sin parada retrospectiva compatible con evidencia suficiente), llegadas perdidas (referencia disponible sin confirmación) y anticipación respecto a los 15 s de reposo retrospectivo.
- Error según tiempo restante (más de 5 min, 2–5 min, 1–2 min, menos de 1 min).
- Error según cadencia GPS (≤ 3 s, 3–6 s, 6–12 s, > 12 s, sin cadencia).
- Horizontes de **10, 5, 3, 2 y 1 minuto** cuando existe una muestra en la ventana del horizonte.
- Los pedidos simultáneos comparten peso (`1/n`) dentro de cada salida del mismo cadete. Las ventanas solapadas se unen incluso si el solape es transitivo. Cuando faltan marcas administrativas se usan los extremos observados del GPS. Las salidas separadas conservan pesos independientes.
- Separación reproducible calibración/validación por hash estable del grupo/recorrido, sin calibrar todavía.

## 9C.4 — Laboratorio histórico

Ruta existente `/maptest?modo=historial` (sigue requiriendo sesión admin y procesa el JSON local en el navegador, sin red):

- Marcadores y radios Leaflet: destino verificado (rojo, radios 90/60/150 m), llegada estimada del detector (verde), referencia retrospectiva aproximada (fucsia) y marcas separadas en la línea de tiempo para entrada, parada, reposo 15 s, confirmación estimada y entrega administrativa (gris).
- Panel por recorrido: destino verificado, categoría, entrada, parada retrospectiva y permanencia, reposo, llegada estimada, anticipación, centro de referencia, entrega administrativa, cadencia/señal, falsos positivos/llegada perdida y motivos de revisión manual.
- Resumen del banco offline del dataset: conteos de N/D, referencias, falsos positivos, llegadas perdidas, anticipadas, MAE/P90/P95, cobertura y separación calibración/validación.
- Historiales v1 sin destinos verificables conservan **ETA N/D** explícito; no se inventan resultados ni se activa entrega automática.

## Límites

- Datos reales con destinos verificables todavía no están disponibles localmente; el banco queda listo para cuando se autorice y prepare el dataset v2.
- La referencia retrospectiva es una aproximación, no una medición de terreno ni verdad humana.
- No se recalibraron umbrales del detector productivo ni se activó `NEXT_PUBLIC_CHEFSY_PERFIL_GPS=0.80`.
- Sin cambios en Supabase, SQL, Realtime, OSRM, Flutter, seguimiento público, torre ni /repartos.
