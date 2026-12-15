# Chefsitos · lanzamiento del 14 de diciembre de 2026

## Puesta en marcha de la cuenta pública

El código habilita `/chefsitos` desde la carta y la tienda. La cuenta del club usa WhatsApp y PIN, con una sesión propia de siete días. Los PIN activos se conservan. La contraseña de la tienda y la sesión del personal siguen siendo independientes.

1. Ejecutar el workflow **Chefsitos** en una base descartable. Incluye las pruebas de acceso, recuperación, entrega, cancelación y canje. Confirmar respaldo y las migraciones 012 a 015, 017 a 020 y 022 antes de actualizar una instalación existente. La 016 no es requisito para el alta.
2. Aplicar una vez [024_acceso_chefsitos.sql](../supabase/migrations/024_acceso_chefsitos.sql) y luego [025_chefsitos_entrega.sql](../supabase/migrations/025_chefsitos_entrega.sql). Coordinar el cambio con el despliegue del servidor en una ventana sin pedidos. La versión anterior acreditaba al crear y la nueva delega la acreditación y reversión en la base. Evitar mezclar versiones. Confirmar CHEFSY_JWT_SECRET, la clave de servicio y el número de WhatsApp del negocio.
3. Aplicar [026_socios.sql](../supabase/migrations/026_socios.sql) y [027_verificacion_whatsapp.sql](../supabase/migrations/027_verificacion_whatsapp.sql) en orden si están pendientes. Desplegar el servidor compatible en la misma ventana. La 027 cierra las solicitudes anteriores y elimina los hashes de PIN propuestos. Los PIN activos y saldos se conservan. Actualizar el esquema de referencia luego de migrar.
4. El cliente envía una referencia desde su WhatsApp. En **Chefsitos → Solicitudes**, cotejar el remitente y la referencia. Si coinciden, elegir **Preparar código**, abrir WhatsApp y enviar el mensaje al destinatario predeterminado. Si se usa el [bot opcional](../bot-chefsitos/README.md), reservar el envío manual para cuando falle la respuesta. El cliente ingresa el código en el mismo navegador y recién entonces elige el PIN. Nunca pedir el código de respuesta ni el PIN. El código vence en 10 minutos y admite cinco intentos por solicitud. Una vez verificado hay cinco minutos para completar el cambio. El cambio revoca las sesiones anteriores. La marca de titular verificado para las campañas se administra aparte.
5. Probar con datos sintéticos el alta antes de la primera compra, inicio y cierre de sesión, compra y entrega, cancelación y reentrega, recuperación y canje. Un turno cerrado o de prueba impide canjes nuevos. Revisar la regla base, el catálogo y el stock en el panel. La regla de acumulación se evalúa al entregar y usa el teléfono del pedido. La migración no acredita compras históricas.
6. Si se necesita volver atrás, detener pedidos y canjes hasta restaurar una combinación compatible de servidor y esquema. Conservar el libro y conciliar movimientos antes de reabrir.

## Carrito, extras y registro con compra

1. Después de la 027, aplicar el archivo completo [028_chefsitos_carta.sql](../supabase/migrations/028_chefsitos_carta.sql) una sola vez. En el editor SQL, quitar cualquier selección parcial antes de ejecutar. La prueba [chefsitos_carta.sql](../supabase/tests/chefsitos_carta.sql) se ejecuta exclusivamente en la base descartable del workflow.
2. En Configuración, activar la acumulación de puntos, el club y **Sumar un premio a un pedido nuevo**. En Premios → Extras, elegir un modificador con platos vinculados, fijar su valor en Chefsitos y el stock. El canje añade una unidad a un plato compatible. El PIN se confirma en la carta. El descuento de saldo, el stock y la creación del pedido se confirman juntos.
3. La sesión del club permite completar los datos de la carta y la tienda. El borrador de la carta se conserva hasta dos horas en la pestaña al ir al perfil o al iniciar sesión. El resumen estima la base y el adicional por nivel. Las campañas y el importe definitivo se calculan al entregar.
4. Configurar CHEFSITOS_URL en el servidor con el origen HTTPS público de la aplicación. El valor predeterminado es https://chefsy.xyz. Vincular el bot al WhatsApp que recibe **pedidos de la carta**. El cliente debe enviar el mensaje completo con su referencia desde el número del pedido. Si falta el bot, verificar el remitente y la referencia en **Chefsitos → Solicitudes → Preparar enlace** y enviar la respuesta al número indicado.
5. Probar que el enlace abre una sola vez, con WhatsApp y nombre de la compra. Si el nombre falta, se completa al elegir el PIN. El enlace dura diez minutos y luego de abrirlo hay cinco minutos para guardar. Si ya había un PIN se ofrece ingresar. Si no se pudo crear la solicitud, el pedido se conserva y el cliente puede registrarse directamente desde el club.

## Antecedentes y migraciones anteriores

### Panel de administración

El panel está en `/chefsitos-admin`. Solo admite administradores. En Niveles se pueden previsualizar las cinco tarjetas sin activar el club. Configuración separa la regla base de puntos del interruptor general del club y sus doce opciones. Todos los beneficios nuevos empiezan apagados. Activarlos permite que pedidos reales acrediten bonos con el club activo. Para probar con saldos ficticios usá una base aislada.

1. Ejecutar el workflow Chefsitos en una rama de prueba. Incluye la base descartable, casos de saldo y cancelación, concurrencia y un ensayo de copia y restauración. El chequeo de columnas de la aplicación no ejecuta estas pruebas.
2. Antes de migrar una base real, comprobar que se cuenta con un respaldo recuperable y que están instaladas las migraciones 012 a 015 y 017. Aplicar `supabase/migrations/018_club_chefsitos.sql` una sola vez. Incluir los esquemas public y chefsy_club en los respaldos posteriores. El ensayo de CI solo cubre datos sintéticos.
3. Revisar Auditoría y los saldos antes de habilitar beneficios. Los cortes registran totales e incidencias diariamente con pg_cron a las 09.10 UTC si el servidor usa UTC, o al abrir el panel ese día. Revisar duplicados desde Clientes sin sumar automáticamente saldos. Los cortes no reemplazan el respaldo.
4. Configurar y guardar los módulos en la base de prueba. Los cambios en la ficha, los ajustes y el catálogo se guardan por separado. Si otro administrador cambió las reglas, actualizar y descartar el borrador antes de volver a editar.

Las compras computables son entregas con total positivo y crédito de puntos vigente. Se excluyen pruebas y pagos con puntos. Para fechas se usa la creación del pedido en Argentina. Los niveles iniciales son Bronce, Plata, Oro, Black y Leyenda desde 0, 5, 15, 30 y 50 compras. Los extras sugeridos de 0, 10, 20, 30 y 40 % se calculan sobre los puntos base según el nivel previo. Las compras históricas cuentan para el nivel. La instalación no otorga bonos retroactivos.

Cada misión tiene su propio interruptor, fechas y presupuesto acumulado en puntos por tipo de misión. Cambiar las fechas no reinicia el gasto. Los incentivos pueden acumularse. Las anulaciones revierten los bonos vinculados incluso con el club pausado. Apagar el club o las restricciones de nivel y vigencia vuelve a dejar los premios activos en el catálogo general. Desactivar también el premio para retirarlo.

El QR contiene un identificador aleatorio que se puede ingresar con un lector externo en Socios. El canje sigue requiriendo PIN. La verificación de titular es manual. Para cumpleaños solo se guarda mes y día. Registrar al invitador verificado antes de la primera compra del invitado y verificar a ambos para acreditar el beneficio. Los avisos aparecen dentro de la cuenta.

La analítica usa costos unitarios registrados al canjear. Para estimar margen por campaña se aplica el porcentaje bruto configurado a las ventas asociadas y se resta el costo estimado de los puntos del bono. Un pedido puede aparecer en varias campañas. Evitar sumar esas ventas o interpretarlas como ventas incrementales.

## Estado

La portada y la cuenta usan Anton y Plus Jakarta Sans. Las fuentes alternativas de la tienda siguen disponibles en configuración. El saldo proviene del libro de movimientos. La actividad muestra hasta 20 registros.

La cuenta se consulta por POST en `/api/puntos/cuenta` con la sesión del club. El servidor identifica al socio desde la cookie y comprueba la versión del PIN. El teléfono solo se ingresa para registrar, recuperar o iniciar sesión. La sesión se renueva sola en cada consulta: los siete días cuentan desde el último uso, no desde el ingreso. La acción `sesion` (la que usa el poll de la pantalla) tiene su propio presupuesto de pedidos, separado del de las acciones del socio.

## Orden de puesta en marcha

1. Confirmar la fecha del último respaldo y restaurar una copia en un entorno aislado con impresión, pagos y notificaciones desconectados. Comparar los agregados de [conciliación](../supabase/operaciones/conciliar_chefsitos.sql) en ambos entornos al mismo corte. Registrar diferencias, hora y responsable. Los importes por fecha son totales de pedidos, no arqueos de caja.
2. Revisar si existe la columna antigua. La instantánea versionada ya la omite. Si existe, detener las escrituras antiguas y ejecutar [resguardo previo](../supabase/operaciones/resguardar_saldos_legacy.sql) antes de considerar la 016. El corte guarda identificadores y saldos sin nombres ni teléfonos. Conservar también una copia cifrada externa con acceso restringido. Si la columna ya se borró, buscarla en una restauración anterior. El comentario de 016 menciona cuatro cuentas sin teléfono y detalla tres importes. Conciliar antes de decidir sobre esos puntos. La 017 no requiere borrar esa columna.
3. Instalar [017](../supabase/migrations/017_canje_atomico.sql) primero en pruebas. Ejecutar [la prueba transaccional](../supabase/tests/canje_atomico.sql) con el programa activo en la copia aislada. Verificar además dos confirmaciones simultáneas con la misma clave, una sola unidad de stock y dos pedidos distintos. El resultado esperado es un único débito y un único pedido por canje confirmado. Una cancelación debe devolver los puntos una vez.
4. Con esas verificaciones aprobadas, instalar 017 antes de desplegar el nuevo servidor. La API requiere la función nueva. Si falta, no se completan los canjes. Para volver a la versión previa, pausar canjes, restaurar conjuntamente interfaz y servidor y conservar el libro y la función nueva. Conciliar antes de reabrir.
5. Antes de habilitar clientes, vincular cada cuenta a una identidad comprobada. El teléfono solo identifica la cuenta. Mantener separados los permisos de cliente, cadete, jefe y administrador. Verificar roles, retención de datos y restauración con el responsable del entorno.

## Validación

El flujo de GitHub Actions Chefsitos levanta PostgreSQL descartable con datos sintéticos y ejecuta pruebas de canje, reintento simultáneo, fallo al insertar, reversión y resguardo. Se activa en solicitudes de cambios relevantes o de forma manual. No usa credenciales de producción. El esquema mínimo prueba el contrato SQL y no sustituye la validación con el esquema desplegado.

Para validar la aplicación con Node 24, ejecutar desde la raíz:

```sh
npm run typecheck
npm run lint
npm run verificar:esquema
node --experimental-strip-types --test tests/*.test.mjs
```

El verificador compara nombres de columnas con la instantánea local. No comprueba permisos, tipos de columnas ni disponibilidad de funciones remotas.

## Campañas y premios de la migración 019

Aplicar una sola vez 019_campanas.sql después de 018 en una base aislada. No volver a ejecutar 018 encima de 019. El workflow Chefsitos incluye campanas.sql, que usa pedidos ficticios y termina en rollback. Comprobar las pruebas y el respaldo antes de migrar una base real. La cuenta pública requiere también 024 y 025.

En Misiones se pueden crear reglas independientes o duplicar plantillas. El módulo, la campaña y el club deben estar activos. Para temporadas se agrupan las etapas por nombre. Usar fechas comunes y metas crecientes para un recorrido progresivo. Duplicar para cambiar criterios sin reutilizar el gasto de la misión anterior. Un cupo limita acreditaciones, no personas distintas. El grupo se evalúa al completar la meta. Los intervalos horarios son de un día de Argentina, incluidos los extremos. Las fechas usan creación del pedido y la acreditación exige entrega y crédito base. Las distintas campañas suman bonos calculados sobre la base. Un cambio de período reinicia la meta, no el presupuesto. La simulación manual descuenta del cálculo los bonos sin cupo, sin presupuesto, sin puntos base o por debajo del mínimo. Supone que se cumplen los criterios de fecha, público y progreso.

El historial muestra hasta diez configuraciones y restaurar requiere guardar. Los borradores se conservan por versión en la pestaña. Los públicos son segmentos dinámicos predefinidos. Las cifras de compra toman pedidos computables del club.

El interruptor para adjuntar premios permite sumar un producto a un pedido en estado nuevo durante dos horas, desde la cuenta del socio. El mínimo opcional solo afecta a esa modalidad. No cambia el importe cobrado. Se admite un premio por pedido, se devuelve al cancelar y un pedido cancelado con premio devuelto no se puede reabrir. Validar en caja y cocina antes de activar. Mantener apagado mientras se prueba. Los cargos, las devoluciones y el stock se escriben dentro de la transacción SQL.

## Estabilidad del club

La migración 020_estabilidad_club.sql requiere 019. Actualiza la lista de pedidos que sostienen una meta cuando se cancela una compra y la meta sigue cumplida. No reescribe movimientos históricos. Incluye índices y una consulta liviana de disponibilidad del motor. El panel mantiene compatibilidad con 018 y 019.

Antes de desplegar, ejecutar el workflow Chefsitos sobre PostgreSQL descartable. En particular, verificar dos anulaciones sucesivas con el club en pausa y un tercer pedido que sustituye a uno de los originales. La prueba de JavaScript del simulador no valida las transacciones SQL.
