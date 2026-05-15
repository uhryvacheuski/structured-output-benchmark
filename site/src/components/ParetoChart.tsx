import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface Point {
  name: string;
  latency: number;
  accuracy: number;
  cost: number;
  impl: string;
  model: string;
}

interface ParetoChartProps {
  data: Point[];
  xKey: "latency" | "cost";
  yKey: "accuracy";
}

const TRACK_DOT_COLORS: Record<string, string> = {
  vanilla: "#3b82f6",
  framework: "#8b5cf6",
  format: "#f97316",
};

function implTrack(impl: string): string {
  if (impl.startsWith("vanilla/")) return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/")) return "format";
  return "other";
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: Point;
}

function CustomDot({ cx, cy, payload }: CustomDotProps) {
  if (!cx || !cy || !payload) return null;
  const color = TRACK_DOT_COLORS[implTrack(payload.impl)] ?? "#6b7280";
  return <circle cx={cx} cy={cy} r={5} fill={color} fillOpacity={0.8} />;
}

export function ParetoChart({ data, xKey }: ParetoChartProps) {
  const xLabel = xKey === "latency" ? "Median Latency (ms)" : "Cost per Call (USD)";

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
      <div className="flex gap-4 mb-3 text-xs">
        {Object.entries(TRACK_DOT_COLORS).map(([t, c]) => (
          <span key={t} className="flex items-center gap-1">
            <span className="inline-block w-3 h-3 rounded-full" style={{ background: c }} />
            {t}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={360}>
        <ScatterChart margin={{ top: 10, right: 30, bottom: 20, left: 10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis
            dataKey={xKey}
            name={xLabel}
            type="number"
            label={{ value: xLabel, position: "insideBottom", offset: -10, fontSize: 12 }}
          />
          <YAxis
            dataKey="accuracy"
            name="Field Accuracy (%)"
            domain={[0, 100]}
            label={{ value: "Field Accuracy (%)", angle: -90, position: "insideLeft", fontSize: 12 }}
          />
          <Tooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={({ payload }) => {
              if (!payload?.length) return null;
              const p = payload[0].payload as Point;
              return (
                <div className="bg-white border border-gray-200 rounded p-2 text-xs shadow">
                  <p className="font-semibold">{p.impl}</p>
                  <p className="text-gray-500">{p.model}</p>
                  <p>Latency: {p.latency.toFixed(0)} ms</p>
                  <p>Accuracy: {p.accuracy.toFixed(1)}%</p>
                  <p>Cost: ${p.cost.toFixed(5)}</p>
                </div>
              );
            }}
          />
          <Scatter data={data} shape={<CustomDot />} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
