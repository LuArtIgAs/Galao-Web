#ifndef CMD_PARSER_H
#define CMD_PARSER_H

#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <ctype.h>
#include <stdlib.h>

namespace galao {

enum class LedMode : uint8_t {
    AUTO = 0,
    MANUAL = 1,
    OFF = 2
};

enum class CommandAction : uint8_t {
    NONE = 0,
    REFRESH = 1,
    RESET_COUNTERS = 2,
    IDENTIFY = 3,
    WIFI_PORTAL = 4,
    RESET_WIFI = 5
};

struct RemoteCommand {
    bool validJson;

    bool hasLedMode;
    LedMode ledMode;

    bool hasRed;
    bool red;

    bool hasYellow;
    bool yellow;

    bool hasGreen;
    bool green;

    bool hasEccEnabled;
    bool eccEnabled;

    bool hasPublishInterval;
    uint32_t publishIntervalMs;

    bool hasAction;
    CommandAction action;

    bool hasDeviceName;
    char deviceName[41];

    bool hasWifiSsid;
    char wifiSsid[33];

    bool hasWifiPass;
    char wifiPass[65];

    bool hasMqttNamespace;
    char mqttNamespace[65];

    bool anyFieldSet() const {
        return hasLedMode || hasRed || hasYellow || hasGreen ||
               hasEccEnabled || hasPublishInterval || hasAction ||
               hasDeviceName || hasWifiSsid || hasWifiPass ||
               hasMqttNamespace;
    }
};

inline const char* ledModeToString(LedMode mode) {
    switch (mode) {
        case LedMode::AUTO:   return "auto";
        case LedMode::MANUAL: return "manual";
        case LedMode::OFF:    return "off";
        default:              return "auto";
    }
}

namespace detail {

class JsonScanner {
public:
    JsonScanner(const char* data, size_t len)
        : data_(data), len_(len), pos_(0) {}

    void skipWs() {
        while (pos_ < len_ &&
               (data_[pos_] == ' ' || data_[pos_] == '\t' ||
                data_[pos_] == '\r' || data_[pos_] == '\n')) {
            ++pos_;
        }
    }

    bool eof() const { return pos_ >= len_; }
    char peek() const { return (pos_ < len_) ? data_[pos_] : '\0'; }
    char get() { return (pos_ < len_) ? data_[pos_++] : '\0'; }

    bool consume(char expected) {
        skipWs();
        if (peek() == expected) {
            ++pos_;
            return true;
        }
        return false;
    }

    bool parseString(char* out, size_t outCap) {
        skipWs();
        if (get() != '"') {
            return false;
        }
        size_t idx = 0;
        while (pos_ < len_) {
            char c = get();
            if (c == '"') {
                if (outCap > 0) {
                    out[(idx < outCap) ? idx : (outCap - 1)] = '\0';
                }
                return true;
            }
            if (c == '\\') {
                if (pos_ >= len_) return false;
                char esc = get();
                switch (esc) {
                    case '"':  c = '"';  break;
                    case '\\': c = '\\'; break;
                    case '/':  c = '/';  break;
                    case 'b':  c = '\b'; break;
                    case 'f':  c = '\f'; break;
                    case 'n':  c = '\n'; break;
                    case 'r':  c = '\r'; break;
                    case 't':  c = '\t'; break;
                    case 'u': {
                        for (int i = 0; i < 4; ++i) {
                            if (pos_ >= len_ || !isxdigit(static_cast<unsigned char>(data_[pos_]))) {
                                return false;
                            }
                            ++pos_;
                        }
                        c = '?';
                        break;
                    }
                    default:
                        return false;
                }
            } else if (static_cast<unsigned char>(c) < 0x20) {
                return false;
            }
            if (out != nullptr && idx + 1 < outCap) {
                out[idx] = c;
            }
            ++idx;
        }
        return false;
    }

    bool parseBoolOrZeroOne(bool& value) {
        skipWs();
        if (matchLiteral("true")) {
            value = true;
            return true;
        }
        if (matchLiteral("false")) {
            value = false;
            return true;
        }
        long num = 0;
        if (parseInteger(num)) {
            if (num == 0) {
                value = false;
                return true;
            }
            if (num == 1) {
                value = true;
                return true;
            }
        }
        return false;
    }

    bool parseInteger(long& outVal) {
        skipWs();
        size_t start = pos_;
        if (peek() == '-') {
            ++pos_;
        }
        if (pos_ >= len_ || !isdigit(static_cast<unsigned char>(data_[pos_]))) {
            pos_ = start;
            return false;
        }
        while (pos_ < len_ && isdigit(static_cast<unsigned char>(data_[pos_]))) {
            ++pos_;
        }
        // Rejeita ponto flutuante/expoente aqui para nao truncar silenciosamente
        if (pos_ < len_ && (data_[pos_] == '.' || data_[pos_] == 'e' || data_[pos_] == 'E')) {
            pos_ = start;
            return false;
        }
        char buf[24];
        size_t span = pos_ - start;
        if (span >= sizeof(buf)) {
            pos_ = start;
            return false;
        }
        memcpy(buf, data_ + start, span);
        buf[span] = '\0';
        outVal = strtol(buf, nullptr, 10);
        return true;
    }

    bool skipValue(int depth) {
        if (depth > 8) return false;
        skipWs();
        char c = peek();
        if (c == '"') {
            return parseString(nullptr, 0);
        }
        if (c == '{') {
            ++pos_;
            skipWs();
            if (peek() == '}') {
                ++pos_;
                return true;
            }
            while (true) {
                if (!parseString(nullptr, 0)) return false;
                if (!consume(':')) return false;
                if (!skipValue(depth + 1)) return false;
                skipWs();
                if (peek() == ',') {
                    ++pos_;
                    continue;
                }
                if (peek() == '}') {
                    ++pos_;
                    return true;
                }
                return false;
            }
        }
        if (c == '[') {
            ++pos_;
            skipWs();
            if (peek() == ']') {
                ++pos_;
                return true;
            }
            while (true) {
                if (!skipValue(depth + 1)) return false;
                skipWs();
                if (peek() == ',') {
                    ++pos_;
                    continue;
                }
                if (peek() == ']') {
                    ++pos_;
                    return true;
                }
                return false;
            }
        }
        if (matchLiteral("true") || matchLiteral("false") || matchLiteral("null")) {
            return true;
        }
        return skipNumber();
    }

private:
    bool matchLiteral(const char* lit) {
        size_t n = strlen(lit);
        if (pos_ + n > len_) return false;
        if (memcmp(data_ + pos_, lit, n) != 0) return false;
        if (pos_ + n < len_) {
            char next = data_[pos_ + n];
            if (isalnum(static_cast<unsigned char>(next)) || next == '_') {
                return false;
            }
        }
        pos_ += n;
        return true;
    }

    bool skipNumber() {
        size_t start = pos_;
        if (peek() == '-') ++pos_;
        if (pos_ >= len_ || !isdigit(static_cast<unsigned char>(data_[pos_]))) {
            pos_ = start;
            return false;
        }
        while (pos_ < len_ && isdigit(static_cast<unsigned char>(data_[pos_]))) ++pos_;
        if (pos_ < len_ && data_[pos_] == '.') {
            ++pos_;
            if (pos_ >= len_ || !isdigit(static_cast<unsigned char>(data_[pos_]))) {
                pos_ = start;
                return false;
            }
            while (pos_ < len_ && isdigit(static_cast<unsigned char>(data_[pos_]))) ++pos_;
        }
        if (pos_ < len_ && (data_[pos_] == 'e' || data_[pos_] == 'E')) {
            ++pos_;
            if (pos_ < len_ && (data_[pos_] == '+' || data_[pos_] == '-')) ++pos_;
            if (pos_ >= len_ || !isdigit(static_cast<unsigned char>(data_[pos_]))) {
                pos_ = start;
                return false;
            }
            while (pos_ < len_ && isdigit(static_cast<unsigned char>(data_[pos_]))) ++pos_;
        }
        return true;
    }

    const char* data_;
    size_t len_;
    size_t pos_;
};

inline bool parseLedsObject(JsonScanner& scanner, RemoteCommand& cmd) {
    if (!scanner.consume('{')) return false;
    scanner.skipWs();
    if (scanner.peek() == '}') {
        scanner.get();
        return true;
    }

    while (true) {
        char key[32];
        if (!scanner.parseString(key, sizeof(key))) return false;
        if (!scanner.consume(':')) return false;

        if (strcmp(key, "red") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasRed = true;
                cmd.red = v;
            } else if (!scanner.skipValue(2)) {
                return false;
            }
        } else if (strcmp(key, "yellow") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasYellow = true;
                cmd.yellow = v;
            } else if (!scanner.skipValue(2)) {
                return false;
            }
        } else if (strcmp(key, "green") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasGreen = true;
                cmd.green = v;
            } else if (!scanner.skipValue(2)) {
                return false;
            }
        } else {
            if (!scanner.skipValue(2)) return false;
        }

        scanner.skipWs();
        char sep = scanner.peek();
        if (sep == ',') {
            scanner.get();
            continue;
        }
        if (sep == '}') {
            scanner.get();
            return true;
        }
        return false;
    }
}

} // namespace detail

inline RemoteCommand parseRemoteCommand(
    const char* payload,
    size_t length,
    uint32_t minPublishIntervalMs = 250,
    uint32_t maxPublishIntervalMs = 60000
) {
    RemoteCommand cmd;
    memset(&cmd, 0, sizeof(cmd));

    if (payload == nullptr || length == 0) {
        return cmd;
    }

    detail::JsonScanner scanner(payload, length);
    if (!scanner.consume('{')) {
        return cmd;
    }

    scanner.skipWs();
    if (scanner.peek() == '}') {
        scanner.get();
        scanner.skipWs();
        cmd.validJson = scanner.eof();
        return cmd;
    }

    while (true) {
        char key[48];
        if (!scanner.parseString(key, sizeof(key))) {
            RemoteCommand empty;
            memset(&empty, 0, sizeof(empty));
            return empty;
        }
        if (!scanner.consume(':')) {
            RemoteCommand empty;
            memset(&empty, 0, sizeof(empty));
            return empty;
        }

        if (strcmp(key, "led_mode") == 0) {
            char val[24];
            if (scanner.parseString(val, sizeof(val))) {
                if (strcmp(val, "auto") == 0) {
                    cmd.hasLedMode = true;
                    cmd.ledMode = LedMode::AUTO;
                } else if (strcmp(val, "manual") == 0) {
                    cmd.hasLedMode = true;
                    cmd.ledMode = LedMode::MANUAL;
                } else if (strcmp(val, "off") == 0) {
                    cmd.hasLedMode = true;
                    cmd.ledMode = LedMode::OFF;
                }
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "leds") == 0) {
            scanner.skipWs();
            if (scanner.peek() == '{') {
                if (!detail::parseLedsObject(scanner, cmd)) {
                    RemoteCommand empty;
                    memset(&empty, 0, sizeof(empty));
                    return empty;
                }
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "red") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasRed = true;
                cmd.red = v;
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "yellow") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasYellow = true;
                cmd.yellow = v;
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "green") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasGreen = true;
                cmd.green = v;
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "ecc_enabled") == 0) {
            bool v = false;
            if (scanner.parseBoolOrZeroOne(v)) {
                cmd.hasEccEnabled = true;
                cmd.eccEnabled = v;
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "publish_interval_ms") == 0) {
            long interval = 0;
            if (scanner.parseInteger(interval)) {
                if (interval < static_cast<long>(minPublishIntervalMs)) {
                    interval = static_cast<long>(minPublishIntervalMs);
                } else if (interval > static_cast<long>(maxPublishIntervalMs)) {
                    interval = static_cast<long>(maxPublishIntervalMs);
                }
                cmd.hasPublishInterval = true;
                cmd.publishIntervalMs = static_cast<uint32_t>(interval);
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "action") == 0) {
            char val[24];
            if (scanner.parseString(val, sizeof(val))) {
                if (strcmp(val, "refresh") == 0) {
                    cmd.hasAction = true;
                    cmd.action = CommandAction::REFRESH;
                } else if (strcmp(val, "reset_counters") == 0) {
                    cmd.hasAction = true;
                    cmd.action = CommandAction::RESET_COUNTERS;
                } else if (strcmp(val, "identify") == 0) {
                    cmd.hasAction = true;
                    cmd.action = CommandAction::IDENTIFY;
                } else if (strcmp(val, "wifi_portal") == 0) {
                    cmd.hasAction = true;
                    cmd.action = CommandAction::WIFI_PORTAL;
                } else if (strcmp(val, "reset_wifi") == 0) {
                    cmd.hasAction = true;
                    cmd.action = CommandAction::RESET_WIFI;
                }
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "device_name") == 0 || strcmp(key, "name") == 0) {
            char val[41];
            if (scanner.parseString(val, sizeof(val))) {
                cmd.hasDeviceName = true;
                memcpy(cmd.deviceName, val, sizeof(cmd.deviceName));
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "wifi_ssid") == 0) {
            char val[33];
            if (scanner.parseString(val, sizeof(val))) {
                cmd.hasWifiSsid = true;
                memcpy(cmd.wifiSsid, val, sizeof(cmd.wifiSsid));
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "wifi_pass") == 0) {
            char val[65];
            if (scanner.parseString(val, sizeof(val))) {
                cmd.hasWifiPass = true;
                memcpy(cmd.wifiPass, val, sizeof(cmd.wifiPass));
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else if (strcmp(key, "mqtt_namespace") == 0) {
            char val[65];
            if (scanner.parseString(val, sizeof(val))) {
                cmd.hasMqttNamespace = true;
                memcpy(cmd.mqttNamespace, val, sizeof(cmd.mqttNamespace));
            } else if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        } else {
            if (!scanner.skipValue(1)) {
                RemoteCommand empty;
                memset(&empty, 0, sizeof(empty));
                return empty;
            }
        }

        scanner.skipWs();
        char sep = scanner.peek();
        if (sep == ',') {
            scanner.get();
            continue;
        }
        if (sep == '}') {
            scanner.get();
            break;
        }
        RemoteCommand empty;
        memset(&empty, 0, sizeof(empty));
        return empty;
    }

    scanner.skipWs();
    if (!scanner.eof()) {
        RemoteCommand empty;
        memset(&empty, 0, sizeof(empty));
        return empty;
    }

    cmd.validJson = true;
    return cmd;
}

} // namespace galao

#endif // CMD_PARSER_H
