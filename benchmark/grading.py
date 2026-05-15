"""Exact-match grader.

For every leaf path in the gold dict we compare the normalized value from the
model output. No LLM judge — grading is fully deterministic and reproducible.

Normalization rules:
  - Strings: NFC-normalize, strip leading/trailing whitespace.
  - Numbers: compare numerically (1 == 1.0 == "1").
  - Booleans: compare as bool (True != 1 here; we check type too).
  - None / null: equal only to None.
  - Arrays: order-sensitive by default; order-insensitive if `uniqueItems: true`
    in the schema for that path.
  - Objects: recurse.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass, field
from typing import Any

import jsonschema


@dataclass(slots=True)
class GradingResult:
    schema_valid: bool
    exact_match: bool
    fields_correct: int
    fields_total: int
    errors: list[str] = field(default_factory=list)

    @property
    def field_accuracy(self) -> float:
        return self.fields_correct / self.fields_total if self.fields_total else 0.0


def grade(
    prediction: dict[str, Any] | None,
    gold: dict[str, Any],
    json_schema: dict[str, Any],
) -> GradingResult:
    """Compare prediction against gold and validate against schema."""

    # Schema validation
    schema_valid = False
    validation_error: str | None = None
    if prediction is not None:
        try:
            jsonschema.validate(prediction, json_schema)
            schema_valid = True
        except jsonschema.ValidationError as e:
            validation_error = e.message[:200]
        except Exception as e:
            validation_error = str(e)[:200]

    if prediction is None:
        total = _count_leaves(gold)
        return GradingResult(
            schema_valid=False,
            exact_match=False,
            fields_correct=0,
            fields_total=total,
            errors=["prediction is None"] + ([validation_error] if validation_error else []),
        )

    # Field comparison
    correct = 0
    total = 0
    errors: list[str] = []
    if validation_error:
        errors.append(f"schema_invalid: {validation_error}")

    _compare(gold, prediction, json_schema, path="", correct_ref=[0], total_ref=[0], errors=errors)
    correct = _compare_result_holder["correct"]
    total = _compare_result_holder["total"]

    return GradingResult(
        schema_valid=schema_valid,
        exact_match=(correct == total and total > 0 and schema_valid),
        fields_correct=correct,
        fields_total=total,
        errors=errors,
    )


# Use a thread-local-ish holder to avoid mutable-default-argument anti-patterns
_compare_result_holder: dict[str, int] = {"correct": 0, "total": 0}


def _compare(
    gold: Any,
    pred: Any,
    schema: dict[str, Any],
    path: str,
    correct_ref: list[int],
    total_ref: list[int],
    errors: list[str],
) -> None:
    """Recursively walk gold and compare leaves."""
    # Re-use the module-level holder by resetting at the top level
    if path == "":
        _compare_result_holder["correct"] = 0
        _compare_result_holder["total"] = 0
        correct_ref = [0]
        total_ref = [0]

    if isinstance(gold, dict):
        props_schema = schema.get("properties", {}) if isinstance(schema, dict) else {}
        for k, gv in gold.items():
            sub_schema = props_schema.get(k, {})
            pv = pred.get(k) if isinstance(pred, dict) else None
            _compare(gv, pv, sub_schema, f"{path}.{k}" if path else k, correct_ref, total_ref, errors)
        _compare_result_holder["correct"] = correct_ref[0]
        _compare_result_holder["total"] = total_ref[0]

    elif isinstance(gold, list):
        unique_items = schema.get("uniqueItems", False) if isinstance(schema, dict) else False
        item_schema = schema.get("items", {}) if isinstance(schema, dict) else {}
        if isinstance(pred, list) and len(pred) == len(gold):
            if unique_items:
                # Order-insensitive: count how many gold items appear in pred
                pred_norms = [_normalize(p) for p in pred]
                for i, gv in enumerate(gold):
                    total_ref[0] += 1
                    gn = _normalize(gv)
                    if gn in pred_norms:
                        correct_ref[0] += 1
                        pred_norms.remove(gn)
                    else:
                        errors.append(f"{path}[{i}]: expected {gv!r}, not found in prediction")
            else:
                for i, gv in enumerate(gold):
                    pv = pred[i] if i < len(pred) else None
                    _compare(gv, pv, item_schema, f"{path}[{i}]", correct_ref, total_ref, errors)
        else:
            # Array length mismatch — count each leaf in gold as wrong
            n = _count_leaves(gold)
            total_ref[0] += n
            errors.append(f"{path}: array length mismatch (gold={len(gold)}, pred={len(pred) if isinstance(pred, list) else 'non-list'})")
        _compare_result_holder["correct"] = correct_ref[0]
        _compare_result_holder["total"] = total_ref[0]

    else:
        # Leaf value
        total_ref[0] += 1
        _compare_result_holder["total"] = total_ref[0]
        if _values_equal(gold, pred):
            correct_ref[0] += 1
            _compare_result_holder["correct"] = correct_ref[0]
        else:
            errors.append(f"{path}: expected {gold!r}, got {pred!r}")


def _normalize(v: Any) -> Any:
    if isinstance(v, str):
        return unicodedata.normalize("NFC", v.strip())
    return v


def _values_equal(gold: Any, pred: Any) -> bool:
    if gold is None and pred is None:
        return True
    if isinstance(gold, bool) or isinstance(pred, bool):
        return gold is pred or gold == pred
    if isinstance(gold, (int, float)) and isinstance(pred, (int, float)):
        return gold == pred
    if isinstance(gold, (int, float)) and isinstance(pred, str):
        try:
            return gold == type(gold)(pred.strip())
        except (ValueError, TypeError):
            return False
    if isinstance(gold, str) and isinstance(pred, str):
        return _normalize(gold) == _normalize(pred)
    return gold == pred


def _count_leaves(v: Any) -> int:
    if isinstance(v, dict):
        return sum(_count_leaves(vv) for vv in v.values())
    if isinstance(v, list):
        return sum(_count_leaves(i) for i in v)
    return 1
