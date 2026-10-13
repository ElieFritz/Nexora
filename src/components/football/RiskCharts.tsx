import React, { memo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { BarPoint, PieSlice } from "./RiskDashboard";

const TOOLTIP_STYLE = { backgroundColor: "#0f172a", borderColor: "#334155", fontSize: "11px" };

const RiskCharts = memo(function RiskCharts({ pieData, barData }: { pieData: PieSlice[]; barData: BarPoint[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-2">
      <div className="md:col-span-6 bg-slate-950 p-4 rounded-xl border border-slate-800">
        <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-2">Ventilation du Portefeuille (FCFA)</h4>
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pieData} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={3} dataKey="value">
                {pieData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(val: unknown) => [`${Number(val).toLocaleString("fr-FR")} FCFA`, "Montant"]}
              />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="md:col-span-6 bg-slate-950 p-4 rounded-xl border border-slate-800">
        <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-2">
          Mises vs Profit Net Potentiel par Ticket (FCFA)
        </h4>
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={barData} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="name" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={11} tickLine={false} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`${Number(val).toLocaleString("fr-FR")} FCFA`]} />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Bar dataKey="mise" fill="#38bdf8" name="Mise Allouée" radius={[3, 3, 0, 0]} />
              <Bar dataKey="gainNet" fill="#10b981" name="Profit Net Espéré" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
});

export default RiskCharts;
