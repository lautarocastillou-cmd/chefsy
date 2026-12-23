# Consumo de Chefsy

## Qué medir

La captura inicial mostraba 1,621 GB de ingestión de registros, 2,151 GB de egreso y 1,819 GB de egreso cacheado. Son acumulados. Comparar el incremento durante dos turnos equivalentes, con la misma zona horaria y cantidad de pedidos parecida. Registrar horas de apertura, pedidos entregados y minutos de reparto. Separar los períodos sin actividad.

1. En Supabase Usage anotar al comienzo y al cierre Log Ingestion, Egress, Cached Egress, mensajes y pico de conexiones. Repetir una vez que las gráficas hayan procesado el turno.
2. Comparar bytes adicionales por pedido y por hora. En los registros agrupar por servicio, ruta sin parámetros y código HTTP. Evitar exportar cuerpos de pedidos, teléfonos, ubicaciones o cabeceras.
3. En Vercel comparar invocaciones por ruta, latencia y errores. Verificar que bajan las llamadas de rastreo, torre y cadetes, que no crecen los errores y que los cambios de estado llegan a caja y cliente.
4. Si Storage sigue dominando el egreso cacheado, identificar archivos grandes y frecuencia de descarga antes de mover contenido. No hay cambio de proveedor. El año de caché se aplica solo a nuevas imágenes con nombre versionado.

## Seguimiento durante el reparto

El navegador toma la entrega activa más cercana y filtra desplazamientos inferiores a 5 m. En movimiento intenta enviar cada 5 s, cada 3 s dentro de 500 m y cada 2 s dentro de 150 m. Quieto o sin entregas, la transmisión manual conserva presencia como máximo una vez cada 45 s si el dispositivo aporta lecturas.

## Movimiento en vivo

Cada muestra del cadete se publica en Realtime con sus coordenadas y se dibuja en el mapa apenas llega. El cliente y la torre dejan de consultar la posición por cada aviso: el canal trae el punto y el mapa lo interpola con `lib/trayecto-gps.ts`, que sigue la calle y empalma desde el cuadro visible. La escritura en la base queda cada 8 s. Antes la app mandaba un lote con casi cada muestra y eso forzaba la escritura cada 2,5 s; ahora un lote sólo la fuerza cuando junta más de un punto que la base no tiene.

El umbral de marcha ya no depende de la velocidad que informe el teléfono: se deduce de la distancia recorrida. Un GPS que no reporta velocidad hacía que un cadete en movimiento se tratara como quieto y perdiera puntos.

Cada muestra publica en un canal por pedido abierto y en el canal de la flota. Todos llevan nombre no adivinable (`chefsy-vivo-<hash>`, con `CANAL_VIVO_SECRETO` y rotación diaria). Sin esa variable no hay canal en vivo: generarla con `openssl rand -base64 32` y definirla en Vercel. Rotarla corta los canales abiertos hasta el próximo refresco. El del pedido lo entrega `/api/public/rastreo` en la cabecera `X-Canal-Vivo`; el de la flota, `/api/admin/torre-control` en `X-Canal-Flota`, sólo a administradores. Nunca publicar coordenadas en los canales de nombre fijo `chefsy-pedidos` o `chefsy-cadetes`: sus avisos siguen sin datos.

Supabase cobra un mensaje por envío y uno por cada pantalla que lo reciba. Dos guardias evitan pasarse del plan gratuito:

- Sin nadie mirando no se publica. Las pantallas avisan que escuchan (el cliente al suscribirse y cada minuto con `POST /api/public/rastreo`; la torre con cada consulta). Si una instancia pasa dos minutos sin avisos, sólo guarda en la base. Con varias instancias el aviso puede caer en otra: por eso se mira el conjunto y no cada pedido, y el peor caso es publicar de más un rato.
- Tope de 1.400.000 mensajes estimados en 30 días (70 % de la cuota), contados de a tres por aviso. Al llegar, se deja de publicar y los mapas vuelven al reloj de respaldo. El contador está en Configuración, sección "Avisos en vivo", y es por instancia: la cifra que manda es Usage.

El reloj de respaldo sigue siendo la única fuente si Realtime está caído o sin cuota: 30 s en la torre con alguien en ruta y la cadencia de `esperaRastreo` en el cliente.

### Línea de base de trayectorias (2026-12-20)

Antes de cualquier ETA hay que medir el terreno. `scripts/medir-trayectorias.mjs` lee el historial ya guardado, reconstruye el itinerario por paradas y reporta agregados sin identificadores:

```bash
node --env-file=.env.local scripts/medir-trayectorias.mjs --limit=40 --scan=400
```

Con los últimos 40 repartos entregados analizados: el historial es continuo (mediana de 85 puntos, hueco p95 de 15 s) y el origen es confiable (primer punto a 13 m del local en mediana; 32/40 salen del local). El pin de destino también es confiable: la trayectoria pasa a 11 m en mediana. Lo que no hay que confundir es el cierre: entre la llegada confirmada —entrar a ≤90 m y quedarse en la zona al menos 15–20 s— y `entregado_at` median 4,56 minutos (31/40 pedidos confirman; el centro de esa llegada queda a 36,7 m del pin en mediana), y el último punto suele quedar lejos porque el cadete ya siguió su camino antes de cerrar el reparto. Por eso un ETA comparado contra `entregado_at` sale sistemáticamente optimista. Suavizar con mediana de 3 apenas mueve el error lateral (49,5 m → 48,9 m en mediana): el grueso no es zigzag de GPS, es diferencia entre la ruta de referencia y el recorrido real, que hoy da 1,51 veces el itinerario.

Proyectar con avance monótono acotado no resuelve la diferencia: empeora el error lateral mediano a 99,7 m frente a 49,5 m de la proyección global, porque la referencia y el recorrido real divergen. El progreso útil deberá recalcular por desvío, no sólo restringir el avance. Al simular ese recálculo en la medición (máximo 3 por pedido, cada 60 s), la mediana lateral baja a 13,9 m en una muestra de 20, pero el p95 sigue en 1,3 km y 19/20 agotan los recálculos: recalcular hacia la ruta más rápida de OSRM no alcanza, porque el recorrido real del cadete difiere de esa ruta. Al ajustar la traza real a las calles con el servicio match de OSRM (muestra de 12 pedidos, por trozos), la cobertura fue del 100% y el punto típico quedó a 2,7 m de la calle: el GPS está sobre calles reales; lo que difiere es la elección de ruta.

Puerta de salida de esta etapa: ajuste a calles en servidor propio —el demo público limita a 10 coordenadas por llamada y 40 m de radio—, antes de calibrar cualquier ETA.

Para probar en un turno controlado, usar dos pedidos de distintos cadetes. Abrir el seguimiento de uno y la torre, mover el cadete y verificar que la moto avanza parejo sin saltos, y que el segundo pedido no recibe puntos. Cambiar la asignación, desconectar Realtime y finalizar. Verificar que el mapa no retrocede al volver una muestra vieja.

## Despliegue y compatibilidad

Ejecutar el workflow Chefsitos con PostgreSQL aislado. Incluye pruebas sintéticas de rutas y club. Aplicar 021_consumo_rutas.sql donde pedidos tenga cadete_id y ruta_historial JSONB, y 022_consultas_club.sql después de 020. Revisar respaldo y verificar con una entrega privada antes de habilitar cambios operativos. No modifica la visibilidad de Chefsitos.

Ante función ausente el servidor usa la implementación anterior por diez minutos por instancia. Los errores de red ambiguos no se repiten como escrituras. Para revertir la aplicación se pueden dejar las funciones nuevas sin invocar. El GPS externo todavía envía a su frecuencia original. La API consulta el estado del cadete para respetar órdenes de apagado y evita escrituras quietas repetidas. La nueva función guarda solo el tramo recibido en cada pedido en camino, conservando los últimos 500 puntos.

## Comprobaciones

- Recorrer nuevo, cocina, listo, en camino, próxima entrega y entregado. Repetir con cancelación, dos pedidos, cambio de pestaña, desconexión y regreso. El seguimiento escucha el canal por pedido. La posición y los cambios de orden de otras entregas se actualizan por el reloj de respaldo. Las pestañas ocultas suspenden la vista de seguimiento.
- Con Realtime conectado, una simulación de 10, 20, 5, 10 y 5 minutos en esas cinco etapas activas da 157 consultas programadas frente a 858 con el intervalo anterior. Se cuenta una lectura al inicio de cada etapa. Se excluyen reintentos, cambios adicionales, latencia y desconexiones. No extrapolar el porcentaje a GB.
- La prueba local del endpoint con un pedido nuevo de retiro y cliente ficticio produjo una lectura para doce solicitudes simultáneas de seguimiento y cero para la siguiente en caché. La unión de consultas y la caché en memoria operan por instancia. Las pestañas compatibles comparten avisos mediante Web Locks y BroadcastChannel, sin enviar fichas ni pedidos por ese canal.
- Verificar que un cambio de producto actualice la carta. La entrada pública del catálogo usa una ventana de 30 segundos en memoria y otra de 30 en CDN. El evento de cambio solicita una lectura fresca. La apariencia se reutiliza cinco minutos. El checkout mantiene su validación de precios.
- En el panel del club buscar socios, paginar y abrir versiones. Verificar el resumen y el simulador. Las consultas parciales solo se utilizan cuando está instalada la 022.
