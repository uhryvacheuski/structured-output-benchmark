from ..base import Implementation
from ._base import FormatPromptBase


class FormatMarkdownTable(FormatPromptBase):
    name = "format/markdown_table"
    fmt = "markdown_table"
    format_instructions = (
        "Respond with a GitHub-flavored Markdown table. "
        "For a single object, output a 2-column table with columns Key and Value, "
        "one row per field. "
        "For an array of objects, output a multi-column table with column headers "
        "matching the field names. "
        "Do not include any text outside the table."
    )


assert isinstance(FormatMarkdownTable(), Implementation)
