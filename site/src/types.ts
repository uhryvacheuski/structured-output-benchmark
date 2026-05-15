export interface TrialDetail {
  trial_idx: number;
  raw_output: Record<string, unknown> | string | null;
  schema_valid: boolean | null;
  exact_match: boolean | null;
  fields_correct: number | null;
  fields_total: number | null;
  total_ms: number | null;
  error: string | null;
}

export interface CellResult {
  impl: string;
  model: string;
  pair_id: string;
  level: number;
  n_trials: number;
  n_ok: number;
  error_rate: number | null;
  retry_rate: number | null;
  latency_median_ms: number | null;
  latency_p95_ms: number | null;
  ttft_median_ms: number | null;
  schema_valid_rate: number | null;
  exact_match_rate: number | null;
  field_accuracy: number | null;
  mean_cost_usd: number | null;
  total_cost_usd: number | null;
  raw_output_sample: Record<string, unknown> | string | null;
  trials: TrialDetail[];
}

export interface SummaryRow {
  impl: string;
  model: string;
  n_pairs: number;
  median_latency_ms: number | null;
  p95_latency_ms: number | null;
  mean_field_accuracy: number | null;
  mean_exact_match_rate: number | null;
  mean_schema_valid_rate: number | null;
  mean_cost_usd_per_call: number | null;
}

export interface ResultsData {
  cells: CellResult[];
  summary: SummaryRow[];
  gold?: Record<string, Record<string, unknown>>;
  generated_at: string;
}

export interface PairEntry {
  id: string;
  level: number;
  tags: string[];
  pydantic_class_name: string;
  schema: Record<string, unknown>;
  doc: string;
  gold: Record<string, unknown>;
}

export type Track = "all" | "vanilla" | "framework" | "format";

export function implTrack(impl: string): Track {
  if (impl.startsWith("vanilla/")) return "vanilla";
  if (impl.startsWith("framework/")) return "framework";
  if (impl.startsWith("format/")) return "format";
  return "all";
}
