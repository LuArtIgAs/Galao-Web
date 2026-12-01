#ifndef ERROR_CORRECTION_H
#define ERROR_CORRECTION_H

#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>

namespace galao {

// ============================================================================
// Convencao de Bitmask (4 sensores capacitivos do mais baixo ao mais alto)
//   bit 0 (0x01) = Sensor 1 (base, 5 L / 25%)
//   bit 1 (0x02) = Sensor 2 (10 L / 50%)
//   bit 2 (0x04) = Sensor 3 (15 L / 75%)
//   bit 3 (0x08) = Sensor 4 (topo, 20 L / 100%)
//
// Na exibicao textual [S1 S2 S3 S4], o Sensor 1 fica a esquerda.
// Exemplo: S1=1, S2=0, S3=1, S4=0 -> mascara 0b0101 (5) -> texto "1010".
// ============================================================================
static const uint8_t NUM_SENSORS = 4;
static const uint8_t NUM_LEVELS  = 5;
static const uint8_t VALID_MASKS[NUM_LEVELS] = {
    0x00, // 0b0000 -> Nivel 0 (0 L / 0%)
    0x01, // 0b0001 -> Nivel 1 (5 L / 25%)
    0x03, // 0b0011 -> Nivel 2 (10 L / 50%)
    0x07, // 0b0111 -> Nivel 3 (15 L / 75%)
    0x0F  // 0b1111 -> Nivel 4 (20 L / 100%)
};

enum class FaultSeverity : uint8_t {
    NONE = 0,
    CORRECTED = 1,
    CRITICAL = 2
};

enum class SensorFaultType : uint8_t {
    NONE = 0,
    FALSE_NEGATIVE = 1,
    FALSE_POSITIVE = 2
};

struct ECCResult {
    uint8_t rawMask;
    uint8_t correctedMask;
    uint8_t levelIndex;
    uint8_t volumeLiters;
    uint8_t percent;
    bool eccEnabled;
    bool wasCorrected;
    bool sequenceValid;
    FaultSeverity severity;
    SensorFaultType faultTypes[NUM_SENSORS];
    uint32_t totalCorrections;
    char message[128];
};

inline uint8_t packSensors(bool s1, bool s2, bool s3, bool s4) {
    return static_cast<uint8_t>(
        (s1 ? 0x01 : 0x00) |
        (s2 ? 0x02 : 0x00) |
        (s3 ? 0x04 : 0x00) |
        (s4 ? 0x08 : 0x00)
    );
}

inline uint8_t popcount4(uint8_t mask) {
    uint8_t count = 0;
    for (uint8_t i = 0; i < NUM_SENSORS; ++i) {
        if ((mask & (1U << i)) != 0) {
            ++count;
        }
    }
    return count;
}

inline bool isValidSequentialMask(uint8_t mask) {
    uint8_t masked = static_cast<uint8_t>(mask & 0x0F);
    for (uint8_t lvl = 0; lvl < NUM_LEVELS; ++lvl) {
        if (masked == VALID_MASKS[lvl]) {
            return true;
        }
    }
    return false;
}

inline void formatMaskS1toS4(uint8_t mask, char out[5]) {
    for (uint8_t i = 0; i < NUM_SENSORS; ++i) {
        out[i] = ((mask & (1U << i)) != 0) ? '1' : '0';
    }
    out[4] = '\0';
}

inline const char* levelLabel(uint8_t levelIndex) {
    switch (levelIndex) {
        case 0: return "Vazio (0%)";
        case 1: return "Baixo (~25%)";
        case 2: return "Medio (~50%)";
        case 3: return "Alto (~75%)";
        case 4: return "Cheio (100%)";
        default: return "Vazio (0%)";
    }
}

inline const char* severityToString(FaultSeverity severity) {
    switch (severity) {
        case FaultSeverity::NONE:      return "none";
        case FaultSeverity::CORRECTED: return "corrected";
        case FaultSeverity::CRITICAL:  return "critical";
        default:                       return "none";
    }
}

inline const char* faultTypeToString(SensorFaultType fault) {
    switch (fault) {
        case SensorFaultType::NONE:           return "none";
        case SensorFaultType::FALSE_NEGATIVE: return "false_negative";
        case SensorFaultType::FALSE_POSITIVE: return "false_positive";
        default:                              return "none";
    }
}

inline void computeAutoLeds(uint8_t levelIndex, bool& red, bool& yellow, bool& green) {
    switch (levelIndex) {
        case 0: // Vazio (0 L)
            red = true;  yellow = false; green = false;
            break;
        case 1: // Baixo (5 L)
            red = true;  yellow = true;  green = false;
            break;
        case 2: // Medio (10 L)
            red = false; yellow = true;  green = false;
            break;
        case 3: // Alto (15 L)
            red = false; yellow = true;  green = true;
            break;
        case 4: // Cheio (20 L)
            red = false; yellow = false; green = true;
            break;
        default: // Fail-safe: nivel baixo/vazio
            red = true;  yellow = false; green = false;
            break;
    }
}

// ============================================================================
// Filtro temporal de maioria (debounce) para os 4 sensores digitais
// ============================================================================
class SensorDebouncer {
public:
    static const uint8_t MAX_WINDOW = 15;

    explicit SensorDebouncer(uint8_t windowSize = 5)
        : windowSize_(clampWindow(windowSize)),
          head_(0),
          initialized_(false) {
        memset(history_, 0, sizeof(history_));
    }

    void init(uint8_t initialMask) {
        uint8_t clean = static_cast<uint8_t>(initialMask & 0x0F);
        for (uint8_t i = 0; i < MAX_WINDOW; ++i) {
            history_[i] = clean;
        }
        head_ = 0;
        initialized_ = true;
    }

    uint8_t update(uint8_t sampleMask) {
        uint8_t clean = static_cast<uint8_t>(sampleMask & 0x0F);
        if (!initialized_) {
            init(clean);
            return clean;
        }

        history_[head_] = clean;
        head_ = static_cast<uint8_t>((head_ + 1) % windowSize_);

        const uint8_t threshold = static_cast<uint8_t>((windowSize_ + 1) / 2);
        uint8_t filtered = 0;
        for (uint8_t bit = 0; bit < NUM_SENSORS; ++bit) {
            uint8_t ones = 0;
            for (uint8_t w = 0; w < windowSize_; ++w) {
                if ((history_[w] & (1U << bit)) != 0) {
                    ++ones;
                }
            }
            if (ones >= threshold) {
                filtered |= static_cast<uint8_t>(1U << bit);
            }
        }
        return filtered;
    }

    uint8_t windowSize() const { return windowSize_; }

private:
    static uint8_t clampWindow(uint8_t w) {
        if (w < 1) return 1;
        if (w > MAX_WINDOW) return MAX_WINDOW;
        return w;
    }

    uint8_t windowSize_;
    uint8_t head_;
    bool initialized_;
    uint8_t history_[MAX_WINDOW];
};

// ============================================================================
// Motor ECC (Error Correction Code) para os 4 sensores sequenciais do galao
// ============================================================================
class WaterLevelECC {
public:
    WaterLevelECC()
        : eccEnabled_(true),
          lastValidLevel_(0),
          totalCorrections_(0),
          inFaultEvent_(false),
          lastFaultRawMask_(0) {}

    void reset() {
        eccEnabled_ = true;
        lastValidLevel_ = 0;
        resetCounters();
    }

    void resetCounters() {
        totalCorrections_ = 0;
        inFaultEvent_ = false;
        lastFaultRawMask_ = 0;
    }

    void setEccEnabled(bool enabled) {
        eccEnabled_ = enabled;
        if (!enabled) {
            inFaultEvent_ = false;
        }
    }

    bool isEccEnabled() const { return eccEnabled_; }

    void setLastValidLevel(uint8_t level) {
        lastValidLevel_ = (level < NUM_LEVELS) ? level : 0;
    }

    uint8_t getLastValidLevel() const { return lastValidLevel_; }
    uint32_t getTotalCorrections() const { return totalCorrections_; }

    ECCResult evaluate(uint8_t rawMask) {
        const uint8_t cleanRaw = static_cast<uint8_t>(rawMask & 0x0F);

        ECCResult res;
        memset(&res, 0, sizeof(res));
        res.rawMask = cleanRaw;
        res.eccEnabled = eccEnabled_;
        for (uint8_t i = 0; i < NUM_SENSORS; ++i) {
            res.faultTypes[i] = SensorFaultType::NONE;
        }

        if (!eccEnabled_) {
            uint8_t count = popcount4(cleanRaw);
            res.correctedMask = cleanRaw;
            res.levelIndex = count;
            res.volumeLiters = static_cast<uint8_t>(count * 5);
            res.percent = static_cast<uint8_t>(count * 25);
            res.wasCorrected = false;
            res.sequenceValid = (cleanRaw == VALID_MASKS[count]);
            res.severity = res.sequenceValid ? FaultSeverity::NONE : FaultSeverity::CORRECTED;
            inFaultEvent_ = false;
            res.totalCorrections = totalCorrections_;

            char rawStr[5];
            formatMaskS1toS4(cleanRaw, rawStr);
            if (res.sequenceValid) {
                lastValidLevel_ = count;
                snprintf(res.message, sizeof(res.message),
                         "ECC desativado - leitura normal [%s] (%s)",
                         rawStr, levelLabel(count));
            } else {
                snprintf(res.message, sizeof(res.message),
                         "ECC desativado - sequencia inconsistente [%s]",
                         rawStr);
            }
            return res;
        }

        // Modo ECC ativo: resolve a palavra-codigo valida mais provavel
        uint8_t targetLevel = 0;
        FaultSeverity severity = FaultSeverity::NONE;
        bool validSeq = false;

        switch (cleanRaw) {
            // --- Palavras-codigo sequenciais validas ---
            case 0x00: targetLevel = 0; validSeq = true; severity = FaultSeverity::NONE; break;
            case 0x01: targetLevel = 1; validSeq = true; severity = FaultSeverity::NONE; break;
            case 0x03: targetLevel = 2; validSeq = true; severity = FaultSeverity::NONE; break;
            case 0x07: targetLevel = 3; validSeq = true; severity = FaultSeverity::NONE; break;
            case 0x0F: targetLevel = 4; validSeq = true; severity = FaultSeverity::NONE; break;

            // --- Falsos negativos unicos (lacunas preenchidas por continuidade) ---
            // Ex.: S1=1, S2=0, S3=1, S4=0 (0b0101 -> "1010") -> S2 preenchido -> 15 L
            case 0x05: targetLevel = 3; validSeq = false; severity = FaultSeverity::CORRECTED; break;
            // S1=1, S2=1, S3=0, S4=1 (0b1011 -> "1101") -> S3 preenchido -> 20 L
            case 0x0B: targetLevel = 4; validSeq = false; severity = FaultSeverity::CORRECTED; break;
            // S1=1, S2=0, S3=1, S4=1 (0b1101 -> "1011") -> S2 preenchido -> 20 L
            case 0x0D: targetLevel = 4; validSeq = false; severity = FaultSeverity::CORRECTED; break;
            // S1=0, S2=1, S3=1, S4=1 (0b1110 -> "0111") -> S1 preenchido -> 20 L
            case 0x0E: targetLevel = 4; validSeq = false; severity = FaultSeverity::CORRECTED; break;
            // S1=0, S2=1, S3=1, S4=0 (0b0110 -> "0110") -> S1 preenchido -> 15 L
            case 0x06: targetLevel = 3; validSeq = false; severity = FaultSeverity::CORRECTED; break;

            // --- Falsos positivos isolados (distancia de Hamming = 1) ---
            // S3=1 isolado (0b0100 -> "0010") -> 0 L
            case 0x04: targetLevel = 0; validSeq = false; severity = FaultSeverity::CORRECTED; break;
            // S4=1 isolado (0b1000 -> "0001") -> 0 L
            case 0x08: targetLevel = 0; validSeq = false; severity = FaultSeverity::CORRECTED; break;
            // S1=1 e S4=1 (0b1001 -> "1001") -> S4 rejeitado -> 5 L
            case 0x09: targetLevel = 1; validSeq = false; severity = FaultSeverity::CORRECTED; break;

            // --- Empate de 1 bit (0b0010 -> "0100", distancia 1 para 0 e 2) ---
            case 0x02:
                targetLevel = (lastValidLevel_ >= 2) ? 2 : 0;
                validSeq = false;
                severity = FaultSeverity::CORRECTED;
                break;

            // --- Falhas duplas criticas (distancia de Hamming = 2) ---
            // S2=1 e S4=1 (0b1010 -> "0101"): candidatos equidistantes {0, 2, 4}
            case 0x0A: {
                const uint8_t candidates[3] = { 0, 2, 4 };
                uint8_t bestCand = 0;
                uint8_t bestDist = 255;
                for (uint8_t i = 0; i < 3; ++i) {
                    uint8_t c = candidates[i];
                    uint8_t d = (c > lastValidLevel_)
                        ? static_cast<uint8_t>(c - lastValidLevel_)
                        : static_cast<uint8_t>(lastValidLevel_ - c);
                    // Em caso de empate, '<' preserva o menor nivel (fail-safe)
                    if (d < bestDist) {
                        bestDist = d;
                        bestCand = c;
                    }
                }
                targetLevel = bestCand;
                validSeq = false;
                severity = FaultSeverity::CRITICAL;
                break;
            }

            // S3=1 e S4=1 (0b1100 -> "0011"): candidatos equidistantes {0, 4}
            case 0x0C:
                targetLevel = (lastValidLevel_ >= 3) ? 4 : 0;
                validSeq = false;
                severity = FaultSeverity::CRITICAL;
                break;

            default:
                targetLevel = 0;
                validSeq = false;
                severity = FaultSeverity::CRITICAL;
                break;
        }

        res.correctedMask = VALID_MASKS[targetLevel];
        res.levelIndex = targetLevel;
        res.volumeLiters = static_cast<uint8_t>(targetLevel * 5);
        res.percent = static_cast<uint8_t>(targetLevel * 25);
        res.sequenceValid = validSeq;
        res.wasCorrected = !validSeq;
        res.severity = severity;

        if (validSeq) {
            lastValidLevel_ = targetLevel;
            inFaultEvent_ = false;
        } else {
            for (uint8_t i = 0; i < NUM_SENSORS; ++i) {
                bool rawBit = ((cleanRaw & (1U << i)) != 0);
                bool corrBit = ((res.correctedMask & (1U << i)) != 0);
                if (!rawBit && corrBit) {
                    res.faultTypes[i] = SensorFaultType::FALSE_NEGATIVE;
                } else if (rawBit && !corrBit) {
                    res.faultTypes[i] = SensorFaultType::FALSE_POSITIVE;
                }
            }

            if (!inFaultEvent_ || cleanRaw != lastFaultRawMask_) {
                ++totalCorrections_;
                inFaultEvent_ = true;
                lastFaultRawMask_ = cleanRaw;
            }
        }

        res.totalCorrections = totalCorrections_;
        buildMessage(res);
        return res;
    }

private:
    static void buildMessage(ECCResult& res) {
        char rawStr[5];
        char corrStr[5];
        formatMaskS1toS4(res.rawMask, rawStr);
        formatMaskS1toS4(res.correctedMask, corrStr);

        if (!res.wasCorrected) {
            snprintf(res.message, sizeof(res.message),
                     "Leitura sequencial valida [%s] - %u L (%s)",
                     corrStr, static_cast<unsigned>(res.volumeLiters),
                     levelLabel(res.levelIndex));
            return;
        }

        char detail[48];
        detail[0] = '\0';
        size_t pos = 0;
        for (uint8_t i = 0; i < NUM_SENSORS; ++i) {
            if (res.faultTypes[i] != SensorFaultType::NONE && pos + 8 < sizeof(detail)) {
                const char* tag = (res.faultTypes[i] == SensorFaultType::FALSE_NEGATIVE) ? "FN" : "FP";
                int written = snprintf(detail + pos, sizeof(detail) - pos,
                                       "%sS%u(%s)",
                                       (pos > 0) ? "," : "",
                                       static_cast<unsigned>(i + 1),
                                       tag);
                if (written > 0) {
                    pos += static_cast<size_t>(written);
                }
            }
        }

        if (detail[0] == '\0') {
            snprintf(detail, sizeof(detail), "anomalia");
        }

        if (res.severity == FaultSeverity::CRITICAL) {
            snprintf(res.message, sizeof(res.message),
                     "Falha critica %s: [%s] -> [%s] (%u L)",
                     detail, rawStr, corrStr, static_cast<unsigned>(res.volumeLiters));
        } else {
            snprintf(res.message, sizeof(res.message),
                     "ECC corrigiu %s: [%s] -> [%s] (%u L)",
                     detail, rawStr, corrStr, static_cast<unsigned>(res.volumeLiters));
        }
    }

    bool eccEnabled_;
    uint8_t lastValidLevel_;
    uint32_t totalCorrections_;
    bool inFaultEvent_;
    uint8_t lastFaultRawMask_;
};

} // namespace galao

#endif // ERROR_CORRECTION_H
