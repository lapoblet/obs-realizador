// api/live.js
// Dice si el canal está en directo en YouTube y cuál es el vídeo.
// La respuesta se guarda un rato para que, aunque alguien recargue o llame
// a esta dirección muchas veces, no se gaste la cuota diaria de YouTube.

const CANAL = "UCLKpB5WGbfi1GH2zMNzx4DA";

// Si está en directo, el vídeo no cambia en horas: se guarda 10 minutos.
// Si no lo está, se vuelve a mirar cada minuto (para notar pronto cuando empieza).
const GUARDAR_SI_DIRECTO = 10 * 60;
const GUARDAR_SI_NO_DIRECTO = 60;

let ultimo = null;   // { datos, caduca }

export default async function handler(req, res) {

  if (ultimo && ultimo.caduca > Date.now()) {
    return responder(res, ultimo.datos);
  }

  const API_KEY = process.env.YOUTUBE_API_KEY;

  try {

    const searchResponse = await fetch(
      `https://www.googleapis.com/youtube/v3/search` +
      `?part=snippet` +
      `&channelId=${CANAL}` +
      `&eventType=live` +
      `&type=video` +
      `&maxResults=1` +
      `&key=${API_KEY}`
    );

    const searchData =
      await searchResponse.json();

    // Si YouTube da error (por ejemplo, cuota agotada), no se guarda nada
    if (!searchResponse.ok || searchData.error) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ live: false });
    }

    const datos =
      (!searchData.items || searchData.items.length === 0)
        ? { live: false }
        : { live: true, videoId: searchData.items[0].id.videoId };

    const segundos = datos.live ? GUARDAR_SI_DIRECTO : GUARDAR_SI_NO_DIRECTO;

    ultimo = { datos, caduca: Date.now() + segundos * 1000 };

    return responder(res, datos);

  } catch (err) {

    // No se devuelven detalles internos del error
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "No se ha podido consultar YouTube" });

  }

}

function responder(res, datos) {

  const segundos = datos.live ? GUARDAR_SI_DIRECTO : GUARDAR_SI_NO_DIRECTO;

  // También lo guarda la red de Vercel, así muchas visitas seguidas no llegan a YouTube
  res.setHeader("Cache-Control", `public, max-age=0, s-maxage=${segundos}, stale-while-revalidate=30`);

  return res.status(200).json(datos);

}
