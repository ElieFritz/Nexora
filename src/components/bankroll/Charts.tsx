import React, { memo, useMemo } from "react";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { MonteCarloSummary } from "../../types";
import { formatCompact, formatFcfa, formatInteger, formatPct } from "../../lib/format";

/*
 * Graphiques de la simulation. Règles appliquées : une seule teinte de série (bleu, validée
 * daltonisme et contraste), traits de 2 px, grille en filets pleins discrets, aucune double
 * échelle, info-bulle qui suit le curseur, et un tableau équivalent pour chaque graphique.
 */

const AXIS_TICK = { fill: "var(--ink-3)", fontSize: 12 };
const SAMPLE_PATHS = 4;

export interface FanPoint {
  step: number;
  median: number;
  p5: number;
  p95: number;
  band: [number, number];
  [sample: string]: number | [number, number];
}

export function buildFanData(result: MonteCarloSummary): FanPoint[] {
  return result.percentileMedianPath.map((median, step) => {
    const point: FanPoint = {
      step,
      median,
      p5: result.percentileP5Path[step],
      p95: result.percentileP95Path[step],
      band: [result.percentileP5Path[step], result.percentileP95Path[step]],
    };
    for (let s = 0; s < SAMPLE_PATHS; s++) point[`s${s}`] = result.trajectoriesSample[s]?.[step] ?? median;
    return point;
  });
}

function FanTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: FanPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-sm shadow-card">
      <p className="text-xs text-ink-3">Après {point.step} paris</p>
      <p className="mt-1 flex items-center gap-2">
        <span className="h-0.5 w-3 rounded bg-series-1" aria-hidden="true" />
        <strong className="font-semibold text-ink">{formatFcfa(point.median)}</strong>
        <span className="text-ink-3">scénario médian</span>
      </p>
      <p className="mt-0.5 flex items-center gap-2">
        <span className="h-2.5 w-3 rounded-sm bg-series-1/20" aria-hidden="true" />
        <span className="text-ink">
          {formatFcfa(point.p5)} à {formatFcfa(point.p95)}
        </span>
        <span className="text-ink-3">9 cas sur 10</span>
      </p>
    </div>
  );
}

/** Graduations rondes : 0, 10, 20... selon la longueur de la série. */
function stepTicks(steps: number): number[] {
  const unit = steps <= 20 ? 5 : steps <= 50 ? 10 : steps <= 100 ? 20 : 30;
  const ticks: number[] = [];
  for (let t = 0; t <= steps; t += unit) ticks.push(t);
  if (ticks[ticks.length - 1] !== steps) ticks.push(steps);
  return ticks;
}

export const FanChart = memo(function FanChart({ data, bankroll }: { data: FanPoint[]; bankroll: number }) {
  const ticks = useMemo(() => stepTicks(Math.max(0, data.length - 1)), [data.length]);
  return (
    <div className="h-[300px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="step" type="number" domain={[0, "dataMax"]} ticks={ticks} interval={0} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} tickFormatter={formatCompact} domain={["auto", "auto"]} />
          <Tooltip content={<FanTooltip />} cursor={{ stroke: "var(--ink-3)", strokeWidth: 1 }} />
          <ReferenceLine y={bankroll} stroke="var(--ink-3)" strokeWidth={1} />
          <Area type="monotone" dataKey="band" stroke="none" fill="var(--series-1)" fillOpacity={0.14} isAnimationActive={false} activeDot={false} />
          {Array.from({ length: SAMPLE_PATHS }, (_, s) => (
            <Line
              key={s}
              type="monotone"
              dataKey={`s${s}`}
              stroke="var(--ink-3)"
              strokeOpacity={0.35}
              strokeWidth={1}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
          ))}
          <Line
            type="monotone"
            dataKey="median"
            stroke="var(--series-1)"
            strokeWidth={2}
            strokeLinecap="round"
            dot={false}
            activeDot={{ r: 4, fill: "var(--series-1)", stroke: "var(--surface)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
});

export function FanLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      <li className="flex items-center gap-1.5">
        <span className="h-0.5 w-4 rounded bg-series-1" aria-hidden="true" />
        Scénario médian
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-4 rounded-sm bg-series-1/20" aria-hidden="true" />
        9 cas sur 10
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-px w-4 bg-ink-3" aria-hidden="true" />
        Exemples de séries
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-px w-4 bg-ink-3" aria-hidden="true" />
        Capital de départ (ligne horizontale)
      </li>
    </ul>
  );
}

export function FanTable({ data }: { data: FanPoint[] }) {
  const step = Math.max(1, Math.round((data.length - 1) / 10));
  const rows = data.filter((p, i) => i % step === 0 || i === data.length - 1);
  return (
    <div className="max-h-[300px] overflow-auto">
      <table className="tabular w-full text-sm">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-line text-left text-xs text-ink-3">
            <th scope="col" className="py-2 font-medium">Après</th>
            <th scope="col" className="py-2 text-right font-medium">Cas défavorable</th>
            <th scope="col" className="py-2 text-right font-medium">Médian</th>
            <th scope="col" className="py-2 text-right font-medium">Cas favorable</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((p) => (
            <tr key={p.step}>
              <th scope="row" className="py-2 text-left font-normal text-ink-2">{p.step} paris</th>
              <td className="py-2 text-right text-ink">{formatFcfa(p.p5)}</td>
              <td className="py-2 text-right font-semibold text-ink">{formatFcfa(p.median)}</td>
              <td className="py-2 text-right text-ink">{formatFcfa(p.p95)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface HistogramBin {
  label: string;
  start: number;
  end: number;
  count: number;
  share: number;
}

export function buildHistogram(result: MonteCarloSummary): HistogramBin[] {
  const bins = result.finalHistogram;
  const width = bins.length > 1 ? bins[1].value - bins[0].value : 1;
  return bins.map((b) => ({
    label: formatCompact(b.value - width / 2),
    start: b.value - width / 2,
    end: b.value + width / 2,
    count: b.count,
    share: b.count / Math.max(1, result.numSimulations),
  }));
}

function HistogramTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: HistogramBin }> }) {
  if (!active || !payload?.length) return null;
  const bin = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-sm shadow-card">
      <p className="font-semibold text-ink">{formatPct(bin.share)} des simulations</p>
      <p className="text-xs text-ink-3">
        Capital final entre {formatFcfa(bin.start)} et {formatFcfa(bin.end)}
      </p>
    </div>
  );
}

export const Histogram = memo(function Histogram({ bins, bankroll }: { bins: HistogramBin[]; bankroll: number }) {
  const startLabel = useMemo(() => bins.find((b) => bankroll >= b.start && bankroll < b.end)?.label, [bins, bankroll]);
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={bins} margin={{ top: 20, right: 8, bottom: 4, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} minTickGap={12} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} allowDecimals={false} tickFormatter={formatInteger} />
          <Tooltip content={<HistogramTooltip />} cursor={{ fill: "var(--surface-2)" }} />
          {startLabel && (
            <ReferenceLine
              x={startLabel}
              stroke="var(--ink-3)"
              strokeWidth={1}
              label={{ value: "Départ", position: "top", fill: "var(--ink-3)", fontSize: 12 }}
            />
          )}
          <Bar dataKey="count" fill="var(--series-1)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
});

export function HistogramTable({ bins }: { bins: HistogramBin[] }) {
  return (
    <div className="max-h-[260px] overflow-auto">
      <table className="tabular w-full text-sm">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-line text-left text-xs text-ink-3">
            <th scope="col" className="py-2 font-medium">Capital final</th>
            <th scope="col" className="py-2 text-right font-medium">Simulations</th>
            <th scope="col" className="py-2 text-right font-medium">Part</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {bins.map((b) => (
            <tr key={b.start}>
              <th scope="row" className="py-2 text-left font-normal text-ink-2">
                {formatFcfa(b.start)} à {formatFcfa(b.end)}
              </th>
              <td className="py-2 text-right text-ink">{formatInteger(b.count)}</td>
              <td className="py-2 text-right text-ink">{formatPct(b.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
