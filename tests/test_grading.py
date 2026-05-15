"""Unit tests for the exact-match grader."""

import pytest

from benchmark.grading import grade, GradingResult

SIMPLE_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "age": {"type": "integer"},
        "active": {"type": "boolean"},
    },
    "required": ["name", "age", "active"],
    "additionalProperties": False,
}

GOLD = {"name": "Alice", "age": 30, "active": True}


def test_perfect_match():
    r = grade({"name": "Alice", "age": 30, "active": True}, GOLD, SIMPLE_SCHEMA)
    assert r.schema_valid
    assert r.exact_match
    assert r.fields_correct == 3
    assert r.fields_total == 3


def test_one_wrong_field():
    r = grade({"name": "Bob", "age": 30, "active": True}, GOLD, SIMPLE_SCHEMA)
    assert r.fields_correct == 2
    assert r.fields_total == 3
    assert not r.exact_match


def test_none_prediction():
    r = grade(None, GOLD, SIMPLE_SCHEMA)
    assert not r.schema_valid
    assert r.fields_correct == 0
    assert r.fields_total == 3


def test_schema_invalid_prediction():
    r = grade({"name": 42, "age": "thirty", "active": "yes"}, GOLD, SIMPLE_SCHEMA)
    assert not r.schema_valid


def test_numeric_type_coercion():
    r = grade({"name": "Alice", "age": "30", "active": True}, GOLD, SIMPLE_SCHEMA)
    # age: "30" == 30 numerically
    assert r.fields_correct == 3


def test_whitespace_normalized():
    r = grade({"name": "  Alice  ", "age": 30, "active": True}, GOLD, SIMPLE_SCHEMA)
    assert r.fields_correct == 3


def test_array_order_sensitive():
    schema = {
        "type": "object",
        "properties": {"items": {"type": "array", "items": {"type": "string"}}},
        "required": ["items"],
        "additionalProperties": False,
    }
    gold = {"items": ["a", "b", "c"]}
    assert grade({"items": ["a", "b", "c"]}, gold, schema).exact_match
    assert not grade({"items": ["c", "b", "a"]}, gold, schema).exact_match


def test_array_length_mismatch():
    schema = {
        "type": "object",
        "properties": {"items": {"type": "array", "items": {"type": "string"}}},
        "required": ["items"],
        "additionalProperties": False,
    }
    gold = {"items": ["a", "b"]}
    r = grade({"items": ["a"]}, gold, schema)
    assert not r.exact_match
    assert r.fields_total == 2
    assert r.fields_correct == 0  # array length mismatch -> 0


def test_nested_object():
    schema = {
        "type": "object",
        "properties": {
            "address": {
                "type": "object",
                "properties": {
                    "city": {"type": "string"},
                    "zip": {"type": "string"},
                },
                "required": ["city", "zip"],
                "additionalProperties": False,
            }
        },
        "required": ["address"],
        "additionalProperties": False,
    }
    gold = {"address": {"city": "Seattle", "zip": "98101"}}
    pred = {"address": {"city": "Seattle", "zip": "98101"}}
    assert grade(pred, gold, schema).exact_match
    pred_wrong = {"address": {"city": "Portland", "zip": "98101"}}
    r = grade(pred_wrong, gold, schema)
    assert r.fields_correct == 1
    assert r.fields_total == 2
