import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ErrorBar,
  ResponsiveContainer,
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

function stddev(vals: number[]): number {
  if (vals.length < 2) return 0;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1));
}

interface BarData {
  label: string;
  impl: string;
  model: string;
  mean: number;
  err: [number, number];
  n: number;
}

export function AccuracyRankingChart({ cells }: { cells: CellResult[] }) {
  const groups = new Map<string, { vals: number[]; impl: string; model: string }>();
  for (const c of cells) {
    if (c.field_accuracy === null) continue;
    const key = `${c.impl}||${c.model}`;
    const g = groups.get(key) ?? { vals: [], impl: c.impl, model: c.model };
    g.vals.push(c.field_accuracy * 100);
    groups.set(key, g);
  }

  const data: BarData[] = [];
  for (const [, { vals, impl, model }] of groups) {
    if (vals.length === 0) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = stddev(vals);
    data.push({
      label: `${impl}\n${model}`,
      impl,
      model,
      mean,
      err: [Math.min(sd, mean), sd],
      n: vals.length,
    });
  }
  data.sort((a, b) => b.mean - a.mean);

  if (data.length === 0)
    return <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>;

  const minWidth = Math.max(data.length * 64, 400);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
      <div className="flex flex-wrap gap-4 mb-3 text-xs text-gray-500">
        {(["vanilla", "framework", "format"] as const).map((t) => (
          <span key={t} className="flex items-center gap-1">
            <span className="inline-block w-3 h-3 rounded-sm" style={{ background: TRACK_COLORS[t] }} />
            {t}
          </span>
        ))}
        <span className="ml-2 text-gray-400">error bars = ±1 std dev across pairs</span>
      </div>
      <div className="overflow-x-auto">
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={380}>
            <BarChart data={data} margin={{ top: 20, right: 20, bottom: 100, left: 50 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis
                dataKey="label"
                interval={0}
                angle={-40}
                textAnchor="end"
                tick={{ fontSize: 10, fill: "#374151" }}
                axisLine={{ stroke: "#e5e7eb" }}
                tickLine={false}
              />
              <YAxis
                domain={[0, "auto"]}
                tickFormatter={(v: number) => `${Math.round(v)}%`}
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                axisLine={false}
                tickLine={false}
                label={{
                  value: "Field Accuracy (%)",
                  angle: -90,
                  position: "insideLeft",
                  offset: -10,
                  fontSize: 11,
                  fill: "#9ca3af",
                }}
              />
              <Tooltip
                cursor={{ fill: "#f8fafc" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as BarData;
                  return (
                    <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow">
                      <p className="font-semibold">{d.impl}</p>
                      <p className="text-gray-500">{d.model}</p>
                      <p>Mean: {d.mean.toFixed(1)}%</p>
                      <p>Std dev: ±{d.err[1].toFixed(1)}%</p>
                      <p className="text-gray-400">n = {d.n} pairs</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="mean" maxBarSize={40} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                {data.map((d, i) => (
                  <Cell key={i} fill={TRACK_COLORS[implTrack(d.impl)] ?? "#6b7280"} />
                ))}
                <ErrorBar dataKey="err" width={4} strokeWidth={1.5} stroke="#1e293b" direction="y" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
