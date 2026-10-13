import React, { memo } from "react";
import { Sparkles } from "lucide-react";
import { RULES, type Ticket } from "../../utils/betting";

export const TicketsSection = memo(function TicketsSection({ tickets }: { tickets: Ticket[] }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
          <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Section 1 : Tickets Combinés Filtrés (3 Sélections Max par Ticket)
          </h3>
        </div>
        <span className="text-xs text-slate-400 font-mono">
          Filtre E(V) &gt; +{RULES.minRetainedEv * 100}% et probabilité ≥ {RULES.minRetainedProb * 100}%
        </span>
      </div>

      {tickets.length === 0 ? (
        <div className="p-6 rounded-xl bg-slate-900 border border-slate-800 text-center text-slate-400 text-xs">
          Aucun ticket combiné : moins de deux sélections franchissent le filtre de valeur aujourd'hui.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tickets.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} />
          ))}
        </div>
      )}
    </div>
  );
});

const TicketCard: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  return (
    <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 rounded-xl p-4 shadow-md hover:border-slate-700 transition space-y-3">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div>
          <h4 className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {ticket.title}
          </h4>
          <span className="text-[10px] text-slate-400">{ticket.selections.length} sélections qualifiées</span>
        </div>
        {ticket.playable ? (
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-950 text-emerald-400 text-[11px] font-bold border border-emerald-800">
            Qualifié E(V)
          </span>
        ) : (
          <span className="px-2.5 py-0.5 rounded-full bg-amber-950 text-amber-400 text-[11px] font-bold border border-amber-800">
            Mise Kelly &lt; {RULES.stakeUnit} FCFA
          </span>
        )}
      </div>

      <div className="space-y-2">
        {ticket.selections.map((sel) => (
          <div
            key={`${sel.fixtureId}-${sel.key}`}
            className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/80 flex items-center justify-between text-xs"
          >
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-200">{sel.matchLabel}</div>
              <div className="inline-block px-2 py-0.5 rounded bg-emerald-900/60 border border-emerald-700/60 text-emerald-300 text-[11px] font-bold">
                {sel.label}
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono font-bold text-sky-400 text-sm">@{sel.odds.toFixed(2)}</div>
              <div className="text-[10px] text-slate-400">{(sel.prob * 100).toFixed(1)}% prob</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-800/80 font-mono text-center">
        <Metric label="Cote Cumulée" value={ticket.cumOdds.toFixed(2)} color="text-amber-400" />
        <Metric label="Prob. Conjointe" value={`${(ticket.jointProb * 100).toFixed(1)}%`} color="text-emerald-400" />
        <Metric label="Espérance E(V)" value={`+${(ticket.evGlobal * 100).toFixed(1)}%`} color="text-emerald-400" />
        <Metric
          label="Mise Kelly"
          value={ticket.playable ? `${ticket.stake.toLocaleString("fr-FR")} F` : "—"}
          color="text-sky-400"
        />
      </div>

      <div className="pt-2 text-center text-xs text-slate-300">
        {ticket.playable ? (
          <>
            Gain Potentiel Brut :{" "}
            <strong className="text-emerald-400 font-mono">
              {Math.round(ticket.potentialWin).toLocaleString("fr-FR")} FCFA
            </strong>{" "}
            <span className="text-[11px] text-slate-500">
              (Profit Net : +{Math.round(ticket.potentialWin - ticket.stake).toLocaleString("fr-FR")} FCFA)
            </span>
          </>
        ) : (
          <span className="text-[11px] text-amber-300/80">
            La mise Kelly est inférieure à {RULES.stakeUnit} FCFA avec ce capital : le ticket n'est pas surmisé.
          </span>
        )}
      </div>
    </div>
  );
};

function Metric({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
      <span className="text-[10px] text-slate-400 block">{label}</span>
      <span className={`text-xs font-bold ${color}`}>{value}</span>
    </div>
  );
}
