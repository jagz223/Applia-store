import type { Express } from "express";

/**
 * Proxy de imágenes de Firebase Storage para el recortador del admin.
 * El bucket no envía cabeceras CORS, así que el canvas no puede leer la foto directo;
 * servirla desde el mismo origen lo permite. Solo acepta URLs de Firebase/Google Storage.
 */
const ALLOWED_HOSTS = new Set(["firebasestorage.googleapis.com", "storage.googleapis.com"]);
const MAX_BYTES = 30 * 1024 * 1024;

export function isProxyableImageUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

export function registerImageProxyRoutes(app: Express) {
  app.get("/api/image-proxy", async (req, res) => {
    const url = isProxyableImageUrl(String(req.query.url ?? ""));
    if (!url) return res.status(400).json({ message: "URL de imagen no permitida." });
    try {
      const upstream = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
      if (!upstream.ok) return res.status(upstream.status === 404 ? 404 : 502).end();
      const type = upstream.headers.get("content-type") ?? "";
      if (!type.startsWith("image/")) return res.status(415).json({ message: "No es una imagen." });
      const len = Number(upstream.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) return res.status(413).end();
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > MAX_BYTES) return res.status(413).end();
      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.end(buf);
    } catch {
      return res.status(502).json({ message: "No se pudo obtener la imagen." });
    }
  });
}
