// api/reel.js
// Plan B para los reels de Instagram.
// Normalmente el panel y OBS abren el vídeo directamente desde Instagram.
// Si eso falla, lo piden aquí y el vídeo pasa por este servidor:
//
//   /api/reel?url=<enlace del vídeo de Instagram>

import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

// Solo se aceptan vídeos de los servidores de Instagram / Facebook.
function permitido(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" &&
      (u.hostname.endsWith(".cdninstagram.com") || u.hostname.endsWith(".fbcdn.net"));
  } catch (err) {
    return false;
  }
}

export default async function handler(req, res) {

  const video = String(req.query.url || "");

  if (!permitido(video)) {
    return res.status(400).json({ ok: false, error: "Enlace de vídeo no permitido" });
  }

  const cabeceras = { "User-Agent": UA };
  if (req.headers.range) cabeceras.Range = req.headers.range;

  let r;

  try {
    r = await fetch(video, { headers: cabeceras });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err.message });
  }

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
