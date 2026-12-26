# Bloque 11A — Rutas OSRM productivas y recuperación ante fallos

Documento técnico del bloque 11A. No activa el OSRM propio, no modifica el motor GPS, no toca Supabase/Realtime/SQL, no cambia polling de tracking, ETA, perfil GPS 0.80 ni /repartos.

## Presupuesto temporal

| Etapa | Antes | Después |
| --- | --- | --- |
| Proveedor principal | 5000 ms | 2500 ms |
| Proveedor de respaldo | 5000 ms (podía perderse) | 2500 ms acotado por presupuesto restante |
| Presupuesto total del proxy | Sin plazo absoluto (hasta ~10 s) | 5500 ms absolutos |
| Cliente individual | 5000 ms | 7000 ms |
| Cliente multiparada | 6000 ms | 8000 ms |
| Cliente distancia (precios) | 3000 ms | 7000 ms (misma fórmula de precio) |

El respaldo sólo se consulta en forma secuencial si el principal falla, vence su plazo o responde inválido. Un error inmediato pasa al respaldo sin esperar. La cancelación del consumidor se propaga con `AbortController`, limpia temporizadores en `finally` y no se cuenta como fallo del proveedor.

## Proxy OSRM (`lib/osrm-servidor.ts`, `app/api/resolve-maps/route.ts`)

- Valida HTTP, JSON/HTML inesperado, código OSRM, distancia finita no negativa y geometría solicitada (coordenadas finitas y en rango).
- `NoRoute` / `NoSegment` son fallos permanentes de ruta: no penalizan el circuito, no se cachean y bloquean ese origen. En seguimiento y torre se permite otra consulta si el GPS se aleja más de 55 m del origen rechazado y pasan al menos 10 s.
- Circuito liviano por proveedor: 3 fallos consecutivos atribuibles al proveedor, apertura inicial 30 s, una única sonda al vencer, enfriamiento 30 → 60 → 120 s si la sonda falla, recuperación al responder bien. `Retry-After` válido abre el circuito y se respeta aunque supere el enfriamiento interno de 120 s.
- El estado de circuitos y caché vive en memoria de cada instancia de Vercel. **No es un circuit breaker global** entre instancias, regiones ni procesos fríos.
- Caché LRU acotada a 200 entradas: geometría 5 min, distancia 24 h. Claves separadas `g:` / `d:`, coordenadas redondeadas a 5 decimales (~1,1 m). No guarda errores ni respuestas inválidas.
- Diagnóstico por encabezados: `X-Chefsy-Ruta-Estado`, `X-Chefsy-Ruta-Proveedor`, `X-Chefsy-Ruta-Intentos`, `X-Chefsy-Cache`, `X-Chefsy-Ruta-Permanente`, `Server-Timing`. Incluye tiempos y estados, nunca coordenadas, direcciones ni datos personales.
- `Cache-Control: private` para no exponer respuestas con coordenadas a cachés compartidas; se conservan la caché en memoria del servidor y la caché del navegador.
- Se eliminó la llamada directa a `router.project-osrm.org` desde `ModalBreadcrumbTrail`; todo el tráfico de rutas pasa por el proxy.

## Cliente (`lib/ubicacion.ts`, `lib/cola-rutas.ts`, `lib/reintento-rutas.ts`)

- Cola con deduplicación en vuelo por ruta, límite de concurrencia 2 y cancelación compartida por referencia: si un consumidor cancela y queda otro, la consulta continúa; si cancelan todos, se aborta.
- Caché cliente LRU de 50 rutas y TTL de 5 min. Clave a 4 decimales (~11 m), prefijos separados `individual:` y `multiparada:`. No guarda respuestas inválidas ni tardías.
- Recuperación con backoff y jitter: 3 s, 8 s, 20 s y luego 45–60 s sostenidos (jitter ±15 % en los iniciales). Se reinicia tras una ruta válida. Respeta `Retry-After` y errores permanentes.
- Suspende temporizadores y aborta el vuelo en pestaña oculta o sin conexión; al volver reintenta si todavía falta la ruta y respeta bloqueos vigentes.
- Una única solicitud lógica en vuelo por ruta; las muestras GPS frecuentes no generan consultas OSRM adicionales (sólo desvío confirmado con la política existente: 55 m, 2 lecturas, 10 s).
- La geometría válida se conserva ante fallos de recálculo. Se elimina inmediatamente al cambiar pedido, cadete, destino o cerrar el viaje. Las respuestas tardías se descartan por generación/token.

## Integración

- `MapaSeguimiento` (seguimiento público y modal admin).
- `MapaGlobalLeaflet` y `MapaGlobalMapLibre` (torre de control).
- `ModalBreadcrumbTrail` (historial) usa el proxy con cancelación al desmontar.
- No se modificó `crearReproductorGps`, `/repartos`, autenticación, Flutter, presupuesto Realtime ni SQL.

## Pruebas

`tests/rutas-osrm.test.mjs` cubre los casos deterministas con reloj y transporte simulados: timeouts, respaldo, validaciones, circuit breaker, sonda concurrente, `Retry-After`, cancelación compartida, caché separada, backoff/jitter, visibilidad/conexión, GPS frecuente, cierre de viaje, multiparada y precios de envío. Se incluye en `.github/workflows/chefsitos.yml`.

## Límites y reversión

- El estado de circuitos y caché del servidor es local a cada instancia.
- La deduplicación en vuelo del servidor no es global entre pestañas/dispositivos; cada cliente deduplica su propia cola y el servidor comparte resultados ya completados mediante caché.
- Los proveedores públicos reciben las coordenadas en la URL de consulta, como antes; no se envían a telemetría propia.
- El OSRM propio (`127.0.0.1:5000`) no se conecta a producción.
- Revertir los commits de este bloque restaura el comportamiento anterior sin migraciones, flags ni cambios de datos.
