import { useState } from "react";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CellResult } from "../types";

const TRACK_COLORS: Record<string, string> = {
  vanilla: "#3b82f6",
  framework: "#8b5cf6",
  format: "#f97316",
  other: "#6b7280",
};

function implTrack(impl: string): string {
  if (impl.startsWith("vanilla/")) return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/")) return "format";
  return "other";
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function stddev(vals: number[]): number {
  if (vals.length < 2) return 0;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1));
}

function pointKey(impl: string, model: string): string {
  return `${impl}||${model}`;
}

interface ScatterPoint {
  key: string;
  impl: string;
  model: string;
  latency: number;
  accuracy: number;
  cost: number;
  latencyIqr: number;
  accuracySd: number;
  n: number;
}

function buildData(cells: CellResult[]): ScatterPoint[] {
  const groups = new Map<
    string,
    { latencies: number[]; accuracies: number[]; costs: number[]; impl: string; model: string }
  >();
  for (const c of cells) {
    if (c.latency_median_ms === null || c.field_accuracy === null) continue;
    const key = pointKey(c.impl, c.model);
    const g = groups.get(key) ?? { latencies: [], accuracies: [], costs: [], impl: c.impl, model: c.model };
    g.latencies.push(c.latency_median_ms);
    g.accuracies.push(c.field_accuracy * 100);
    if (c.mean_cost_usd !== null) g.costs.push(c.mean_cost_usd);
    groups.set(key, g);
  }

  const points: ScatterPoint[] = [];
  for (const [key, { latencies, accuracies, costs, impl, model }] of groups) {
    const sortedLat = [...latencies].sort((a, b) => a - b);
    const medLat = quantile(sortedLat, 0.5);
    const q1Lat = quantile(sortedLat, 0.25);
    const q3Lat = quantile(sortedLat, 0.75);
    const meanAcc = accuracies.reduce((a, b) => a + b, 0) / accuracies.length;
    const sdAcc = stddev(accuracies);
    const meanCost = costs.length > 0 ? costs.reduce((a, b) => a + b, 0) / costs.length : 0;
    points.push({
      key,
      impl,
      model,
      latency: medLat,
      accuracy: meanAcc,
      cost: meanCost,
      latencyIqr: q3Lat - q1Lat,
      accuracySd: sdAcc,
      n: latencies.length,
    });
  }

  return points;
}

function costToRadius(cost: number, minC: number, maxC: number): number {
  if (maxC <= minC || cost === 0) return 6;
  const logMin = Math.log(minC + 1e-10);
  const logMax = Math.log(maxC + 1e-10);
  const logC = Math.log(cost + 1e-10);
  return 4 + ((logC - logMin) / (logMax - logMin)) * 10;
}

interface DotProps {
  cx?: number;
  cy?: number;
  payload?: ScatterPoint;
  minCost: number;
  maxCost: number;
  hoveredKey: string | null;
}

function CustomDot({ cx, cy, payload, minCost, maxCost, hoveredKey }: DotProps) {
  if (cx == null || cy == null || !payload) return null;
  const color = TRACK_COLORS[implTrack(payload.impl)] ?? "#6b7280";
  const baseR = costToRadius(payload.cost, minCost, maxCost);
  const isHovered = hoveredKey === payload.key;
  const isDimmed = hoveredKey !== null && !isHovered;
  const r = isHovered ? baseR + 4 : baseR;
  const shortName = payload.impl.split("/").pop() ?? payload.impl;

  return (
    <g style={{ transition: "opacity 0.15s" }}>
      {isHovered && (
        <circle cx={cx} cy={cy} r={r + 5} fill={color} fillOpacity={0.15} stroke="none" />
      )}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={color}
        fillOpacity={isDimmed ? 0.15 : 0.78}
        stroke={isHovered ? "#0f172a" : color}
        strokeWidth={isHovered ? 2.5 : 0.5}
      />
      {isHovered && !isDimmed && (
        <text x={cx + r + 3} y={cy + 4} fontSize={9} fill="#0f172a" fontWeight={600}>
          {shortName}
        </text>
      )}
    </g>
  );
}

function fmtMs(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)} ms`;
}

export function TradeoffScatter({ cells }: { cells: CellResult[] }) {
  const [zoomed, setZoomed] = useState(true);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const data = buildData(cells);

  if (data.length === 0)
    return <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>;

  const costs = data.map((d) => d.cost).filter((c) => c > 0);
  const minCost = costs.length ? Math.min(...costs) : 0;
  const maxCost = costs.length ? Math.max(...costs) : 0;

  const minAcc = Math.min(...data.map((d) => d.accuracy));
  const yMin = zoomed ? Math.max(0, Math.floor(minAcc) - 2) : 0;
  const yDomain: [number, number] = [yMin, 100];

  const sorted = [...data].sort((a, b) => b.accuracy - a.accuracy || a.latency - b.latency);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-4 mb-3 text-xs text-gray-500">
        {(["vanilla", "framework", "format"] as const).map((t) => (
          <span key={t} className="flex items-center gap-1">
            <span className="inline-block w-3 h-3 rounded-full" style={{ background: TRACK_COLORS[t] }} />
            {t}
          </span>
        ))}
        <span className="text-gray-400">dot size = avg cost</span>
        <button
          onClick={() => setZoomed((z) => !z)}
          className="ml-auto px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
        >
          {zoomed ? `Full range (0–100%)` : `Zoom in (${yMin}–100%)`}
        </button>
      </div>

      {/* Chart + callout panel */}
      <div className="flex gap-3">
        {/* Scatter */}
        <div className="flex-1 min-w-0">
          <ResponsiveContainer width="100%" height={480}>
            <ScatterChart margin={{ top: 10, right: 30, bottom: 40, left: 50 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis
                dataKey="latency"
                type="number"
                name="Latency"
                tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)}`)}
                tick={{ fontSize: 11 }}
                label={{ value: "Median Latency", position: "insideBottom", offset: -10, fontSize: 12 }}
              />
              <YAxis
                dataKey="accuracy"
                type="number"
                name="Field Accuracy"
                domain={yDomain}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 11 }}
                label={{ value: "Field Accuracy", angle: -90, position: "insideLeft", offset: 10, fontSize: 12 }}
              />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                content={({ payload }) => {
                  if (!payload?.length) return null;
                  const p = payload[0].payload as ScatterPoint;
                  return (
                    <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow min-w-[200px]">
                      <p className="font-semibold">{p.impl}</p>
                      <p className="text-gray-500 mb-1">{p.model}</p>
                      <p>Latency: {fmtMs(p.latency)} <span className="text-gray-400">(IQR {fmtMs(p.latencyIqr)})</span></p>
                      <p>Accuracy: {p.accuracy.toFixed(1)}% <span className="text-gray-400">(±{p.accuracySd.toFixed(1)}%)</span></p>
                      {p.cost > 0 && <p>Cost: ${p.cost.toFixed(5)}/call</p>}
                    </div>
                  );
                }}
              />
              <Scatter
                data={data}
                shape={(props: any) => (
                  <CustomDot {...props} minCost={minCost} maxCost={maxCost} hoveredKey={hoveredKey} />
                )}
              />
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        {/* Callout panel */}
        <div
          className="w-52 flex-shrink-0 overflow-y-auto rounded-lg border border-gray-100 bg-gray-50"
          style={{ height: 480 }}
        >
          <div className="sticky top-0 bg-gray-50 border-b border-gray-100 px-3 py-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
              All configurations
            </p>
            <p className="text-[10px] text-gray-400">Hover to highlight on chart</p>
          </div>
          <ul className="divide-y divide-gray-100">
            {sorted.map((p) => {
              const color = TRACK_COLORS[implTrack(p.impl)] ?? "#6b7280";
              const isHovered = hoveredKey === p.key;
              return (
                <li
                  key={p.key}
                  onMouseEnter={() => setHoveredKey(p.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={`px-3 py-2 cursor-default transition-colors ${
                    isHovered ? "bg-blue-50" : "hover:bg-gray-100"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className="mt-0.5 w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ background: color }}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-gray-800 truncate leading-tight">
                        {p.impl.split("/").slice(1).join("/")}
                      </p>
                      <p className="text-[10px] text-gray-500 truncate">{p.model}</p>
                      <div className="flex gap-2 mt-0.5 text-[10px] tabular-nums">
                        <span className="text-emerald-700 font-medium">{p.accuracy.toFixed(1)}%</span>
                        <span className="text-gray-400">{fmtMs(p.latency)}</span>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
