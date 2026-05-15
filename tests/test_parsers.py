"""Unit tests for format parsers.

Runs without any API keys. Uses only stdlib + optional deps.
"""

import pytest

from benchmark.parsers import ParseError, parse


# ── JSON ─────────────────────────────────────────────────────────────────────
def test_json_simple():
    assert parse("json", '{"a": 1, "b": "hello"}') == {"a": 1, "b": "hello"}


def test_json_fenced():
    text = '```json\n{"a": 1}\n```'
    assert parse("json", text) == {"a": 1}


def test_json_invalid():
    with pytest.raises(ParseError):
        parse("json", "{bad json}")


# ── YAML ─────────────────────────────────────────────────────────────────────
def test_yaml_simple():
    result = parse("yaml", "a: 1\nb: hello")
    assert result == {"a": 1, "b": "hello"}


def test_yaml_list():
    result = parse("yaml", "- 1\n- 2\n- 3")
    assert result == [1, 2, 3]


# ── TOML ─────────────────────────────────────────────────────────────────────
def test_toml_simple():
    result = parse("toml", 'name = "Alice"\nage = 30')
    assert result == {"name": "Alice", "age": 30}


# ── CSV ──────────────────────────────────────────────────────────────────────
def test_csv_simple():
    result = parse("csv", "name,age\nAlice,30\nBob,25")
    assert result == [{"name": "Alice", "age": "30"}, {"name": "Bob", "age": "25"}]


def test_csv_no_rows():
    with pytest.raises(ParseError):
        parse("csv", "")


# ── Markdown table ────────────────────────────────────────────────────────────
def test_markdown_table_kv():
    text = "| Key | Value |\n|-----|-------|\n| name | Alice |\n| age | 30 |"
    result = parse("markdown_table", text)
    assert isinstance(result, dict)
    assert result["name"] == "Alice"
    assert result["age"] == 30


def test_markdown_table_multi_col():
    text = "| name | age |\n|------|-----|\n| Alice | 30 |\n| Bob | 25 |"
    result = parse("markdown_table", text)
    assert isinstance(result, list)
    assert len(result) == 2
    assert result[0]["name"] == "Alice"


def test_markdown_table_no_table():
    with pytest.raises(ParseError):
        parse("markdown_table", "no table here")


# ── TOON ─────────────────────────────────────────────────────────────────────
def test_toon_simple():
    text = "name: Alice\nage: 30\nactive: true"
    result = parse("toon", text)
    assert result == {"name": "Alice", "age": 30, "active": True}


def test_toon_primitive_array():
    text = "tags[3]: foo,bar,baz"
    result = parse("toon", text)
    assert result == {"tags": ["foo", "bar", "baz"]}


def test_toon_tabular_array():
    text = "items[2]{id,qty}:\n  1,5\n  2,3"
    result = parse("toon", text)
    assert result["items"] == [{"id": 1, "qty": 5}, {"id": 2, "qty": 3}]


def test_toon_nested():
    text = "user:\n  name: Alice\n  age: 30\ncity: NYC"
    result = parse("toon", text)
    assert result["user"] == {"name": "Alice", "age": 30}
    assert result["city"] == "NYC"
