import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CellResult } from "../types";

type Dimension = "impl" | "track" | "level";
type Metric = "latency" | "cost";

interface BoxStats {
  label: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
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

const METRICS: { value: Metric; label: string; fmt: (v: number) => string; axisFmt: (v: number) => string }[] = [
  {
    value: "latency",
    label: "Median Latency",
    fmt: (v) => `${v.toFixed(0)} ms`,
    axisFmt: (v) => `${v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)}`}`,
  },
  {
    value: "cost",
    label: "Cost / Call",
    fmt: (v) => `$${v.toFixed(6)}`,
    axisFmt: (v) => `$${v.toFixed(5)}`,
  },
];

function implTrack(impl: string): string {
  if (impl.startsWith("vanilla/"))   return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/"))    return "format";
  return "other";
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const idx = p * (sorted.length - 1);
  const lo  = Math.floor(idx);
  const hi  = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function computeBox(values: number[]): Omit<BoxStats, "label" | "track" | "n"> {
  const s = [...values].filter(isFinite).sort((a, b) => a - b);
  if (s.length === 0) return { min: 0, q1: 0, median: 0, q3: 0, max: 0 };
  return {
    min:    s[0],
    q1:     quantile(s, 0.25),
    median: quantile(s, 0.5),
    q3:     quantile(s, 0.75),
    max:    s[s.length - 1],
  };
}

function getCellValue(c: CellResult, metric: Metric): number | null {
  return metric === "latency" ? c.latency_median_ms : c.mean_cost_usd;
}

function getGroupKey(c: CellResult, dim: Dimension): string {
  switch (dim) {
    case "impl":  return c.impl;
    case "track": return implTrack(c.impl);
    case "level": return `Level ${c.level}`;
  }
}

function buildBoxStats(cells: CellResult[], dim: Dimension, metric: Metric): BoxStats[] {
  const groups = new Map<string, { vals: number[]; track: string }>();
  for (const c of cells) {
    const key = getGroupKey(c, dim);
    const v   = getCellValue(c, metric);
    if (v === null || !isFinite(v)) continue;
    const g = groups.get(key) ?? { vals: [], track: implTrack(c.impl) };
    g.vals.push(v);
    groups.set(key, g);
  }

  const result: BoxStats[] = [];
  for (const [label, { vals, track }] of groups) {
    result.push({ label, ...computeBox(vals), track, n: vals.length });
  }

  // sort best-to-worst by median (ascending — lower latency/cost is better)
  result.sort((a, b) => a.median - b.median);
  return result;
}

// Custom Bar shape for a single boxplot.
// dataKey="max" so recharts gives y = yScale(max), height = yScale(0) - yScale(max).
// yFor(v) = y + height * (1 - v / payload.max)
function BoxShape(props: any) {
  const { x, y, width, height, payload } = props as {
    x: number; y: number; width: number; height: number; payload: BoxStats;
  };
  if (!payload || payload.n === 0 || payload.max === 0 || height <= 0) return null;

  const { min, q1, median, q3, max } = payload;
  const color = TRACK_COLORS[payload.track] ?? "#6b7280";
  const yFor  = (v: number) => y + height * (1 - v / max);

  const cx   = x + width / 2;
  const bx   = x + width * 0.15;
  const bw   = width * 0.7;
  const capW = bw * 0.4;

  const yMin = yFor(min);
  const yQ1  = yFor(q1);
  const yMed = yFor(median);
  const yQ3  = yFor(q3);
  const yMax = yFor(max);

  return (
    <g>
      <line x1={cx} y1={yQ3}  x2={cx}       y2={yMax}  stroke={color} strokeWidth={1.5} strokeOpacity={0.7} />
      <line x1={cx} y1={yQ1}  x2={cx}       y2={yMin}  stroke={color} strokeWidth={1.5} strokeOpacity={0.7} />
      <line x1={cx - capW} y1={yMax} x2={cx + capW} y2={yMax} stroke={color} strokeWidth={1.5} strokeOpacity={0.7} />
      <line x1={cx - capW} y1={yMin} x2={cx + capW} y2={yMin} stroke={color} strokeWidth={1.5} strokeOpacity={0.7} />
      <rect x={bx} y={yQ3} width={bw} height={Math.max(yQ1 - yQ3, 1)}
        fill={color} fillOpacity={0.2} stroke={color} strokeWidth={1.5} rx={2} />
      <line x1={bx} y1={yMed} x2={bx + bw} y2={yMed} stroke={color} strokeWidth={2.5} />
    </g>
  );
}

interface ModelChartProps {
  model: string;
  cells: CellResult[];
  dim: Dimension;
  metric: Metric;
}

function ModelChart({ model, cells, dim, metric }: ModelChartProps) {
  const modelCells = cells.filter((c) => c.model === model);
  const boxes = buildBoxStats(modelCells, dim, metric);
  const def   = METRICS.find((m) => m.value === metric)!;

  const bottomMargin = dim === "impl" ? 90 : 50;

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-gray-800 mb-3 truncate" title={model}>
        {model}
      </h3>

      {boxes.length === 0 ? (
        <p className="text-xs text-gray-400 py-6 text-center">No data</p>
      ) : (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart
            data={boxes}
            margin={{ top: 10, right: 16, bottom: bottomMargin, left: 60 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
            <XAxis
              dataKey="label"
              type="category"
              angle={dim === "impl" ? -35 : 0}
              textAnchor={dim === "impl" ? "end" : "middle"}
              interval={0}
              tick={{ fontSize: 11, fill: "#374151" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              domain={[0, "auto"]}
              tickFormatter={def.axisFmt}
              tick={{ fontSize: 10, fill: "#9ca3af" }}
              axisLine={false}
              tickLine={false}
              label={{
                value: def.label,
                angle: -90,
                position: "insideLeft",
                offset: -8,
                fontSize: 11,
                fill: "#9ca3af",
              }}
            />
            <Tooltip
              cursor={false}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as BoxStats;
                if (d.n === 0) return null;
                return (
                  <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow space-y-0.5">
                    <p className="font-semibold text-gray-800">{d.label}</p>
                    <p className="text-gray-400">n = {d.n} observations</p>
                    <div className="border-t border-gray-100 mt-1 pt-1 space-y-0.5">
                      <p>max:    {def.fmt(d.max)}</p>
                      <p>Q3:     {def.fmt(d.q3)}</p>
                      <p className="font-medium" style={{ color: TRACK_COLORS[d.track] ?? "#374151" }}>
                        median: {def.fmt(d.median)}
                      </p>
                      <p>Q1:     {def.fmt(d.q1)}</p>
                      <p>min:    {def.fmt(d.min)}</p>
                    </div>
                  </div>
                );
              }}
            />
            <Bar dataKey="max" shape={<BoxShape />} isAnimationActive={false} fill="transparent">
              {boxes.map((_, i) => (
                <Cell key={i} fill="transparent" />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export function ModelBoxplots({ cells }: { cells: CellResult[] }) {
  const [dimension, setDimension] = useState<Dimension>("impl");
  const [metricKey, setMetricKey] = useState<Metric>("latency");

  const models = [...new Set(cells.map((c) => c.model))].sort();

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="bg-white rounded-lg border border-gray-200 px-4 py-3 shadow-sm flex flex-wrap items-center gap-x-8 gap-y-3">
        <fieldset className="flex items-center gap-3">
          <legend className="text-xs font-medium text-gray-500 mr-1">Metric</legend>
          {METRICS.map((m) => (
            <label key={m.value} className="flex items-center gap-1 cursor-pointer select-none">
              <input
                type="radio"
                name="mbp-metric"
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
                name="mbp-dim"
                value={d.value}
                checked={dimension === d.value}
                onChange={() => setDimension(d.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{d.label}</span>
            </label>
          ))}
        </fieldset>

        <div className="flex items-center gap-4 text-xs text-gray-500 ml-auto">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-6 h-0.5 bg-slate-400" />
            min / max
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-3 rounded-sm bg-blue-400 opacity-50 border border-blue-500" />
            IQR
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-6" style={{ borderTop: "2.5px solid #3b82f6", marginTop: 1 }} />
            median
          </span>
        </div>
      </div>

      {models.length === 0 ? (
        <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>
      ) : (
        <div
          className={`grid gap-4 ${
            models.length === 1
              ? "grid-cols-1 max-w-lg"
              : models.length === 2
              ? "grid-cols-1 md:grid-cols-2"
              : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
          }`}
        >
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
