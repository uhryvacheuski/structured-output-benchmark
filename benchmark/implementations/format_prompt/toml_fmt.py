from ..base import Implementation
from ._base import FormatPromptBase


class FormatTOML(FormatPromptBase):
    name = "format/toml"
    fmt = "toml"
    format_instructions = (
        "Respond with a valid TOML document containing the extracted fields. "
        "Use the schema property names as TOML keys. "
        "For nested objects use TOML tables ([key]). "
        "For arrays of strings use TOML array syntax. "
        "Do not wrap it in markdown code fences."
    )


assert isinstance(FormatTOML(), Implementation)
