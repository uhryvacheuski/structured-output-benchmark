from ..base import Implementation
from ._openai_compat import OpenAICompatVanilla


class GroqVanilla(OpenAICompatVanilla):
    name = "vanilla/groq"
    provider = "groq"
    env_var = "GROQ_API_KEY"
    base_url = "https://api.groq.com/openai/v1"
    # Groq supports json_schema structured outputs for some models; keep True as default.
    supports_json_schema_format = True


assert isinstance(GroqVanilla(), Implementation)
