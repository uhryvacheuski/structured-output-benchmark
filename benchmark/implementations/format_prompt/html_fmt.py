from ..base import Implementation
from ._base import FormatPromptBase


class FormatHTML(FormatPromptBase):
    name = "format/html"
    fmt = "html"
    format_instructions = (
        "Respond with a minimal HTML snippet containing the extracted data. "
        "Use a definition list (<dl>) with <dt> for each field name and <dd> for each value. "
        "For array fields, put each item in its own <dd>. "
        "Do not include <!DOCTYPE>, <html>, <head>, <body> tags — just the <dl> element. "
        "Do not add any CSS, JavaScript, or prose outside the <dl>."
    )


assert isinstance(FormatHTML(), Implementation)
