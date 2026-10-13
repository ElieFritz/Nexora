// Précompresse les assets du build Vite en Brotli et gzip, une fois pour toutes.
// Le serveur les sert directement, sans compression à la volée.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = process.argv[2] ?? "dist/assets";
const EXTENSIONS = new Set([".js", ".css", ".svg", ".json", ".html"]);
const MIN_SIZE = 1024;

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else yield full;
  }
}

let original = 0;
let brotli = 0;
for (const file of files(root)) {
  if (!EXTENSIONS.has(extname(file)) || statSync(file).size < MIN_SIZE) continue;
  const data = readFileSync(file);
  const br = brotliCompressSync(data, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length },
  });
  const gz = gzipSync(data, { level: 9 });
  if (br.length < data.length) writeFileSync(`${file}.br`, br);
  if (gz.length < data.length) writeFileSync(`${file}.gz`, gz);
  original += data.length;
  brotli += Math.min(br.length, data.length);
}
console.log(`précompression : ${(original / 1024).toFixed(0)} Ko -> ${(brotli / 1024).toFixed(0)} Ko en Brotli`);
