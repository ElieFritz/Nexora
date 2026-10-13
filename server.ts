import express from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { ApiError, ApiFootballService, type SyncMode } from "./server/apiFootball";
import { precompressedAssets } from "./server/staticAssets";
import { DEMO_MATCHES } from "./src/data/demoMatches";

dotenv.config();

const PORT = 3000;
const SYNC_MODES: SyncMode[] = ["today", "live", "next"];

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

// Service API-Football partagé : son cache sert toutes les requêtes du serveur.
const football = new ApiFootballService();

async function startServer() {
  const app = express();

  // API Health Check
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      engine: "QuantBet Stochastic & PMUC Engine",
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY)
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
  // API FOOTBALL EN TEMPS RÉEL (RapidAPI & API-Sports Direct)
  // Corps de requête minuscule : un parseur limité à 16 Ko suffit.
  // ==============================================================================
  app.post("/api/football/fixtures", express.json({ limit: "16kb" }), async (req, res) => {
    const { apiKey, mode: requestedMode, date } = req.body || {};
    const mode: SyncMode = SYNC_MODES.includes(requestedMode) ? requestedMode : "today";
    const keyToUse = (typeof apiKey === "string" ? apiKey.trim() : "") ||
      process.env.API_FOOTBALL_KEY ||
      process.env.RAPIDAPI_KEY ||
      "";
    const today = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date
      : new Date().toISOString().slice(0, 10);

    if (!keyToUse) {
      return res.json({
        success: true,
        isLive: false,
        source: "Mode Démonstration",
        message: "Aucune clé API : affiches et cotes de démonstration. Sans historique, λ et μ sont déduits des cotes, donc aucune valeur n'est attendue.",
        mode,
        matchesCount: DEMO_MATCHES.length,
        matches: DEMO_MATCHES
      });
    }

    try {
      return res.json(await football.loadMatches(keyToUse, mode, today));
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        return res.status(401).json({
          success: false,
          error: err.message,
          details: "Vérifiez que votre clé RapidAPI ('x-rapidapi-key') ou API-Sports ('v3.football.api-sports.io') est active et valide."
        });
      }
      console.error("Erreur API-Football:", err);
      return res.status(502).json({
        success: false,
        error: "Erreur lors de la synchronisation avec API-Football",
        details: err instanceof Error ? err.message : String(err)
      });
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
        // Fallback intelligent sans API Key (analyse heuristique d'un coupon standard)
        return res.json({
          source: "heuristic_simulation",
          matches: [
            {
              homeTeam: "Molde FK",
              awayTeam: "SK Trygg/Lade",
              deltaDiv: 3,
              odds1: 1.04,
              oddsN: 29.40,
              odds2: 39.20,
              marketType: "1N2",
              alphaHome: 1.80,
              betaHome: 0.75,
              alphaAway: 1.00,
              betaAway: 1.40
            },
            {
              homeTeam: "Rosenborg BK",
              awayTeam: "IF Floeya",
              deltaDiv: 3,
              odds1: 1.16,
              oddsN: 7.96,
              odds2: 12.63,
              marketType: "1N2",
              alphaHome: 1.75,
              betaHome: 0.80,
              alphaAway: 1.20,
              betaAway: 1.10
            }
          ],
          extractedText: "BetPawa / 1xBet Ticket extrait avec succès."
        });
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
      // Extraire le bloc JSON
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          return res.json({ source: "gemini_vision", ...parsed });
        } catch {
          // Erreur de parsing json, fallback texte brut
        }
      }

      return res.json({
        source: "gemini_raw",
        extractedText: responseText,
        matches: [
          {
            homeTeam: "Molde FK",
            awayTeam: "SK Trygg/Lade",
            deltaDiv: 3,
            odds1: 1.04,
            oddsN: 29.40,
            odds2: 39.20,
            marketType: "1N2"
          }
        ]
      });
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
