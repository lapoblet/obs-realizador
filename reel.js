// api/reel.js
// Plan B para los reels de Instagram.
// Normalmente el panel y OBS abren el vídeo directamente desde Instagram.
// Si eso falla, lo piden aquí y el vídeo pasa por este servidor:
//
//   /api/reel?url=<enlace del vídeo de Instagram>
//
// Solo atiende a tu propia web (panel y OBS), para que nadie la use
// como "puente" gratis para descargar vídeos gastando tu cuota de Vercel.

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

// ¿La petición viene de una página de esta misma web?
function deMiWeb(req) {
  if (req.headers["sec-fetch-site"] === "same-origin") return true;
  try {
    return new URL(req.headers["referer"] || "").host === req.headers["host"];
  } catch (err) {
    return false;
  }
}

export default async function handler(req, res) {

  res.setHeader("Cache-Control", "no-store");

  if (!deMiWeb(req)) {
    return res.status(403).json({ ok: false, error: "Solo para el panel y OBS" });
  }

  let video = String(req.query.url || "");

  if (!permitido(video)) {
    return res.status(400).json({ ok: false, error: "Enlace de vídeo no permitido" });
  }

  const cabeceras = { "User-Agent": UA };
  if (req.headers.range) cabeceras.Range = req.headers.range;

  let r;

  try {

    // Las redirecciones se siguen a mano y solo si van a Instagram / Facebook
    for (let saltos = 0; ; saltos++) {

      r = await fetch(video, { headers: cabeceras, redirect: "manual" });

      if (r.status < 300 || r.status >= 400) break;

      const destino = new URL(r.headers.get("location") || "", video).toString();

      if (saltos >= 3 || !permitido(destino)) {
        return res.status(502).json({ ok: false, error: "Redirección no permitida" });
      }

      video = destino;

    }

  } catch (err) {
    return res.status(502).json({ ok: false, error: "No se ha podido descargar el vídeo" });
  }

  res.statusCode = r.status;

  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = r.headers.get(h);
    if (v) res.setHeader(h, v);
  }

  if (!r.body) return res.end();

  try {
    await pipeline(Readable.fromWeb(r.body), res);
  } catch (err) {
    // El navegador corta descargas a medias cuando salta o pausa: es normal.
  }

}
