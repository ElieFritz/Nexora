import express from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { ApiError, type SyncMode } from "./server/apiFootball";
import { FootballDataService } from "./server/footballData";
import { isCompetitionKey, type CompetitionKey } from "./src/lib/competitions";
import { PmuService, parisDate } from "./server/pmu";
import { precompressedAssets } from "./server/staticAssets";

dotenv.config();

const PORT = 3000;
const SYNC_MODES: SyncMode[] = ["today", "live", "next"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Clé football configurée côté serveur : elle ne transite jamais par le navigateur. */
function serverFootballKey(): string {
  return (process.env.API_FOOTBALL_KEY || process.env.RAPIDAPI_KEY || process.env.SPORTAPI_KEY || "").trim();
}

// Client Gemini initialisé paresseusement
let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey });
  }
  return geminiClient;
}

// Services partagés : leurs caches servent toutes les requêtes du serveur.
const football = new FootballDataService();
const pmu = new PmuService();

/** Erreurs des fournisseurs football : clé, quota et absence de données ont leur propre message. */
function sendFootballError(res: express.Response, err: unknown) {
  if (err instanceof ApiError && (err.status === 401 || err.status === 429)) {
    return res.status(err.status).json({
      success: false,
      error: err.message,
      details: err.status === 429
        ? "Le quota de votre abonnement est atteint. Il se renouvelle au début de la prochaine période."
        : "Vérifiez que votre clé est active et abonnée à SportAPI ou API-Football sur RapidAPI.",
    });
  }
  if (err instanceof ApiError && (err.status === 400 || err.status === 404)) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
  console.error("Erreur données football:", err);
  return res.status(502).json({
    success: false,
    error: "Erreur lors de la récupération des données football",
    details: err instanceof Error ? err.message : String(err),
  });
}

async function startServer() {
  const app = express();

  // API Health Check
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      engine: "QuantBet Stochastic & PMUC Engine",
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      footballConfigured: Boolean(serverFootballKey())
    });
  });

  // API Téléchargement app.py
  app.get("/api/download/app.py", (_req, res) => {
    const filePath = path.join(process.cwd(), "app.py");
    if (fs.existsSync(filePath)) {
      res.setHeader("Content-Disposition", "attachment; filename=app.py");
      res.setHeader("Content-Type", "text/x-python");
      res.sendFile(filePath);
    } else {
      res.status(404).json({ error: "app.py non trouvé sur le serveur" });
    }
  });

  // API Téléchargement requirements.txt
  app.get("/api/download/requirements.txt", (_req, res) => {
    const filePath = path.join(process.cwd(), "requirements.txt");
    if (fs.existsSync(filePath)) {
      res.setHeader("Content-Disposition", "attachment; filename=requirements.txt");
      res.setHeader("Content-Type", "text/plain");
      res.sendFile(filePath);
    } else {
      res.status(404).json({ error: "requirements.txt non trouvé sur le serveur" });
    }
  });

  // ==============================================================================
  // FOOTBALL : données réelles via API-Football ou SportAPI, selon la clé.
  // Corps de requête minuscule : un parseur limité à 16 Ko suffit.
  // ==============================================================================
  app.post("/api/football/fixtures", express.json({ limit: "16kb" }), async (req, res) => {
    const { apiKey, mode: requestedMode, date, competition: requestedCompetition } = req.body || {};
    const mode: SyncMode = SYNC_MODES.includes(requestedMode) ? requestedMode : "today";
    const competition: CompetitionKey = isCompetitionKey(requestedCompetition) ? requestedCompetition : "featured";
    const keyToUse = (typeof apiKey === "string" ? apiKey.trim() : "") || serverFootballKey();
    const today = typeof date === "string" && ISO_DATE.test(date) ? date : new Date().toISOString().slice(0, 10);

    if (!keyToUse) {
      return res.status(400).json({
        success: false,
        code: "NO_API_KEY",
        error: "Aucune clé API configurée.",
        details: "Ajoutez une clé RapidAPI (SportAPI ou API-Football) ou API-Sports pour analyser les vrais matchs."
      });
    }

    try {
      return res.json(await football.loadMatches(keyToUse, mode, today, competition));
    } catch (err: unknown) {
      return sendFootballError(res, err);
    }
  });

  // Toutes les cotes d'un match (double chance, buts, mi-temps) : 1 requête SportAPI, gardée 6 h.
  app.post("/api/football/event-odds", express.json({ limit: "16kb" }), async (req, res) => {
    const { apiKey, eventId } = req.body || {};
    const id = Number(eventId);
    const keyToUse = (typeof apiKey === "string" ? apiKey.trim() : "") || serverFootballKey();
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: "Identifiant de match invalide." });
    }
    if (!keyToUse) {
      return res.status(400).json({ success: false, code: "NO_API_KEY", error: "Aucune clé API configurée." });
    }
    try {
      return res.json({ success: true, eventId: id, ...(await football.eventOdds(keyToUse, id)) });
    } catch (err: unknown) {
      return sendFootballError(res, err);
    }
  });

  // ==============================================================================
  // PMU : programme du jour et partants avec leurs cotes en direct.
  // ==============================================================================
  app.get("/api/pmu/programme", async (req, res) => {
    const date = typeof req.query.date === "string" && ISO_DATE.test(req.query.date) ? req.query.date : parisDate();
    try {
      return res.json({ date, reunions: await pmu.programme(date) });
    } catch (err: unknown) {
      const status = err instanceof ApiError && err.status === 404 ? 404 : 502;
      return res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/pmu/course", async (req, res) => {
    const date = typeof req.query.date === "string" && ISO_DATE.test(req.query.date) ? req.query.date : null;
    const reunion = Number(req.query.reunion);
    const course = Number(req.query.course);
    if (!date || !Number.isInteger(reunion) || !Number.isInteger(course) || reunion < 1 || course < 1) {
      return res.status(400).json({ error: "Paramètres date, reunion et course requis." });
    }
    try {
      return res.json({ date, reunion, course, partants: await pmu.participants(date, reunion, course) });
    } catch (err: unknown) {
      const status = err instanceof ApiError && err.status === 404 ? 404 : 502;
      return res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // API OCR Capture Bookmaker (BetPawa, 1xBet, PMUC) : seule route qui accepte des images.
  app.post("/api/ocr-betpawa", express.json({ limit: "25mb" }), async (req, res) => {
    try {
      const { imageBase64, mimeType = "image/jpeg" } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: "Image Base64 requise" });
      }

      const client = getGeminiClient();
      if (!client) {
        return res.status(503).json({ error: "OCR indisponible : aucune clé Gemini configurée (GEMINI_API_KEY)." });
      }

      // Appel Gemini Vision multimodal (gemini-3.8-flash)
      const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      const prompt = `Tu es un système de reconnaissance optique (OCR) spécialisé dans les tickets de paris sportifs et les cotes de bookmakers (comme BetPawa, 1xBet, PremierBet, Superbet).
Analyse l'image fournie et extrais tous les matchs détectés avec leurs cotes respectives.
Réponds STRICTEMENT au format JSON valide, sans texte additionnel, avec la structure suivante :
{
  "matches": [
    {
      "homeTeam": "Nom de l'équipe domicile",
      "awayTeam": "Nom de l'équipe extérieur",
      "deltaDiv": 0, // écart de division estimé (-3 à +3)
      "odds1": 1.50, // cote équipe 1
      "oddsN": 3.40, // cote match nul (si disponible, sinon null)
      "odds2": 4.50, // cote équipe 2
      "marketType": "1N2"
    }
  ],
  "extractedText": "Résumé court des données lues"
}`;

      const response = await client.models.generateContent({
        model: "gemini-3.8-flash",
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: cleanBase64
                }
              }
            ]
          }
        ]
      });

      const responseText = response.text || "";
      // Extraire le bloc JSON ; sans JSON exploitable, aucun match n'est inventé.
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          return res.json({ source: "gemini_vision", ...parsed });
        } catch {
          // JSON invalide : on renvoie le texte brut sans match.
        }
      }
      return res.json({ source: "gemini_raw", extractedText: responseText, matches: [] });
    } catch (err: any) {
      console.error("Erreur OCR Gemini:", err);
      return res.status(500).json({
        error: "Échec de l'analyse OCR de l'image",
        details: err?.message || String(err)
      });
    }
  });

  // Configuration Vite pour le développement vs production
  if (process.env.NODE_ENV !== "production") {
    // Import dynamique : Vite n'est jamais chargé par le serveur de production.
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    // Assets fingerprintés : cache immuable et versions précompressées Brotli ou gzip.
    app.use("/assets", precompressedAssets(path.join(distPath, "assets")));
    app.use(express.static(distPath, { index: false }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Serveur QuantBet démarré sur http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Erreur critique lors du démarrage du serveur:", err);
  process.exit(1);
});
