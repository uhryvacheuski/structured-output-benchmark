from ..base import Implementation
from ._base import FormatPromptBase


class FormatCSV(FormatPromptBase):
    name = "format/csv"
    fmt = "csv"
    format_instructions = (
        "Respond with CSV format. "
        "If the schema describes a single object, output a 2-column CSV: "
        "a header row 'key,value' followed by one row per field. "
        "If the schema describes an array of objects, output a standard multi-column CSV "
        "with a header row of field names followed by one data row per item. "
        "Do not add extra commentary."
    )


assert isinstance(FormatCSV(), Implementation)
