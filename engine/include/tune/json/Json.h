#pragma once

#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace tune::json
{
/**
    Minimal JSON value: the project file format (and later DAWproject) is JSON.

    Simple by design: values are copied by value, arrays/objects keep insertion
    order, and parsing/serialising are self-contained so that the project file
    format has no external dependency and behaves identically on every platform.
*/
class Value
{
public:
    enum class Type { Null, Bool, Number, String, Array, Object };

    Value() = default;

    static Value boolean (bool b);
    static Value number (double n);
    static Value string (std::string s);
    static Value array();
    static Value object();

    Type type() const noexcept { return type_; }
    bool isNull()   const noexcept { return type_ == Type::Null; }
    bool isBool()   const noexcept { return type_ == Type::Bool; }
    bool isNumber() const noexcept { return type_ == Type::Number; }
    bool isString() const noexcept { return type_ == Type::String; }
    bool isArray()  const noexcept { return type_ == Type::Array; }
    bool isObject() const noexcept { return type_ == Type::Object; }

    bool asBool (bool fallback = false) const noexcept;
    double asNumber (double fallback = 0.0) const noexcept;
    std::string asString (const std::string& fallback = {}) const;

    /** Array items; empty for non-arrays. */
    std::vector<Value>& items() noexcept { return items_; }
    const std::vector<Value>& items() const noexcept { return items_; }

    /** Object members; empty for non-objects. */
    std::vector<std::pair<std::string, Value>>& members() noexcept { return members_; }
    const std::vector<std::pair<std::string, Value>>& members() const noexcept { return members_; }

    /** Object: inserts or replaces a member. Returns *this for chaining. */
    Value& set (const std::string& key, Value value);

    /** Array: appends an item. Returns *this for chaining. */
    Value& append (Value value);

    /** Object: nullptr when the key is missing or this is not an object. */
    const Value* find (const std::string& key) const noexcept;

    /** Serialises the value. indent < 0 produces a single line. */
    std::string dump (int indent = 2) const;

private:
    Type type_ = Type::Null;
    bool bool_ = false;
    double number_ = 0.0;
    std::string string_;
    std::vector<Value> items_;
    std::vector<std::pair<std::string, Value>> members_;
};

/** Parses text; returns std::nullopt when the text is not valid JSON. */
std::optional<Value> parse (const std::string& text);
} // namespace tune::json
