import { useEffect, useState } from "react";
import { CellResult, SummaryRow, TrialDetail } from "../types";

interface Props {
  row: SummaryRow;
  cells: CellResult[];
  gold: Record<string, Record<string, unknown>>;
  onClose: () => void;
}

export function DrilldownModal({ row, cells, gold, onClose }: Props) {
  const [expandedPair, setExpandedPair] = useState<string | null>(null);
  const [expandedTrial, setExpandedTrial] = useState<string | null>(null);

  const pairs = cells
    .filter((c) => c.impl === row.impl && c.model === row.model)
    .sort((a, b) => a.level - b.level || a.pair_id.localeCompare(b.pair_id));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function togglePair(pairId: string) {
    setExpandedPair(expandedPair === pairId ? null : pairId);
    setExpandedTrial(null);
  }

  function toggleTrial(key: string) {
    setExpandedTrial(expandedTrial === key ? null : key);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {row.impl} · {row.model}
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              {pairs.length} pairs · click a pair to expand trials
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none px-2">
            ✕
          </button>
        </div>

        {/* Table */}
        <div className="overflow-y-auto flex-1">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 sticky top-0 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Pair</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Lvl</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Field Acc.</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Exact</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Schema</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Latency p50</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Trials</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pairs.map((c) => (
                <>
                  {/* Pair summary row */}
                  <tr
                    key={c.pair_id}
                    className="hover:bg-gray-50 cursor-pointer transition-colors"
                    onClick={() => togglePair(c.pair_id)}
                  >
                    <td className="px-4 py-2.5 font-mono text-xs text-gray-700">{c.pair_id}</td>
                    <td className="px-4 py-2.5 text-gray-500">{c.level}</td>
                    <td className="px-4 py-2.5">{fmtPct(c.field_accuracy)}</td>
                    <td className="px-4 py-2.5">{fmtPct(c.exact_match_rate)}</td>
                    <td className="px-4 py-2.5">{fmtPct(c.schema_valid_rate)}</td>
                    <td className="px-4 py-2.5 text-gray-600">
                      {c.latency_median_ms != null
                        ? `${c.latency_median_ms.toFixed(0)} ms`
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-blue-500 select-none">
                      {expandedPair === c.pair_id ? "▲ hide" : `▼ ${c.trials?.length ?? 0}`}
                    </td>
                  </tr>

                  {/* Trials sub-rows */}
                  {expandedPair === c.pair_id && (c.trials ?? []).map((t) => {
                    const trialKey = `${c.pair_id}-${t.trial_idx}`;
                    const fieldAcc = t.fields_total ? (t.fields_correct ?? 0) / t.fields_total : null;
                    return (
                      <>
                        <tr
                          key={trialKey}
                          className="bg-gray-50 hover:bg-blue-50 cursor-pointer transition-colors"
                          onClick={() => toggleTrial(trialKey)}
                        >
                          <td className="pl-10 pr-4 py-2 text-xs text-gray-400 font-mono">
                            trial {t.trial_idx}
                          </td>
                          <td />
                          <td className="px-4 py-2">{fmtPct(fieldAcc)}</td>
                          <td className="px-4 py-2">
                            {t.exact_match == null ? <span className="text-gray-300">—</span>
                              : t.exact_match
                              ? <span className="text-green-700 font-medium">✓</span>
                              : <span className="text-red-600 font-medium">✗</span>}
                          </td>
                          <td className="px-4 py-2">
                            {t.schema_valid == null ? <span className="text-gray-300">—</span>
                              : t.schema_valid
                              ? <span className="text-green-700 font-medium">✓</span>
                              : <span className="text-red-600 font-medium">✗</span>}
                          </td>
                          <td className="px-4 py-2 text-gray-500 text-xs">
                            {t.total_ms != null ? `${t.total_ms.toFixed(0)} ms` : "—"}
                          </td>
                          <td className="px-4 py-2 text-xs text-blue-400 select-none">
                            {t.error ? "⚠ error" : expandedTrial === trialKey ? "▲" : "▼ output"}
                          </td>
                        </tr>

                        {expandedTrial === trialKey && (
                          <tr key={`${trialKey}-output`}>
                            <td colSpan={7} className="px-6 pb-4 bg-blue-50">
                              {t.error ? (
                                <pre className="text-xs bg-red-950 text-red-200 rounded-lg p-4 overflow-x-auto whitespace-pre-wrap break-words max-h-60 mt-2">
                                  {t.error}
                                </pre>
                              ) : (
                                <div className="grid grid-cols-2 gap-3 mt-2">
                                  <div>
                                    <p className="text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Gold</p>
                                    <pre className="text-xs bg-green-950 text-green-100 rounded-lg p-4 overflow-x-auto whitespace-pre-wrap break-words max-h-72">
                                      {gold[c.pair_id] ? JSON.stringify(gold[c.pair_id], null, 2) : "—"}
                                    </pre>
                                  </div>
                                  <div>
                                    <p className="text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">
                                      Trial {t.trial_idx} output
                                    </p>
                                    <pre className="text-xs bg-gray-900 text-gray-100 rounded-lg p-4 overflow-x-auto whitespace-pre-wrap break-words max-h-72">
                                      {t.raw_output == null
                                        ? "no output"
                                        : typeof t.raw_output === "string"
                                        ? t.raw_output
                                        : JSON.stringify(t.raw_output, null, 2)}
                                    </pre>
                                  </div>
                                </div>
                              )}
                              {!t.error && gold[c.pair_id] && t.raw_output && typeof t.raw_output === "object" && (
                                <DiffHints
                                  gold={gold[c.pair_id]}
                                  output={t.raw_output as Record<string, unknown>}
                                />
                              )}
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  })}
                </>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DiffHints({ gold, output }: { gold: Record<string, unknown>; output: Record<string, unknown> }) {
  const mismatches = Object.entries(gold).filter(
    ([k, v]) => JSON.stringify(output[k]) !== JSON.stringify(v)
  );
  if (mismatches.length === 0) {
    return <p className="text-xs text-green-700 mt-2 font-medium">✓ All fields match gold</p>;
  }
  return (
    <div className="mt-2">
      <p className="text-xs font-semibold text-red-600 mb-1">
        {mismatches.length} field{mismatches.length > 1 ? "s" : ""} differ:
      </p>
      <ul className="space-y-0.5">
        {mismatches.map(([k, expected]) => (
          <li key={k} className="text-xs font-mono">
            <span className="text-gray-500">{k}:</span>{" "}
            <span className="text-green-700">✓ {JSON.stringify(expected)}</span>{" "}
            <span className="text-gray-400">→</span>{" "}
            <span className="text-red-600">✗ {JSON.stringify(output[k] ?? null)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function fmtPct(v: number | null) {
  if (v == null) return <span className="text-gray-300">—</span>;
  const pct = v * 100;
  const color = pct >= 90 ? "text-green-700" : pct >= 70 ? "text-yellow-700" : "text-red-600";
  return <span className={`font-medium ${color}`}>{pct.toFixed(1)}%</span>;
}
