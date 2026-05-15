import { useState } from "react";
import { PairEntry } from "../types";
import { SchemaViewer } from "./SchemaViewer";

const LEVEL_COLORS: Record<number, string> = {
  1: "bg-green-100 text-green-800",
  2: "bg-blue-100 text-blue-800",
  3: "bg-yellow-100 text-yellow-800",
  4: "bg-orange-100 text-orange-800",
  5: "bg-red-100 text-red-800",
};

export function PairsPage({ pairs }: { pairs: PairEntry[] }) {
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [selected, setSelected] = useState<PairEntry | null>(null);
  const [tab, setTab] = useState<"schema" | "doc" | "gold">("schema");

  const levels = [...new Set(pairs.map((p) => p.level))].sort();

  const filtered = pairs.filter(
    (p) => selectedLevel === null || p.level === selectedLevel
  );

  return (
    <div className="flex gap-4 h-[calc(100vh-140px)]">
      {/* Left: pair list */}
      <div className="w-72 flex-shrink-0 flex flex-col gap-2">
        {/* Level filter */}
        <div className="flex gap-1 flex-wrap">
          <button
            className={`px-2 py-1 rounded text-xs font-medium ${selectedLevel === null ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
            onClick={() => setSelectedLevel(null)}
          >
            All
          </button>
          {levels.map((l) => (
            <button
              key={l}
              className={`px-2 py-1 rounded text-xs font-medium ${selectedLevel === l ? "bg-gray-800 text-white" : `${LEVEL_COLORS[l]} hover:opacity-80`}`}
              onClick={() => setSelectedLevel(l === selectedLevel ? null : l)}
            >
              L{l}
            </button>
          ))}
        </div>

        {/* Pair list */}
        <div className="flex-1 overflow-y-auto space-y-1 pr-1">
          {filtered.map((p) => (
            <button
              key={p.id}
              onClick={() => { setSelected(p); setTab("schema"); }}
              className={`w-full text-left px-3 py-2 rounded-lg border text-sm transition-colors ${
                selected?.id === p.id
                  ? "border-blue-400 bg-blue-50"
                  : "border-gray-200 bg-white hover:bg-gray-50"
              }`}
            >
              <div className="flex items-center gap-2 mb-0.5">
                <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${LEVEL_COLORS[p.level]}`}>
                  L{p.level}
                </span>
                <span className="font-mono text-xs text-gray-500 truncate">
                  {p.id.split("/").pop()}
                </span>
              </div>
              <div className="text-gray-700 font-medium text-xs">{p.pydantic_class_name}</div>
              {p.tags.length > 0 && (
                <div className="flex gap-1 mt-1 flex-wrap">
                  {p.tags.map((t) => (
                    <span key={t} className="text-xs bg-gray-100 text-gray-500 px-1 rounded">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Right: detail panel */}
      <div className="flex-1 overflow-hidden flex flex-col bg-white rounded-xl border border-gray-200 shadow-sm">
        {!selected ? (
          <div className="flex-1 flex items-center justify-center text-gray-400">
            Select a pair to inspect
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-200">
              <div className="flex items-center gap-3">
                <span className={`text-xs px-2 py-0.5 rounded font-medium ${LEVEL_COLORS[selected.level]}`}>
                  Level {selected.level}
                </span>
                <h3 className="font-semibold text-gray-900">{selected.pydantic_class_name}</h3>
                <span className="font-mono text-xs text-gray-400">{selected.id}</span>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-gray-200 px-5">
              {(["schema", "doc", "gold"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                    tab === t
                      ? "border-blue-500 text-blue-600"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                  }`}
                >
                  {t === "schema" ? "Schema" : t === "doc" ? "Document" : "Gold Answer"}
                </button>
              ))}
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5">
              {tab === "schema" && (
                <SchemaViewer schema={selected.schema} />
              )}
              {tab === "doc" && (
                <pre className="text-sm text-gray-800 whitespace-pre-wrap font-sans leading-relaxed">
                  {selected.doc}
                </pre>
              )}
              {tab === "gold" && (
                <pre className="text-sm bg-green-950 text-green-100 rounded-lg p-4 whitespace-pre-wrap">
                  {JSON.stringify(selected.gold, null, 2)}
                </pre>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
