import { Track } from "../types";

interface FiltersProps {
  track: Track;
  onTrackChange: (t: Track) => void;
  allModels: string[];
  selectedModels: string[];
  onModelsChange: (m: string[]) => void;
  allLevels: number[];
  selectedLevels: number[];
  onLevelsChange: (l: number[]) => void;
}

const TRACKS: { value: Track; label: string }[] = [
  { value: "all", label: "All tracks" },
  { value: "vanilla", label: "Vanilla SDKs" },
  { value: "framework", label: "Frameworks" },
  { value: "format", label: "Format-prompt" },
];

export function Filters({
  track, onTrackChange,
  allModels, selectedModels, onModelsChange,
  allLevels, selectedLevels, onLevelsChange,
}: FiltersProps) {
  function toggleModel(m: string) {
    onModelsChange(
      selectedModels.includes(m) ? selectedModels.filter((x) => x !== m) : [...selectedModels, m]
    );
  }
  function toggleLevel(l: number) {
    onLevelsChange(
      selectedLevels.includes(l) ? selectedLevels.filter((x) => x !== l) : [...selectedLevels, l]
    );
  }

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 flex flex-wrap gap-6">
      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Track</p>
        <div className="flex gap-2">
          {TRACKS.map((t) => (
            <button
              key={t.value}
              onClick={() => onTrackChange(t.value)}
              className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors
                ${track === t.value
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-gray-700 border-gray-300 hover:border-blue-400"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {allLevels.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Difficulty</p>
          <div className="flex gap-2">
            {allLevels.map((l) => (
              <button
                key={l}
                onClick={() => toggleLevel(l)}
                className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors
                  ${selectedLevels.includes(l)
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-gray-700 border-gray-300 hover:border-indigo-400"}`}
              >
                L{l}
              </button>
            ))}
          </div>
        </div>
      )}

      {allModels.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Models</p>
          <div className="flex flex-wrap gap-2">
            {allModels.map((m) => (
              <button
                key={m}
                onClick={() => toggleModel(m)}
                className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors
                  ${selectedModels.includes(m)
                    ? "bg-green-600 text-white border-green-600"
                    : "bg-white text-gray-700 border-gray-300 hover:border-green-400"}`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
