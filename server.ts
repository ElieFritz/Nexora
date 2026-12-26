import express from "express";
import path from "path";
import dotenv from "dotenv";
import * as footballData from "./server/footballData";
import * as apiFootball from "./server/apiFootball";
import type { Match } from "./src/engine/types";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const DAY = 864e5;

/** Mémorise les réponses réussies pour ménager les quotas et regrouper les appels simultanés. */
const cache = new Map<string, { at: number; value: Promise<any> }>();
function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > DAY / 4) cache.delete(k);
  const hit = cache.get(key);
  if (hit && now - hit.at < ttl) return hit.value;
  const value = load();
  cache.set(key, { at: now, value });
  value.catch(() => cache.delete(key));
  return value;
}

const apiKey = (req: express.Request) =>
  req.get("x-api-key")?.trim() || process.env.API_FOOTBALL_KEY || process.env.RAPIDAPI_KEY || "";

const app = express();
app.use(express.json({ limit: "200kb" }));

app.get("/api/health", (_req, res) => { res.json({ status: "ok" }); });

/** Matchs cotés des prochains jours. Aucune donnée n'est inventée : en cas d'échec, l'erreur remonte. */
app.get("/api/matches", async (req, res) => {
  const key = apiKey(req);
  const days = Math.min(7, Math.max(1, Number(req.query.days) || 1));
  const now = Date.now();
  try {
    let matches: Match[];
    if (key) {
      const dates = Array.from({ length: Math.min(days, 3) }, (_, i) => new Date(now + i * DAY).toISOString().slice(0, 10));
      const settled = await Promise.allSettled(
        dates.map((d) => cached(`af:${key}:${d}`, 10 * 60e3, () => apiFootball.fixtures(key, d))));
      const ok = settled.filter((s) => s.status === "fulfilled");
      if (!ok.length) throw (settled[0] as PromiseRejectedResult).reason;
      matches = ok.flatMap((s) => s.value);
    } else {
      const all = await cached("fd", 30 * 60e3, footballData.fixtures);
      matches = all.filter((m) => Date.parse(m.kickoff) > now && Date.parse(m.kickoff) < now + days * DAY);
    }
    matches = matches
      .filter((m) => m.status !== "scheduled" || Date.parse(m.kickoff) > now)
      .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
    res.json({ source: key ? "API-Football" : "football-data.co.uk", matches });
  } catch (e) {
    console.error("Matchs indisponibles :", e);
    const denied = e instanceof apiFootball.KeyError;
    res.status(denied ? 401 : 502).json({ error: denied ? e.message : "La source des matchs ne répond pas." });
  }
});

/** Scores finaux, pour régler les tickets enregistrés. */
app.post("/api/results", async (req, res) => {
  const ids: string[] = (Array.isArray(req.body?.ids) ? req.body.ids : [])
    .filter((i: unknown): i is string => typeof i === "string").slice(0, 400);
  const key = apiKey(req);
  const fd = ids.filter((i) => i.startsWith("fd:"));
  const af = ids.filter((i) => i.startsWith("af:"));
  const parts = await Promise.allSettled([
    fd.length ? cached(`r:${fd.join()}`, 30 * 60e3, () => footballData.results(fd)) : {},
    af.length && key ? cached(`r:${key}:${af.join()}`, 10 * 60e3, () => apiFootball.results(key, af)) : {},
  ]);
  res.json({ results: Object.assign({}, ...parts.map((p) => (p.status === "fulfilled" ? p.value : {}))) });
});

async function start() {
  if (process.env.NODE_ENV === "production") {
    const dist = path.join(process.cwd(), "dist");
    app.use(express.static(dist));
    app.get("*", (_req, res) => { res.sendFile(path.join(dist, "index.html")); });
  } else {
    const { createServer } = await import("vite");
    app.use((await createServer({ server: { middlewareMode: true }, appType: "spa" })).middlewares);
  }
  app.listen(PORT, "0.0.0.0", () => console.log(`Nexora : http://localhost:${PORT}`));
}

start().catch((e) => {
  console.error(e);
  process.exit(1);
});
