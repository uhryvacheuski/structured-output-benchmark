import { useEffect, useState } from "react";
import { PairEntry, ResultsData, SummaryRow, Track, implTrack } from "./types";
import { LeaderboardTable } from "./components/LeaderboardTable";
import { DrilldownModal } from "./components/DrilldownModal";
import { AccuracyRankingChart } from "./components/AccuracyRankingChart";
import { AccuracyByLevelChart } from "./components/AccuracyByLevelChart";
import { LatencyChart } from "./components/LatencyChart";
import { TradeoffScatter } from "./components/TradeoffScatter";
import { BestImplChart } from "./components/BestImplChart";
import { Filters } from "./components/Filters";
import { PairsPage } from "./components/PairsPage";

const DEMO_DATA: ResultsData = {
  cells: [],
  summary: [],
  generated_at: "No data yet — run `sob run` then `sob report` to populate.",
};

export default function App() {
  const [data, setData] = useState<ResultsData>(DEMO_DATA);
  const [pairs, setPairs] = useState<PairEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<"leaderboard" | "pairs">("leaderboard");
  const [track, setTrack] = useState<Track>("all");
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [selectedLevels, setSelectedLevels] = useState<number[]>([]);
  const [drilldown, setDrilldown] = useState<SummaryRow | null>(null);

  useEffect(() => {
    fetch("./data/results.json")
      .then((r) => r.json())
      .then((d: ResultsData) => {
        setData(d);
        setLoading(false);
      })
      .catch(() => setLoading(false));

    fetch("./data/pairs.json")
      .then((r) => r.json())
      .then((d: PairEntry[]) => setPairs(d))
      .catch(() => {});
  }, []);

  const HIDDEN_MODELS = ["gpt-4.1", "gpt-4.1-mini", "gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-5.4-pro", "gpt-5.5-pro", "gemini-2.5-flash"];

  const allModels = [...new Set(data.summary.map((r) => r.model))].filter((m) => !HIDDEN_MODELS.includes(m)).sort();
  const allLevels = [...new Set(data.cells.map((c) => c.level))].sort((a, b) => a - b);

  const filtered: SummaryRow[] = data.summary.filter((r) => {
    if (track !== "all" && implTrack(r.impl) !== track) return false;
    if (selectedModels.length > 0 && !selectedModels.includes(r.model)) return false;
    if (r.mean_field_accuracy == null && r.mean_exact_match_rate == null && r.median_latency_ms == null) return false;
    if (r.impl.startsWith("format/") && r.impl !== "format/json") return false;
    if (r.impl === "framework/instructor") return false;
    if (HIDDEN_MODELS.includes(r.model)) return false;
    return true;
  });

  const filteredCells = data.cells.filter((c) => {
    if (HIDDEN_MODELS.includes(c.model)) return false;
    if (track !== "all" && implTrack(c.impl) !== track) return false;
    if (selectedModels.length > 0 && !selectedModels.includes(c.model)) return false;
    if (selectedLevels.length > 0 && !selectedLevels.includes(c.level)) return false;
    if (c.impl.startsWith("format/") && c.impl !== "format/json") return false;
    if (c.impl === "framework/instructor") return false;
    return true;
  });

  return (
    <div className="min-h-screen bg-gray-50">
      {drilldown && (
        <DrilldownModal
          row={drilldown}
          cells={data.cells}
          gold={data.gold ?? {}}
          onClose={() => setDrilldown(null)}
        />
      )}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              Structured Output Benchmark
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Latency · Correctness · Cost — across vanilla SDKs, frameworks, and prompt-only formats
            </p>
          </div>
          <nav className="flex gap-1 pb-0.5">
            {(["leaderboard", "pairs"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPage(p)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  page === p
                    ? "bg-gray-900 text-white"
                    : "text-gray-500 hover:bg-gray-100"
                }`}
              >
                {p === "leaderboard" ? "Leaderboard" : "Pairs"}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-screen-2xl mx-auto px-4 py-6 space-y-8">
        {page === "pairs" && <PairsPage pairs={pairs} />}
        {page === "leaderboard" && loading && (
          <div className="text-center text-gray-500 py-16">Loading results…</div>
        )}

        {page === "leaderboard" && !loading && data.summary.length === 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-6 text-center">
            <p className="text-amber-800 font-medium">No benchmark data yet.</p>
            <p className="text-amber-600 text-sm mt-2">
              Run <code className="bg-amber-100 px-1 rounded">sob run --config configs/quick.yaml</code> then{" "}
              <code className="bg-amber-100 px-1 rounded">sob report</code> to generate results.
            </p>
          </div>
        )}

        {page === "leaderboard" && !loading && data.summary.length > 0 && (
          <>
            <Filters
              track={track}
              onTrackChange={setTrack}
              allModels={allModels}
              selectedModels={selectedModels}
              onModelsChange={setSelectedModels}
              allLevels={allLevels}
              selectedLevels={selectedLevels}
              onLevelsChange={setSelectedLevels}
            />

            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3">
                Leaderboard
              </h2>
              <LeaderboardTable rows={filtered} onRowClick={setDrilldown} />
            </section>

            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3">
                Accuracy Ranking
              </h2>
              <AccuracyRankingChart cells={filteredCells} />
            </section>

            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3">
                Accuracy by Complexity Level
              </h2>
              <AccuracyByLevelChart cells={filteredCells} />
            </section>

            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3">
                Latency
              </h2>
              <LatencyChart cells={filteredCells} />
            </section>

            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3">
                Latency vs Accuracy Tradeoff
              </h2>
              <TradeoffScatter cells={filteredCells} />
            </section>

            <section>
              <h2 className="text-lg font-semibold text-gray-800 mb-3">
                Best Implementation per Model
              </h2>
              <BestImplChart cells={filteredCells} />
            </section>


            <p className="text-xs text-gray-400 text-right">
              Generated: {data.generated_at}
            </p>
          </>
        )}
      </main>
      <footer className="border-t border-gray-200 bg-white px-6 py-4 text-center text-xs text-gray-400">
        Built by{" "}
        <a
          href="https://wladek.dev"
          target="_blank"
          rel="noopener noreferrer"
          className="text-gray-500 hover:text-gray-700 underline underline-offset-2"
        >
          Władysław Grywaczewski
        </a>
        {" · "}
        <a
          href="https://github.com/grywaczewski/structured-output-benchmark"
          target="_blank"
          rel="noopener noreferrer"
          className="text-gray-500 hover:text-gray-700 underline underline-offset-2"
        >
          GitHub
        </a>
      </footer>
    </div>
  );
}
