(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.WaterLevelECCModule = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const NUM_SENSORS = 4;
  const NUM_LEVELS = 5;
  const VALID_MASKS = [0x00, 0x01, 0x03, 0x07, 0x0f];

  const FaultSeverity = Object.freeze({
    NONE: "none",
    CORRECTED: "corrected",
    CRITICAL: "critical",
  });

  const SensorFaultType = Object.freeze({
    NONE: "none",
    FALSE_NEGATIVE: "false_negative",
    FALSE_POSITIVE: "false_positive",
  });

  function packSensors(s1, s2, s3, s4) {
    return (
      (s1 ? 0x01 : 0x00) |
      (s2 ? 0x02 : 0x00) |
      (s3 ? 0x04 : 0x00) |
      (s4 ? 0x08 : 0x00)
    );
  }

  function unpackSensors(mask) {
    const clean = mask & 0x0f;
    return [
      (clean & 0x01) !== 0 ? 1 : 0,
      (clean & 0x02) !== 0 ? 1 : 0,
      (clean & 0x04) !== 0 ? 1 : 0,
      (clean & 0x08) !== 0 ? 1 : 0,
    ];
  }

  function popcount4(mask) {
    let count = 0;
    for (let i = 0; i < NUM_SENSORS; i++) {
      if ((mask & (1 << i)) !== 0) {
        count++;
      }
    }
    return count;
  }

  function isValidSequentialMask(mask) {
    return VALID_MASKS.indexOf(mask & 0x0f) !== -1;
  }

  function formatMaskS1toS4(mask) {
    const clean = mask & 0x0f;
    let out = "";
    for (let i = 0; i < NUM_SENSORS; i++) {
      out += (clean & (1 << i)) !== 0 ? "1" : "0";
    }
    return out;
  }

  function levelLabel(levelIndex) {
    switch (levelIndex) {
      case 0:
        return "Vazio (0%)";
      case 1:
        return "Baixo (~25%)";
      case 2:
        return "Medio (~50%)";
      case 3:
        return "Alto (~75%)";
      case 4:
        return "Cheio (100%)";
      default:
        return "Vazio (0%)";
    }
  }

  function computeAutoLeds(levelIndex) {
    switch (levelIndex) {
      case 0:
        return { red: true, yellow: false, green: false };
      case 1:
        return { red: true, yellow: true, green: false };
      case 2:
        return { red: false, yellow: true, green: false };
      case 3:
        return { red: false, yellow: true, green: true };
      case 4:
        return { red: false, yellow: false, green: true };
      default:
        return { red: true, yellow: false, green: false };
    }
  }

  class WaterLevelECC {
    constructor() {
      this.eccEnabled_ = true;
      this.lastValidLevel_ = 0;
      this.totalCorrections_ = 0;
      this.inFaultEvent_ = false;
      this.lastFaultRawMask_ = 0;
    }

    reset() {
      this.eccEnabled_ = true;
      this.lastValidLevel_ = 0;
      this.resetCounters();
    }

    resetCounters() {
      this.totalCorrections_ = 0;
      this.inFaultEvent_ = false;
      this.lastFaultRawMask_ = 0;
    }

    setEccEnabled(enabled) {
      this.eccEnabled_ = Boolean(enabled);
      if (!this.eccEnabled_) {
        this.inFaultEvent_ = false;
      }
    }

    isEccEnabled() {
      return this.eccEnabled_;
    }

    setLastValidLevel(level) {
      const n = Number(level);
      this.lastValidLevel_ = n >= 0 && n < NUM_LEVELS ? n : 0;
    }

    getLastValidLevel() {
      return this.lastValidLevel_;
    }

    getTotalCorrections() {
      return this.totalCorrections_;
    }

    evaluate(rawMask) {
      const cleanRaw = rawMask & 0x0f;
      const faultTypes = [
        SensorFaultType.NONE,
        SensorFaultType.NONE,
        SensorFaultType.NONE,
        SensorFaultType.NONE,
      ];

      if (!this.eccEnabled_) {
        const count = popcount4(cleanRaw);
        const sequenceValid = cleanRaw === VALID_MASKS[count];
        const severity = sequenceValid
          ? FaultSeverity.NONE
          : FaultSeverity.CORRECTED;
        this.inFaultEvent_ = false;

        const rawStr = formatMaskS1toS4(cleanRaw);
        let message;
        if (sequenceValid) {
          this.lastValidLevel_ = count;
          message =
            "ECC desativado - leitura normal [" +
            rawStr +
            "] (" +
            levelLabel(count) +
            ")";
        } else {
          message =
            "ECC desativado - sequencia inconsistente [" + rawStr + "]";
        }

        return {
          rawMask: cleanRaw,
          correctedMask: cleanRaw,
          levelIndex: count,
          volumeLiters: count * 5,
          percent: count * 25,
          eccEnabled: false,
          wasCorrected: false,
          sequenceValid: sequenceValid,
          severity: severity,
          faultTypes: faultTypes,
          totalCorrections: this.totalCorrections_,
          message: message,
        };
      }

      let targetLevel = 0;
      let severity = FaultSeverity.NONE;
      let validSeq = false;

      switch (cleanRaw) {
        case 0x00:
          targetLevel = 0;
          validSeq = true;
          severity = FaultSeverity.NONE;
          break;
        case 0x01:
          targetLevel = 1;
          validSeq = true;
          severity = FaultSeverity.NONE;
          break;
        case 0x03:
          targetLevel = 2;
          validSeq = true;
          severity = FaultSeverity.NONE;
          break;
        case 0x07:
          targetLevel = 3;
          validSeq = true;
          severity = FaultSeverity.NONE;
          break;
        case 0x0f:
          targetLevel = 4;
          validSeq = true;
          severity = FaultSeverity.NONE;
          break;

        // Falsos negativos unicos
        case 0x05:
          targetLevel = 3;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;
        case 0x0b:
          targetLevel = 4;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;
        case 0x0d:
          targetLevel = 4;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;
        case 0x0e:
          targetLevel = 4;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;
        case 0x06:
          targetLevel = 3;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;

        // Falsos positivos isolados
        case 0x04:
          targetLevel = 0;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;
        case 0x08:
          targetLevel = 0;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;
        case 0x09:
          targetLevel = 1;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;

        // Empate de 1 bit
        case 0x02:
          targetLevel = this.lastValidLevel_ >= 2 ? 2 : 0;
          validSeq = false;
          severity = FaultSeverity.CORRECTED;
          break;

        // Falhas duplas criticas
        case 0x0a: {
          const candidates = [0, 2, 4];
          let bestCand = 0;
          let bestDist = 255;
          for (let i = 0; i < candidates.length; i++) {
            const c = candidates[i];
            const d = Math.abs(c - this.lastValidLevel_);
            if (d < bestDist) {
              bestDist = d;
              bestCand = c;
            }
          }
          targetLevel = bestCand;
          validSeq = false;
          severity = FaultSeverity.CRITICAL;
          break;
        }

        case 0x0c:
          targetLevel = this.lastValidLevel_ >= 3 ? 4 : 0;
          validSeq = false;
          severity = FaultSeverity.CRITICAL;
          break;

        default:
          targetLevel = 0;
          validSeq = false;
          severity = FaultSeverity.CRITICAL;
          break;
      }

      const correctedMask = VALID_MASKS[targetLevel];
      const wasCorrected = !validSeq;

      if (validSeq) {
        this.lastValidLevel_ = targetLevel;
        this.inFaultEvent_ = false;
      } else {
        for (let i = 0; i < NUM_SENSORS; i++) {
          const rawBit = (cleanRaw & (1 << i)) !== 0;
          const corrBit = (correctedMask & (1 << i)) !== 0;
          if (!rawBit && corrBit) {
            faultTypes[i] = SensorFaultType.FALSE_NEGATIVE;
          } else if (rawBit && !corrBit) {
            faultTypes[i] = SensorFaultType.FALSE_POSITIVE;
          }
        }

        if (!this.inFaultEvent_ || cleanRaw !== this.lastFaultRawMask_) {
          this.totalCorrections_++;
          this.inFaultEvent_ = true;
          this.lastFaultRawMask_ = cleanRaw;
        }
      }

      const volumeLiters = targetLevel * 5;
      const percent = targetLevel * 25;
      const message = WaterLevelECC.buildMessage({
        rawMask: cleanRaw,
        correctedMask: correctedMask,
        levelIndex: targetLevel,
        volumeLiters: volumeLiters,
        wasCorrected: wasCorrected,
        severity: severity,
        faultTypes: faultTypes,
      });

      return {
        rawMask: cleanRaw,
        correctedMask: correctedMask,
        levelIndex: targetLevel,
        volumeLiters: volumeLiters,
        percent: percent,
        eccEnabled: true,
        wasCorrected: wasCorrected,
        sequenceValid: validSeq,
        severity: severity,
        faultTypes: faultTypes,
        totalCorrections: this.totalCorrections_,
        message: message,
      };
    }

    static buildMessage(res) {
      const rawStr = formatMaskS1toS4(res.rawMask);
      const corrStr = formatMaskS1toS4(res.correctedMask);

      if (!res.wasCorrected) {
        return (
          "Leitura sequencial valida [" +
          corrStr +
          "] - " +
          res.volumeLiters +
          " L (" +
          levelLabel(res.levelIndex) +
          ")"
        );
      }

      const details = [];
      for (let i = 0; i < NUM_SENSORS; i++) {
        if (res.faultTypes[i] !== SensorFaultType.NONE) {
          const tag =
            res.faultTypes[i] === SensorFaultType.FALSE_NEGATIVE ? "FN" : "FP";
          details.push("S" + (i + 1) + "(" + tag + ")");
        }
      }
      const detailStr = details.length > 0 ? details.join(",") : "anomalia";

      if (res.severity === FaultSeverity.CRITICAL) {
        return (
          "Falha critica " +
          detailStr +
          ": [" +
          rawStr +
          "] -> [" +
          corrStr +
          "] (" +
          res.volumeLiters +
          " L)"
        );
      }
      return (
        "ECC corrigiu " +
        detailStr +
        ": [" +
        rawStr +
        "] -> [" +
        corrStr +
        "] (" +
        res.volumeLiters +
        " L)"
      );
    }
  }

  return {
    NUM_SENSORS,
    NUM_LEVELS,
    VALID_MASKS,
    FaultSeverity,
    SensorFaultType,
    packSensors,
    unpackSensors,
    popcount4,
    isValidSequentialMask,
    formatMaskS1toS4,
    levelLabel,
    computeAutoLeds,
    WaterLevelECC,
  };
});
