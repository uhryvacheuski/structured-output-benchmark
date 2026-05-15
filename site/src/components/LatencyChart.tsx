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

type View = "model" | "impl" | "level";

const PALETTE = ["#3b82f6", "#f97316", "#8b5cf6", "#10b981", "#ef4444", "#f59e0b", "#06b6d4"];

const TRACK_COLORS: Record<string, string> = {
  vanilla: "#3b82f6",
  framework: "#8b5cf6",
  format: "#f97316",
};

const TRACKS = ["vanilla", "framework", "format"] as const;
type TrackName = (typeof TRACKS)[number];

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

function fmtMs(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)} ms`;
}

// ── By Model ──────────────────────────────────────────────────────────────────

interface ModelBar {
  label: string;
  median: number;
  q1: number;
  q3: number;
  p95: number;
  err: [number, number];
  n: number;
}

function buildByModel(cells: CellResult[]): ModelBar[] {
  const groups = new Map<string, { latencies: number[]; p95s: number[] }>();
  for (const c of cells) {
    if (!c.latency_median_ms) continue;
    const g = groups.get(c.model) ?? { latencies: [], p95s: [] };
    g.latencies.push(c.latency_median_ms);
    if (c.latency_p95_ms) g.p95s.push(c.latency_p95_ms);
    groups.set(c.model, g);
  }
  const result: ModelBar[] = [];
  for (const [label, { latencies, p95s }] of groups) {
    const sorted = [...latencies].sort((a, b) => a - b);
    const sorted95 = [...p95s].sort((a, b) => a - b);
    const med = quantile(sorted, 0.5);
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const p95 = sorted95.length > 0 ? quantile(sorted95, 0.5) : q3;
    result.push({ label, median: med, q1, q3, p95, err: [med - q1, q3 - med], n: latencies.length });
  }
  return result.sort((a, b) => a.median - b.median);
}

// ── By Impl (with buckets) ────────────────────────────────────────────────────

interface ImplRow {
  label: string;
  _sort: number;
  [key: string]: unknown;
}

// activeBuckets: mix of track names ("vanilla") and specific impls ("vanilla/openai").
// Track names aggregate all matching impls; specific impls override their track.
function buildByBuckets(cells: CellResult[], models: string[], activeBuckets: string[]): ImplRow[] {
  const acc = new Map<string, Map<string, number[]>>();
  for (const c of cells) {
    if (!c.latency_median_ms) continue;
    const track = implTrack(c.impl);
    const bucket = activeBuckets.includes(c.impl)
      ? c.impl
      : activeBuckets.includes(track)
      ? track
      : null;
    if (!bucket) continue;
    if (!acc.has(bucket)) acc.set(bucket, new Map());
    const byModel = acc.get(bucket)!;
    const arr = byModel.get(c.model) ?? [];
    arr.push(c.latency_median_ms);
    byModel.set(c.model, arr);
  }
  const rows: ImplRow[] = [];
  for (const [label, byModel] of acc) {
    const row: ImplRow = { label, _sort: 0 };
    const allMeds: number[] = [];
    models.forEach((model, i) => {
      const vals = byModel.get(model);
      if (vals && vals.length > 0) {
        const sorted = [...vals].sort((a, b) => a - b);
        const med = quantile(sorted, 0.5);
        const q1 = quantile(sorted, 0.25);
        const q3 = quantile(sorted, 0.75);
        row[`m${i}`] = med;
        row[`m${i}_err`] = [med - q1, q3 - med];
        row[`m${i}_q1`] = q1;
        row[`m${i}_q3`] = q3;
        row[`m${i}_n`] = vals.length;
        allMeds.push(med);
      }
    });
    row._sort = allMeds.length > 0 ? allMeds.reduce((a, b) => a + b, 0) / allMeds.length : Infinity;
    rows.push(row);
  }
  return rows.sort((a, b) => (a._sort as number) - (b._sort as number));
}

// ── By Level ──────────────────────────────────────────────────────────────────

interface LevelRow {
  level: string;
  [key: string]: unknown;
}

function buildByLevel(cells: CellResult[]): { data: LevelRow[]; presentTracks: TrackName[] } {
  const acc = new Map<number, Map<TrackName, number[]>>();
  for (const c of cells) {
    if (!c.latency_median_ms) continue;
    const track = implTrack(c.impl) as TrackName;
    if (!(TRACKS as readonly string[]).includes(track)) continue;
    if (!acc.has(c.level)) acc.set(c.level, new Map());
    const byTrack = acc.get(c.level)!;
    const arr = byTrack.get(track) ?? [];
    arr.push(c.latency_median_ms);
    byTrack.set(track, arr);
  }
  const levels = [...acc.keys()].sort((a, b) => a - b);
  const data: LevelRow[] = levels.map((level) => {
    const row: LevelRow = { level: `Level ${level}` };
    const byTrack = acc.get(level)!;
    for (const track of TRACKS) {
      const vals = byTrack.get(track) ?? [];
      if (vals.length > 0) {
        const sorted = [...vals].sort((a, b) => a - b);
        const med = quantile(sorted, 0.5);
        const q1 = quantile(sorted, 0.25);
        const q3 = quantile(sorted, 0.75);
        row[track] = med;
        row[`${track}_err`] = [med - q1, q3 - med];
        row[`${track}_q1`] = q1;
        row[`${track}_q3`] = q3;
        row[`${track}_n`] = vals.length;
      }
    }
    return row;
  });
  const presentTracks = TRACKS.filter((t) => data.some((r) => r[t] != null));
  return { data, presentTracks };
}

// ── Controls ──────────────────────────────────────────────────────────────────

const VIEWS: { value: View; label: string }[] = [
  { value: "model", label: "By Model" },
  { value: "impl", label: "By Implementation" },
  { value: "level", label: "By Difficulty Level" },
];

function Controls({ view, setView }: { view: View; setView: (v: View) => void }) {
  return (
    <fieldset className="flex items-center gap-3 flex-wrap">
      <legend className="text-xs font-medium text-gray-500 mr-1">View</legend>
      {VIEWS.map((v) => (
        <label key={v.value} className="flex items-center gap-1 cursor-pointer select-none">
          <input
            type="radio"
            name="latency-view"
            value={v.value}
            checked={view === v.value}
            onChange={() => setView(v.value)}
            className="accent-blue-600"
          />
          <span className="text-sm text-gray-700">{v.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

const Y_AXIS_PROPS = {
  tickFormatter: fmtMs,
  tick: { fontSize: 11, fill: "#9ca3af" },
  axisLine: false as const,
  tickLine: false as const,
  domain: [0, "auto"] as [number, string],
  label: {
    value: "Latency",
    angle: -90,
    position: "insideLeft" as const,
    offset: -14,
    fontSize: 11,
    fill: "#9ca3af",
  },
};

// ── Main component ────────────────────────────────────────────────────────────

export function LatencyChart({ cells }: { cells: CellResult[] }) {
  const [view, setView] = useState<View>("model");
  const [implBuckets, setImplBuckets] = useState<string[] | null>(null);
  const models = [...new Set(cells.map((c) => c.model))].sort();

  // Available options for the impl filter
  const availableTracks = ([...new Set(cells.map((c) => implTrack(c.impl)))] as string[])
    .filter((t) => t !== "other")
    .sort();
  const availableImpls = [...new Set(cells.map((c) => c.impl))].sort();
  // Default: all tracks as aggregate buckets
  const activeBuckets = implBuckets ?? availableTracks;

  function toggleBucket(b: string) {
    const cur = implBuckets ?? availableTracks;
    setImplBuckets(cur.includes(b) ? cur.filter((x) => x !== b) : [...cur, b]);
  }

  // ── Model view ──
  if (view === "model") {
    const data = buildByModel(cells);
    const minWidth = Math.max(data.length * 80, 300);
    return (
      <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
        <Controls view={view} setView={setView} />
        <p className="text-xs text-gray-400">
          Bar = median · Error bars = IQR (Q1–Q3) · Tooltip shows p95
        </p>
        {data.length === 0 ? (
          <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <div style={{ minWidth }}>
              <ResponsiveContainer width="100%" height={360}>
                <BarChart data={data} margin={{ top: 10, right: 24, bottom: 60, left: 60 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                  <XAxis
                    dataKey="label"
                    angle={-35}
                    textAnchor="end"
                    interval={0}
                    tick={{ fontSize: 11, fill: "#374151" }}
                    axisLine={{ stroke: "#e5e7eb" }}
                    tickLine={false}
                  />
                  <YAxis {...Y_AXIS_PROPS} />
                  <Tooltip
                    cursor={{ fill: "#f8fafc" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as ModelBar;
                      return (
                        <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow">
                          <p className="font-semibold">{d.label}</p>
                          <p>Median: {fmtMs(d.median)}</p>
                          <p className="text-gray-500">
                            Q1: {fmtMs(d.q1)} · Q3: {fmtMs(d.q3)}
                          </p>
                          <p className="text-orange-500">p95: {fmtMs(d.p95)}</p>
                          <p className="text-gray-400">n = {d.n} observations</p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="median"
                    fill="#3b82f6"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={56}
                    isAnimationActive={false}
                  >
                    <ErrorBar
                      dataKey="err"
                      width={6}
                      strokeWidth={1.5}
                      stroke="#1e293b"
                      direction="y"
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Impl view ──
  if (view === "impl") {
    const data = buildByBuckets(cells, models, activeBuckets);
    const maxLabelLen = Math.max(...data.map((r) => (r.label as string).length), 0);
    const bottomMargin = Math.min(maxLabelLen * 5 + 20, 100);
    const minWidth = Math.max(data.length * models.length * 38 + 160, 420);
    return (
      <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
        <Controls view={view} setView={setView} />

        {/* Implementation filter */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-gray-500 w-16 flex-shrink-0">Tracks</span>
            {availableTracks.map((t) => (
              <button
                key={t}
                onClick={() => toggleBucket(t)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  activeBuckets.includes(t)
                    ? "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-gray-500 w-16 flex-shrink-0">Impls</span>
            {availableImpls.map((impl) => (
              <button
                key={impl}
                onClick={() => toggleBucket(impl)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  activeBuckets.includes(impl)
                    ? "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                }`}
              >
                {impl}
              </button>
            ))}
          </div>
        </div>

        <p className="text-xs text-gray-400">
          Track pills aggregate all implementations in that group · Error bars = IQR · Sorted fastest → slowest
        </p>
        {data.length === 0 ? (
          <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <div style={{ minWidth }}>
              <ResponsiveContainer width="100%" height={380}>
                <BarChart
                  data={data}
                  margin={{ top: 10, right: 24, bottom: bottomMargin, left: 60 }}
                  barCategoryGap="28%"
                  barGap={3}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                  <XAxis
                    dataKey="label"
                    angle={-35}
                    textAnchor="end"
                    interval={0}
                    tick={{ fontSize: 11, fill: "#374151" }}
                    axisLine={{ stroke: "#e5e7eb" }}
                    tickLine={false}
                  />
                  <YAxis {...Y_AXIS_PROPS} />
                  <Tooltip
                    cursor={{ fill: "#f8fafc" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const entries = payload
                        .filter((p) => !String(p.dataKey).includes("_err"))
                        .sort((a, b) => (a.value as number) - (b.value as number));
                      if (!entries.length) return null;
                      const row = entries[0].payload as ImplRow;
                      return (
                        <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow min-w-[200px]">
                          <p className="font-semibold mb-1">{row.label as string}</p>
                          {entries.map((p, rank) => {
                            const idx = parseInt((p.dataKey as string).slice(1), 10);
                            const q1 = row[`m${idx}_q1`] as number;
                            const q3 = row[`m${idx}_q3`] as number;
                            return (
                              <div key={idx} className="py-0.5">
                                <div className="flex justify-between gap-4">
                                  <span className="flex items-center gap-1">
                                    <span
                                      className="w-2.5 h-2.5 rounded-sm inline-block flex-shrink-0"
                                      style={{ background: p.fill }}
                                    />
                                    {models[idx]}
                                  </span>
                                  <span className="font-mono">
                                    {fmtMs(p.value as number)}
                                    {rank === 0 && (
                                      <span className="ml-1 text-emerald-600 text-[10px]">
                                        fastest
                                      </span>
                                    )}
                                  </span>
                                </div>
                                {q1 != null && q3 != null && (
                                  <div className="flex justify-between text-gray-400 tabular-nums mt-0.5 pl-4">
                                    <span>Q1 {fmtMs(q1)}</span>
                                    <span>Q3 {fmtMs(q3)}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    }}
                  />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    iconType="square"
                    iconSize={10}
                    formatter={(value) => {
                      const idx = parseInt(value.slice(1), 10);
                      return <span className="text-xs text-gray-700">{models[idx]}</span>;
                    }}
                  />
                  {models.map((model, i) => (
                    <Bar
                      key={model}
                      dataKey={`m${i}`}
                      name={`m${i}`}
                      fill={PALETTE[i % PALETTE.length]}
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
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Level view ──
  const { data: levelData, presentTracks } = buildByLevel(cells);
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm space-y-4">
      <Controls view={view} setView={setView} />
      <p className="text-xs text-gray-400">
        Bar = median · Error bars = IQR (Q1–Q3) across pairs at that difficulty
      </p>
      {levelData.length === 0 ? (
        <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>
      ) : (
        <ResponsiveContainer width="100%" height={360}>
          <BarChart
            data={levelData}
            margin={{ top: 10, right: 24, bottom: 20, left: 60 }}
            barCategoryGap="28%"
            barGap={3}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
            <XAxis
              dataKey="level"
              tick={{ fontSize: 12 }}
              axisLine={{ stroke: "#e5e7eb" }}
              tickLine={false}
            />
            <YAxis {...Y_AXIS_PROPS} />
            <Tooltip
              cursor={{ fill: "#f8fafc" }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const entries = payload
                  .filter((p) => !String(p.dataKey).includes("_err"))
                  .sort((a, b) => (a.value as number) - (b.value as number));
                if (!entries.length) return null;
                const row = entries[0].payload as LevelRow;
                return (
                  <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow min-w-[180px]">
                    <p className="font-semibold mb-1">{label}</p>
                    {entries.map((p) => {
                      const track = p.dataKey as string;
                      const q1 = row[`${track}_q1`] as number;
                      const q3 = row[`${track}_q3`] as number;
                      return (
                        <div key={track} className="py-0.5">
                          <div className="flex justify-between gap-4">
                            <span className="flex items-center gap-1">
                              <span
                                className="w-2.5 h-2.5 rounded-sm inline-block flex-shrink-0"
                                style={{ background: p.fill }}
                              />
                              {track}
                            </span>
                            <span className="font-mono">{fmtMs(p.value as number)}</span>
                          </div>
                          {q1 != null && q3 != null && (
                            <div className="flex justify-between text-gray-400 tabular-nums mt-0.5 pl-4">
                              <span>Q1 {fmtMs(q1)}</span>
                              <span>Q3 {fmtMs(q3)}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              }}
            />
            <Legend
              verticalAlign="top"
              align="right"
              iconType="square"
              iconSize={10}
              formatter={(v) => <span className="text-xs text-gray-700">{v}</span>}
            />
            {presentTracks.map((track) => (
              <Bar
                key={track}
                dataKey={track}
                name={track}
                fill={TRACK_COLORS[track]}
                radius={[3, 3, 0, 0]}
                maxBarSize={40}
                isAnimationActive={false}
              >
                <ErrorBar
                  dataKey={`${track}_err`}
                  width={5}
                  strokeWidth={1.5}
                  stroke="#1e293b"
                  direction="y"
                />
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
