from ..base import Implementation
from ._base import FormatPromptBase


class FormatJSON(FormatPromptBase):
    name = "format/json"
    fmt = "json"
    format_instructions = (
        "Respond with a valid JSON object that conforms to the schema above. "
        "Do not wrap it in markdown code fences."
    )


assert isinstance(FormatJSON(), Implementation)
