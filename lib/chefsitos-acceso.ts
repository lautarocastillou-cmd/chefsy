// ─────────────────────────────────────────────────────
// lib/chefsitos-acceso.ts
// Interruptor de desarrollo de Chefsitos.
//
// Mientras el programa está en pruebas, el botón de la carta, sus APIs y la
// acreditación automática de puntos quedan reservados a sesiones ADMIN.
// Para abrirlo al público, esta es la única función que hay que cambiar
// (devolver true) o eliminar las comprobaciones que la usan.
// ─────────────────────────────────────────────────────

import { obtenerSesion } from '@/lib/auth-server'

/** ¿La sesión staff actual es de un administrador? */
export async function chefsitosHabilitadoParaSesion(): Promise<boolean> {
  try {
    const sesion = await obtenerSesion()
    return sesion?.rol === 'admin'
  } catch {
    return false
  }
}
