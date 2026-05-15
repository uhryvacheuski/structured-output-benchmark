import { useState } from "react";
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

function stddev(vals: number[]): number {
  if (vals.length < 2) return 0;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1));
}

const TRACK_COLORS: Record<string, string> = {
  vanilla: "#3b82f6",
  framework: "#8b5cf6",
  format: "#f97316",
  other: "#6b7280",
};

function dominantTrack(impl: string): string {
  if (impl.startsWith("vanilla/")) return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/")) return "format";
  return "other";
}

interface ModelBar {
  label: string;
  mean: number;
  err: [number, number];
  track: string;
  n: number;
}

function buildData(cells: CellResult[], level: number | null): ModelBar[] {
  const filtered = level === null ? cells : cells.filter((c) => c.level === level);

  const groups = new Map<string, { vals: number[]; tracks: string[] }>();
  for (const c of filtered) {
    if (c.field_accuracy === null) continue;
    const g = groups.get(c.model) ?? { vals: [], tracks: [] };
    g.vals.push(c.field_accuracy * 100);
    g.tracks.push(dominantTrack(c.impl));
    groups.set(c.model, g);
  }

  const bars: ModelBar[] = [];
  for (const [model, { vals, tracks }] of groups) {
    if (vals.length === 0) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = stddev(vals);
    // pick the track that appears most often for this model
    const trackCounts = tracks.reduce<Record<string, number>>((acc, t) => {
      acc[t] = (acc[t] ?? 0) + 1;
      return acc;
    }, {});
    const track = Object.entries(trackCounts).sort((a, b) => b[1] - a[1])[0][0];
    bars.push({ label: model, mean, err: [Math.min(sd, mean), sd], track, n: vals.length });
  }

  return bars.sort((a, b) => b.mean - a.mean);
}

export function AccuracyByLevelChart({ cells }: { cells: CellResult[] }) {
  const levels = [...new Set(cells.map((c) => c.level))].sort((a, b) => a - b);
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);

  const data = buildData(cells, selectedLevel);

  if (data.length === 0)
    return <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>;

  const minWidth = Math.max(data.length * 70, 380);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
      {/* Level filter */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-medium text-gray-500 mr-1">Level</span>
        {[null, ...levels].map((lvl) => (
          <button
            key={lvl ?? "all"}
            onClick={() => setSelectedLevel(lvl)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              selectedLevel === lvl
                ? "bg-gray-900 text-white"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {lvl === null ? "All" : `Level ${lvl}`}
          </button>
        ))}
      </div>

      <p className="text-xs text-gray-400">
        Per model · aggregated across implementations · error bars = ±1 std dev across pairs
        {selectedLevel !== null ? ` at level ${selectedLevel}` : ""}
      </p>

      <div className="overflow-x-auto">
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={360}>
            <BarChart data={data} margin={{ top: 20, right: 20, bottom: 80, left: 50 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis
                dataKey="label"
                interval={0}
                angle={-35}
                textAnchor="end"
                tick={{ fontSize: 11, fill: "#374151" }}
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
                  const d = payload[0].payload as ModelBar;
                  return (
                    <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow">
                      <p className="font-semibold">{d.label}</p>
                      <p>Mean: {d.mean.toFixed(1)}%</p>
                      <p>Std dev: ±{d.err[1].toFixed(1)}%</p>
                      <p className="text-gray-400">n = {d.n} pairs</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="mean" maxBarSize={48} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                {data.map((d, i) => (
                  <Cell key={i} fill={TRACK_COLORS[d.track] ?? "#6b7280"} />
                ))}
                <ErrorBar dataKey="err" width={5} strokeWidth={1.5} stroke="#1e293b" direction="y" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
