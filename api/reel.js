// api/reel.js
// Saca el vídeo MP4 de un reel de Instagram a partir de su código
// (el trozo que va después de /reel/ en el enlace).
//
//   /api/reel?code=XXXX          -> manda al navegador directamente al vídeo
//   /api/reel?code=XXXX&proxy=1  -> el mismo vídeo, pero pasando por este servidor (plan B)
//   /api/reel?code=XXXX&info=1   -> datos en JSON, para comprobar el enlace desde el panel

import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

// Guardamos el resultado un rato para no preguntar a Instagram en cada petición.
const cache = new Map();
const DURACION_CACHE = 20 * 60 * 1000;

function limpiar(texto) {
  return texto
    .replace(/\\+\//g, "/")
    .replace(/\\+u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

function sacarVideo(html) {
  const m = html.match(/video_url\\*"\s*:\s*\\*"(.*?)\\*"/);
  if (!m) return null;
  const url = limpiar(m[1]);
  return url.startsWith("https://") ? url : null;
}

function sacarMedidas(html) {
  const bloque = html.match(/dimensions\\*"\s*:\s*\{([^}]*)\}/);
  if (!bloque) return { ancho: null, alto: null };
  const alto = bloque[1].match(/height\\*"\s*:\s*(\d+)/);
  const ancho = bloque[1].match(/width\\*"\s*:\s*(\d+)/);
  return {
    ancho: ancho ? Number(ancho[1]) : null,
    alto: alto ? Number(alto[1]) : null
  };
}

// Lee la página pública que Instagram da para insertar el reel en otras webs.
async function buscarReel(codigo) {

  const guardado = cache.get(codigo);
  if (guardado && guardado.caduca > Date.now()) return guardado;

  const rutas = [
    "reel/" + codigo + "/embed/",
    "p/" + codigo + "/embed/captioned/"
  ];

  const fallos = [];

  for (const ruta of rutas) {

    try {

      const r = await fetch("https://www.instagram.com/" + ruta, {
        headers: {
          "User-Agent": UA,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
          "Sec-Fetch-Dest": "iframe",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Site": "cross-site",
          "Upgrade-Insecure-Requests": "1"
        },
        signal: AbortSignal.timeout(8000)
      });

      const html = await r.text();
      const video = sacarVideo(html);

      if (video) {
        const datos = {
          video,
          ...sacarMedidas(html),
          caduca: Date.now() + DURACION_CACHE
        };
        cache.set(codigo, datos);
        return datos;
      }

      fallos.push(ruta + " -> " + r.status + " sin vídeo");

    } catch (err) {

      fallos.push(ruta + " -> " + err.message);

    }

  }

  throw new Error("Instagram no ha dado el vídeo (" + fallos.join(" | ") + ")");

}

// Plan B: el vídeo pasa por aquí en vez de ir directo a Instagram.
async function enviarPorAqui(req, res, codigo, video) {

  const cabeceras = { "User-Agent": UA };
  if (req.headers.range) cabeceras.Range = req.headers.range;

  let r;

  try {
    r = await fetch(video, { headers: cabeceras });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err.message });
  }

  // Si el enlace de Instagram ha caducado, la próxima vez se pide uno nuevo.
  if (r.status === 403 || r.status === 410) cache.delete(codigo);

  res.statusCode = r.status;

  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = r.headers.get(h);
    if (v) res.setHeader(h, v);
  }

  res.setHeader("Cache-Control", "no-store");

  if (!r.body) return res.end();

  try {
    await pipeline(Readable.fromWeb(r.body), res);
  } catch (err) {
    // El navegador corta descargas a medias cuando salta o pausa: es normal.
  }

}

export default async function handler(req, res) {

  const codigo = String(req.query.code || "");

  if (!/^[A-Za-z0-9_-]{5,60}$/.test(codigo)) {
    return res.status(400).json({ ok: false, error: "Código de reel no válido" });
  }

  let datos;

  try {
    datos = await buscarReel(codigo);
  } catch (err) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ ok: false, error: err.message });
  }

  if (req.query.info) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, ancho: datos.ancho, alto: datos.alto });
  }

  if (req.query.proxy) {
    return enviarPorAqui(req, res, codigo, datos.video);
  }

  res.writeHead(302, {
    "Location": datos.video,
    "Cache-Control": "public, max-age=0, s-maxage=900",
    "Referrer-Policy": "no-referrer"
  });

  res.end();

}
