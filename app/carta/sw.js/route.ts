// ─────────────────────────────────────────────────────
// app/carta/sw.js/route.ts
// Service Worker exclusivo con alcance `/carta`.
// Permite ver la Carta Digital sin conexión (HTML, estilos,
// fuentes e imágenes WebP) sin interferir con el resto de Chefsy.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'

export const dynamic = 'force-static'

const SW_SCRIPT = `/* Chefsy Carta Digital — Service Worker (scope: /carta) */
const SHELL_CACHE = 'chefsy-carta-shell-v2';
const IMAGES_CACHE = 'chefsy-carta-images-v2';
const VALID_CACHES = new Set([SHELL_CACHE, IMAGES_CACHE]);

function esRespuestaImagenValida(res) {
  if (!res || !res.ok || res.type === 'opaque') return false;
  const ct = (res.headers && res.headers.get('content-type')) || '';
  return ct.toLowerCase().startsWith('image/');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // Solo el logo: el HTML de /carta lo guarda el handler de navegación en
      // la primera visita. Pedirlo acá rendereaba la página dos veces por visita nueva.
      .then((cache) => cache.addAll(['/logo.jpg']).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('chefsy-carta-') && !VALID_CACHES.has(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function cachearImagen(cache, url) {
  try {
    const yaExiste = await cache.match(url);
    if (yaExiste && esRespuestaImagenValida(yaExiste)) return;
    if (yaExiste) await cache.delete(url);
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (esRespuestaImagenValida(res)) {
      await cache.put(url, res.clone());
    }
  } catch {
    // Si falla una imagen por red inestable, no cachear nunca respuestas rotas u opacas
  }
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'SYNC_CARTA_ASSETS' || !Array.isArray(data.urls)) return;

  const normalizarLista = (arr) =>
    arr
      .filter((u) => typeof u === 'string' && u.length > 0)
      .map((u) => {
        try {
          return new URL(u, self.location.origin).href;
        } catch {
          return '';
        }
      })
      .filter(Boolean);

  const urlsPrecargar = normalizarLista(data.urls);
  const urlsRetener = Array.isArray(data.urlsRetener)
    ? normalizarLista(data.urlsRetener)
    : urlsPrecargar;
  const setRetener = new Set(urlsRetener);
  const soloLimpiar = Boolean(data.soloLimpiar);

  event.waitUntil(
    (async () => {
      const cache = await caches.open(IMAGES_CACHE);

      // Si no está en 2G / Ahorro de datos, pre-descargamos en lotes chicos de a 2
      // para no competir con la descarga de la hoja principal (LCP).
      if (!soloLimpiar) {
        for (let i = 0; i < urlsPrecargar.length; i += 2) {
          const lote = urlsPrecargar.slice(i, i + 2);
          await Promise.all(lote.map((url) => cachearImagen(cache, url)));
        }
      }

      // Limpiar imágenes viejas (WebP o fallback JPG) que ya no están en la carta
      const existentes = await cache.keys();
      await Promise.all(
        existentes
          .filter((req) => {
            try {
              const sinQuery = new URL(req.url);
              sinQuery.search = '';
              return !setRetener.has(req.url) && !setRetener.has(sinQuery.href);
            } catch {
              return !setRetener.has(req.url);
            }
          })
          .map((req) => cache.delete(req))
      );
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const esMismoOrigen = url.origin === self.location.origin;

  // Nunca cachear endpoints de API
  if (esMismoOrigen && url.pathname.startsWith('/api/')) return;

  // 1. Navegación a /carta: Network-First con respaldo offline
  if (request.mode === 'navigate' && esMismoOrigen && url.pathname === '/carta') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            cache.put('/carta', networkRes.clone());
          }
          return networkRes;
        } catch {
          const cached = (await cache.match('/carta')) || (await cache.match(request));
          if (cached) return cached;
          return new Response(
            '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión | Carta Chefsy</title><body style="font-family:system-ui,sans-serif;background:#efede8;color:#1c1917;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center"><div><h1 style="font-size:20px;margin:0 0 8px">Sin conexión a internet</h1><p style="font-size:14px;color:#57534e;margin:0">Conectate una vez para guardar la carta en tu teléfono.</p></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // 2. Assets estáticos de Next.js (JS, CSS, fuentes de /carta) y logo: Cache-First
  if (
    esMismoOrigen &&
    (url.pathname.startsWith('/_next/static/') || url.pathname === '/logo.jpg')
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch {
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // 3. Imágenes de las láminas de la carta (Supabase Storage u origen local): Cache-First
  const esImagenCarta =
    request.destination === 'image' ||
    url.pathname.includes('/storage/v1/object/public/images/');

  if (esImagenCarta) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(IMAGES_CACHE);
        const cached = (await cache.match(request)) || (await cache.match(request.url));
        if (cached && esRespuestaImagenValida(cached)) {
          return cached;
        }
        if (cached) {
          await cache.delete(request).catch(() => undefined);
          await cache.delete(request.url).catch(() => undefined);
        }
        try {
          // Intentar primero CORS limpio para poder validar status 200 y content-type image/*
          const corsRes = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
          if (esRespuestaImagenValida(corsRes)) {
            cache.put(request.url, corsRes.clone()).catch(() => undefined);
            return corsRes;
          }
          // Si devolvió error HTTP real, no cachear y devolver la respuesta
          return corsRes;
        } catch {
          try {
            // Respaldo para hosts sin CORS: mostrar sin cachear respuestas opacas
            return await fetch(request);
          } catch {
            return Response.error();
          }
        }
      })()
    );
  }
});
`

export function GET() {
  return new NextResponse(SW_SCRIPT, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/carta',
    },
  })
}
