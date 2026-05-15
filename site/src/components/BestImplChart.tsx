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

type Metric = "accuracy" | "latency";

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

function fmtMs(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)} ms`;
}

// ── data ──────────────────────────────────────────────────────────────────────

interface ChartRow {
  model: string;
  [key: string]: unknown; // impl → value, impl_err → [lo, hi], impl_sd/iqr → number
}

function buildData(
  cells: CellResult[],
  impls: string[],
  metric: Metric,
): ChartRow[] {
  // group by (model, impl)
  const acc = new Map<string, Map<string, number[]>>();
  for (const c of cells) {
    const val =
      metric === "accuracy"
        ? c.field_accuracy !== null ? c.field_accuracy * 100 : null
        : c.latency_median_ms;
    if (val === null) continue;
    if (!acc.has(c.model)) acc.set(c.model, new Map());
    const byImpl = acc.get(c.model)!;
    const arr = byImpl.get(c.impl) ?? [];
    arr.push(val);
    byImpl.set(c.impl, arr);
  }

  const rows: ChartRow[] = [];
  for (const [model, byImpl] of acc) {
    const row: ChartRow = { model };
    for (const impl of impls) {
      const vals = byImpl.get(impl);
      if (!vals || vals.length === 0) continue;
      const sorted = [...vals].sort((a, b) => a - b);
      const med = quantile(sorted, 0.5);
      const q1 = quantile(sorted, 0.25);
      const q3 = quantile(sorted, 0.75);
      const sd = stddev(vals);
      const key = impl;
      if (metric === "accuracy") {
        row[key] = med;
        row[`${key}_err`] = [Math.min(sd, med), sd];
      } else {
        row[key] = med;
        row[`${key}_err`] = [med - q1, q3 - med];
      }
      row[`${key}_q1`] = q1;
      row[`${key}_q3`] = q3;
      row[`${key}_sd`] = sd;
      row[`${key}_n`] = vals.length;
    }
    rows.push(row);
  }

  // sort models by their best impl value (best accuracy or best latency)
  rows.sort((a, b) => {
    const bestA = Math.max(
      ...impls.map((impl) => (a[impl] as number | undefined) ?? (metric === "accuracy" ? -Infinity : Infinity)),
    );
    const bestB = Math.max(
      ...impls.map((impl) => (b[impl] as number | undefined) ?? (metric === "accuracy" ? -Infinity : Infinity)),
    );
    return metric === "accuracy" ? bestB - bestA : bestA - bestB;
  });

  return rows;
}

// ── tooltip ───────────────────────────────────────────────────────────────────

function ChartTooltip({
  active,
  payload,
  impls,
  metric,
}: {
  active?: boolean;
  payload?: any[];
  impls: string[];
  metric: Metric;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as ChartRow;
  const entries = payload
    .filter((p) => !String(p.dataKey).includes("_err") && p.value != null)
    .sort((a, b) =>
      metric === "accuracy"
        ? (b.value as number) - (a.value as number)
        : (a.value as number) - (b.value as number),
    );

  return (
    <div className="bg-white border border-gray-200 rounded-lg p-3 text-xs shadow-lg min-w-[220px]">
      <p className="font-semibold text-gray-800 mb-2 pb-1 border-b border-gray-100">{row.model}</p>
      {entries.map((p, rank) => {
        const impl = p.dataKey as string;
        const q1 = row[`${impl}_q1`] as number | undefined;
        const q3 = row[`${impl}_q3`] as number | undefined;
        const sd = row[`${impl}_sd`] as number | undefined;
        const n = row[`${impl}_n`] as number | undefined;
        return (
          <div key={impl} className="py-1">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                  style={{ background: TRACK_COLORS[implTrack(impl)] ?? "#6b7280" }}
                />
                <span className="truncate text-gray-700">{impl}</span>
              </span>
              <span className="font-mono font-medium tabular-nums flex-shrink-0">
                {metric === "accuracy"
                  ? `${(p.value as number).toFixed(1)}%`
                  : fmtMs(p.value as number)}
                {rank === 0 && (
                  <span className="ml-1 text-emerald-600 text-[10px]">best</span>
                )}
              </span>
            </div>
            <div className="pl-4 mt-0.5 text-gray-400 tabular-nums">
              {metric === "accuracy" && sd != null
                ? `±${sd.toFixed(1)}% std dev · n=${n}`
                : q1 != null && q3 != null
                ? `Q1 ${fmtMs(q1)} · Q3 ${fmtMs(q3)}`
                : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── component ─────────────────────────────────────────────────────────────────

export function BestImplChart({ cells }: { cells: CellResult[] }) {
  const [metric, setMetric] = useState<Metric>("accuracy");
  const [selectedModels, setSelectedModels] = useState<string[] | null>(null);

  const allModels = [...new Set(cells.map((c) => c.model))].sort();
  const activeModels = selectedModels ?? allModels;

  function toggleModel(m: string) {
    const cur = selectedModels ?? allModels;
    setSelectedModels(cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]);
  }

  const filteredCells = activeModels.length === allModels.length
    ? cells
    : cells.filter((c) => activeModels.includes(c.model));

  const impls = [...new Set(filteredCells.map((c) => c.impl))].sort();
  const data = buildData(filteredCells, impls, metric);

  if (data.length === 0)
    return <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>;

  const minWidth = Math.max(data.length * impls.length * 36 + 160, 420);
  const bottomMargin = 20;

  const yProps =
    metric === "accuracy"
      ? {
          domain: [0, "auto"] as [number, string],
          tickFormatter: (v: number) => `${Math.round(v)}%`,
          label: "Field Accuracy (%)",
        }
      : {
          domain: [0, "auto"] as [number, string],
          tickFormatter: fmtMs,
          label: "Latency",
        };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-6">
        <fieldset className="flex items-center gap-3">
          <legend className="text-xs font-medium text-gray-500 mr-1">Metric</legend>

          {(
            [
              { value: "accuracy", label: "Field Accuracy" },
              { value: "latency", label: "Latency" },
            ] as const
          ).map((m) => (
            <label key={m.value} className="flex items-center gap-1 cursor-pointer select-none">
              <input
                type="radio"
                name="bic-metric"
                value={m.value}
                checked={metric === m.value}
                onChange={() => setMetric(m.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{m.label}</span>
            </label>
          ))}
        </fieldset>

        {/* model filter */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium text-gray-500">Models</span>
          {allModels.map((m) => (
            <button
              key={m}
              onClick={() => toggleModel(m)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                activeModels.includes(m)
                  ? "bg-gray-900 text-white"
                  : "bg-gray-100 text-gray-500 hover:bg-gray-200"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* track legend */}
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
      </div>

      <p className="text-xs text-gray-400">
        {metric === "accuracy"
          ? "Bars = mean field accuracy per impl · Error bars = ±1 std dev · Sorted best model first"
          : "Bars = median latency per impl · Error bars = IQR · Sorted fastest model first"}
      </p>

      <div className="overflow-x-auto">
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={400}>
            <BarChart
              data={data}
              margin={{ top: 10, right: 24, bottom: bottomMargin, left: 60 }}
              barCategoryGap="25%"
              barGap={1}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis
                dataKey="model"
                tick={{ fontSize: 11, fill: "#374151" }}
                axisLine={{ stroke: "#e5e7eb" }}
                tickLine={false}
                interval={0}
              />
              <YAxis
                domain={yProps.domain}
                tickFormatter={yProps.tickFormatter}
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                axisLine={false}
                tickLine={false}
                label={{
                  value: yProps.label,
                  angle: -90,
                  position: "insideLeft",
                  offset: -14,
                  fontSize: 11,
                  fill: "#9ca3af",
                }}
              />
              <Tooltip
                cursor={{ fill: "#f8fafc" }}
                content={(props) => (
                  <ChartTooltip {...props} impls={impls} metric={metric} />
                )}
              />
              <Legend
                verticalAlign="top"
                align="right"
                iconType="square"
                iconSize={10}
                formatter={(value) => (
                  <span className="text-xs text-gray-700">
                    {(value as string).split("/").slice(1).join("/")}
                  </span>
                )}
              />
              {impls.map((impl) => (
                <Bar
                  key={impl}
                  dataKey={impl}
                  name={impl}
                  fill={TRACK_COLORS[implTrack(impl)] ?? "#6b7280"}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={32}
                  isAnimationActive={false}
                >
                  <ErrorBar
                    dataKey={`${impl}_err`}
                    width={4}
                    strokeWidth={1.5}
                    stroke="#1e293b"
                    direction="y"
                  />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
