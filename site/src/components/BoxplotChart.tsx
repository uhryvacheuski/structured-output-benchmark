import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CellResult } from "../types";

type Dimension = "model" | "impl" | "track" | "level";
type Metric = "latency" | "cost";

interface BoxStats {
  label: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  n: number;
}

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

function computeBox(values: number[]): Omit<BoxStats, "label"> {
  const sorted = values.filter((v) => isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return { min: 0, q1: 0, median: 0, q3: 0, max: 0, n: 0 };
  return {
    min: sorted[0],
    q1: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    q3: quantile(sorted, 0.75),
    max: sorted[sorted.length - 1],
    n: sorted.length,
  };
}

function getGroupKey(cell: CellResult, dim: Dimension): string {
  switch (dim) {
    case "model": return cell.model;
    case "impl":  return cell.impl;
    case "track": return implTrack(cell.impl);
    case "level": return `Level ${cell.level}`;
  }
}

function getMetricValue(cell: CellResult, metric: Metric): number | null {
  return metric === "latency" ? cell.latency_median_ms : cell.mean_cost_usd;
}

function buildBoxData(cells: CellResult[], dim: Dimension, metric: Metric): BoxStats[] {
  const groups = new Map<string, number[]>();
  for (const cell of cells) {
    const key = getGroupKey(cell, dim);
    const val = getMetricValue(cell, metric);
    if (val === null || !isFinite(val)) continue;
    const arr = groups.get(key) ?? [];
    arr.push(val);
    groups.set(key, arr);
  }

  const rows: BoxStats[] = [];
  for (const [label, values] of groups) {
    rows.push({ label, ...computeBox(values) });
  }

  // Sort: level numerically, others alphabetically
  if (dim === "level") {
    rows.sort((a, b) => {
      const na = parseInt(a.label.replace("Level ", ""), 10);
      const nb = parseInt(b.label.replace("Level ", ""), 10);
      return na - nb;
    });
  } else {
    rows.sort((a, b) => a.label.localeCompare(b.label));
  }

  return rows;
}

// Custom Bar shape that renders a classic boxplot.
// recharts passes x, y, width, height for Bar with dataKey="max":
//   y = yScale(max), y + height = yScale(0 / baseline)
// So: yFor(v) = y + height * (1 - v / payload.max)
function BoxShape(props: any) {
  const { x, y, width, height, payload } = props as {
    x: number; y: number; width: number; height: number; payload: BoxStats;
  };

  if (!payload || payload.n === 0 || payload.max === 0 || height <= 0) return null;

  const { min, q1, median, q3, max } = payload;
  const yFor = (v: number) => y + height * (1 - v / max);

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
      {/* upper whisker line */}
      <line x1={cx} y1={yQ3} x2={cx} y2={yMax} stroke="#64748b" strokeWidth={1.5} />
      {/* lower whisker line */}
      <line x1={cx} y1={yQ1} x2={cx} y2={yMin} stroke="#64748b" strokeWidth={1.5} />
      {/* max cap */}
      <line x1={cx - capW} y1={yMax} x2={cx + capW} y2={yMax} stroke="#64748b" strokeWidth={1.5} />
      {/* min cap */}
      <line x1={cx - capW} y1={yMin} x2={cx + capW} y2={yMin} stroke="#64748b" strokeWidth={1.5} />
      {/* IQR box */}
      <rect
        x={bx}
        y={yQ3}
        width={bw}
        height={Math.max(yQ1 - yQ3, 1)}
        fill="#3b82f6"
        fillOpacity={0.25}
        stroke="#3b82f6"
        strokeWidth={1.5}
        rx={2}
      />
      {/* median line */}
      <line x1={bx} y1={yMed} x2={bx + bw} y2={yMed} stroke="#1d4ed8" strokeWidth={2.5} />
    </g>
  );
}


interface BoxplotChartProps {
  cells: CellResult[];
}

const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: "model", label: "Model" },
  { value: "impl",  label: "Implementation" },
  { value: "track", label: "Track" },
  { value: "level", label: "Complexity Level" },
];

const METRICS: { value: Metric; label: string }[] = [
  { value: "latency", label: "Latency (ms)" },
  { value: "cost",    label: "Cost per Call (USD)" },
];

export function BoxplotChart({ cells }: BoxplotChartProps) {
  const [dimension, setDimension] = useState<Dimension>("model");
  const [metric, setMetric]       = useState<Metric>("latency");

  const boxData = buildBoxData(cells, dimension, metric);

  const yLabel   = metric === "latency" ? "Latency (ms)" : "Cost (USD)";
  const yFormat  = metric === "latency"
    ? (v: number) => `${v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)}`}`
    : (v: number) => `$${v.toFixed(5)}`;

  const fmtVal = metric === "latency"
    ? (v: number) => `${v.toFixed(0)} ms`
    : (v: number) => `$${v.toFixed(6)}`;

  const chartHeight = 360;
  // Widen the chart when there are many groups so boxes don't become too thin
  const minWidth = Math.max(boxData.length * 80, 500);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap gap-6">
        <fieldset className="flex items-center gap-2">
          <legend className="text-xs font-medium text-gray-500 mr-2">Group by</legend>
          {DIMENSIONS.map((d) => (
            <label key={d.value} className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="dimension"
                value={d.value}
                checked={dimension === d.value}
                onChange={() => setDimension(d.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{d.label}</span>
            </label>
          ))}
        </fieldset>

        <fieldset className="flex items-center gap-2">
          <legend className="text-xs font-medium text-gray-500 mr-2">Metric</legend>
          {METRICS.map((m) => (
            <label key={m.value} className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="metric"
                value={m.value}
                checked={metric === m.value}
                onChange={() => setMetric(m.value)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">{m.label}</span>
            </label>
          ))}
        </fieldset>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 h-0.5 bg-slate-400" />
          min / max
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-3 rounded-sm bg-blue-400 opacity-50 border border-blue-500" />
          IQR (Q1–Q3)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 h-0.5 bg-blue-700" style={{ height: 2 }} />
          median
        </span>
        <span className="ml-2 text-gray-400">n = observations per group</span>
      </div>

      {boxData.length === 0 ? (
        <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <div style={{ minWidth }}>
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart
                data={boxData}
                margin={{ top: 10, right: 20, bottom: 90, left: 70 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis
                  dataKey="label"
                  type="category"
                  angle={-35}
                  textAnchor="end"
                  interval={0}
                  tick={{ fontSize: 11, fill: "#374151" }}
                />
                <YAxis
                  domain={[0, "auto"]}
                  tickFormatter={yFormat}
                  tick={{ fontSize: 11 }}
                  label={{
                    value: yLabel,
                    angle: -90,
                    position: "insideLeft",
                    offset: -10,
                    fontSize: 12,
                    fill: "#6b7280",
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
                        <p className="text-gray-500">n = {d.n} observations</p>
                        <div className="border-t border-gray-100 mt-1 pt-1 space-y-0.5">
                          <p>max: {fmtVal(d.max)}</p>
                          <p>Q3:&nbsp; {fmtVal(d.q3)}</p>
                          <p className="font-medium text-blue-700">median: {fmtVal(d.median)}</p>
                          <p>Q1:&nbsp; {fmtVal(d.q1)}</p>
                          <p>min: {fmtVal(d.min)}</p>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="max"
                  shape={<BoxShape />}
                  isAnimationActive={false}
                  fill="transparent"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
