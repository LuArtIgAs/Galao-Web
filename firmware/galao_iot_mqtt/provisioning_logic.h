#ifndef PROVISIONING_LOGIC_H
#define PROVISIONING_LOGIC_H

#include <ctype.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace galao {

struct DeviceConfig {
    char wifiSsid[33];
    char wifiPass[65];
    char mqttHost[65];
    uint16_t mqttPort;
    char mqttUser[33];
    char mqttPass[65];
    char mqttNamespace[65];
    char deviceName[41];
};

inline void copyTruncated(char* dst, size_t dstCap, const char* src) {
    if (!dst || dstCap == 0) return;
    if (!src) {
        dst[0] = '\0';
        return;
    }
    size_t i = 0;
    while (src[i] != '\0' && i + 1 < dstCap) {
        dst[i] = src[i];
        ++i;
    }
    dst[i] = '\0';
}

inline bool isAsciiSpace(char c) {
    return c == ' ' || c == '\t' || c == '\r' || c == '\n';
}

inline void formatMacSuffix6(uint64_t efuseMac, char* out, size_t outCap) {
    if (!out || outCap == 0) return;
    unsigned b3 = static_cast<unsigned>((efuseMac >> 24) & 0xFFU);
    unsigned b4 = static_cast<unsigned>((efuseMac >> 32) & 0xFFU);
    unsigned b5 = static_cast<unsigned>((efuseMac >> 40) & 0xFFU);
    snprintf(out, outCap, "%02X%02X%02X", b3, b4, b5);
}

inline void sanitizeNamespace(const char* raw, char* out, size_t outCap) {
    if (!out || outCap == 0) return;
    const char* fallback = "ufpb/embarcados";
    if (!raw) {
        copyTruncated(out, outCap, fallback);
        return;
    }

    size_t len = strlen(raw);
    size_t start = 0;
    while (start < len && (isAsciiSpace(raw[start]) || raw[start] == '/')) {
        ++start;
    }
    size_t end = len;
    while (end > start && (isAsciiSpace(raw[end - 1]) || raw[end - 1] == '/')) {
        --end;
    }

    if (end <= start) {
        copyTruncated(out, outCap, fallback);
        return;
    }

    char clean[128];
    size_t idx = 0;
    for (size_t i = start; i < end && idx + 1 < sizeof(clean); ++i) {
        char c = raw[i];
        if (c == '+' || c == '#' || static_cast<unsigned char>(c) < 0x20) {
            copyTruncated(out, outCap, fallback);
            return;
        }
        clean[idx++] = c;
    }
    clean[idx] = '\0';

    if (idx == 0) {
        copyTruncated(out, outCap, fallback);
        return;
    }
    copyTruncated(out, outCap, clean);
}

inline void extractNamespaceFromPrefix(const char* prefix, char* out, size_t outCap) {
    if (!out || outCap == 0) return;
    if (!prefix) {
        sanitizeNamespace(nullptr, out, outCap);
        return;
    }

    size_t len = strlen(prefix);
    size_t start = 0;
    while (start < len && (isAsciiSpace(prefix[start]) || prefix[start] == '/')) {
        ++start;
    }
    size_t end = len;
    while (end > start && (isAsciiSpace(prefix[end - 1]) || prefix[end - 1] == '/')) {
        --end;
    }

    if (end <= start) {
        sanitizeNamespace(nullptr, out, outCap);
        return;
    }

    size_t lastSlash = end;
    for (size_t i = end; i > start; --i) {
        if (prefix[i - 1] == '/') {
            lastSlash = i - 1;
            break;
        }
    }

    if (lastSlash <= start || lastSlash >= end) {
        sanitizeNamespace(nullptr, out, outCap);
        return;
    }

    char buf[128];
    size_t sliceLen = lastSlash - start;
    if (sliceLen >= sizeof(buf)) {
        sliceLen = sizeof(buf) - 1;
    }
    memcpy(buf, prefix + start, sliceLen);
    buf[sliceLen] = '\0';
    sanitizeNamespace(buf, out, outCap);
}

inline void buildMacTopicPrefix(const char* ns, const char* mac6, char* out, size_t outCap) {
    if (!out || outCap == 0) return;
    char cleanNs[65];
    sanitizeNamespace(ns, cleanNs, sizeof(cleanNs));
    const char* safeMac = (mac6 && mac6[0] != '\0') ? mac6 : "000000";
    snprintf(out, outCap, "%s/galao-%s", cleanNs, safeMac);
}

inline void buildApSsid(const char* mac6, char* out, size_t outCap) {
    if (!out || outCap == 0) return;
    const char* safeMac = (mac6 && mac6[0] != '\0') ? mac6 : "000000";
    snprintf(out, outCap, "Galao-%s", safeMac);
}

inline bool isPlaceholderWifiSsid(const char* ssid) {
    if (!ssid) return true;
    size_t i = 0;
    bool hasNonSpace = false;
    while (ssid[i] != '\0') {
        if (!isAsciiSpace(ssid[i])) {
            hasNonSpace = true;
            break;
        }
        ++i;
    }
    if (!hasNonSpace) return true;
    return strcmp(ssid, "SEU_WIFI_2.4GHZ") == 0;
}

inline void sanitizeDeviceName(const char* raw, const char* mac6, char* out, size_t outCap) {
    if (!out || outCap == 0) return;
    const char* safeMac = (mac6 && mac6[0] != '\0') ? mac6 : "000000";

    char stripped[128];
    size_t sIdx = 0;
    if (raw) {
        for (size_t i = 0; raw[i] != '\0' && sIdx + 1 < sizeof(stripped); ++i) {
            unsigned char uc = static_cast<unsigned char>(raw[i]);
            if (uc >= 0x20) {
                stripped[sIdx++] = raw[i];
            }
        }
    }
    stripped[sIdx] = '\0';

    size_t start = 0;
    while (start < sIdx && isAsciiSpace(stripped[start])) {
        ++start;
    }
    size_t end = sIdx;
    while (end > start && isAsciiSpace(stripped[end - 1])) {
        --end;
    }

    if (end <= start) {
        snprintf(out, outCap, "Galao %s", safeMac);
        return;
    }

    size_t writeLen = end - start;
    if (writeLen >= outCap) {
        writeLen = outCap - 1;
    }
    memcpy(out, stripped + start, writeLen);
    out[writeLen] = '\0';
}

inline void escapeHtml(const char* src, char* dst, size_t dstCap) {
    if (!dst || dstCap == 0) return;
    if (!src) {
        dst[0] = '\0';
        return;
    }
    size_t out = 0;
    for (size_t i = 0; src[i] != '\0'; ++i) {
        const char* rep = nullptr;
        switch (src[i]) {
            case '&':  rep = "&amp;";  break;
            case '<':  rep = "&lt;";   break;
            case '>':  rep = "&gt;";   break;
            case '"':  rep = "&quot;"; break;
            case '\'': rep = "&#39;";  break;
            default:   break;
        }
        if (rep) {
            size_t rlen = strlen(rep);
            if (out + rlen >= dstCap) break;
            memcpy(dst + out, rep, rlen);
            out += rlen;
        } else {
            if (out + 1 >= dstCap) break;
            dst[out++] = src[i];
        }
    }
    dst[out] = '\0';
}

inline bool computeIdentifyLeds(uint32_t nowMs, uint32_t endMs, uint32_t periodMs = 220) {
    if (static_cast<int32_t>(endMs - nowMs) <= 0) {
        return false;
    }
    if (periodMs == 0) {
        return true;
    }
    return ((nowMs / periodMs) % 2U) == 0U;
}

inline bool isValidApPassword(const char* pass) {
    if (!pass) return false;
    return strlen(pass) >= 8;
}

inline void selectApBrokerCandidate(
    const char* primaryHost,
    uint8_t ip1,
    uint8_t ip2,
    uint8_t ip3,
    uint8_t scanStart,
    uint8_t scanEnd,
    uint8_t attemptIndex,
    char* outHost,
    size_t outCap
) {
    if (!outHost || outCap == 0) return;

    char candidates[12][24];
    size_t count = 0;

    if (primaryHost && primaryHost[0] != '\0') {
        copyTruncated(candidates[count], sizeof(candidates[count]), primaryHost);
        ++count;
    }

    if (scanStart <= scanEnd) {
        for (uint16_t oct = scanStart; oct <= scanEnd && count < 12; ++oct) {
            if (oct < 2 || oct > 254) continue;
            char ipBuf[24];
            snprintf(
                ipBuf,
                sizeof(ipBuf),
                "%u.%u.%u.%u",
                static_cast<unsigned>(ip1),
                static_cast<unsigned>(ip2),
                static_cast<unsigned>(ip3),
                static_cast<unsigned>(oct)
            );
            bool dup = false;
            for (size_t i = 0; i < count; ++i) {
                if (strcmp(candidates[i], ipBuf) == 0) {
                    dup = true;
                    break;
                }
            }
            if (!dup) {
                copyTruncated(candidates[count], sizeof(candidates[count]), ipBuf);
                ++count;
            }
        }
    }

    if (count == 0) {
        snprintf(
            outHost,
            outCap,
            "%u.%u.%u.2",
            static_cast<unsigned>(ip1),
            static_cast<unsigned>(ip2),
            static_cast<unsigned>(ip3)
        );
        return;
    }

    size_t selected = static_cast<size_t>(attemptIndex) % count;
    copyTruncated(outHost, outCap, candidates[selected]);
}

} // namespace galao

#endif // PROVISIONING_LOGIC_H
