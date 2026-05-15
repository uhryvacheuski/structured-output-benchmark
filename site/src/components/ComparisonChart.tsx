import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ErrorBar,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CellResult } from "../types";

type Dimension = "impl" | "track" | "level";
type Metric = "latency" | "cost" | "accuracy" | "exact_match";

// ---------- constants ----------

const PALETTE = ["#3b82f6", "#f97316", "#8b5cf6", "#10b981", "#ef4444", "#f59e0b", "#06b6d4"];

const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: "impl",  label: "Implementation" },
  { value: "track", label: "Track" },
  { value: "level", label: "Complexity Level" },
];

const METRICS: {
  value: Metric;
  label: string;
  lowerIsBetter: boolean;
  fmt: (v: number) => string;
  axisFmt: (v: number) => string;
}[] = [
  {
    value: "latency",
    label: "Median Latency",
    lowerIsBetter: true,
    fmt: (v) => `${v.toFixed(0)} ms`,
    axisFmt: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)}`),
  },
  {
    value: "cost",
    label: "Cost / Call",
    lowerIsBetter: true,
    fmt: (v) => `$${v.toFixed(5)}`,
    axisFmt: (v) => `$${v.toFixed(4)}`,
  },
  {
    value: "accuracy",
    label: "Field Accuracy",
    lowerIsBetter: false,
    fmt: (v) => `${(v * 100).toFixed(1)}%`,
    axisFmt: (v) => `${(v * 100).toFixed(0)}%`,
  },
  {
    value: "exact_match",
    label: "Exact Match",
    lowerIsBetter: false,
    fmt: (v) => `${(v * 100).toFixed(1)}%`,
    axisFmt: (v) => `${(v * 100).toFixed(0)}%`,
  },
];

// ---------- helpers ----------

function implTrack(impl: string): string {
  if (impl.startsWith("vanilla/"))   return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/"))    return "format";
  return "other";
}

function getGroupKey(c: CellResult, dim: Dimension): string {
  switch (dim) {
    case "impl":  return c.impl;
    case "track": return implTrack(c.impl);
    case "level": return `Level ${c.level}`;
  }
}

function getCellValue(c: CellResult, metric: Metric): number | null {
  switch (metric) {
    case "latency":     return c.latency_median_ms;
    case "cost":        return c.mean_cost_usd;
    case "accuracy":    return c.field_accuracy;
    case "exact_match": return c.exact_match_rate;
  }
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0];
  const idx = p * (sorted.length - 1);
  const lo  = Math.floor(idx);
  const hi  = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

// ---------- data build ----------

interface ChartRow {
  label: string;
  _sortKey: number;
  // m0, m1, … = median; m0_err = [q1 distance, q3 distance]; m0_q1/q3 for tooltip
  [key: string]: any;
}

function buildData(
  cells: CellResult[],
  models: string[],
  dim: Dimension,
  metric: Metric,
): ChartRow[] {
  // Collect values per (group, model)
  const acc = new Map<string, Map<string, number[]>>();

  for (const c of cells) {
    const group = getGroupKey(c, dim);
    const val   = getCellValue(c, metric);
    if (val === null || !isFinite(val)) continue;

    if (!acc.has(group)) acc.set(group, new Map());
    const byModel = acc.get(group)!;
    const arr = byModel.get(c.model) ?? [];
    arr.push(val);
    byModel.set(c.model, arr);
  }

  const rows: ChartRow[] = [];
  for (const [label, byModel] of acc) {
    const row: ChartRow = { label, _sortKey: 0 };
    const allVals: number[] = [];

    models.forEach((model, i) => {
      const vals = byModel.get(model);
      if (vals && vals.length > 0) {
        const sorted = [...vals].sort((a, b) => a - b);
        const med = quantile(sorted, 0.5);
        const q1  = quantile(sorted, 0.25);
        const q3  = quantile(sorted, 0.75);
        row[`m${i}`]     = med;
        row[`m${i}_err`] = [med - q1, q3 - med];  // distances for ErrorBar
        row[`m${i}_q1`]  = q1;
        row[`m${i}_q3`]  = q3;
        allVals.push(med);
      }
    });

    // sort key = median across models present in this group
    row._sortKey = allVals.length > 0 ? median(allVals) : Infinity;
    rows.push(row);
  }

  const def = METRICS.find((m) => m.value === metric)!;
  rows.sort((a, b) =>
    def.lowerIsBetter
      ? (a._sortKey as number) - (b._sortKey as number)
      : (b._sortKey as number) - (a._sortKey as number),
  );

  return rows;
}

// ---------- custom tooltip ----------

function ChartTooltip({
  active, payload, label, models, metricDef,
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  models: string[];
  metricDef: (typeof METRICS)[number];
}) {
  if (!active || !payload?.length) return null;

  const row = payload[0]?.payload as ChartRow | undefined;

  // Only take Bar entries (skip ErrorBar synthetic entries that share the same dataKey)
  const entries = payload
    .filter((p) => p.value != null && !String(p.dataKey).includes("_err"))
    .map((p) => {
      const idx = parseInt((p.dataKey as string).slice(1), 10);
      return {
        model: models[idx],
        value: p.value as number,
        q1:    row?.[`m${idx}_q1`] as number | undefined,
        q3:    row?.[`m${idx}_q3`] as number | undefined,
        color: p.fill as string,
      };
    })
    .sort((a, b) =>
      metricDef.lowerIsBetter ? a.value - b.value : b.value - a.value,
    );

  return (
    <div className="bg-white border border-gray-200 rounded-lg p-3 text-xs shadow-lg min-w-[200px]">
      <p className="font-semibold text-gray-800 mb-2 pb-1 border-b border-gray-100">{label}</p>
      {entries.map(({ model, value, q1, q3, color }, rank) => (
        <div key={model} className="py-1">
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: color }} />
              <span className="text-gray-700">{model}</span>
            </span>
            <span className="font-mono font-medium tabular-nums">
              {metricDef.fmt(value)}
              {rank === 0 && (
                <span className="ml-1 text-emerald-600 text-[10px]">best</span>
              )}
            </span>
          </div>
          {q1 != null && q3 != null && (
            <div className="flex justify-between text-gray-400 tabular-nums mt-0.5 pl-4">
              <span>Q1 {metricDef.fmt(q1)}</span>
              <span>Q3 {metricDef.fmt(q3)}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- main component ----------

export function ComparisonChart({ cells }: { cells: CellResult[] }) {
  const [dimension, setDimension] = useState<Dimension>("impl");
  const [metricKey, setMetricKey] = useState<Metric>("latency");

  const models    = [...new Set(cells.map((c) => c.model))].sort();
  const metricDef = METRICS.find((m) => m.value === metricKey)!;
  const chartData = buildData(cells, models, dimension, metricKey);

  // bottom margin depends on label length (angled -35°)
  const maxLabelLen = Math.max(...chartData.map((r) => (r.label as string).length), 0);
  const bottomMargin = dimension === "impl" ? Math.min(maxLabelLen * 5 + 20, 100) : 36;

  // enough horizontal space per group so bars don't get too thin
  const minWidth = Math.max(chartData.length * models.length * 36 + 160, 420);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <fieldset className="flex items-center gap-3">
          <legend className="text-xs font-medium text-gray-500 mr-1">Metric</legend>
          {METRICS.map((m) => (
            <label key={m.value} className="flex items-center gap-1 cursor-pointer select-none">
              <input
                type="radio"
                name="cc-metric"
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
                name="cc-dim"
                value={d.value}
                checked={dimension === d.value}
                onChange={() => setDimension(d.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{d.label}</span>
            </label>
          ))}
        </fieldset>

        <p className="text-xs text-gray-400 ml-auto">
          Sorted {metricDef.lowerIsBetter ? "lowest → highest" : "highest → lowest"} (best first)
        </p>
      </div>

      {chartData.length === 0 ? (
        <p className="text-center text-gray-400 py-16 text-sm">No data for current filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <div style={{ minWidth }}>
            <ResponsiveContainer width="100%" height={380}>
              <BarChart
                data={chartData}
                margin={{ top: 10, right: 24, bottom: bottomMargin, left: 64 }}
                barCategoryGap="28%"
                barGap={3}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis
                  dataKey="label"
                  type="category"
                  tick={{ fontSize: 12, fill: "#374151" }}
                  angle={dimension === "impl" ? -35 : 0}
                  textAnchor={dimension === "impl" ? "end" : "middle"}
                  interval={0}
                  axisLine={{ stroke: "#e5e7eb" }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={metricDef.axisFmt}
                  tick={{ fontSize: 11, fill: "#9ca3af" }}
                  axisLine={false}
                  tickLine={false}
                  label={{
                    value: metricDef.label,
                    angle: -90,
                    position: "insideLeft",
                    offset: -14,
                    fontSize: 11,
                    fill: "#9ca3af",
                  }}
                  domain={[0, "auto"]}
                />
                <Tooltip
                  cursor={{ fill: "#f8fafc", radius: 4 }}
                  content={(props) => (
                    <ChartTooltip
                      {...props}
                      models={models}
                      metricDef={metricDef}
                    />
                  )}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  iconType="square"
                  iconSize={10}
                  formatter={(value) => {
                    const idx = parseInt(value.slice(1), 10);
                    return (
                      <span className="text-xs text-gray-700">{models[idx]}</span>
                    );
                  }}
                  wrapperStyle={{ paddingBottom: 8 }}
                />
                {models.map((model, i) => {
                  const color = PALETTE[i % PALETTE.length];
                  return (
                    <Bar
                      key={model}
                      dataKey={`m${i}`}
                      name={`m${i}`}
                      fill={color}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={40}
                      isAnimationActive={false}
                    >
                      <ErrorBar
                        dataKey={`m${i}_err`}
                        width={5}
                        strokeWidth={1.5}
                        stroke="#1e293b"
                        direction="y"
                      />
                    </Bar>
                  );
                })}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
