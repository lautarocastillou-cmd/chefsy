# Bloque 12 · Pedidos y ventas

**29/12/2026 · 12.1 en main con ef7d2ee y a03bd07.** 12.2 en main con b4b0ad8. 12.3 en main con 810ba3e. 12.4 revisado localmente. Pendientes verificación final de Muse y prueba en dispositivo. [Metodología y próximos bloques](../hoja-de-ruta-refuerzo.md).

La revisión sigue el código de Carta, Tienda, alta del pedido, recepción por el personal y cambio de pago. Los hallazgos describen ramas del código. Falta reproducirlos en integración y conciliar el cierre. Tampoco se comprobó la configuración de disparadores de la base desplegada.

## 12.1 · Primero, que el cliente confirme el importe que se guarda

**Riesgo alto.** Una promo que vence durante la compra puede pasar a precio regular sin nueva aceptación. La confirmación y WhatsApp pueden conservar el importe anterior.

- En `app/api/tienda/pedido/route.ts` (380–396, 490–505, 529–535, 595–600) se cambia el precio del ítem y se omite la comparación del total si se convirtió una promo. El alta devuelve el total recalculado. Un reintento reconocido en 189–200 sólo recupera el ID del pedido.
- En `servicios/supabase/pedidos.ts` (77–98) se comprueban éxito e ID pero se devuelve `void`. En `contexto/CarritoContexto.tsx` (608–646) se usa el objeto local para la pantalla final. En `components/tienda-v2/TiendaV2Shell.tsx` (413–423) el mensaje usa esos importes.
- En `components/carta/ModalPedidoCarta.tsx` (398–436) se usa el total devuelto si está presente. Revisar también el detalle de productos y envío. `app/api/puntos/pedido/route.ts` delega en el mismo controlador de compra.

### Encargo para Muse

Implementar sólo 12.1. Primero crear una prueba que falle con una promo de $5.000 que pasa a $6.000 y envío de $1.500. El cliente vio $6.500. El servidor calculó $7.500. Usar catálogo, sesión, persistencia y mensajería simulados.

1. Si el importe cambia, devolver una respuesta de recotización identificable antes de insertar o canjear. Conservar carrito, dirección y notas. Mostrar el cambio y requerir aceptación explícita del precio actualizado. Volver a validar al confirmar y evitar reenvíos automáticos. Revisar también el margen actual de $10 y fijar una única regla de redondeo.
2. Devolver y consumir un comprobante mínimo consistente para alta y repetición válida. Verificar ID, total, envío y coherencia del detalle. Para una repetición recuperar los importes persistidos en la consulta existente. No revelar datos de un pedido por conocer sólo su ID. Si no se puede validar la correspondencia, informar conflicto y preservar el intento.
3. En Tienda y Carta, comprobar que pantalla, texto copiable y WhatsApp coincidan con lo guardado. Mantener la apertura manual, el invitado y las protecciones frente a respuesta HTML, sesión vencida y almacenamiento bloqueado.
4. Cubrir aceptación, rechazo, segundo cambio de precio, retiro, delivery, extra de Chefsitos y respuesta perdida tras insertar. Al rechazar deben quedar cero altas y cero débitos. Al aceptar debe quedar un solo pedido por $7.500. Un fallo posterior de WhatsApp debe permitir recuperar el mensaje sin repetir la venta.
5. Entregar diff, pruebas antes/después e impacto en consultas. Conservar el flujo habitual sin lecturas adicionales por compra normal. Detenerse para revisión de Astra antes de commit o push. Dejar 11C.1 y los siguientes puntos intactos.

### Resultado de la revisión de Astra del 28/12

La implementación inicial pasó sus 13 pruebas. Cinco regresiones adicionales fallaron antes de la corrección y pasaron después.

- Al aceptar sólo un cambio de envío, el cliente ya enviaba las cifras nuevas. Ahora el servidor comprueba el token aunque los importes coincidan. El token identifica el presupuesto recalculado y no autentica a una persona.
- Otro pin o total bajo el mismo ID devuelve conflicto sin importes. Si hay coordenadas coincidentes se admite que cambie el texto resuelto. Sin pin se compara la dirección normalizada.
- Se rechazan recotizaciones que romperían el diálogo y comprobantes con importes nulos o detalle distinto aun con igual ID de catálogo.
- La promoción activa preserva los adicionales incluidos en el precio. La comprobación de su composición contra catálogo sigue en 12.5.
- Tienda compara con el total visible al hacer clic aunque se recalcule el envío durante la geocodificación. Carta y Tienda invalidan la aceptación al cambiar la firma del pedido.

Prueba adicional para reintento de Carta con teléfono local y dirección resuelta. Se verificó el texto de WhatsApp de la compra recotizada. Resultado local de 19/19 en 12.1 y 569/569 en el árbol compartido, tipos, lint sin errores y build correctos. El flujo normal simulado conserva cinco lecturas y una escritura. La selección de comprobante se ejecuta en cada intento y sólo trae datos de un pedido cuando hay coincidencia. No se midió tráfico real.

Antes de cerrar, probar el diálogo en Carta y Tienda desde teléfono, incluyendo rechazo, cambio de dirección, corte tras guardar y apertura manual de WhatsApp. Para revertir, restaurar en conjunto la versión anterior del cliente y de la API. No hay migración. Mantener los archivos de 11C.1 fuera del commit.

## 12.2 · Reintentos y doble alta

**Riesgo alto.** En el alta pública sin extra, dos lecturas previas pueden encontrar el ID libre. Si una inserción gana, la otra puede devolver 500 por unicidad (route de tienda, 189–200 y 576–580). La lectura previa ignora su error y sólo compara ID. El alta administrativa (route de admin/pedidos, 389–395 y 428–434) trata cualquier 23505 como éxito. El canje usa la RPC separada `club_pedido_carta`.

Probar en paralelo el mismo intento, el mismo ID con contenido distinto, un conflicto de otra restricción y una lectura fallida. Comparar datos estables, excluyendo hora, token e IDs efímeros de renglones. Verificar que sólo la repetición equivalente reciba el mismo comprobante. Comprobar recarga tras corte porque las claves de intento de Carta y Tienda viven en referencias de React. Verificar el caso de carta deshabilitada entre alta y reintento. Exigir una venta, un débito como máximo y una sola comanda.

### Resultado de la revisión 12.2 del 28/12

Muse incorporó relectura tras 23505, comparación del pedido, bloqueo inmediato de doble clic y conservación del intento por pestaña. Astra añadió siete pruebas. En la primera ronda tres casos fallaron antes de corregirlos. Dos POST concurrentes de caja seguidos de una repetición generaban tres avisos. El POS admitía datos distintos bajo el mismo ID. La RPC de extras podía marcar una repetición como exitosa sin verificar el detalle de la fila ganadora.

- Las pruebas lanzan dos POST con una barrera que asegura ambas lecturas antes del primer insert. La base y los débitos son simulados. Se verifican una alta efectiva, un débito por canje y un aviso de caja. La migración 037 permite devolver `repetido: true` sin error SQL. En ese caso también se recupera y contrasta el comprobante guardado.
- POS compara notas, destino, desglose de pago, tipo de turno y precios por renglón. Admite el teléfono predeterminado «Sin especificar». Reutiliza el ID al reintentar el mismo formulario abierto. Si ya se registró, sincroniza el listado sin volver a despachar el alta ni tocar la campana.
- Tienda y Carta conservan la aceptación tras varias recargas con la misma firma. El intento se guarda en sessionStorage sin PIN ni datos personales en claro. La huella sirve para identificar un intento, nunca para autenticar. Carta ofrece recuperar un intento con el local cerrado. Si el local reabre durante esa solicitud, el modo de sólo recuperación sigue sin insertar.
- Una compra normal conserva las cinco lecturas y una escritura del caso simulado. Caja solicita más columnas en la consulta previa. Una colisión o una RPC repetida requieren relectura y el POS revalida su listado tras recuperar un alta. No se añadió polling ni SQL.

Verificación local de 17/17 pruebas en 12.2, 19/19 en 12.1 y 586/586 en el árbol compartido. Tipos, ESLint sin errores y build correctos. El CI incluye la nueva suite.

**Pendiente en campo.** Cortar la conexión tras guardar, reintentar dos veces con la misma compra y verificar pantalla, panel, saldo y una única impresión física. Probar Carta cerrada y cambio de turno. La recuperación depende de conservar la misma firma, pestaña y almacenamiento. POS conserva el ID mientras sigue abierto el formulario. Un canje requiere sesión vigente. No se probaron PostgreSQL real, navegador ni impresora. Para revertir, desplegar juntos cliente y API del cierre 12.1. Mantener separado el trabajo de OSRM.

## 12.3 · Recepción en el local

**Revisión local del 28/12 sobre b4b0ad8.** Muse incorporó un aviso por alta pública efectiva, sin repetirlo en recuperaciones. Astra separó la espera del emisor de la respuesta al comprador. El envío comienza al guardar. Next.js mantiene la tarea con `after`. Si falla el registro de la tarea se espera el mismo intento. Si falla el envío, se conserva la venta.

El panel ya distingue la primera carga de una lista confirmada vacía. Al abrir no anuncia pedidos anteriores. El primer alta posterior a una respuesta vacía ya entra en las notificaciones. La campana usa Web Locks sobre el registro completo de localStorage. Sin candado o almacenamiento disponible pueden producirse duplicados. El registro conserva hasta 250 IDs por navegador.

Cada aviso público usa dos temas en una llamada HTTP. El contador de operaciones estima tres unidades por tema, seis por aviso. El consumo real depende de los receptores. La reserva puede requerir una RPC al renovar el bloque. El panel agrupa durante 250 ms y conserva el respaldo de 45 s con pedidos y 90 s vacío. Compartir la suscripción no implica compartir las consultas SWR entre pestañas.

12/12 pruebas específicas y 598/598 en el árbol compartido. Tipos, lint y build correctos. Las pruebas usan simulaciones y verifican la configuración del receptor. Falta medir desde la confirmación hasta la recepción, sonido e impresión en un navegador real, con dos pestañas, reconexión y primera compra del turno. Verificar disparadores desplegados y permisos de audio. Para revertir, desplegar la versión de b4b0ad8. No hay migración.

## 12.4 · Cobros y cierre

**29/12/2026 · revisión local sobre 810ba3e.** Muse reprodujo faltantes y sobrantes en mixtos, confirmaciones inválidas y éxitos sobre pedidos inexistentes. Astra reprodujo carreras con cambios del total y errores de cierre que se informaban como éxito. De 24 pruebas iniciales de la revisión, 14 fallaban antes de corregir.

- Al crear, editar o cambiar medios, los mixtos deben sumar exactamente el total en pesos enteros. Para $10.000 se aceptan $4.000 + $6.000. Se rechazan faltantes, excedentes, negativos y fracciones. El POS envía cero al vaciar una parte del mixto. Los medios únicos limpian el desglose.
- Al editar o cambiar el medio, la escritura verifica la versión leída del estado, total, confirmación, método y desglose. Si otro operador cambió esos datos, refrescar antes de reintentar. La confirmación administrativa directa exige un booleano y una fila activa sin cancelar. Un fallo del aviso posterior no revierte el cobro.
- El cierre comprueba lecturas y guarda el resumen antes de archivar. Verifica el archivo de los IDs solicitados y la desactivación del turno. Con inicio conocido y pedidos, protege la desactivación contra un turno posterior. Las pruebas se archivan por fecha y marca de prueba sin facturar. Se evita el segundo POST de turno con pedidos y la cola offline del cierre. Ante un error de arqueo o cierre, conservar el formulario y revisar el estado antes de reintentar.
- Conciliación de la prueba con $14.000 en efectivo, $6.000 en transferencia y $1.500 de envío. El neto de $26.500 incluye un canje de $8.000 que suma un pedido y cero cobros. Los $5.000 cancelados se registran aparte. Sigue pendiente definir si el valor de canjes debe figurar en la facturación neta.
- Consumo sin nuevas rondas de lectura en los caminos de cobro revisados. Las consultas devuelven columnas e IDs adicionales. Egreso sin medir.
- Verificación local con 27/27 casos de cobros y cierre, 625/625 en la suite, tipos, ESLint sin errores y build. Las carreras y caídas se simularon. Pendiente comprobar el flujo en navegador y PostgreSQL de pruebas con dos operadores, especialmente la recuperación tras un cierre parcial.
- Límite operativo. Guardar resumen, archivar y desactivar siguen siendo operaciones separadas. Si falla el último paso, pueden existir pedidos archivados con turno abierto. Comprobar resumen, ventas activas y archivadas y turno antes de reintentar. Una venta nueva durante el cierre o ausente del listado puede quedar fuera de los IDs archivados. El cierre vacío usa la ruta de turnos independiente. Una garantía atómica requiere tratar estos casos en base de datos. No se reparan mixtos históricos.
- Reversión de código al comportamiento de 810ba3e mediante reversión exclusiva del commit 12.4. Sin migraciones. Los cobros y cierres persistidos requieren conciliación independiente.

## 12.5 · Catálogo y envío

En `app/api/tienda/pedido/route.ts` (429–483) hay una vía heredada para artículos sin registro que toma el precio recibido. El delivery prioriza la distancia informada sobre el cálculo por coordenadas. Inventariar combos legítimos, modificadores y fuentes de distancia antes de cambiar reglas. Probar catálogo desactualizado, extras, precio faltante y cotización de envío inconsistente. Evitar llamadas por producto.

## Evidencia y cierre

Línea de base local de la revisión inicial, 26 de 26 pruebas aprobadas.

```powershell
node --test tests/confirmacion-compra.test.mjs tests/aviso-pedidos.test.mjs tests/pedidos-reconciliacion.test.mjs tests/borrador-pedido.test.mjs tests/rendimiento-mapas-pedidos.test.mjs
```

Estas pruebas cubren componentes del flujo. Quedan pendientes 12.5 y la prueba integrada de extremo a extremo. Registrar por punto el caso reproducido, la corrección, la verificación independiente, los efectos en consumo, la reversión y el commit. Cerrar el bloque tras comprobar una compra completa desde el carrito hasta el cierre con fallos simulados.
