from ..base import Implementation
from ._openai_compat import OpenAICompatVanilla


class OpenAIVanilla(OpenAICompatVanilla):
    name = "vanilla/openai"
    provider = "openai"
    env_var = "OPENAI_API_KEY"
    supports_json_schema_format = True


assert isinstance(OpenAIVanilla(), Implementation)
