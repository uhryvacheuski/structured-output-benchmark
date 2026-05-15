"""Format-prompt implementations.

All 8 format implementations use the same base class (FormatPromptBase) and route
calls through the OpenAI SDK without any structured-output features engaged.
"""

from __future__ import annotations

from ..base import Implementation


def registry() -> list[Implementation]:
    impls: list[Implementation] = []
    for cls_path in [
        ("benchmark.implementations.format_prompt.json_fmt", "FormatJSON"),
        ("benchmark.implementations.format_prompt.yaml_fmt", "FormatYAML"),
        ("benchmark.implementations.format_prompt.xml_fmt", "FormatXML"),
        ("benchmark.implementations.format_prompt.toml_fmt", "FormatTOML"),
        ("benchmark.implementations.format_prompt.csv_fmt", "FormatCSV"),
        ("benchmark.implementations.format_prompt.markdown_table_fmt", "FormatMarkdownTable"),
        ("benchmark.implementations.format_prompt.html_fmt", "FormatHTML"),
        ("benchmark.implementations.format_prompt.toon_fmt", "FormatTOON"),
    ]:
        module_name, class_name = cls_path
        import importlib
        try:
            mod = importlib.import_module(module_name)
            cls = getattr(mod, class_name)
            impls.append(cls())
        except Exception:
            pass
    return impls
