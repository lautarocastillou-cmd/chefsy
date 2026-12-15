import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { endpoint } from './respuesta.mjs'

const consola = createInterface({input:process.stdin, output:process.stdout})
try {
  const direccion = await consola.question('URL de tu servidor Chefsy (Enter para http://localhost:3000) > ')
  const { origin } = endpoint(direccion.trim() || 'http://localhost:3000')
  const contenido = 'CHEFSITOS_URL=' + origin + '\nCHEFSITOS_BOT_TOKEN=' + randomBytes(32).toString('hex') + '\n'
  await writeFile(new URL('.env', import.meta.url), contenido, { flag:'wx', mode:0o600 })
  console.log('Archivo .env creado. Configurá CHEFSITOS_BOT_TOKEN en el servidor y reinicialo antes de abrir Iniciar.cmd otra vez.')
} catch (err) {
  console.error(err.code==='EEXIST' ? 'Ya existe .env. No se modificó.' : 'No se creó .env. Revisá la URL y los permisos de escritura.')
  process.exitCode = 1
} finally {
  consola.close()
}
