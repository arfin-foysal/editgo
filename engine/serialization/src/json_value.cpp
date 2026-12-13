#include "editgo/json_value.hpp"

#include <cctype>
#include <charconv>
#include <cmath>
#include <iomanip>
#include <sstream>

namespace editgo::serialization {

namespace {

const std::string kEmptyString{};
const JsonArray kEmptyArray{};
const JsonObject kEmptyObject{};

class Parser {
public:
    explicit Parser(const std::string& src) : src_(src) {}

    bool parse(JsonValue& out, std::string& err) {
        skipWs();
        if (!parseValue(out, err, 0)) {
            return false;
        }
        skipWs();
        if (pos_ != src_.size()) {
            err = "Unexpected trailing characters at byte " + std::to_string(pos_);
            return false;
        }
        return true;
    }

private:
    const std::string& src_;
    size_t pos_ = 0;

    void skipWs() noexcept {
        while (pos_ < src_.size()) {
            const char c = src_[pos_];
            if (c == ' ' || c == '\t' || c == '\n' || c == '\r') {
                ++pos_;
            } else {
                break;
            }
        }
    }

    bool parseValue(JsonValue& out, std::string& err, int depth) {
        if (depth > 128) {
            err = "JSON nesting depth exceeded 128";
            return false;
        }
        skipWs();
        if (pos_ >= src_.size()) {
            err = "Unexpected end of JSON input";
            return false;
        }
        const char c = src_[pos_];
        if (c == '{') return parseObject(out, err, depth + 1);
        if (c == '[') return parseArray(out, err, depth + 1);
        if (c == '"') {
            std::string s;
            if (!parseString(s, err)) return false;
            out = JsonValue(std::move(s));
            return true;
        }
        if (c == 't') return parseLiteral("true", JsonValue(true), out, err);
        if (c == 'f') return parseLiteral("false", JsonValue(false), out, err);
        if (c == 'n') return parseLiteral("null", JsonValue(nullptr), out, err);
        if (c == '-' || std::isdigit(static_cast<unsigned char>(c))) {
            return parseNumber(out, err);
        }
        err = std::string("Unexpected token '") + c + "' at byte " + std::to_string(pos_);
        return false;
    }

    bool parseLiteral(const char* lit, JsonValue val, JsonValue& out, std::string& err) {
        const size_t len = std::char_traits<char>::length(lit);
        if (src_.compare(pos_, len, lit) == 0) {
            pos_ += len;
            out = std::move(val);
            return true;
        }
        err = std::string("Invalid literal near byte ") + std::to_string(pos_);
        return false;
    }

    static void appendUtf8(uint32_t cp, std::string& out) {
        if (cp <= 0x7F) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }

    bool parseHex4(uint32_t& out, std::string& err) {
        if (pos_ + 4 > src_.size()) {
            err = "Truncated unicode escape";
            return false;
        }
        uint32_t val = 0;
        for (int i = 0; i < 4; ++i) {
            const char c = src_[pos_++];
            val <<= 4;
            if (c >= '0' && c <= '9') val |= static_cast<uint32_t>(c - '0');
            else if (c >= 'a' && c <= 'f') val |= static_cast<uint32_t>(10 + c - 'a');
            else if (c >= 'A' && c <= 'F') val |= static_cast<uint32_t>(10 + c - 'A');
            else {
                err = "Invalid hex digit in unicode escape";
                return false;
            }
        }
        out = val;
        return true;
    }

    bool parseString(std::string& out, std::string& err) {
        if (pos_ >= src_.size() || src_[pos_] != '"') {
            err = "Expected '\"'";
            return false;
        }
        ++pos_;
        out.clear();
        while (pos_ < src_.size()) {
            const char c = src_[pos_++];
            if (c == '"') {
                return true;
            }
            if (static_cast<unsigned char>(c) < 0x20) {
                err = "Unescaped control character in string";
                return false;
            }
            if (c != '\\') {
                out.push_back(c);
                continue;
            }
            if (pos_ >= src_.size()) {
                err = "Unterminated escape sequence";
                return false;
            }
            const char esc = src_[pos_++];
            switch (esc) {
                case '"': out.push_back('"'); break;
                case '\\': out.push_back('\\'); break;
                case '/': out.push_back('/'); break;
                case 'b': out.push_back('\b'); break;
                case 'f': out.push_back('\f'); break;
                case 'n': out.push_back('\n'); break;
                case 'r': out.push_back('\r'); break;
                case 't': out.push_back('\t'); break;
                case 'u': {
                    uint32_t cp = 0;
                    if (!parseHex4(cp, err)) return false;
                    if (cp >= 0xD800 && cp <= 0xDBFF) {
                        if (pos_ + 2 <= src_.size() && src_[pos_] == '\\' && src_[pos_ + 1] == 'u') {
                            pos_ += 2;
                            uint32_t low = 0;
                            if (!parseHex4(low, err)) return false;
                            if (low >= 0xDC00 && low <= 0xDFFF) {
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                            }
                        }
                    }
                    appendUtf8(cp, out);
                    break;
                }
                default:
                    err = std::string("Invalid escape sequence \\") + esc;
                    return false;
            }
        }
        err = "Unterminated string literal";
        return false;
    }

    bool parseNumber(JsonValue& out, std::string& err) {
        const size_t start = pos_;
        if (src_[pos_] == '-') ++pos_;
        if (pos_ >= src_.size() || !std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
            err = "Invalid number near byte " + std::to_string(start);
            return false;
        }
        if (src_[pos_] == '0') {
            ++pos_;
        } else {
            while (pos_ < src_.size() && std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
                ++pos_;
            }
        }
        bool isFloat = false;
        if (pos_ < src_.size() && src_[pos_] == '.') {
            isFloat = true;
            ++pos_;
            if (pos_ >= src_.size() || !std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
                err = "Invalid decimal number near byte " + std::to_string(start);
                return false;
            }
            while (pos_ < src_.size() && std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
                ++pos_;
            }
        }
        if (pos_ < src_.size() && (src_[pos_] == 'e' || src_[pos_] == 'E')) {
            isFloat = true;
            ++pos_;
            if (pos_ < src_.size() && (src_[pos_] == '+' || src_[pos_] == '-')) ++pos_;
            if (pos_ >= src_.size() || !std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
                err = "Invalid exponent near byte " + std::to_string(start);
                return false;
            }
            while (pos_ < src_.size() && std::isdigit(static_cast<unsigned char>(src_[pos_]))) {
                ++pos_;
            }
        }

        if (!isFloat) {
            int64_t val = 0;
            const auto res = std::from_chars(src_.data() + start, src_.data() + pos_, val);
            if (res.ec == std::errc{}) {
                out = JsonValue(val);
                return true;
            }
        }

        double d = 0.0;
        const auto res = std::from_chars(src_.data() + start, src_.data() + pos_, d);
        if (res.ec != std::errc{} || !std::isfinite(d)) {
            err = "Numeric overflow near byte " + std::to_string(start);
            return false;
        }
        out = JsonValue(d);
        return true;
    }

    bool parseArray(JsonValue& out, std::string& err, int depth) {
        ++pos_;  // '['
        JsonArray arr;
        skipWs();
        if (pos_ < src_.size() && src_[pos_] == ']') {
            ++pos_;
            out = JsonValue(std::move(arr));
            return true;
        }
        while (pos_ < src_.size()) {
            JsonValue elem;
            if (!parseValue(elem, err, depth)) return false;
            arr.push_back(std::move(elem));
            skipWs();
            if (pos_ >= src_.size()) {
                err = "Unterminated array";
                return false;
            }
            if (src_[pos_] == ']') {
                ++pos_;
                out = JsonValue(std::move(arr));
                return true;
            }
            if (src_[pos_] != ',') {
                err = "Expected ',' or ']' in array at byte " + std::to_string(pos_);
                return false;
            }
            ++pos_;
        }
        err = "Unterminated array";
        return false;
    }

    bool parseObject(JsonValue& out, std::string& err, int depth) {
        ++pos_;  // '{'
        JsonObject obj;
        skipWs();
        if (pos_ < src_.size() && src_[pos_] == '}') {
            ++pos_;
            out = JsonValue(std::move(obj));
            return true;
        }
        while (pos_ < src_.size()) {
            skipWs();
            std::string key;
            if (!parseString(key, err)) return false;
            skipWs();
            if (pos_ >= src_.size() || src_[pos_] != ':') {
                err = "Expected ':' after object key at byte " + std::to_string(pos_);
                return false;
            }
            ++pos_;
            JsonValue val;
            if (!parseValue(val, err, depth)) return false;
            obj.insert_or_assign(std::move(key), std::move(val));
            skipWs();
            if (pos_ >= src_.size()) {
                err = "Unterminated object";
                return false;
            }
            if (src_[pos_] == '}') {
                ++pos_;
                out = JsonValue(std::move(obj));
                return true;
            }
            if (src_[pos_] != ',') {
                err = "Expected ',' or '}' in object at byte " + std::to_string(pos_);
                return false;
            }
            ++pos_;
        }
        err = "Unterminated object";
        return false;
    }
};

void writeEscapedString(std::ostringstream& oss, const std::string& s) {
    oss << '"';
    for (unsigned char c : s) {
        switch (c) {
            case '"': oss << "\\\""; break;
            case '\\': oss << "\\\\"; break;
            case '\b': oss << "\\b"; break;
            case '\f': oss << "\\f"; break;
            case '\n': oss << "\\n"; break;
            case '\r': oss << "\\r"; break;
            case '\t': oss << "\\t"; break;
            default:
                if (c < 0x20) {
                    oss << "\\u00" << std::hex << std::setw(2) << std::setfill('0')
                        << static_cast<int>(c) << std::dec;
                } else {
                    oss << static_cast<char>(c);
                }
                break;
        }
    }
    oss << '"';
}

void writeIndent(std::ostringstream& oss, int indent) {
    for (int i = 0; i < indent; ++i) {
        oss << ' ';
    }
}

void writeValue(std::ostringstream& oss, const JsonValue& v, bool pretty, int indent) {
    if (v.isNull()) {
        oss << "null";
    } else if (v.isBool()) {
        oss << (v.asBool() ? "true" : "false");
    } else if (v.isInt()) {
        oss << v.asInt64();
    } else if (v.isDouble()) {
        const double d = v.asDouble();
        if (!std::isfinite(d)) {
            oss << "0";
        } else {
            oss << std::setprecision(15) << d;
        }
    } else if (v.isString()) {
        writeEscapedString(oss, v.asString());
    } else if (v.isArray()) {
        const auto& arr = v.asArray();
        if (arr.empty()) {
            oss << "[]";
            return;
        }
        oss << '[';
        for (size_t i = 0; i < arr.size(); ++i) {
            if (i > 0) oss << ',';
            if (pretty) {
                oss << '\n';
                writeIndent(oss, indent + 2);
            }
            writeValue(oss, arr[i], pretty, indent + 2);
        }
        if (pretty) {
            oss << '\n';
            writeIndent(oss, indent);
        }
        oss << ']';
    } else if (v.isObject()) {
        const auto& obj = v.asObject();
        if (obj.empty()) {
            oss << "{}";
            return;
        }
        oss << '{';
        size_t i = 0;
        for (const auto& [k, val] : obj) {
            if (i++ > 0) oss << ',';
            if (pretty) {
                oss << '\n';
                writeIndent(oss, indent + 2);
            }
            writeEscapedString(oss, k);
            oss << (pretty ? ": " : ":");
            writeValue(oss, val, pretty, indent + 2);
        }
        if (pretty) {
            oss << '\n';
            writeIndent(oss, indent);
        }
        oss << '}';
    }
}

}  // namespace

bool JsonValue::asBool(bool fallback) const noexcept {
    if (const auto* b = std::get_if<bool>(&data)) return *b;
    return fallback;
}

int64_t JsonValue::asInt64(int64_t fallback) const noexcept {
    if (const auto* i = std::get_if<int64_t>(&data)) return *i;
    if (const auto* d = std::get_if<double>(&data)) return static_cast<int64_t>(std::llround(*d));
    return fallback;
}

double JsonValue::asDouble(double fallback) const noexcept {
    if (const auto* d = std::get_if<double>(&data)) return *d;
    if (const auto* i = std::get_if<int64_t>(&data)) return static_cast<double>(*i);
    return fallback;
}

const std::string& JsonValue::asString() const {
    if (const auto* s = std::get_if<std::string>(&data)) return *s;
    return kEmptyString;
}

const JsonArray& JsonValue::asArray() const {
    if (const auto* a = std::get_if<JsonArray>(&data)) return *a;
    return kEmptyArray;
}

const JsonObject& JsonValue::asObject() const {
    if (const auto* o = std::get_if<JsonObject>(&data)) return *o;
    return kEmptyObject;
}

const JsonValue* JsonValue::find(const std::string& key) const noexcept {
    if (!isObject()) return nullptr;
    const auto& obj = std::get<JsonObject>(data);
    const auto it = obj.find(key);
    return (it == obj.end()) ? nullptr : &it->second;
}

bool parseJson(const std::string& input, JsonValue& outValue, std::string& outError) {
    Parser p(input);
    return p.parse(outValue, outError);
}

std::string stringifyJson(const JsonValue& value, bool pretty) {
    std::ostringstream oss;
    writeValue(oss, value, pretty, 0);
    return oss.str();
}

}  // namespace editgo::serialization
