# Chefsitos · lanzamiento del 14 de diciembre de 2026

## Puesta en marcha de la cuenta pública

El código habilita `/chefsitos` desde la carta y la tienda. La cuenta del club usa WhatsApp y PIN, con una sesión propia de siete días. Los PIN activos se conservan. La contraseña de la tienda y la sesión del personal siguen siendo independientes.

1. Ejecutar el workflow **Chefsitos** en una base descartable. Incluye las pruebas de acceso, recuperación, entrega, cancelación y canje. Confirmar respaldo y las migraciones 012 a 015, 017 a 020 y 022 antes de actualizar una instalación existente. La 016 no es requisito para el alta.
2. Aplicar una vez [024_acceso_chefsitos.sql](../supabase/migrations/024_acceso_chefsitos.sql) y luego [025_chefsitos_entrega.sql](../supabase/migrations/025_chefsitos_entrega.sql). Coordinar el cambio con el despliegue del servidor en una ventana sin pedidos. La versión anterior acreditaba al crear y la nueva delega la acreditación y reversión en la base. Evitar mezclar versiones. Confirmar CHEFSY_JWT_SECRET, la clave de servicio y el número de WhatsApp del negocio.
3. En **Chefsitos → Solicitudes**, actualizar la lista y cotejar el teléfono del remitente en WhatsApp con la ficha. Ingresar el código recibido y confirmar. Si no coincide el número, rechazar. Nunca pedir el PIN. El código dura 24 horas y una solicitud nueva reemplaza a la anterior. Una recuperación aprobada revoca las sesiones anteriores. El estado de titular verificado para las campañas del club se administra aparte. Ojo: la ficha muestra el nombre y el teléfono que escribió el solicitante, y el último pedido entregado de ese número. Para un alta sin compras no hay ningún dato independiente de la persona: la verificación es entera del local, mirando el remitente del chat.
4. **Riesgo abierto de la recuperación**: quien tenga el número de un cliente puede pedir el restablecimiento de su PIN y, si el local lo aprueba, cambia el PIN en silencio y queda con la cuenta. Antes de habilitarlo en producción, decidir cómo se avisa al titular (WhatsApp saliente al número del pedido) o cómo se exige una prueba adicional al local.
5. Probar con datos sintéticos el alta antes de la primera compra, inicio y cierre de sesión, compra y entrega, cancelación y reentrega, recuperación y canje. Un turno cerrado o de prueba impide canjes nuevos. Revisar la regla base, el catálogo y el stock en el panel. La regla de acumulación se evalúa al entregar y usa el teléfono del pedido. La migración no acredita compras históricas.
6. Si se necesita volver atrás, detener pedidos y canjes hasta restaurar una combinación compatible de servidor y esquema. Conservar el libro y conciliar movimientos antes de reabrir.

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
