"""Vanilla provider SDK implementations.

Import lazily so missing optional deps don't blow up the whole package.
`registry()` returns only the implementations whose SDK is installed.
"""

from __future__ import annotations

from ..base import Implementation


def registry() -> list[Implementation]:
    impls: list[Implementation] = []
    for cls_path in [
        ("benchmark.implementations.vanilla.anthropic", "AnthropicVanilla"),
        ("benchmark.implementations.vanilla.openai", "OpenAIVanilla"),
        ("benchmark.implementations.vanilla.google", "GoogleVanilla"),
        ("benchmark.implementations.vanilla.groq", "GroqVanilla"),
        ("benchmark.implementations.vanilla.together", "TogetherVanilla"),
        ("benchmark.implementations.vanilla.fireworks", "FireworksVanilla"),
        ("benchmark.implementations.vanilla.openrouter", "OpenRouterVanilla"),
        ("benchmark.implementations.vanilla.openai_responses", "OpenAIResponsesVanilla"),
    ]:
        module_name, class_name = cls_path
        try:
            import importlib
            mod = importlib.import_module(module_name)
            cls = getattr(mod, class_name)
            impls.append(cls())
        except Exception:
            pass
    return impls
