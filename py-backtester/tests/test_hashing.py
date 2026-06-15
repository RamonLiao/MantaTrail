from quantlab_backtester.hashing import sha256_hex, canonical_json

def test_sha256_hex_known_vector():
    assert sha256_hex(b"hello") == (
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    )

def test_canonical_json_is_order_independent():
    a = canonical_json({"b": 1, "a": 2})
    b = canonical_json({"a": 2, "b": 1})
    assert a == b
    assert a == b'{"a":2,"b":1}'

def test_canonical_json_floats_are_fixed_format():
    out = canonical_json({"x": 0.1 + 0.2})
    assert out == b'{"x":0.30000000000000004}'
