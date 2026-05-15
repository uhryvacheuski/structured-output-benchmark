from ..base import Implementation
from ._openai_compat import OpenAICompatVanilla


class TogetherVanilla(OpenAICompatVanilla):
    name = "vanilla/together"
    provider = "together"
    env_var = "TOGETHER_API_KEY"
    base_url = "https://api.together.xyz/v1"
    supports_json_schema_format = True


assert isinstance(TogetherVanilla(), Implementation)
