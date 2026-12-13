# Consumo de Chefsy

## Qué medir

La captura inicial mostraba 1,621 GB de ingestión de registros, 2,151 GB de egreso y 1,819 GB de egreso cacheado. Son acumulados. Comparar el incremento durante dos turnos equivalentes, con la misma zona horaria y cantidad de pedidos parecida. Registrar horas de apertura, pedidos entregados y minutos de reparto. Separar los períodos sin actividad.

1. En Supabase Usage anotar al comienzo y al cierre Log Ingestion, Egress, Cached Egress, mensajes y pico de conexiones. Repetir una vez que las gráficas hayan procesado el turno.
2. Comparar bytes adicionales por pedido y por hora. En los registros agrupar por servicio, ruta sin parámetros y código HTTP. Evitar exportar cuerpos de pedidos, teléfonos, ubicaciones o cabeceras.
3. En Vercel comparar invocaciones por ruta, latencia y errores. Verificar que bajan las llamadas de rastreo, torre y cadetes, que no crecen los errores y que los cambios de estado llegan a caja y cliente.
4. Si Storage sigue dominando el egreso cacheado, identificar archivos grandes y frecuencia de descarga antes de mover contenido. No hay cambio de proveedor. El año de caché se aplica solo a nuevas imágenes con nombre versionado.

## Seguimiento durante el reparto

El navegador toma la entrega activa más cercana y filtra desplazamientos inferiores a 5 m. En movimiento intenta enviar cada 5 s, cada 3 s dentro de 500 m y cada 2 s dentro de 150 m. Quieto o sin entregas, la transmisión manual conserva presencia como máximo una vez cada 45 s si el dispositivo aporta lecturas. El GPS externo recibe intervaloMs durante el viaje y mantiene su propia cadencia hasta que su app lo use.

El aviso posicion viaja sin coordenadas. La vista gps comprueba el pedido en camino y lee la muestra de la instancia o la última persistida. Las muestras intermedias son efímeras. Con varias instancias el mapa puede recibir solo los puntos guardados. La escritura en marcha se espacia unos 8 s salvo inicios, cambios de estado o batería y lotes pendientes. La recuperación del pedido completo sigue funcionando sin Broadcast.

Para probar en un turno controlado, usar dos pedidos de distintos cadetes. Mover uno, comprobar que el segundo no recibe avisos, cambiar la asignación, desconectar Realtime y finalizar. Verificar que la vista gps devuelve null tras la entrega. Comparar también llamadas de lectura y mensajes por minuto en la aproximación final.

## Despliegue y compatibilidad

Ejecutar el workflow Chefsitos con PostgreSQL aislado. Incluye pruebas sintéticas de rutas y club. Aplicar 021_consumo_rutas.sql donde pedidos tenga cadete_id y ruta_historial JSONB, y 022_consultas_club.sql después de 020. Revisar respaldo y verificar con una entrega privada antes de habilitar cambios operativos. No modifica la visibilidad de Chefsitos.

Ante función ausente el servidor usa la implementación anterior por diez minutos por instancia. Los errores de red ambiguos no se repiten como escrituras. Para revertir la aplicación se pueden dejar las funciones nuevas sin invocar. El GPS externo todavía envía a su frecuencia original. La API consulta el estado del cadete para respetar órdenes de apagado y evita escrituras quietas repetidas. La nueva función guarda solo el tramo recibido en cada pedido en camino, conservando los últimos 500 puntos.

## Comprobaciones

- Recorrer nuevo, cocina, listo, en camino, próxima entrega y entregado. Repetir con cancelación, dos pedidos, cambio de pestaña, desconexión y regreso. El seguimiento escucha el canal por pedido. La posición y los cambios de orden de otras entregas se actualizan por el reloj de respaldo. Las pestañas ocultas suspenden la vista de seguimiento.
- Con Realtime conectado, una simulación de 10, 20, 5, 10 y 5 minutos en esas cinco etapas activas da 157 consultas programadas frente a 858 con el intervalo anterior. Se cuenta una lectura al inicio de cada etapa. Se excluyen reintentos, cambios adicionales, latencia y desconexiones. No extrapolar el porcentaje a GB.
- La prueba local del endpoint con un pedido nuevo de retiro y cliente ficticio produjo una lectura para doce solicitudes simultáneas de seguimiento y cero para la siguiente en caché. La unión de consultas y la caché en memoria operan por instancia. Las pestañas compatibles comparten avisos mediante Web Locks y BroadcastChannel, sin enviar fichas ni pedidos por ese canal.
- Verificar que un cambio de producto actualice la carta. La entrada pública del catálogo usa una ventana de 30 segundos en memoria y otra de 30 en CDN. El evento de cambio solicita una lectura fresca. La apariencia se reutiliza cinco minutos. El checkout mantiene su validación de precios.
- En el panel del club buscar socios, paginar y abrir versiones. Verificar el resumen y el simulador. Las consultas parciales solo se utilizan cuando está instalada la 022.
