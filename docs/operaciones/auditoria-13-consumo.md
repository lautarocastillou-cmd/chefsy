# Bloque 13A · Auditoría de consumo y dependencias de Supabase

**29/12/2026 · diagnóstico sobre main@cf258c9.** Sin consultas a Supabase ni cambios productivos. La sección 6 presenta escenarios sintéticos reproducibles.

## 1. Inventario de vías de acceso

Inventario estático de archivos TS/TSX en app, lib, servicios, hooks, contexto y components. Se contaron 359 usos literales de `.from` en 92 archivos (incluye buckets) y 38 sitios `.rpc` con nombre literal. Son coincidencias de código, incluidas posibles referencias en comentarios. La frecuencia de ejecución requiere medición.

- **PostgREST (anon y service_role):** rutas en `app/api/**` (admin, public, tienda, puntos, reservas, cron), servicios en `servicios/supabase/*` y módulos en `lib/*` (stock-motor es el segundo foco: 20 consultas `stock_*`). Los Server Components casi no consultan: la lectura vive en route handlers y contexto del cliente vía SWR/`fetch`.
- **RPC:** club Chefsitos (`club_*`, `saldo_puntos`, `definir_pin_puntos`, canjes), `reservar_presupuesto_realtime` (041–043), `agregar_tramo_cadete` (021), `acreditar_puntos_pedido`/`revertir_canje_fallido`, `operar_despacho`. Un `exec_sql` existe sólo en `scripts/crear_rpc.ts` (herramienta local, no productivo).
- **Realtime Broadcast:** canal fijo `chefsy-pedidos` (señal mínima, sin datos) y `chefsy-cadetes`; canales GPS con secreto en el nombre por pedido y de flota (`lib/canales-vivo.ts`, `lib/gps-viaje.ts`). Emisión sólo del servidor vía `lib/realtime-senal.ts`.
- **Realtime Postgres Changes:** queda en el catálogo normalizado (`servicios/supabase/catalogo.ts`: categorias/productos/modificadores, un canal con 3 listeners que recarga todo el catálogo), en `app/ubicacion/[id]` (cadetes) y en el laboratorio maptest. El panel de pedidos ya no usa postgres_changes: migró a broadcast + refetch por ruta autenticada.
- El aviso de escucha de pantalla viaja por HTTP. No es un mensaje de Realtime Presence.
- **Storage:** bucket público `images` (láminas de Carta con caché de un año en nuevas imágenes versionadas, fotos de productos), bucket `cadeteria` para el APK. Listados en `app/api/admin/banco-fotos` y `google-drive` (sólo administración).
- **Auth:** `lib/auth-server.ts`, `lib/auth-cliente-server.ts`, `contexto/ClienteAuthContexto.tsx`, registro/login de clientes y sesión de Google validada contra Supabase en la compra. Sin Edge Functions en el repo.
- **Cron:** un único endpoint (`app/api/cron/reservas`, recordatorios de reservas); no hay `vercel.json` con crons en el repo.
- **Scripts:** `scripts/simular-ola.ts`, `migrar-cierres.ts`, `reconstruir-cierres-turnos.ts`, `limpiar_descripciones.ts`, `crear_rpc.ts` y medidores de trayectorias son herramientas locales; no corren en producto.
- Flutter se mantiene fuera de Git. Existe una copia local ignorada en `app_cadete_flutter_cloned` con mínimo de 2,5 s. Falta verificar la versión del APK distribuido.
- **Privado/muerto:** `app/dev-tools` y `components/maptest` son laboratorios con consultas propias (maptest escucha postgres_changes y polea a 15–60 s); no deben confundirse con el panel productivo.

## 2. Polling y suscripciones

| Flujo | Dónde | Cadencia real | Oculta / múltiples pestañas |
|---|---|---|---|
| Panel de pedidos | `hooks/usePedidosRealtime.ts` | 45 s con pedidos y 90 s vacío. Agrupa avisos por 250 ms | El reloj SWR se suspende en oculto. Foco y reconexión revalidan |
| Torre | `app/(principal)/cadeteria/page.tsx` | 30 s en mapa con viajes, 45 s bajo consumo, 60 s resto | Se suspende en oculto |
| Cadetes | `hooks/useCadetes.ts` | Respaldo 180 s y avisos espaciados al menos 20 s | Por contexto visible |
| Seguimiento | `lib/seguimiento-publico.ts`, `app/cadete-en-vivo/[id]` | 30/45 s con señal sana, 5/10 s degradada, 45/60 s en reposo confirmado | Por sesión visible, escucha HTTP inicial y cada 60 s |
| Cadete | `lib/gps-viaje.ts` | Intervalo solicitado 5 s, 3 s a ≤500 m, 2 s a ≤150 m, 45 s sin viaje | Publica con movimiento, viaje, secreto y guardia de escucha habilitada |
| Escritura GPS | `app/api/public/ubicacion` | En movimiento con viaje se omite el guardado antes de 8 s salvo lote suficiente, batería o cambio de estado/manual | Cada POST ordinario lee el cadete incluso cuando se omite guardar |
| Promo Flash (cliente) | `hooks/usePromoFlash.ts` | refreshInterval dinámico con deduping 25 s; foco y reconexión revalidan | Por pestaña con tienda |
| Turno de tienda | `contexto/CarritoContexto.tsx` | 20 s y al reactivarse | Visible y con red, caché CDN 10 s |
| Avisos (centro) | `components/layout/CentroAvisos.tsx` | SWR 60 s | Por pestaña autenticada |
| Bot Chefsitos (panel bot) | `components/chefsitos/PanelBot.tsx` | 15 s mientras está abierto | Herramienta admin |
| Catálogo | `servicios/supabase/catalogo.ts` | Sin poll: postgres_changes recarga todo; caché local 30 s servidor/CDN en la entrada pública | Cada pestaña suscribe el canal y recarga ante cualquier cambio de las 3 tablas |
| Extras cadete en vivo | `app/cadete-en-vivo/[id]` | 60 s | Por vista de cadete |

Compartir el socket mediante Web Locks y BroadcastChannel reduce recepciones de red. La señal reenviada localmente puede provocar `mutate` en cada pestaña del panel, incluso si su reloj está suspendido. El deduping de SWR de 2 s no garantiza agrupar todas las mutaciones entre pestañas.

## 3. Egress y respuestas

Se distinguen cinco tramos: (1) Supabase→Vercel (PostgREST/RPC), (2) Vercel→navegador (JSON de las rutas), (3) Supabase→navegador directo (sólo las lecturas anon del catálogo y postgres_changes), (4) Storage→navegador (láminas/APK, con caché CDN larga), (5) terceros (tiles de mapas, Nominatim, OSRM público): no consumen cuota de Supabase.

- 26 selecciones literales `.select('*')` en 20 archivos del inventario, con comillas simples o dobles. Revisar primero las rutas frecuentes.
- El panel y el portal de cadete excluyen `ruta_historial`. `lib/tramo-cadete.ts` llama a `agregar_tramo_cadete` y solo necesita leer el JSONB en la ruta de respaldo.
- **Catálogo:** la entrada pública usa ventana de 30 s en memoria + 30 s en CDN; el checkout valida precios en servidor con una consulta batida. El blob legacy `catalogo` (categorías+productos+modificadores en JSON) es la respuesta más pesada del sistema cuando se pide completa; en la compra sólo se lee ante faltantes.
- **Configuraciones completas:** `configuracion_operativa` se lee por claves puntuales en la mayoría de los caminos; hay `SELECT *` aislados en administración.
- El panel calcula ETag después de leer la lista. Un 304 ahorra transferencia al navegador. `unirConsultas` puede compartir una consulta en vuelo por clave e instancia. No se presupone caché de 30 s en esta ruta.
- **Consultas sin límite acotado:** el panel en vivo tiene tope duro (100 por defecto, 200 máximo) y orden descendente; el resto de listados históricos (cierres, auditoría, clientes) paga por pantalla bajo demanda, no por polling.
- **N+1:** no se detectaron en los caminos calientes; compra (12.5), cierre y panel resuelven por lotes. `lib/stock-motor.ts` concentra escrituras de inventario por renglón al registrar ventas.

## 4. Realtime y presupuesto (estado actual, sin cambios)

- Categorías y topes mensuales estimados internos: **GPS 800.000, operaciones 400.000, otros 200.000** (total reservable 1,4 M sobre la cuota gratuita de 2 M), en `lib/monitor-consumo.ts` con respaldo SQL 041→042→043 (reserva global por bloques de 1.000 contra `presupuesto_realtime`).
- Cada publicación descuenta **3 unidades por tema** como estimación de audiencia; el costo facturable real es 1 por publicación + 1 por receptor, así que la estimación interna y el consumo facturado son magnitudes distintas. Los bloques se reservan por instancia serverless: con varias instancias puede sobrar saldo local no usado al reciclarse (desperdicio acotado a bloques de 1.000).
- El período se corta por mes calendario UTC en el contador local; no coincide necesariamente con el ciclo de facturación de Supabase. Ante caída de la RPC: GPS sin contingencia (sólo saldo ya reservado), operaciones/otros con respaldo local acotado (20.000/5.000 por episodio). Modos normal/preventivo/ahorro/emergencia/límite alargan cadencias y cortan GPS.
- Cada aviso de pedido agrupa dos temas en un POST (general y pedido), con seis unidades internas. Un punto GPS usa un tema de flota más uno por pedido activo, solo del día vigente. `chefsy-cadetes` también consume GPS por avisos de movimiento aunque falte el secreto de posiciones. Preventivo desde el 60 % mantiene la cadencia, ahorro desde 75 % impone 8 s y emergencia desde 90 % impone 15 s. Al agotarse las reservas solo queda el saldo ya otorgado.
- [Supabase · Realtime Messages](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages) cuenta envíos y recepciones de Broadcast. Postgres Changes y Presence también pueden consumir cuota fuera de la estimación del simulador.

## 5. Escrituras y crecimiento

- El UPDATE del cadete y la RPC 021 de tramo son operaciones distintas. Se estiman 75 guardados por 600 s a intervalos de 4 s y 60 a intervalos de 5 s. Un lote puede contener más de un punto. `ruta_historial` conserva hasta 500 por pedido.
- **Pedidos:** ~1,2 KB lógicos por fila sintética más `productos` JSONB; históricos sin archivado físico (se marca `archivado`, no se borra). Sin política de retención detectada en el repo.
- **Chefsitos:** movimientos, solicitudes de PIN y mensajes del bot crecen por separado; la acreditación al entregar es trigger SQL (025/035), una escritura contable por entrega, no por muestra.
- **Stock:** `stock-motor` escribe movimientos por venta; es un multiplicador silencioso de escrituras si hay muchos renglones.
- `carta_eventos` admite eventos individuales y lotes. No se identificó una purga en el repo. Verificar retención externa antes de decidir cambios. `presupuesto_realtime` crece por categoría y mes.
- Índices relevantes presentes: pedidos por teléfono (003) y los de las migraciones de consumo/club; no se auditaron planes de ejecución (sin acceso al esquema real).

Tamaño físico real: desconocido desde el código; todo crecimiento de esta sección es lógico y estimado.

## 6. Simulador offline y escenarios

```sh
node scripts/simular-consumo-13a.mjs
node scripts/simular-consumo-13a.mjs --escenario=turnoNormal100 --json
node scripts/simular-consumo-13a.mjs --escenario=turnoNormal100 --intervaloGpsSeg=5 --instanciasVercel=4 --reciclarInstanciasDiario=true
```

Los totales por turno representan demanda sin limitar. Las lecturas son operaciones lógicas. Las escrituras cuentan el guardado de cadete y las altas/cambios de pedido más un evento sintético por carga de Carta. Las RPC se muestran aparte y pueden escribir varias filas. El volumen API aproxima respuestas seleccionadas de Supabase a Vercel en MB decimales. Storage representa bytes solicitados bajo el supuesto de descarga completa. Una fila vacía aporta cero bytes de contenido en este modelo.

| Escenario | Lecturas | Escrituras | MB API | MB Storage | Broadcast envío + recepción | Demanda GPS en 26 turnos | Reserva GPS simulada | Días con omisiones |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Cerrado 24 h con visitas | 22 | 72 | 1,30 | 86,4 | 0 | 0 | 0 | 0 |
| Panel solo 8 h vacío | 320 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 30 pedidos | 8.512 | 1.321 | 20,21 | 48 | 9.839 | 395.460 | 396.000 | 0 |
| 100 pedidos | 19.338 | 4.395 | 136,52 | 150 | 30.193 | 1.257.048 | 800.000 | 4 |
| 200 pedidos | 33.410 | 8.840 | 243,22 | 360 | 57.737 | 2.445.222 | 800.000 | 15 |
| 400 pedidos | 60.250 | 17.780 | 449,84 | 840 | 112.120 | 4.803.240 | 800.000 | 20 |

### Cómo reconstruir el turno de 100 pedidos

- Cinco horas, 50 entregas independientes de 600 s en movimiento, tres cadetes, una instancia, secreto y escucha habilitados. Cuatro segundos es una hipótesis intermedia. A ese ritmo se reciben 7.500 POST que leen el cadete y se estiman 1.900 consultas de viajes con caché de 15 s por instancia y viaje. Se modelan 3.750 guardados y otras tantas RPC de tramo. No se suman las RPC de reserva como escrituras de cada punto.
- 15 sesiones públicas en total durante sus respectivos viajes y una torre suscrita. De las 15.000 publicaciones de posición se reciben 7.500 en la torre y 2.250 entre los clientes. Los 1.116 avisos generales de cadetes agregan 2.232 recepciones. La demanda interna GPS da (15.000 + 1.116) × 3 × 26. Solo las posiciones dan los 1.170.000 de la primera estimación.
- Dos operadores con dos pestañas cada uno y una visible por operador. 800 consultas de reloj y hasta 2.080 por señales de 520 cambios, suponiendo que todas las pestañas escuchan y cada aviso causa una recarga. Con 100 filas constantes de 450 B y sin unión entre solicitudes, el panel representa 129,6 MB. Es un escenario de carga alta. Ajustar `fraccionAvisosConRefetch`, `tasaUnionPanel` y el promedio de filas antes de extrapolar. Una torre visible se cuenta aparte. El selector de cadetes usa una cota de refrescos por avisos cada 20 s.
- Cada sesión pública tiene 20 lecturas estimadas y 10 POST de escucha. La degradación a respaldo corto es configurable de forma independiente con `fraccionSeguimientoSinSenal`. El corte mensual no realimenta el modelo de lecturas del turno.
- `mesGps` parte de cero y simula reserva sana por bloques, saldo local y reciclado opcional. Adopta el modo global al inicio de cada viaje. Procesa posiciones por viaje y luego avisos generales ordenados por tiempo, sujetos al intervalo mínimo de 15 s por instancia. Esto aproxima el reparto del saldo y el instante del corte. Un día con omisiones tiene al menos una emisión sin saldo, incluso si es un aviso general. No equivale a un día sin GPS.

| Cadencia base hipotética | Demanda interna GPS mensual | Días con omisiones al aplicar modos y presupuesto |
|---|---:|---:|
| 2,5 s | 1.943.136 | 9 |
| 3 s | 1.637.142 | 7 |
| 4 s | 1.257.048 | 4 |
| 5 s | 1.007.136 | 1 |
| 8 s | 672.048 | 0 |
| 15 s | 403.026 | 0 |

## 7. Orden de trabajo

1. **13B · GPS.** Prioridad alta por volumen potencial. Medir en banco local los POST con y sin viaje, movimiento, latidos, recuperación por lotes, invalidaciones de viajes y apagado por administración. Separar lecturas, escrituras, RPC, posiciones y avisos. Comparar con Usage y la reserva del mismo ciclo cuando haya datos disponibles. Preservar el apagado administrativo, la cadencia visual y los límites al fallar la RPC.
2. **13C · Panel y torre.** Probar varias pestañas visibles y ocultas, avisos agrupados, primera compra con panel vacío, reconexión y 304. Medir solicitudes simultáneas y filas por respuesta antes de proponer caché. Mantener campana e impresión únicas.
3. **13D · Catálogo y Storage.** Separar descargas frías y repetidas, cambios de catálogo, lecturas directas y tamaño del JSON. Revisar selecciones amplias por frecuencia y volumen.
4. **13E · Crecimiento.** Verificar tamaños, antigüedad y políticas externas de retención antes de definir una purga. Preservar ventas, conciliación y trazabilidad. Sin borrados en esta etapa.

## 8. Límites

Ningún resultado acredita una superación real de cuota. Faltan Usage, audiencia efectiva, calendario de facturación y mediciones de cachés. No se simulan los costos físicos de JSONB, WAL, índices, triggers, lecturas por sesión, reintentos de RPC, pedidos sin viaje activo con GPS encendido, ni todos los componentes del inventario. Los bytes sintéticos omiten cabeceras, compresión y respuestas sin tamaño asignado. No sumar Storage y API como si cada byte equivaliera al mismo cargo.

## 9. Reversión

Retirar simulador, prueba, referencias del workflow y actualización documental. No se requiere SQL ni despliegue de lógica productiva.
