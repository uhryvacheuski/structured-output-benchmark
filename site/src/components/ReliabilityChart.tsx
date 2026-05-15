import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CellResult } from "../types";

interface ReliabilityRow {
  label: string;
  exact_match: number;
  schema_only: number;
  schema_invalid: number;
  error: number;
  n_trials: number;
}

const SEGMENTS = [
  { key: "exact_match" as const, label: "Exact match", color: "#10b981" },
  { key: "schema_only" as const, label: "Schema valid, not exact", color: "#3b82f6" },
  { key: "schema_invalid" as const, label: "Schema invalid", color: "#f97316" },
  { key: "error" as const, label: "Error / failed", color: "#ef4444" },
];

function buildData(cells: CellResult[]): ReliabilityRow[] {
  const groups = new Map<
    string,
    { totalTrials: number; okTrials: number; schemaValidOk: number; exactMatchOk: number }
  >();

  for (const c of cells) {
    const nTrials = c.n_trials ?? 0;
    const nOk = c.n_ok ?? 0;
    const g = groups.get(c.impl) ?? {
      totalTrials: 0,
      okTrials: 0,
      schemaValidOk: 0,
      exactMatchOk: 0,
    };
    g.totalTrials += nTrials;
    g.okTrials += nOk;
    g.schemaValidOk += (c.schema_valid_rate ?? 0) * nOk;
    g.exactMatchOk += (c.exact_match_rate ?? 0) * nOk;
    groups.set(c.impl, g);
  }

  const rows: ReliabilityRow[] = [];
  for (const [label, { totalTrials, okTrials, schemaValidOk, exactMatchOk }] of groups) {
    if (totalTrials === 0) continue;
    const errorRate = (totalTrials - okTrials) / totalTrials;
    const svRate = okTrials > 0 ? schemaValidOk / okTrials : 0;
    const emRate = okTrials > 0 ? exactMatchOk / okTrials : 0;

    // Partition of all trials into four mutually exclusive outcomes
    const pError = errorRate * 100;
    const pSchemaInvalid = (1 - errorRate) * (1 - svRate) * 100;
    const pSchemaOnly = (1 - errorRate) * svRate * (1 - emRate) * 100;
    const pExact = (1 - errorRate) * svRate * emRate * 100;

    rows.push({
      label,
      exact_match: pExact,
      schema_only: pSchemaOnly,
      schema_invalid: pSchemaInvalid,
      error: pError,
      n_trials: totalTrials,
    });
  }

  return rows.sort((a, b) => b.exact_match - a.exact_match);
}

export function ReliabilityChart({ cells }: { cells: CellResult[] }) {
  const data = buildData(cells);

  if (data.length === 0)
    return <p className="text-center text-gray-400 py-12 text-sm">No data for current filters.</p>;

  const minWidth = Math.max(data.length * 64, 400);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
      <p className="text-xs text-gray-400 mb-3">
        100 % stacked — each bar shows what fraction of calls land in each outcome. Sorted best → worst (exact match %).
      </p>
      <div className="overflow-x-auto">
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={360}>
            <BarChart data={data} margin={{ top: 10, right: 20, bottom: 100, left: 50 }}>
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
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                axisLine={false}
                tickLine={false}
                label={{
                  value: "% of trials",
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
                  const d = payload[0].payload as ReliabilityRow;
                  return (
                    <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow min-w-[220px]">
                      <p className="font-semibold mb-1">{d.label}</p>
                      <p className="text-gray-400 mb-2">n = {d.n_trials} trials</p>
                      {[...SEGMENTS].reverse().map(({ key, label, color }) => (
                        <div key={key} className="flex items-center justify-between gap-4 py-0.5">
                          <span className="flex items-center gap-1">
                            <span
                              className="w-2.5 h-2.5 rounded-sm inline-block flex-shrink-0"
                              style={{ background: color }}
                            />
                            {label}
                          </span>
                          <span className="font-mono tabular-nums">
                            {(d[key] as number).toFixed(1)}%
                          </span>
                        </div>
                      ))}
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
                  const seg = SEGMENTS.find((s) => s.key === value);
                  return <span className="text-xs text-gray-700">{seg?.label ?? value}</span>;
                }}
              />
              {SEGMENTS.map(({ key, color }) => (
                <Bar
                  key={key}
                  dataKey={key}
                  stackId="a"
                  fill={color}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
