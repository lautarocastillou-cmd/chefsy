# Bloque 13B · Recepción GPS

Auditoría del 30/12/2026 sobre `c2f9b32`. Muse preparó el banco y Astra verificó la propuesta. No se consultó producción. El banco ejecuta la ruta real de ubicación pública, la caché, cálculo de viajes, tramo, avisos de cadetes y contador de presupuesto. Simula reloj, autenticación, consultas, reserva remota, RPC de tramo y transporte de Broadcast. Cada instancia tiene su propio contador. Las filas leídas son copias para evitar cambios retroactivos en la simulación.

## Decisión sobre la caché de intervalo

Se retiró la propuesta de conservar `gps:intervalo:<id>` por 120 s. Reducía de 13 a 5 las consultas de viajes en 13 presencias sin pedidos. El ahorro era de ocho consultas de viajes, equivalentes al 31 % de las 26 lecturas totales de ese caso. No se incorpora ese ahorro a la proyección de 13A.

| Secuencia con cadete quieto | Intervalo propuesto | Intervalo verificado tras corregir |
|---|---:|---:|
| Recibe pedido con destino lejano y aviso local | 45 s | 5 s |
| Lo asigna otra instancia | 45 s | 5 s |
| Viaje activo y presupuesto pasa a límite | 5 s | 15 s |
| Falla la lectura de viajes y se recupera sin pedidos | 5 s | 45 s |

Cada prueba avanza 45 s entre presencias. La invalidación local de viajes no alcanza a otra instancia. También se comprobó el retorno a 45 s tras entregar. Se conserva la consulta de cadete por posición para detectar apagados y la caché de viajes de 15 s. El regreso al movimiento sigue dependiendo de cuándo el teléfono envíe la siguiente posición.

## Resultados reproducibles

```sh
node --test tests/recepcion-gps-13b.test.mjs
```

| Escenario | Lecturas de cadete | Lecturas de viajes | Actualizaciones | RPC de tramo | Emisiones de posición |
|---|---:|---:|---:|---:|---:|
| Sin viaje, 13 presencias cada 45 s | 13 | 13 | 13 | 0 | 0 |
| En reposo junto al destino, 20 muestras cada 2 s tras guardar | 20 | 0 | 0 | 0 | 0 |
| En movimiento, 120 muestras en 10 minutos | 120 | 30 | 60 | 59 | 119 |

En el último caso se verifican además 30 avisos generales y una reserva simulada. Una emisión de posición puede tener varios temas. A 2,5/3/4/5/8/15 s por POST, durante 120 s resultan 12/14/15/12/15/8 actualizaciones respectivamente. La cadencia del cliente no determina por sí sola la de publicación. El banco incluye 1, 3, 5 y 10 cadetes, 1–3 pedidos por cadete, apagado, reanudación, dos instancias, reasignación, señal de escucha vencida y recuperación. Sin saldo GPS se verifican cero emisiones de posición y de movimiento, conservando la actualización y el tramo.

## Cambios de producción

- En `app/api/public/ubicacion/route.ts` se analiza el movimiento del lote en una pasada que termina al detectar dos puntos válidos suficientemente alejados. Se mantienen los umbrales y el armado del tramo. Los registros inválidos ya no cuentan como distancia infinita ni fuerzan una escritura. Se evita crear arreglos intermedios para calcular el máximo y contar puntos. No se atribuye una reducción de CPU sin medir tiempos.
- En `lib/tramo-cadete.ts` el respaldo comprueba el identificador del cadete al leer y al actualizar. El banco reprodujo la escritura de una posición del cadete anterior cuando se reasignaba el pedido entre ambas operaciones. El filtro adicional evita esa escritura. Solo el respaldo trae una columna adicional, sin rondas nuevas.
- La migración `021_consumo_rutas.sql` ya define `agregar_tramo_cadete` con retorno entero, bloqueo de filas y tope de 500 puntos. No se necesita una segunda RPC para evitar devolver el historial. Ante PGRST202 o 42883 se usa el respaldo durante 10 minutos. Un fallo ambiguo no reintenta el tramo. La posición puede guardarse correctamente aunque se pierda el tramo.

## Límites de 13B.1

No se midieron bytes de Supabase, tiempos físicos, triggers ni el despliegue de 021. Las reservas simuladas por instancia no reproducen el arbitraje global de PostgreSQL. El respaldo sigue siendo lectura-modificación-escritura y no protege contra dos escrituras de historial simultáneas del mismo cadete. La invalidación de viajes es local. Un aviso en otra instancia no invalida inmediatamente un viaje almacenado en caché.

## 13B.2 · Invalidación selectiva de viajes

Revisión del 30/12/2026 sobre `e8093e5`. Se conserva el TTL de 15 s. No se agregan lecturas de Supabase. El control de edición obtiene `cadete_id` en la consulta existente y verifica la asignación al guardar cambios de destino, cadete o tipo de entrega. Si cambió en otra pantalla devuelve 409.

| Operación | Tratamiento de la caché local |
|---|---|
| Alta de Tienda o POS fuera de en_camino | Conservar |
| POS creado en camino | Invalidar al asignado o toda la flota si falta información |
| Cobro, confirmación, observaciones sin cambio de viaje, orden y GPS manual | Conservar |
| Estado administrativo o público | Invalidar la asignación verificada por la escritura |
| Asignación, edición del viaje, despacho | Invalidar claves exactas anterior y nueva. Al deshacer se usa el destino del evento persistido |
| Sin datos suficientes, eliminación, canje sin opciones | Invalidación global |
| Archivo al cerrar turno | Invalidación global inmediata tras la operación de archivo, incluso si el cierre posterior falla |

El POST administrativo pasa opciones privadas por solicitud al manejador. No hay registro compartido ni metadatos en la respuesta HTTP. Un valor nulo representa ausencia de asignación verificada. Una lista vacía, un identificador vacío o un dato indefinido obligan a invalidar globalmente. Los avisos generales y por pedido mantienen sus formatos y frecuencia. En notificaciones de pago queda pendiente revisar por separado el uso previo de `cadeteIdFinal` como identificador del canal individual de pedido.

### Posiciones en vuelo

Una lectura invalidada ya no puede rellenar la caché. Además, antes de preparar la emisión y después de esperar una posible reserva se verifica que la lista de viajes siga siendo la misma referencia en caché. Si caducó, se reemplazó o fue invalidada, se omite la posición sin descontar unidades de emisión. Puede haberse reservado un bloque que queda disponible. La siguiente muestra resuelve el plan normalmente. No se modifican los topes, la frecuencia GPS ni los canales.

Esto protege dentro de una instancia. Otra instancia puede seguir usando su propia copia hasta su vencimiento. El TTL se cuenta desde que se guarda la lectura y no constituye un límite absoluto desde el cambio en PostgreSQL. No se revocan mensajes ya enviados. No se añadieron consultas por posición para sincronizar instancias.

### Medición pareada

Ejecutar `node --test tests/recepcion-gps-13b.test.mjs`. El banco de una hora compara invalidación global y selectiva sobre el mismo calendario, con viajes activos, una posición cada cinco segundos y avisos de pago de pedidos ajenos espaciados uniformemente. La reserva es simulada. Se cuentan las consultas de viajes y las emisiones de posición, no los mensajes facturados.

| Cadetes | Viajes por cadete | Pagos ajenos/h | Lecturas globales | Selectivas | Reducción | Emisiones en cada variante |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 30 | 181 | 180 | 0,6 % | 720 |
| 3 | 2 | 100 | 603 | 540 | 10,4 % | 2.160 |
| 5 | 3 | 200 | 1.005 | 900 | 10,4 % | 3.600 |
| 10 | 2 | 400 | 4.010 | 1.800 | 55,1 % | 7.200 |

La caché actual vence cuando la edad supera 15 s, de ahí las 180 lecturas por hora a intervalos exactos de cinco segundos. La distribución de avisos frente a ese vencimiento influye en el resultado. Estas cantidades de pagos por hora son cargas sintéticas, distintas del número de ventas por turno del simulador 13A. Sin avisos ajenos el ahorro por esta vía es cero. No se extrapola el porcentaje a la factura.

Pruebas adicionales de alta POS en camino, edición con reasignación concurrente, confirmación de pago, cierre, deshacer despacho, datos incompletos y cambios durante la reserva. Revertir la selección implica volver a la invalidación global por aviso. Mantener la protección de planes vencidos. No hay migraciones. Sigue 13C con el panel y la torre.
