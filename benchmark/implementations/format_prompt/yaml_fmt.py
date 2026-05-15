from ..base import Implementation
from ._base import FormatPromptBase


class FormatYAML(FormatPromptBase):
    name = "format/yaml"
    fmt = "yaml"
    format_instructions = (
        "Respond with a valid YAML document containing the extracted fields. "
        "Use the schema property names as YAML keys. "
        "Do not wrap it in markdown code fences."
    )


assert isinstance(FormatYAML(), Implementation)
