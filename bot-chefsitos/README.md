# Bot de WhatsApp de Chefsitos

El cliente solicita un enlace en Chefsitos o al confirmar un pedido. El bot consulta la cola cada cuatro segundos y envía el enlace al WhatsApp registrado. No hace falta escribirle al local. El mismo circuito permite recuperar el PIN.

1. Aplicá las migraciones de Chefsitos hasta la 031 y luego 034_enlaces_bot.sql en Supabase. La 034 cancela solicitudes del circuito anterior. Actualizá juntos el servidor y el bot.
2. Definí CHEFSITOS_URL con el origen HTTPS público en el servidor y en bot-chefsitos/.env. Para desarrollo local se admite http://localhost:3000. Usá el mismo CHEFSITOS_BOT_TOKEN privado de al menos 32 caracteres en ambos. Reiniciá el servidor.
3. Desde la raíz, comprobá la conexión sin tomar solicitudes con `node --env-file=bot-chefsitos/.env bot-chefsitos/comprobar.mjs`.
4. Abrí Iniciar.cmd y vinculá la línea del local por QR. Mantené activas las dos ventanas. En Windows se usa Chrome o Edge, o la ruta indicada con CHEFSITOS_BROWSER_PATH.

Un enlace dura 10 minutos y se consume en el navegador que lo abre. Allí el cliente tiene 5 minutos para guardar el PIN. No pidas el enlace ni el PIN por chat.

Si el bot no confirma el envío, la solicitud puede reintentarse después de 90 segundos. Se permiten hasta tres intentos. Solo sirve el último enlace. En Solicitudes se puede consultar el estado o cancelar el envío. Si el bot estuvo apagado más de 10 minutos, pedile al cliente que inicie otra solicitud.
