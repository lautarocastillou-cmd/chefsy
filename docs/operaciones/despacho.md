# Central de despacho

## Preparación

La vista de administración está en /cadeteria. La vista del cadete web muestra sus pedidos activos. Las funciones de lote, historial, alertas compartidas y rendición requieren la migración 023_despacho.sql. Aplicar primero en una base de prueba con el esquema de Chefsy. El archivo supabase/tests/despacho.sql usa datos sintéticos exclusivamente en chefsy_test. El flujo de integración lo ejecuta en una base descartable.

La migración es aditiva. Si se vuelve a la versión anterior, conservar las tablas de eventos y rendiciones como historial. No eliminar cierres para repetir un pago.

## Durante un turno

1. Revisar la hora de sincronización y la señal de la flota. Un estado de regreso se estima por distancia y por una entrega reciente. Un cadete detenido se estima desde que se observa su posición en la pantalla abierta. La disponibilidad manual solo dura en esa pantalla y no reemplaza el GPS ni las entregas en curso.
2. Seleccionar pedidos listos en la cola derecha o abrir el panel inferior en móvil. Se pueden agrupar hasta 12. La sugerencia toma la primera parada y combina distancia al local, entregas realizadas, carga y proximidad a otros pedidos. La agrupación propone destinos hasta 650 m de la primera parada.
3. Arrastrar paradas o usar las flechas. La línea ámbar de Leaflet une destinos en línea recta. No representa una ruta vial. La opción experimental MapLibre no tiene esta previsualización.
4. Asignar conserva el estado listo. La última asignación del panel se puede deshacer durante cinco minutos si sigue vigente. Despachar inicia el recorrido completo. La operación requiere conexión. Ante una respuesta incierta revisar el historial y los pedidos antes de reintentar.
5. En el móvil del cadete, activar GPS a voluntad y confirmar la salida y la entrega con el deslizador. El navegador puede suspender la geolocalización en segundo plano. El cliente nativo tiene su propio ritmo de transmisión.
6. En la campana se pueden descartar alertas y silenciar la pantalla. Los umbrales se guardan para administración y las otras pantallas los toman al abrir la central. Cero desactiva el aviso. El sonido requiere que el navegador permita audio.
7. En Rendiciones seleccionar la fecha de negocio y el turno. Corroborar los pedidos entregados y los pagos pendientes. El efectivo a rendir se calcula a partir de las formas de pago registradas, no del efectivo contado. Informar manualmente adelantos ya pagados. La base más envíos y extras menos adelantos da el importe pendiente. No se genera una segunda salida de caja. La rendición se identifica por fecha, turno y cadete. Reabrir requiere motivo y conserva la versión anterior en el historial.
8. El historial cubre las acciones del nuevo panel. La actividad de otras pantallas y la aplicación nativa no constituye un registro completo de auditoría en esta tabla.

## Interpretación y control

Los indicadores en vivo usan los pedidos activos cargados por Chefsy. Para informes de un día completo elegir la fecha histórica. El tiempo a destino se estima con 4 minutos fijos y 4 por kilómetro directo desde el local. No es una promesa al cliente. Las zonas de calor agrupan coordenadas en celdas de aproximadamente 500 m. Los barrios son referencias por cercanía al centroide dentro de 850 m. Los viajes agrupados usan la coincidencia exacta de cadete y hora de salida. Sin telemetría no hay distancia GPS fiable.

Antes de habilitar, probar dos operadores sobre el mismo lote, un cambio de asignación durante la salida, una entrega repetida y una reapertura con motivo. Verificar que caja, extras y rendición concuerden y que el operador anterior no vea datos del siguiente turno. Comparar invocaciones, mensajes e ingesta de registros por pedido en turnos equivalentes. El cálculo de alertas, sugerencias y zonas usa datos ya cargados. Rendiciones e historial se consultan al abrirse o actualizarse.
