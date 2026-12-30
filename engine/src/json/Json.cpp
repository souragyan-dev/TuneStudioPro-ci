#include "tune/json/Json.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace tune::json
{
Value Value::boolean (bool b)
{
    Value v;
    v.type_ = Type::Bool;
    v.bool_ = b;
    return v;
}

Value Value::number (double n)
{
    Value v;
    v.type_ = Type::Number;
    v.number_ = n;
    return v;
}

Value Value::string (std::string s)
{
    Value v;
    v.type_ = Type::String;
    v.string_ = std::move (s);
    return v;
}

Value Value::array()
{
    Value v;
    v.type_ = Type::Array;
    return v;
}

Value Value::object()
{
    Value v;
    v.type_ = Type::Object;
    return v;
}

bool Value::asBool (bool fallback) const noexcept
{
    return type_ == Type::Bool ? bool_ : fallback;
}

double Value::asNumber (double fallback) const noexcept
{
    return type_ == Type::Number ? number_ : fallback;
}

std::string Value::asString (const std::string& fallback) const
{
    return type_ == Type::String ? string_ : fallback;
}

Value& Value::set (const std::string& key, Value value)
{
    if (type_ != Type::Object)
    {
        type_ = Type::Object;
        members_.clear();
    }
    for (auto& member : members_)
    {
        if (member.first == key)
        {
            member.second = std::move (value);
            return *this;
        }
    }
    members_.emplace_back (key, std::move (value));
    return *this;
}

Value& Value::append (Value value)
{
    if (type_ != Type::Array)
    {
        type_ = Type::Array;
        items_.clear();
    }
    items_.push_back (std::move (value));
    return *this;
}

const Value* Value::find (const std::string& key) const noexcept
{
    if (type_ != Type::Object)
    {
        return nullptr;
    }
    for (const auto& member : members_)
    {
        if (member.first == key)
        {
            return &member.second;
        }
    }
    return nullptr;
}

namespace
{
void appendIndent (std::string& out, int level, int indent)
{
    out.append (static_cast<size_t> (level * indent), ' ');
}

void appendEscaped (std::string& out, const std::string& text)
{
    out.push_back ('"');
    for (unsigned char c : text)
    {
        switch (c)
        {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b";  break;
            case '\f': out += "\\f";  break;
            case '\n': out += "\\n";  break;
            case '\r': out += "\\r";  break;
            case '\t': out += "\\t";  break;
            default:
                if (c < 0x20)
                {
                    char buf[8];
                    std::snprintf (buf, sizeof (buf), "\\u%04x", static_cast<unsigned> (c));
                    out += buf;
                }
                else
                {
                    out.push_back (static_cast<char> (c));
                }
                break;
        }
    }
    out.push_back ('"');
}

void appendNumber (std::string& out, double number)
{
    if (! std::isfinite (number))
    {
        out += "null";
        return;
    }
    if (number == std::floor (number) && std::fabs (number) < 1e15)
    {
        out += std::to_string (static_cast<long long> (number));
        return;
    }
    char buf[40];
    std::snprintf (buf, sizeof (buf), "%.17g", number);
    out += buf;
}

void dumpValue (const Value& value, std::string& out, int indent, int level)
{
    const bool pretty = indent >= 0;

    switch (value.type())
    {
        case Value::Type::Null:   out += "null"; break;
        case Value::Type::Bool:   out += value.asBool() ? "true" : "false"; break;
        case Value::Type::Number: appendNumber (out, value.asNumber()); break;
        case Value::Type::String: appendEscaped (out, value.asString()); break;

        case Value::Type::Array:
        {
            const auto& items = value.items();
            if (items.empty())
            {
                out += "[]";
                break;
            }
            out.push_back ('[');
            for (size_t i = 0; i < items.size(); ++i)
            {
                if (i > 0)
                {
                    out.push_back (',');
                }
                if (pretty)
                {
                    out.push_back ('\n');
                    appendIndent (out, level + 1, indent);
                }
                dumpValue (items[i], out, indent, level + 1);
            }
            if (pretty)
            {
                out.push_back ('\n');
                appendIndent (out, level, indent);
            }
            out.push_back (']');
            break;
        }

        case Value::Type::Object:
        {
            const auto& members = value.members();
            if (members.empty())
            {
                out += "{}";
                break;
            }
            out.push_back ('{');
            for (size_t i = 0; i < members.size(); ++i)
            {
                if (i > 0)
                {
                    out.push_back (',');
                }
                if (pretty)
                {
                    out.push_back ('\n');
                    appendIndent (out, level + 1, indent);
                }
                appendEscaped (out, members[i].first);
                out += pretty ? ": " : ":";
                dumpValue (members[i].second, out, indent, level + 1);
            }
            if (pretty)
            {
                out.push_back ('\n');
                appendIndent (out, level, indent);
            }
            out.push_back ('}');
            break;
        }
    }
}

struct Parser
{
    const std::string& text;
    size_t pos = 0;

    explicit Parser (const std::string& t) : text (t) {}

    void skipWhitespace()
    {
        while (pos < text.size() && (text[pos] == ' ' || text[pos] == '\t' || text[pos] == '\n' || text[pos] == '\r'))
        {
            ++pos;
        }
    }

    bool consume (char c)
    {
        skipWhitespace();
        if (pos < text.size() && text[pos] == c)
        {
            ++pos;
            return true;
        }
        return false;
    }

    bool parseLiteral (const char* literal)
    {
        skipWhitespace();
        const auto len = std::strlen (literal);
        if (text.compare (pos, len, literal) == 0)
        {
            pos += len;
            return true;
        }
        return false;
    }

    static int hexValue (char c)
    {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    }

    bool parseHex4 (unsigned& out)
    {
        if (pos + 4 > text.size())
        {
            return false;
        }
        unsigned value = 0;
        for (int i = 0; i < 4; ++i)
        {
            const int h = hexValue (text[pos + (size_t) i]);
            if (h < 0)
            {
                return false;
            }
            value = (value << 4) | static_cast<unsigned> (h);
        }
        pos += 4;
        out = value;
        return true;
    }

    static void appendUtf8 (std::string& out, unsigned cp)
    {
        if (cp < 0x80)
        {
            out.push_back (static_cast<char> (cp));
        }
        else if (cp < 0x800)
        {
            out.push_back (static_cast<char> (0xC0 | (cp >> 6)));
            out.push_back (static_cast<char> (0x80 | (cp & 0x3F)));
        }
        else if (cp < 0x10000)
        {
            out.push_back (static_cast<char> (0xE0 | (cp >> 12)));
            out.push_back (static_cast<char> (0x80 | ((cp >> 6) & 0x3F)));
            out.push_back (static_cast<char> (0x80 | (cp & 0x3F)));
        }
        else
        {
            out.push_back (static_cast<char> (0xF0 | (cp >> 18)));
            out.push_back (static_cast<char> (0x80 | ((cp >> 12) & 0x3F)));
            out.push_back (static_cast<char> (0x80 | ((cp >> 6) & 0x3F)));
            out.push_back (static_cast<char> (0x80 | (cp & 0x3F)));
        }
    }

    bool parseString (std::string& out)
    {
        skipWhitespace();
        if (pos >= text.size() || text[pos] != '"')
        {
            return false;
        }
        ++pos;
        out.clear();
        while (pos < text.size())
        {
            const char c = text[pos++];
            if (c == '"')
            {
                return true;
            }
            if (c != '\\')
            {
                out.push_back (c);
                continue;
            }
            if (pos >= text.size())
            {
                return false;
            }
            const char esc = text[pos++];
            switch (esc)
            {
                case '"':  out.push_back ('"');  break;
                case '\\': out.push_back ('\\'); break;
                case '/':  out.push_back ('/');  break;
                case 'b':  out.push_back ('\b'); break;
                case 'f':  out.push_back ('\f'); break;
                case 'n':  out.push_back ('\n'); break;
                case 'r':  out.push_back ('\r'); break;
                case 't':  out.push_back ('\t'); break;
                case 'u':
                {
                    unsigned cp = 0;
                    if (! parseHex4 (cp))
                    {
                        return false;
                    }
                    if (cp >= 0xD800 && cp <= 0xDBFF)
                    {
                        // high surrogate: must be followed by \uXXXX low surrogate
                        if (pos + 2 > text.size() || text[pos] != '\\' || text[pos + 1] != 'u')
                        {
                            return false;
                        }
                        pos += 2;
                        unsigned low = 0;
                        if (! parseHex4 (low) || low < 0xDC00 || low > 0xDFFF)
                        {
                            return false;
                        }
                        cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
                    }
                    appendUtf8 (out, cp);
                    break;
                }
                default:
                    return false;
            }
        }
        return false; // unterminated string
    }

    bool parseNumber (Value& out)
    {
        skipWhitespace();
        const char* start = text.c_str() + pos;
        char* end = nullptr;
        const double value = std::strtod (start, &end);
        if (end == start)
        {
            return false;
        }
        pos += static_cast<size_t> (end - start);
        out = Value::number (value);
        return true;
    }

    bool parseValue (Value& out)
    {
        skipWhitespace();
        if (pos >= text.size())
        {
            return false;
        }
        const char c = text[pos];
        if (c == '{')
        {
            return parseObject (out);
        }
        if (c == '[')
        {
            return parseArray (out);
        }
        if (c == '"')
        {
            std::string s;
            if (! parseString (s))
            {
                return false;
            }
            out = Value::string (std::move (s));
            return true;
        }
        if (c == 't')
        {
            if (! parseLiteral ("true")) return false;
            out = Value::boolean (true);
            return true;
        }
        if (c == 'f')
        {
            if (! parseLiteral ("false")) return false;
            out = Value::boolean (false);
            return true;
        }
        if (c == 'n')
        {
            if (! parseLiteral ("null")) return false;
            out = Value();
            return true;
        }
        return parseNumber (out);
    }

    bool parseArray (Value& out)
    {
        out = Value::array();
        ++pos; // '['
        if (consume (']'))
        {
            return true;
        }
        for (;;)
        {
            Value item;
            if (! parseValue (item))
            {
                return false;
            }
            out.items().push_back (std::move (item));
            if (consume (','))
            {
                continue;
            }
            if (consume (']'))
            {
                return true;
            }
            return false;
        }
    }

    bool parseObject (Value& out)
    {
        out = Value::object();
        ++pos; // '{'
        if (consume ('}'))
        {
            return true;
        }
        for (;;)
        {
            std::string key;
            if (! parseString (key))
            {
                return false;
            }
            if (! consume (':'))
            {
                return false;
            }
            Value item;
            if (! parseValue (item))
            {
                return false;
            }
            out.members().emplace_back (std::move (key), std::move (item));
            if (consume (','))
            {
                continue;
            }
            if (consume ('}'))
            {
                return true;
            }
            return false;
        }
    }
};
} // namespace

std::string Value::dump (int indent) const
{
    std::string out;
    dumpValue (*this, out, indent, 0);
    return out;
}

std::optional<Value> parse (const std::string& text)
{
    Parser parser (text);
    Value root;
    if (! parser.parseValue (root))
    {
        return std::nullopt;
    }
    parser.skipWhitespace();
    if (parser.pos != text.size())
    {
        return std::nullopt;
    }
    return root;
}
} // namespace tune::json
