import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SummaryRow, implTrack } from "../types";


const TRACK_COLORS: Record<string, string> = {
  vanilla: "bg-blue-100 text-blue-800",
  framework: "bg-purple-100 text-purple-800",
  format: "bg-orange-100 text-orange-800",
};

function HeaderTooltip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLSpanElement>(null);

  return (
    <span
      ref={ref}
      className="inline-flex items-center gap-1"
      onMouseEnter={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setPos({ x: rect.left + rect.width / 2, y: rect.bottom + 8 });
        setOpen(true);
      }}
      onMouseLeave={() => setOpen(false)}
    >
      {label}
      <span className="text-gray-400 text-xs cursor-help">ⓘ</span>
      {open &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[9999] w-64 rounded-lg bg-gray-900 px-3 py-2 text-xs font-normal normal-case text-white shadow-xl leading-relaxed"
            style={{ left: pos.x, top: pos.y, transform: "translateX(-50%)" }}
          >
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 border-4 border-transparent border-b-gray-900" />
            {children}
          </div>,
          document.body,
        )}
    </span>
  );
}

const ch = createColumnHelper<SummaryRow>();

const columns = [
  ch.accessor("impl", {
    header: "Implementation",
    cell: (info) => {
      const v = info.getValue();
      const track = implTrack(v);
      return (
        <span>
          <span className={`inline-block text-xs px-2 py-0.5 rounded-full font-medium mr-2 ${TRACK_COLORS[track] ?? ""}`}>
            {track}
          </span>
          {v.split("/").slice(1).join("/")}
        </span>
      );
    },
  }),
  ch.accessor("model", { header: "Model" }),
  ch.accessor("median_latency_ms", {
    header: "Latency p50 (ms)",
    cell: (info) => fmtMs(info.getValue()),
  }),
  ch.accessor("p95_latency_ms", {
    header: "Latency p95 (ms)",
    cell: (info) => fmtMs(info.getValue()),
  }),
  ch.accessor("mean_field_accuracy", {
    header: () => (
      <HeaderTooltip label="Field Accuracy">
        Partial credit — correct fields / total fields across all pairs. A model can score 95% by getting 19/20 fields right.
        <br /><br />
        Always ≥ Exact Match.
      </HeaderTooltip>
    ),
    cell: (info) => fmtPct(info.getValue()),
  }),
  ch.accessor("mean_exact_match_rate", {
    header: () => (
      <HeaderTooltip label="Exact Match">
        Binary — 1 only if <strong>every</strong> field matches the gold answer (schema-valid + all leaves correct). One wrong field → 0.
        <br /><br />
        Strings are whitespace-stripped. Numbers compared numerically (1 == 1.0). Arrays are order-sensitive unless the schema sets <code className="bg-gray-700 px-0.5 rounded">uniqueItems</code>.
        <br /><br />
        Always ≤ Field Accuracy.
      </HeaderTooltip>
    ),
    cell: (info) => fmtPct(info.getValue()),
  }),
  ch.accessor("mean_schema_valid_rate", {
    header: "Format Valid",
    cell: (info) => fmtPct(info.getValue()),
  }),
];

export function LeaderboardTable({
  rows,
  onRowClick,
}: {
  rows: SummaryRow[];
  onRowClick?: (row: SummaryRow) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([
    { id: "mean_field_accuracy", desc: true },
  ]);

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white shadow-sm">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 border-b border-gray-200">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((header) => (
                <th
                  key={header.id}
                  className="px-4 py-3 text-left font-semibold text-gray-600 cursor-pointer select-none whitespace-nowrap"
                  onClick={header.column.getToggleSortingHandler()}
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                  {header.column.getIsSorted() === "asc" ? " ▲" : header.column.getIsSorted() === "desc" ? " ▼" : ""}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-gray-100">
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              className={`hover:bg-blue-50 transition-colors ${onRowClick ? "cursor-pointer" : ""}`}
              onClick={() => onRowClick?.(row.original)}
            >
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className="px-4 py-2.5 whitespace-nowrap">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function fmtMs(v: number | null) {
  if (v == null) return <span className="text-gray-300">—</span>;
  return <span>{v.toFixed(0)}</span>;
}

function fmtPct(v: number | null) {
  if (v == null) return <span className="text-gray-300">—</span>;
  const pct = v * 100;
  const color = pct >= 90 ? "text-green-700" : pct >= 70 ? "text-yellow-700" : "text-red-600";
  return <span className={`font-medium ${color}`}>{pct.toFixed(1)}%</span>;
}

function fmtCost(v: number | null) {
  if (v == null) return <span className="text-gray-300">—</span>;
  if (v < 0.001) return <span>${(v * 1000).toFixed(3)}m</span>;
  return <span>${v.toFixed(4)}</span>;
}
