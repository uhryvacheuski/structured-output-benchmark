"""Pair manifest loader + validation.

`data/pairs.yaml` is the source of truth: a list of (doc, JSON Schema, gold) triples.
Pydantic models used by the framework track are *generated* from each schema at load
time via datamodel-code-generator, so we never hand-sync schema and Python types.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import jsonschema
import yaml
from rich.console import Console
from rich.table import Table

console = Console()


@dataclass(slots=True)
class Pair:
    id: str
    level: int
    doc_path: Path
    schema_path: Path
    gold_path: Path
    tags: list[str] = field(default_factory=list)
    pydantic_class_name: str = "Extracted"

    def load_doc(self) -> str:
        return self.doc_path.read_text()

    def load_schema(self) -> dict[str, Any]:
        return json.loads(self.schema_path.read_text())

    def load_gold(self) -> dict[str, Any]:
        return json.loads(self.gold_path.read_text())


def load_pairs(pairs_yaml: Path) -> list[Pair]:
    raw = yaml.safe_load(pairs_yaml.read_text()) or []
    base = pairs_yaml.parent.parent  # project root
    pairs: list[Pair] = []
    for entry in raw:
        pairs.append(
            Pair(
                id=entry["id"],
                level=int(entry["level"]),
                doc_path=base / entry["doc_path"],
                schema_path=base / entry["schema_path"],
                gold_path=base / entry["gold_path"],
                tags=list(entry.get("tags", [])),
                pydantic_class_name=entry.get("pydantic_class_name", "Extracted"),
            )
        )
    return pairs


def validate_pairs(pairs_yaml: Path) -> None:
    pairs = load_pairs(pairs_yaml)
    if not pairs:
        console.print("[yellow]No pairs found in[/] " + str(pairs_yaml))
        return

    table = Table(title="Pair validation")
    table.add_column("ID")
    table.add_column("Level", justify="right")
    table.add_column("Doc")
    table.add_column("Schema")
    table.add_column("Gold")
    table.add_column("Gold-vs-schema")

    ok = 0
    bad = 0
    for p in pairs:
        doc_ok = p.doc_path.exists()
        schema_ok = p.schema_path.exists()
        gold_ok = p.gold_path.exists()
        gold_valid = "-"
        if schema_ok and gold_ok:
            try:
                jsonschema.validate(p.load_gold(), p.load_schema())
                gold_valid = "ok"
            except jsonschema.ValidationError as e:
                gold_valid = f"invalid: {e.message[:60]}"
                bad += 1
                continue
            except json.JSONDecodeError as e:
                gold_valid = f"parse error: {e.msg}"
                bad += 1
                continue
        if doc_ok and schema_ok and gold_ok and gold_valid == "ok":
            ok += 1
        else:
            bad += 1
        table.add_row(
            p.id, str(p.level),
            "ok" if doc_ok else "MISSING",
            "ok" if schema_ok else "MISSING",
            "ok" if gold_ok else "MISSING",
            gold_valid,
        )
    console.print(table)
    console.print(f"[green]{ok} ok[/] / [red]{bad} bad[/] of {len(pairs)} pairs")
    if bad:
        sys.exit(1)


def generate_pydantic_model(schema_path: Path, class_name: str = "Extracted") -> type:
    """Generate a Pydantic v2 model from a JSON Schema file at runtime.

    Output is cached in benchmark/datasets/_generated/ so subsequent loads are cheap.
    """
    cache_dir = Path(__file__).parent / "_generated"
    cache_dir.mkdir(exist_ok=True)
    module_name = f"_gen_{schema_path.stem}"
    out_file = cache_dir / f"{module_name}.py"

    if not out_file.exists() or out_file.stat().st_mtime < schema_path.stat().st_mtime:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_out = Path(tmp) / "model.py"
            subprocess.run(
                [
                    sys.executable, "-m", "datamodel_code_generator",
                    "--input", str(schema_path),
                    "--input-file-type", "jsonschema",
                    "--output", str(tmp_out),
                    "--output-model-type", "pydantic_v2.BaseModel",
                    "--class-name", class_name,
                    "--target-python-version", "3.11",
                    "--use-standard-collections",
                ],
                check=True,
                capture_output=True,
            )
            out_file.write_text(tmp_out.read_text())

    spec = importlib.util.spec_from_file_location(module_name, out_file)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = mod
    spec.loader.exec_module(mod)

    # Generated files use `from __future__ import annotations`, which defers
    # annotation evaluation. Instructor's OpenAI schema builder triggers Pydantic's
    # core schema resolution, which requires model_rebuild() to resolve forward refs.
    from pydantic import BaseModel as _BaseModel
    _ns = vars(mod)
    for _cls in _ns.values():
        if isinstance(_cls, type) and issubclass(_cls, _BaseModel) and _cls is not _BaseModel:
            _cls.model_rebuild(_types_namespace=_ns)

    return getattr(mod, class_name)
