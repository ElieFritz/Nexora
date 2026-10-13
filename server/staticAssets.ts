import fs from "node:fs";
import path from "node:path";
import type { RequestHandler } from "express";

const MIME: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
};
const ENCODINGS: Array<[string, string]> = [
  ["br", ".br"],
  ["gzip", ".gz"],
];

/**
 * Sert les assets fingerprintés de Vite avec un cache immuable d'un an, et leur version
 * précompressée (Brotli, sinon gzip) quand le navigateur l'accepte. Les fichiers
 * compressés sont produits au build par `scripts/precompress.mjs` et indexés une fois
 * au démarrage, sans accès disque par requête pour les rechercher.
 */
export function precompressedAssets(root: string): RequestHandler {
  const available = new Set<string>();
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else available.add(full);
    }
  };
  walk(root);
  const resolvedRoot = path.resolve(root);

  return (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let relative: string;
    try {
      relative = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const file = path.resolve(resolvedRoot, `.${relative}`);
    if (!file.startsWith(resolvedRoot + path.sep) || !available.has(file)) return next();

    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Vary", "Accept-Encoding");
    const accepted = String(req.headers["accept-encoding"] ?? "");
    const type = MIME[path.extname(file)];
    for (const [encoding, extension] of ENCODINGS) {
      if (accepted.includes(encoding) && available.has(file + extension)) {
        res.setHeader("Content-Encoding", encoding);
        if (type) res.setHeader("Content-Type", type);
        return res.sendFile(file + extension);
      }
    }
    if (type) res.setHeader("Content-Type", type);
    return res.sendFile(file);
  };
}
