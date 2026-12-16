// Renderiza una composición de Remotion usando una carpeta temporal dentro
// del proyecto. En Windows, el antivirus a veces bloquea al ffmpeg de Remotion
// cuando escribe en %TEMP% y el render termina con "Permission denied" al
// unir los cuadros. Con TEMP apuntando a out/.remotion-tmp eso no pasa.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temporal = join(raiz, 'out', '.remotion-tmp')
mkdirSync(temporal, { recursive: true })

const [id, salida, ...extra] = process.argv.slice(2)
if (!id || !salida) {
  console.error('Uso: node motion/render.mjs <Composición> <salida.mp4> [flags]')
  process.exit(1)
}

// Se ejecuta el CLI con node directamente: evita el .cmd de Windows, que
// Node no puede lanzar sin shell.
const cli = join(raiz, 'node_modules', '@remotion', 'cli', 'remotion-cli.js')
const args = [
  cli,
  'render',
  'motion/index.tsx',
  id,
  salida,
  '--public-dir=motion/assets',
  '--crf=16',
  '--concurrency=4',
  '--disallow-parallel-encoding',
  ...extra,
]

const hijo = spawn(process.execPath, args, {
  cwd: raiz,
  stdio: 'inherit',
  env: { ...process.env, TEMP: temporal, TMP: temporal, TMPDIR: temporal },
})

hijo.on('close', (codigo) => process.exit(codigo ?? 1))
