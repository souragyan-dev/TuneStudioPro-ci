#include <utility>

#include "TestHarness.h"
#include "tune/json/Json.h"

TEST (json_roundtrip)
{
    using tune::json::Value;

    auto doc = Value::object();
    doc.set ("name", Value::string ("hello \"quoted\"\nline / سلام"))
       .set ("count", Value::number (42))
       .set ("gain", Value::number (-6.5))
       .set ("mute", Value::boolean (true))
       .set ("nothing", Value());

    auto items = Value::array();
    items.append (Value::number (1)).append (Value::number (2.5)).append (Value::string ("x"));
    doc.set ("items", std::move (items));

    const std::string text = doc.dump (2);
    const auto parsed = tune::json::parse (text);

    CHECK (parsed.has_value());
    if (parsed.has_value())
    {
        const auto* name = parsed->find ("name");
        CHECK (name != nullptr && name->asString() == "hello \"quoted\"\nline / سلام");
        CHECK_NEAR (parsed->find ("gain")->asNumber(), -6.5, 1e-12);
        CHECK (parsed->find ("count")->asNumber() == 42.0);
        CHECK (parsed->find ("mute")->asBool() == true);
        CHECK (parsed->find ("nothing")->isNull());
        CHECK (parsed->find ("items")->items().size() == 3);
        CHECK (parsed->find ("missing") == nullptr);
        CHECK (parsed->dump (2) == text);
    }
}

TEST (json_empty_containers_and_compact_dump)
{
    using tune::json::Value;

    CHECK (Value::array().dump (2) == "[]");
    CHECK (Value::object().dump (2) == "{}");

    auto doc = Value::object();
    doc.set ("a", Value::number (1)).set ("b", Value::array().append (Value::boolean (false)));
    CHECK (doc.dump (-1) == "{\"a\":1,\"b\":[false]}");

    const auto parsed = tune::json::parse ("{\"a\":1,\"b\":[false]}");
    CHECK (parsed.has_value() && parsed->dump (-1) == "{\"a\":1,\"b\":[false]}");
}

TEST (json_invalid_input)
{
    CHECK (! tune::json::parse ("{").has_value());
    CHECK (! tune::json::parse ("{\"a\": }").has_value());
    CHECK (! tune::json::parse ("[1, 2,]").has_value());
    CHECK (! tune::json::parse ("nul").has_value());
    CHECK (! tune::json::parse ("{\"a\": 1} trailing").has_value());
    CHECK (! tune::json::parse ("\"unterminated").has_value());
    CHECK (! tune::json::parse ("").has_value());
}
