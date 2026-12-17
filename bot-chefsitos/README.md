# Bot de WhatsApp de Chefsitos

## Cargas desde Configuración → Chefsitos

Aplicá [038_ajustes_whatsapp.sql](../supabase/migrations/038_ajustes_whatsapp.sql) después de la 036 y antes de desplegar el formulario y la API. La 038 también necesita la tabla de estado de la 033. Si falta la nueva función, el formulario informa el problema y la carga no se aplica.

Al sumar por producto, monto o cantidad, revisá el teléfono y el motivo antes de confirmar. La casilla de envío viene marcada. Este envío manual funciona sin PIN y con el club pausado. Desmarcala para acreditar en silencio. Las restas no envían avisos. La confirmación del formulario indica si el aviso quedó en cola. Consultá el historial de mensajes del bot para comprobar el envío sin repetir la carga.

## Avisos automáticos de acreditación

Aplicá [036_avisos_chefsitos.sql](../supabase/migrations/036_avisos_chefsitos.sql) después de las migraciones anteriores y desplegá la API actualizada. En Chefsitos Admin → Configuración → Funciones del club, activá el club y «Avisar por WhatsApp cuando se suman Chefsitos». Guardá los cambios. El aviso viene apagado.

Se avisa a cuentas cuyo PIN fue fijado por el titular por WhatsApp. Cada operación nueva agrupa los créditos por teléfono. El motivo de un ajuste positivo se envía al cliente. Los enlaces tienen prioridad. Los avisos vencen a las 24 horas y se intentan hasta tres veces con 90 segundos entre reservas. El historial de mensajes registra los envíos confirmados. Si WhatsApp acepta el envío y se pierden ambas confirmaciones, el aviso puede repetirse.

## Enlaces de acceso

El cliente solicita un enlace en Chefsitos o al confirmar un pedido. El bot consulta la cola cada cuatro segundos y envía el enlace al WhatsApp registrado. No hace falta escribirle al local. El mismo circuito permite recuperar el PIN.

1. Aplicá las migraciones de Chefsitos hasta la 031, luego 033_estado_bot.sql y 034_enlaces_bot.sql en Supabase. La 033 guarda el estado y los eventos del bot para el panel; la 034 cancela solicitudes del circuito anterior. Actualizá juntos el servidor y el bot.
2. Definí CHEFSITOS_URL con el origen HTTPS público en el servidor y en bot-chefsitos/.env. Para desarrollo local se admite http://localhost:3000. Usá el mismo CHEFSITOS_BOT_TOKEN privado de al menos 32 caracteres en ambos. Reiniciá el servidor.
3. Desde la raíz, comprobá la conexión sin tomar solicitudes con `node --env-file=bot-chefsitos/.env bot-chefsitos/comprobar.mjs`.
4. Abrí Iniciar.cmd y vinculá la línea del local por QR. Mantené activas las dos ventanas. En Windows se usa Chrome o Edge, o la ruta indicada con CHEFSITOS_BROWSER_PATH.

Un enlace dura 10 minutos y se consume en el navegador que lo abre. Allí el cliente tiene 5 minutos para guardar el PIN. No pidas el enlace ni el PIN por chat.

Si el bot no confirma el envío, la solicitud puede reintentarse después de 90 segundos. Se permiten hasta tres intentos. Solo sirve el último enlace. En Solicitudes se puede consultar el estado o cancelar el envío. Si el bot estuvo apagado más de 10 minutos, pedile al cliente que inicie otra solicitud.

El bot envía un latido cada 45 segundos a `/api/puntos/bot/estado` con la línea vinculada, batería, estado y cantidad de mensajes enviados. Si se cae la conexión, reintenta solo (10 s, 30 s, 1 min, 2 min y 5 min). En la pestaña **Bot** del panel admin se ve el estado, el QR vigente si hace falta vincular, los últimos eventos y el botón **Reconectar bot** (el pedido se aplica en el siguiente latido).

## Arranque automático en Windows

El bot puede quedar arrancando solo al iniciar sesión, sin ventana de consola. Una vez instalado:

    powershell -NoProfile -ExecutionPolicy Bypass -File .\Instalar-Autoarranque.ps1

Eso deja:

- **Inicio automático**: wscript.exe con Iniciar-oculto.vbs en la carpeta Inicio del usuario. No pide permisos de administrador.
- **Acceso directo "Bot Chefsitos"** en el escritorio: abre el bot con ventana, para ver el estado y escanear el QR si hace falta.
- **Una sola instancia**: si el bot ya está corriendo, un segundo arranque no hace nada (comparten el perfil de Chrome y se rompería la vinculación).
- **Logs**: %LOCALAPPDATA%\Chefsy\BotChefsitos\bot.log y bot-error.log.
- **Detener**: powershell -NoProfile -ExecutionPolicy Bypass -File .\Detener-Bot.ps1 (cierra también el navegador que abrió el bot).

El navegador del bot se abre igual al iniciar sesión: es la sesión de WhatsApp Web, no hay que cerrarla.
