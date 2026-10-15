import React, { useState } from "react";
import { Check, Copy, Download, Terminal } from "lucide-react";
import { Card, CardHeader, PageHeader, cx } from "./ui";

const STEPS: Array<{ title: string; code: string; note?: string }> = [
  { title: "Installer les dépendances", code: "pip install -r requirements.txt" },
  {
    title: "Ajouter votre clé API",
    code: "RAPIDAPI_KEY=votre_clé",
    note: "Dans un fichier .env placé à côté d'app.py, ou collez la clé dans la barre latérale de l'application. Sans clé, aucune donnée n'est affichée.",
  },
  { title: "Démarrer l'application", code: "streamlit run app.py" },
];

/** Version Python : télécharger deux fichiers, ajouter la clé API et lancer l'application. */
export const PythonTab: React.FC = () => (
  <div className="space-y-6">
    <PageHeader
      title="Version Python"
      subtitle="L'analyse football dans un seul fichier, à lancer sur votre ordinateur avec Streamlit. Mêmes données réelles et mêmes calculs que cette application web."
    />

    <Card className="p-4 sm:p-5">
      <CardHeader icon={Download} title="Télécharger les fichiers" subtitle="Placez-les dans un même dossier." />
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <a
          href="/api/download/app.py"
          download="app.py"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-medium text-on-brand hover:bg-brand-hover"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Télécharger app.py
        </a>
        <a
          href="/api/download/requirements.txt"
          download="requirements.txt"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Télécharger requirements.txt
        </a>
      </div>
    </Card>

    <Card className="p-4 sm:p-5">
      <CardHeader icon={Terminal} title="Lancer l'application" subtitle="Python 3.10 ou plus récent. Ouvrez un terminal dans le dossier des fichiers." />
      <ol className="mt-4 space-y-4">
        {STEPS.map((step, i) => (
          <li key={step.code} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-text">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">{step.title}</p>
              <CodeLine code={step.code} />
              {step.note && <p className="mt-1.5 text-xs text-ink-3">{step.note}</p>}
            </div>
          </li>
        ))}
        <li className="flex gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-text">
            {STEPS.length + 1}
          </span>
          <p className="pt-1 text-sm text-ink-2">
            Streamlit ouvre l'application dans votre navigateur, à l'adresse <span className="font-mono text-ink">http://localhost:8501</span>.
          </p>
        </li>
      </ol>
    </Card>
  </div>
);

function CodeLine({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-surface-2 py-1.5 pl-3 pr-1.5">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-sm text-ink">{code}</code>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copied ? "Commande copiée" : `Copier la commande ${code}`}
        className={cx(
          "flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium",
          copied ? "text-good-text" : "text-ink-2 hover:bg-surface hover:text-ink",
        )}
      >
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {copied ? "Copié" : "Copier"}
      </button>
    </div>
  );
}
