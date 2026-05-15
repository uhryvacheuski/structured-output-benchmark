from ..base import Implementation
from ._base import FormatPromptBase


class FormatXML(FormatPromptBase):
    name = "format/xml"
    fmt = "xml"
    format_instructions = (
        "Respond with a valid XML document. "
        "Use a root element named after the schema title. "
        "Map each property to a child element. "
        "For arrays, wrap items in a plural parent element with individual item child elements. "
        "Example for a list field 'authors': <authors><item>...</item></authors>. "
        "Do not include an XML declaration line."
    )


assert isinstance(FormatXML(), Implementation)
