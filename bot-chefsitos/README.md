# Bot local de Chefsitos

El envío manual funciona sin el bot. Para el lanzamiento, probá primero con una línea de ensayo. Esta integración usa [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js) y WhatsApp Web. Es extraoficial y puede dejar de funcionar o provocar restricciones en la cuenta. La PC necesita estar encendida y conectada. El navegador vinculado tiene acceso a las conversaciones de esa línea.

## Preparación

1. Validá el workflow Chefsitos con una base de prueba y aplicá las migraciones hasta [029](../supabase/migrations/029_autorizacion_admin_chefsitos.sql) antes de usar el nuevo servidor. Verificá también las [instrucciones de despliegue](../docs/handoff-chefsitos.md). Las solicitudes pendientes anteriores quedan cerradas.
2. En Windows con Node.js 22 o superior, abrí [Iniciar.cmd](Iniciar.cmd). En la primera ejecución ingresá la URL HTTPS de Chefsy sin rutas, o pulsá Enter para probar en localhost. Se genera un archivo privado `.env` en esta carpeta.
3. Copiá la variable `CHEFSITOS_BOT_TOKEN` desde ese archivo a las variables privadas del servidor de Chefsy. Para desarrollo local, al archivo `.env.local` de la raíz. Mantené esa clave fuera de Git, chats y variables públicas. El bot solo necesita su clave propia y la URL. No le entregues las credenciales de Supabase ni la clave JWT.
4. Configurá `NEXT_PUBLIC_CHEFSITOS_WHATSAPP` en la aplicación con la línea que vas a vincular, en formato internacional, por ejemplo 549 seguido de los diez dígitos argentinos. Si se omite, se usa el WhatsApp de la tienda. Reiniciá el servidor de desarrollo o recompilá y desplegá la aplicación.
5. Abrí nuevamente `Iniciar.cmd`. Se instalan las dependencias locales y se abre el navegador. Desde WhatsApp en el teléfono de la línea elegida, entrá en **Dispositivos vinculados** y escaneá el QR. Mantené abiertas la consola y la ventana del navegador. El perfil se guarda bajo `%LOCALAPPDATA%\Chefsy\BotChefsitos`. Cerrá el bot con Ctrl+C. Para revocar el acceso, desvinculá el dispositivo desde WhatsApp y quitá la variable privada del servidor.

## Prueba con dos teléfonos

Desde otro número de prueba, abrí **Chefsitos → Crear cuenta**. Escribí tu número, tocá **Continuar** y **Pedir por WhatsApp**. Enviá el mensaje preparado sin modificar. La referencia del chat identifica una solicitud y no habilita el cambio de PIN.

El bot solo responde a mensajes directos que coinciden con el formato y el número del remitente. Omite grupos, reenvíos y números sin identificar. El servidor comprueba el número y la referencia. La respuesta trae un código privado de seis dígitos para ingresar en el navegador original. Si pedís otro, solo sirve el último. Se permiten tres envíos por solicitud, separados por al menos un minuto, y cinco intentos en total. La solicitud dura hasta 24 horas, el código hasta 10 minutos y el permiso para guardar el PIN hasta 5 minutos.

Probá también **Olvidé mi PIN**. Confirmá que hasta guardar el nuevo PIN siga funcionando el anterior y que luego se cierren las sesiones previas. Si no tenés acceso al número, el panel no ofrece un restablecimiento directo.

## Registro desde el carrito de la carta

Vinculá el bot a la línea que recibe los pedidos de la carta. Para que los enlaces se abran en la instalación correcta, configurá CHEFSITOS_URL en el servidor de Chefsy con el origen HTTPS público. El valor predeterminado es https://chefsy.xyz.

Al marcar **Registrarme después de comprar**, la solicitud y su referencia aparecen al final del pedido. Enviá el mensaje completo desde el número de la compra. El bot responde a ese mismo chat con un enlace personal que se puede abrir una vez en los próximos diez minutos. El formulario toma el nombre de la compra y verifica el número. Si la cuenta ya tiene un PIN, ofrece iniciar sesión. Para responder manualmente, cotejá el chat y elegí **Preparar enlace** en la solicitud de registro con compra.

## Envío manual

Si la PC está apagada o la respuesta falla, el mensaje del cliente trae un **enlace de autorización**: tocalo desde el chat (con sesión de administrador iniciada en ese navegador) y confirmá que el remitente sea el número de la solicitud. El cliente pasa a elegir su PIN sin código y su pantalla se actualiza sola. También podés hacerlo desde **Chefsitos → Solicitudes → Autorizar sin código**. Si preferís el código de 6 dígitos, elegí **Preparar código** y luego **Abrir WhatsApp y enviar**. Confirmá el envío en WhatsApp al número indicado. Preparar el texto no confirma la entrega. El operador puede ver el código en el mensaje y debe manejarlo como información privada. No copies el código a otro destinatario. El cliente elige el PIN en su navegador. Nunca lo pidas por chat.

## Comprobación local sin línea vinculada

Desde la raíz del proyecto:

    node --env-file=bot-chefsitos/.env bot-chefsitos/comprobar.mjs

Comprueba la conexión al servidor y la clave privada sin enviar mensajes.
La configuración local usa http://localhost:3000. Para producción, configurar
CHEFSITOS_URL con el origen HTTPS público en el .env del bot y configurar
CHEFSITOS_BOT_TOKEN en el servidor desplegado con el mismo valor privado.
Reiniciar el servidor después de cambiar sus variables.

El bot detecta Chrome o Edge instalados en Windows. Se puede indicar otra
ruta con CHEFSITOS_BROWSER_PATH. Para iniciar y vincular la línea cuando esté
disponible, ejecutar Iniciar.cmd. El registro automático requiere el bot
conectado y las migraciones de Supabase aplicadas.
