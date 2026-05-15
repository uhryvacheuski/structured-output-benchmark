"""Framework implementations registry."""

from __future__ import annotations

from ..base import Implementation


def registry() -> list[Implementation]:
    impls: list[Implementation] = []
    for cls_path in [
        ("benchmark.implementations.frameworks.instructor", "InstructorFramework"),
        ("benchmark.implementations.frameworks.pydantic_ai", "PydanticAIFramework"),
        ("benchmark.implementations.frameworks.langchain", "LangChainFramework"),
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
