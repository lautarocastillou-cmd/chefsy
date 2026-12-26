# Bloque 11B — Reconocimiento inteligente de desvíos y recálculo adaptativo

Documento técnico del bloque 11B. No modifica el motor GPS (`crearReproductorGps`), polling, intervalos GPS, Supabase/Realtime, SQL, Flutter, autenticación, ETA, perfil 0.80 ni /repartos. El OSRM propio no se conecta a producción.

## 1. Auditoría previa (11B.0)

Consumidores reales de geometría OSRM:

| Componente | Geometría OSRM | Regla previa | GPS disponible |
| --- | --- | --- | --- |
| `components/ubicacion/MapaSeguimiento.tsx` | Sí (público y admin) | 55 m fijos, 2 lecturas, cooldown 10 s | posición cruda, `gps_t`, precisión, rumbo/velocidad del punto en vivo; intervalo del pedido |
| `components/torre-control/MapaGlobalLeaflet.tsx` | Sí (próximo tramo del foco) | 55 m fijos, 2 lecturas, cooldown 10 s; evaluaba en sincronización de `cadetes` | `lat/lng`, `updated_at`, `speed`, `heading`, `accuracy`; puntos Realtime con `t`, rumbo, velocidad, precisión e intervalo |
| `components/torre-control/MapaGlobalMapLibre.tsx` | Sí (próximo tramo del foco) | 250 m recorridos + 30 s, sin distancia lateral | `lat/lng`, `updated_at`, `speed`, `heading`, `accuracy`; sin puntos Realtime propios |
| `components/cadeteria/ModalBreadcrumbTrail.tsx` | Sí, solo histórico | una consulta por pedido | No aplica en vivo |
| `components/cadeteria/MapaSeguimientoCadetePublico.tsx` | No | Solo rastro reciente | Posición interpolada para marcador; sin detector de ruta |
| `components/maptest/MapaLibreSeguimiento.tsx` | Sí, laboratorio | Experimental, fuera del flujo productivo | No se modificó |

Hallazgos confirmados:

- Tres implementaciones distintas de recálculo: dos usaban 55 m fijos y una usaba avance de 250 m/30 s incluso siguiendo la ruta.
- `MapaGlobalMapLibre` recalculaba por distancia recorrida aunque la ruta siguiera siendo compatible.
- Los detectores usaban la posición GPS cruda, no la interpolada. El render sí usa la posición visual para recortar la polilínea.
- `MapaGlobalLeaflet` evaluaba desvío en el efecto que dependía del listado `cadetes` (refresco periódico), no en cada punto Realtime; el efecto Realtime solo alimentaba el reproductor. Ahora evalúa también cada punto Realtime recibido.
- Un cambio de otro cadete podía volver a ejecutar el detector del cadete enfocado si no había geometría; se corrigió con deduplicación por muestra y por cadete. En MapLibre se añadió clave de última muestra por cadete.
- `MapaGlobalMapLibre` dependía del refresco de estado React y no recibe `puntosEnVivo` (la fachada le pasa `undefined`). Se preserva esa diferencia funcional; el detector se ejecuta cuando se actualiza su listado.
- `lib/ajuste-calles.ts` se evaluó y no se reutilizó para el detector productivo: está orientado al replay histórico, recorre todos los segmentos y tiene umbral fijo/estado propio. Se mantuvo sin cambios para no alterar el análisis histórico.
- `lib/coordinador-recalculo.ts` (8B) no se adoptó: su presupuesto de 3 recálculos por viaje es experimental e insuficiente para viajes reales largos.

## 2. Arquitectura

- `lib/deteccion-desvio.ts`: detector puro y causal por viaje/cadete. Sin React, mapas, red ni timers. Incluye índice de progreso local, umbrales por precisión, análisis de rumbo, evidencia temporal, reincorporación, detección de detenciones y rutina de recorte de geometría.
- `lib/control-desvio.ts`: coordina detector + `RecuperadorRuta` existente (11A), cooldown adaptativo, presupuesto deslizante y cancelación al reincorporarse. No crea un segundo sistema de solicitudes.
- `lib/reintento-rutas.ts`, `lib/ubicacion.ts`, `lib/cola-rutas.ts`, `lib/osrm-servidor.ts`: se preservan íntegras las protecciones 11A/11A.1.
- `scripts/comparar-deteccion-desvios.mjs`: comparación offline A/B con reloj virtual, proveedor simulado, misma semilla y las mismas muestras para ambas políticas.

## 3. Umbrales y reglas adaptativas

| Precisión GPS | Umbral base | Evidencias base | Comportamiento |
| --- | --- | --- | --- |
| Confiable (≤15 m) | 24–36 m según precisión | 2 | Evidencia temprana posible desde ~55 % del umbral si hay rumbo desviado o alejamiento sostenido; si la distancia apenas supera el umbral se exige una evidencia extra |
| Media (>15–35 m) | 40–65 m | 3 | Más evidencia consecutiva; no reacciona a una lectura |
| Deficiente (>35–75 m) | 65–115 m | 3 | Tolerancia elevada; el umbral nunca queda por debajo de la incertidumbre |
| Sin precisión declarada | 55 m | 2 | Conservador, igual que la regla previa en distancia; movimiento inferido por desplazamiento |
| Precisión >75 m | — | 0 | `senal-insuficiente`: no confirma ni acumula evidencia; al volver una muestra confiable se recupera |

Reglas adicionales:

- Preparación del umbral: se considera la incertidumbre (`precisión × 1.35`) para no confundir ruido con desvío.
- Rumbo: se usa el GPS solo si es finito, la precisión no es mala y la velocidad no es casi nula; si falta se infiere por desplazamiento suficiente (`max(6 m, media de precisiones/2 + 4 m)`).
- Rumbo esperado: segmento representativo hacia adelante (18 m); se detectan giros próximos (hasta 28–30 m) para no marcar como desvío un giro correcto, rotonda o calle que se cruza.
- Diferencia angular por camino corto 0–360°.
- Movimiento contrario: requiere rumbo contrario sostenido y retroceso o alejamiento lateral; no basta una lectura.
- Detención: se infiere por desplazamiento y tiempo, no solo por `speed=0`; `speed` ausente no se trata como detención. Durante detención se limpia evidencia y no se acumula ruido.
- Duplicados: mismo timestamp o misma posición dentro de la tolerancia de cadencia; se descartan renderizados repetidos y HTTP/Realtime duplicado. Timestamps anteriores se ignoran.
- Caducidad: la evidencia vence tras `cadencia × 2.5`, acotado entre 6 s y 150 s. Ajusta 2,5/5/8/15 s y latidos de 45 s.
- Ruido: se descartan saltos inconsistentes con velocidad/rumbo y muestras incoherentes dentro de la cadena de evidencia; el umbral adicional de evidencia evita confirmar por dos muestras marginales.
- Progreso: búsqueda local acotada alrededor del progreso previo y recuperación global controlada solo si la referencia local es incompatible y el avance es físicamente plausible. Soporta rutas que se cruzan sin saltos arbitrarios.

## 4. Integración por mapa

- **MapaSeguimiento (público/admin)**: el efecto de GPS crudo entrega la muestra al detector; no usa la posición interpolada para decidir. Conserva la geometría válida, elimina el conector recto cuando hay desvío posible/confirmado, atenúa la polilínea y restaura la ruta al reincorporarse o recibir una nueva válida.
- **MapaGlobalLeaflet**: evalúa en cada punto Realtime del canal de flota y también en actualizaciones de `cadetes`; comparte una única solicitud lógica por tramo. Mantiene la animación del marcador independiente de OSRM, no reinicia zoom/encuadre por una geometría nueva y respeta las mismas reglas de ocultamiento/atenuación.
- **MapaGlobalMapLibre**: evalúa sobre el refresco de estado disponible, conserva una geometría en memoria durante el desvío para posible reincorporación, oculta la policlínea incompatible confirmada y evita el conector recto en desvío posible. No se le agregó Realtime para no alterar su diferencia funcional experimental.
- **MapaSeguimientoCadetePublico**: no consume geometría OSRM; no se modifica su motor de movimiento.
- **Control de recálculo**: una sola solicitud lógica vigente por tramo vía `RecuperadorRuta`. Cooldown adaptativo: 9 s con señal confiable en movimiento, 13 s con precisión media, 18 s con señal incierta; se incrementa hasta 30 s ante reintentos fallidos. Presupuesto deslizante: máximo 5 solicitudes de desvío por ventana móvil de 60 s. Inicial y cambio de destino quedan fuera del presupuesto de desvíos. `Retry-After`, backoff 3/8/20/45–60 s, cancelación y pestaña oculta siguen en `RecuperadorRuta`.
- **Reincorporación**: en `reincorporado` el control llama a `recuperador.invalidar(true)`, abortando una solicitud en vuelo y descartando respuestas tardías; se mantiene el plazo de Retry-After y no se genera consulta nueva.

## 5. Comparación A/B (semilla 20261225, sin red)

Resultados reproducibles con `node scripts/comparar-deteccion-desvios.mjs`:

| Escenario | A: detección / distancia / red | B: detección / distancia / red |
| --- | --- | --- |
| Giro incorrecto 2,5 s (GPS confiable) | 10 000 ms / 80 m / 1 | 5 000 ms / 40 m / 1 |
| Giro incorrecto 5 s | 12 500 ms / 100 m / 2 | 7 500 ms / 59,9 m / 4 |
| Giro incorrecto 8 s | 19 500 ms / 156 m / 4 | 11 500 ms / 92 m / 4 |
| Giro incorrecto 15 s | 32 500 ms / 260 m / 4 | 17 500 ms / 140 m / 5 |
| Calle paralela 38 m | No detecta / — / 0 | 5 000 ms / 40 m / 1 |
| Sentido contrario | 15 000 ms / 120 m / 1 | 7 500 ms / 60 m / 2 |
| Reincorporación antes de confirmar | Sin consulta | Sin consulta |
| Ruido 5/15/30/60 m | Sin recálculo | Sin recálculo |
| Pico aislado 300 m | Sin recálculo | Sin recálculo |
| Duplicado HTTP/Realtime | Sin recálculo | Sin recálculo |
| Proveedor con Retry-After 15 s | Detecta 10 000 ms; geometría 25 800 ms; 2 red | Detecta 5 000 ms; geometría 20 800 ms; 3 red |
| Proveedor caído | Detecta 10 000 ms; 5 red | Detecta 5 000 ms; 5 red |

Agregados:

| Métrica | A | B |
| --- | ---: | ---: |
| Detecciones | 10 | 11 |
| Mediana tiempo detección | 11 250 ms | 7 500 ms |
| P95 tiempo detección | 36 625 ms | 26 250 ms |
| Mediana distancia fuera | 80 m | 40,1 m |
| Mediana tiempo geometría válida | 15 800 ms | 9 550 ms |
| Falsos positivos | 0 | 0 |
| Desvíos no detectados | 1 (calle paralela) | 0 |
| Recálculos innecesarios | 0 | 0 |
| Solicitudes lógicas | 17 | 23 |
| Solicitudes de red simuladas | 22 | 28 |
| Máximo solicitudes/minuto | 4 | 4 |
| Reincorporaciones sin consulta | 1/1 | 1/1 |

Mejora en giros incorrectos con GPS confiable (cadencia 2,5 s): **50 % menos tiempo** y **49,9 % menos distancia** hasta detección.

El proveedor virtual devuelve el segmento entre origen y destino conocido al solicitar la ruta. No usa muestras futuras. Es una prueba de desacuerdo con la ruta propuesta y no reproduce la red vial de OSRM. Se observan 28 solicitudes simuladas frente a 22 (+27,3 %). La diferencia incluye nuevos intentos al continuar fuera de la geometria recibida. No extrapolar ese porcentaje al consumo real. Los tiempos se calculan sobre los casos detectados por cada politica y el ensayo comienza con una ruta disponible.

## 6. Detección por cadencia

| Cadencia | A detección | B detección | A distancia | B distancia |
| --- | ---: | ---: | ---: | ---: |
| 2,5 s | 10 000 ms | 5 000 ms | 80 m | 40,1 m |
| 5 s | 12 500 ms | 7 500 ms | 100 m | 59,9 m |
| 8 s | 19 500 ms | 11 500 ms | 156 m | 92 m |
| 15 s | 32 500 ms | 17 500 ms | 260 m | 140 m |

Latidos quietos de 45 s: se clasifican como detención y no disparan recálculo.

## 7. Solicitudes máximas y CPU/memoria

- Desvío confirmado: 1 solicitud lógica; máx. 5 por ventana móvil de 60 s; cooldown mínimo 9 s.
- Consulta inicial/cambio de destino: 1 inmediata fuera del presupuesto de desvíos; cooldown desde el inicio.
- Fallos de proveedor: reintentos de `RecuperadorRuta` (3/8/20/45–60 s), sin solicitudes paralelas; en el primer minuto como máximo los intentos de backoff, y el detector queda bloqueado mientras haya recuperación programada.
- Peor caso razonable documentado: 5 recálculos de desvío/min + 1 inicial/cambio de destino + reintentos de recuperación acotados por backoff; en la simulación A/B el máximo observado fue 4/min.
- CPU del detector (media / P95 por muestra, entorno local): 1 cadete 0,0053/0,0122 ms; 5 cadetes 0,0066/0,0124 ms; 10 cadetes 0,0045/0,0066 ms; 20 cadetes 0,0047/0,0099 ms. Memoria: historial ≤8 muestras, evidencias ≤8, un índice de geometría por detector/tramo, presupuesto ≤5 marcas; referencias limpiadas al cambiar tramo/desmontar.
- Sin setState ni red por cuadro: detector y control no usan `requestAnimationFrame`, temporizadores propios ni `fetch`; se ejecutan al recibir muestra válida y en el refresco de estado correspondiente.

## 8. Verificación e impacto

- Verificación completa ejecutada antes del commit: typecheck, suite completa, ESLint, build y `git diff --check`.
- Supabase: 0 consultas/escrituras/mensajes nuevos.
- Vercel: sin infraestructura nueva ni cambios de rutas API.
- Proveedores: mismos proveedores de 11A, frecuencia variable, sin OSRM propio ni consultas por GPS.
- Motor GPS: intacto; movimiento del marcador y `crearReproductorGps` sin cambios.

## 9. Límites y riesgos

- Detector y umbrales validados con escenarios sintéticos deterministas, no con una nueva extracción de datos reales.
- `MapaGlobalMapLibre` sigue dependiendo del refresco de estado y no de Realtime directo.
- El mapa público de cadete (`MapaSeguimientoCadetePublico`) no dibuja ruta OSRM y sigue sin detector de desvíos.
- La política A/B usa un proveedor simulado con disponibilidad y latencia controladas; métricas de tiempo incluyen latencia simulada separada de la detección.
- El estado del detector es local a cada pestaña/instancia; no hay estado compartido en Supabase.
- No se conectó OSRM propio; queda para 11C.
