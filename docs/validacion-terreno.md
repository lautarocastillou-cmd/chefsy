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

## 9C.5 — Primera evaluación con destinos reales

Se ejecutó una única extracción piloto autorizada de 20 pedidos (1 lectura, 0 escrituras), sin nombres, teléfonos, direcciones textuales ni IDs originales. El dataset v2 real quedó almacenado localmente fuera del repositorio (18 recorridos válidos, 803 muestras útiles, 18 destinos, 96 KB) y no se versiona en Git. Se desactivaron reintentos automáticos del cliente Supabase en el script de extracción.

Resultados corregidos de la evaluación offline (ponderación por salida independiente dentro de cada cadete):

- 14 recorridos evaluables para ETA de entrada; 449 predicciones; MAE 80,84 s, mediana 27,60 s, P90 194,19 s, P95 299,65 s.
- Individual MAE 59,64 s; simultáneo MAE 137,20 s.
- 1 referencia de permanencia disponible, 12 recorridos sin parada compatible, 4 por señal insuficiente, 1 indeterminado y 1 posible falso positivo.
- 0 recorridos evaluables en el conjunto independiente de validación original (los dos grupos anónimos quedaron del mismo lado del split).

## 9D — Diagnóstico offline y experimental

CLI: `node scripts/diagnosticar-terreno.mjs "--archivo=<dataset-v2-privado.json>" [--detalle-id=<id>] [--json]`. Sin Supabase, red, OSRM ni coordenadas en la salida.

### 9D.1 — Diagnóstico retrospectivo de permanencia

`lib/diagnostico-permanencia.ts` mide distancia mínima, muestras dentro de 150/90/60/30 m, rachas dentro de radios, huecos >15 s cerca del destino, dispersión y desplazamiento de muestras cercanas, velocidades de aproximación y alejamiento, y la mejor racha quieta con detalle de qué criterio de la referencia no cumple. Clasifica la evidencia en `permanencia-compatible`, `evidencia-fisica-sin-parada-compatible`, `evidencia-insuficiente`, `ausencia-de-parada-compatible` o `sin-destino`. No cambia umbrales ni la referencia 9C.

Observado en el piloto: 1 permanencia compatible, 12 casos con evidencia física cerca del destino sin permanencia compatible, 5 con evidencia insuficiente (4 señal insuficiente + 1 indeterminado), 0 ausencia de parada compatible. Distancia mínima mediana 12,3 m (P90 25,9 m); 63 muestras dentro de 90 m y 52 dentro de 60 m; 26 huecos >15 s cerca del destino. En varios casos la racha quieta tiene sólo 2 muestras o un desplazamiento neto mayor al umbral; no se relajaron los criterios.

### 9D.2 — Diagnóstico causal del ETA en simultáneos

`lib/diagnostico-eta.ts` compara el estimador actual contra alternativas causales sencillas (directa a 6 m/s; último movimiento en 20 s; mediana de velocidades en ventana de 45 s), sin usar posiciones futuras. Sobre el piloto:

| Alternativa | n | MAE | Mediana | P90 | P95 | Sesgo |
|---|---|---|---|---|---|---|
| Actual 9A.1 | 449 | 80,8 s | 27,6 s | 194,2 s | 299,6 s | +19,7 s |
| Directa 6 m/s | 449 | 83,2 s | 51,9 s | 212,9 s | 236,6 s | +49,9 s |
| Último movimiento 20 s | 449 | 99,2 s | 35,4 s | 263,1 s | 477,0 s | +23,4 s |
| Mediana ventana 45 s | 449 | 79,6 s | 28,4 s | 183,1 s | 362,0 s | +5,8 s |

En `local-0012` el error en el horizonte de 5 minutos fue de 1.785.061 ms (29 min 45 s). Al medir desde la última posición con avance acumulado, la muestra evaluada registra avance y el contador se reinicia a cero. La velocidad estimada es 1,5 m/s con solo tres muestras en 45 s. La alternativa directa a 6 m/s reduce el error a 208,5 s en este caso puntual. La alternativa de último movimiento exige que ambos extremos del intervalo estén dentro de los últimos 20 s.

### 9D.3 — Políticas experimentales de confianza

`lib/confianza-terreno.ts` considera otro pedido activo del mismo cadete desde su salida hasta el cierre administrativo. Es una aproximación con los pedidos disponibles en el piloto. La etiqueta de solape retrospectiva y el orden final no intervienen en la decisión. Para entrada se ensaya un margen del 35 % con mínimo de 60 s por lado y piso cero. La variante amplia usa desde cero hasta el mayor entre 5 minutos y el doble de la ETA en casos marcados. Para confirmación se usa el rango de 9A.1 como base.

| Política de entrada | Disponibilidad ponderada | n | MAE | Cobertura de rango | Amplitud mediana | Amplitud P90 |
|---|---|---|---|---|---|---|
| Estimador actual | 100 % | 449 | 80,8 s | 81,0 % | 120 s | 342,7 s |
| N/D si señal insuficiente | 88,05 % | 389 | 63,6 s | 84,6 % | 120 s | 308,6 s |
| N/D si detención prolongada | 99,47 % | 445 | 77,8 s | 81,2 % | 120 s | 340,7 s |
| N/D con otro pedido activo | 83,24 % | 317 | 65,2 s | 84,75 % | 120 s | 312,0 s |
| N/D combinada | 73,24 % | 274 | 50,3 s | 89,39 % | 120 s | 287,0 s |
| Rangos amplios en marcados | 100 % | 449 | 80,8 s | 90,22 % | 156,2 s | 831,9 s |

La disponibilidad se informa junto al error para no presentar mejoras que sólo oculten casos difíciles. Las políticas son exploratorias y no se activaron en producción. La ETA de confirmación tiene sólo 29 observaciones sobre un recorrido con referencia de permanencia; no permite conclusiones firmes.

### 9D.4 — Evaluación independiente por grupos

`evaluarPorGruposIndependientes` en `lib/validacion-terreno.ts` conserva el split original y hace una evaluación exploratoria dejando fuera un grupo anónimo de cadetes por vez. El piloto tiene sólo 2 grupos: `grupo-001` (15 recorridos, split calibración, 449 predicciones) y `grupo-002` (3 recorridos, split validación, 0 predicciones evaluables). No existe todavía validación independiente de campo y no se afirma que la haya.

### Límites de 9D

- Todo el diagnóstico es offline y experimental; el dataset real no está en Git.
- No se ejecutó una nueva extracción ni se modificó persistencia GPS, producción, ETA público, entrega automática o perfil 0.80.
- Los criterios originales del banco de comparación no se relajaron.

## Cierre experimental

El presentador de ETA, la tarjeta de seguimiento en laboratorio y la evaluación de estabilidad del Bloque 10 se documentan en [cierre-experimental-tracking.md](./cierre-experimental-tracking.md).
