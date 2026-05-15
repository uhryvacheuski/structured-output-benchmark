from ..base import Implementation
from ._openai_compat import OpenAICompatVanilla


class FireworksVanilla(OpenAICompatVanilla):
    name = "vanilla/fireworks"
    provider = "fireworks"
    env_var = "FIREWORKS_API_KEY"
    base_url = "https://api.fireworks.ai/inference/v1"
    supports_json_schema_format = True


assert isinstance(FireworksVanilla(), Implementation)
