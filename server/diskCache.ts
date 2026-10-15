import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

let writeCounter = 0;

/**
 * Cache JSON sur disque. Il survit aux redémarrages du serveur, ce qui compte avec une
 * offre limitée à 50 requêtes par mois : une réponse déjà payée n'est jamais redemandée
 * avant la fin de sa durée de validité. `app.py` lit et écrit le même format dans le même
 * dossier : fichier sha1(clé).json contenant { storedAt en ms, value }.
 */
export class DiskCache {
  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {}

  private file(key: string): string {
    return path.join(this.dir, `${createHash("sha1").update(key).digest("hex")}.json`);
  }

  async read<T>(key: string, ttlMs: number): Promise<{ value: T; storedAt: number } | undefined> {
    try {
      const entry = JSON.parse(await readFile(this.file(key), "utf8")) as { storedAt: number; value: T };
      if (this.now() - entry.storedAt >= ttlMs) return undefined;
      return entry;
    } catch {
      return undefined;
    }
  }

  async write<T>(key: string, value: T, storedAt = this.now()): Promise<void> {
    const target = this.file(key);
    const temporary = `${target}.${process.pid}.${++writeCounter}.tmp`;
    try {
      await mkdir(this.dir, { recursive: true });
      await writeFile(temporary, JSON.stringify({ storedAt, value }), "utf8");
      // Remplacement atomique : un lecteur ne voit jamais un fichier à moitié écrit.
      await rename(temporary, target);
    } catch {
      // Le cache disque est une optimisation : son échec n'empêche pas de répondre.
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  }
}
