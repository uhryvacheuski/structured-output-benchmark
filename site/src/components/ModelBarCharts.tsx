import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CellResult } from "../types";

type Dimension = "impl" | "track" | "level";
type Metric = "latency" | "cost" | "accuracy" | "exact_match";

interface BarItem {
  label: string;
  value: number;
  track: string;
  n: number;
}

const TRACK_COLORS: Record<string, string> = {
  vanilla: "#3b82f6",
  framework: "#8b5cf6",
  format: "#f97316",
  other: "#6b7280",
};

const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: "impl",  label: "Implementation" },
  { value: "track", label: "Track" },
  { value: "level", label: "Complexity Level" },
];

const METRICS: { value: Metric; label: string; lowerIsBetter: boolean; fmt: (v: number) => string }[] = [
  { value: "latency",     label: "Median Latency",  lowerIsBetter: true,  fmt: (v) => `${v.toFixed(0)} ms` },
  { value: "cost",        label: "Cost / Call",      lowerIsBetter: true,  fmt: (v) => `$${v.toFixed(5)}` },
  { value: "accuracy",    label: "Field Accuracy",   lowerIsBetter: false, fmt: (v) => `${(v * 100).toFixed(1)}%` },
  { value: "exact_match", label: "Exact Match Rate", lowerIsBetter: false, fmt: (v) => `${(v * 100).toFixed(1)}%` },
];

function implTrack(impl: string): string {
  if (impl.startsWith("vanilla/"))   return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/"))    return "format";
  return "other";
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function getCellValue(c: CellResult, metric: Metric): number | null {
  switch (metric) {
    case "latency":     return c.latency_median_ms;
    case "cost":        return c.mean_cost_usd;
    case "accuracy":    return c.field_accuracy;
    case "exact_match": return c.exact_match_rate;
  }
}

function getGroupKey(c: CellResult, dim: Dimension): string {
  switch (dim) {
    case "impl":  return c.impl;
    case "track": return implTrack(c.impl);
    case "level": return `Level ${c.level}`;
  }
}

function buildBars(cells: CellResult[], dim: Dimension, metric: Metric): BarItem[] {
  const groups = new Map<string, { vals: number[]; track: string }>();
  for (const c of cells) {
    const key = getGroupKey(c, dim);
    const v   = getCellValue(c, metric);
    if (v === null || !isFinite(v)) continue;
    const g = groups.get(key) ?? { vals: [], track: implTrack(c.impl) };
    g.vals.push(v);
    groups.set(key, g);
  }

  const bars: BarItem[] = [];
  for (const [label, { vals, track }] of groups) {
    bars.push({ label, value: median(vals), track, n: vals.length });
  }

  const def = METRICS.find((m) => m.value === metric)!;
  bars.sort((a, b) => def.lowerIsBetter ? a.value - b.value : b.value - a.value);
  return bars;
}

function barColor(bar: BarItem, dim: Dimension, rank: number): string {
  if (dim === "level") {
    // shade blue from dark (best) to light (worst)
    const shades = ["#1d4ed8", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe", "#dbeafe"];
    return shades[Math.min(rank, shades.length - 1)];
  }
  return TRACK_COLORS[bar.track] ?? "#6b7280";
}

interface ModelChartProps {
  model: string;
  cells: CellResult[];
  dim: Dimension;
  metric: Metric;
}

function ModelChart({ model, cells, dim, metric }: ModelChartProps) {
  const modelCells = cells.filter((c) => c.model === model);
  const bars = buildBars(modelCells, dim, metric);
  const def  = METRICS.find((m) => m.value === metric)!;

  const labelColW = Math.min(
    Math.max(...bars.map((b) => b.label.length), 6) * 7 + 16,
    180,
  );
  const chartH = bars.length * 44 + 60;

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-gray-800 mb-3 truncate" title={model}>
        {model}
      </h3>

      {bars.length === 0 ? (
        <p className="text-xs text-gray-400 py-6 text-center">No data</p>
      ) : (
        <ResponsiveContainer width="100%" height={chartH}>
          <BarChart
            layout="vertical"
            data={bars}
            margin={{ top: 2, right: 64, bottom: 2, left: labelColW }}
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f3f4f6" />
            <XAxis
              type="number"
              tickFormatter={def.fmt}
              tick={{ fontSize: 10, fill: "#9ca3af" }}
              domain={[0, "auto"]}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={labelColW - 8}
              tick={{ fontSize: 11, fill: "#374151" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: "#f8fafc" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as BarItem;
                return (
                  <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow">
                    <p className="font-semibold text-gray-800">{d.label}</p>
                    <p className="text-gray-600">{def.fmt(d.value)}</p>
                    <p className="text-gray-400">n = {d.n} obs.</p>
                  </div>
                );
              }}
            />
            <Bar dataKey="value" radius={[0, 3, 3, 0]} isAnimationActive={false} maxBarSize={28}>
              {bars.map((b, i) => (
                <Cell key={i} fill={barColor(b, dim, i)} />
              ))}
              <LabelList
                dataKey="value"
                position="right"
                formatter={def.fmt}
                style={{ fontSize: 10, fill: "#6b7280" }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export function ModelBarCharts({ cells }: { cells: CellResult[] }) {
  const [dimension, setDimension] = useState<Dimension>("impl");
  const [metricKey, setMetricKey] = useState<Metric>("latency");

  const models = [...new Set(cells.map((c) => c.model))].sort();

  return (
    <div className="space-y-4">
      {/* Shared controls */}
      <div className="bg-white rounded-lg border border-gray-200 px-4 py-3 shadow-sm flex flex-wrap items-center gap-x-8 gap-y-3">
        <fieldset className="flex items-center gap-3">
          <legend className="text-xs font-medium text-gray-500 mr-1">Metric</legend>
          {METRICS.map((m) => (
            <label key={m.value} className="flex items-center gap-1 cursor-pointer select-none">
              <input
                type="radio"
                name="mb-metric"
                value={m.value}
                checked={metricKey === m.value}
                onChange={() => setMetricKey(m.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{m.label}</span>
            </label>
          ))}
        </fieldset>

        <fieldset className="flex items-center gap-3">
          <legend className="text-xs font-medium text-gray-500 mr-1">Group by</legend>
          {DIMENSIONS.map((d) => (
            <label key={d.value} className="flex items-center gap-1 cursor-pointer select-none">
              <input
                type="radio"
                name="mb-dim"
                value={d.value}
                checked={dimension === d.value}
                onChange={() => setDimension(d.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{d.label}</span>
            </label>
          ))}
        </fieldset>

        {dimension !== "level" && (
          <div className="flex items-center gap-3 text-xs text-gray-500 ml-auto">
            {Object.entries(TRACK_COLORS)
              .filter(([t]) => t !== "other")
              .map(([t, c]) => (
                <span key={t} className="flex items-center gap-1">
                  <span className="inline-block w-3 h-3 rounded-sm" style={{ background: c }} />
                  {t}
                </span>
              ))}
          </div>
        )}
      </div>

      {/* One chart per model */}
      {models.length === 0 ? (
        <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>
      ) : (
        <div className={`grid gap-4 ${models.length === 1 ? "grid-cols-1 max-w-lg" : models.length === 2 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"}`}>
          {models.map((model) => (
            <ModelChart
              key={model}
              model={model}
              cells={cells}
              dim={dimension}
              metric={metricKey}
            />
          ))}
        </div>
      )}
    </div>
  );
}
