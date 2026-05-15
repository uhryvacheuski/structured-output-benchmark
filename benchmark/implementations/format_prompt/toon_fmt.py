from ..base import Implementation
from ._base import FormatPromptBase


class FormatTOON(FormatPromptBase):
    name = "format/toon"
    fmt = "toon"
    format_instructions = (
        "Respond using TOON (Token-Oriented Object Notation) format. "
        "TOON syntax rules:\n"
        "  • Scalar:              key: value\n"
        "  • Nested object:       key:\n"
        "                           sub_key: value  (indent 2 spaces)\n"
        "  • Array of primitives: tags[N]: a,b,c\n"
        "  • Array of objects:    items[N]{field1,field2}:\n"
        "                           val1,val2\n"
        "                           val3,val4\n"
        "Omit quotes for plain strings. "
        "Wrap values in double-quotes if they contain commas, colons, or are empty. "
        "Do not add any prose or markdown outside the TOON output."
    )


assert isinstance(FormatTOON(), Implementation)
