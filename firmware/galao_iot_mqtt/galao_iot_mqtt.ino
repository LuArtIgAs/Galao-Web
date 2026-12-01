#include <WiFi.h>
#include <PubSubClient.h>

#include "config.h"
#include "error_correction.h"
#include "cmd_parser.h"

using namespace galao;

// ============================================================================
// Clientes de rede e objetos de estado
// ============================================================================
WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

SensorDebouncer debouncer(DEBOUNCE_WINDOW);
WaterLevelECC ecc;

// Topicos MQTT montados a partir de MQTT_TOPIC_PREFIX
char topicTelemetry[96];
char topicStatus[96];
char topicCmd[96];
char mqttClientId[48];

// Estado de controle e saida dos LEDs
LedMode ledMode = LedMode::AUTO;
bool manualRed    = false;
bool manualYellow = false;
bool manualGreen  = false;

bool activeRed    = false;
bool activeYellow = false;
bool activeGreen  = false;

// Estado da ultima leitura/avaliacao e temporizadores nao-bloqueantes
ECCResult lastResult;
uint32_t publishIntervalMs      = DEFAULT_PUBLISH_INTERVAL_MS;
uint32_t lastSampleMs           = 0;
uint32_t lastPublishMs          = 0;
uint32_t lastSerialLogMs        = 0;
uint32_t lastWifiRetryMs        = 0;
uint32_t lastMqttReconnectMs    = 0;
bool     forceImmediatePublish  = true;

// Snapshot anterior para detectar mudancas relevantes de estado
uint8_t       prevRawMask       = 0xFF;
uint8_t       prevCorrectedMask = 0xFF;
uint8_t       prevLevelIndex    = 0xFF;
bool          prevWasCorrected  = false;
FaultSeverity prevSeverity      = FaultSeverity::NONE;
bool          prevEccEnabled    = true;
LedMode       prevLedMode       = LedMode::AUTO;
bool          prevActiveRed     = false;
bool          prevActiveYellow  = false;
bool          prevActiveGreen   = false;

// ============================================================================
// Utilitarios auxiliares
// ============================================================================
uint8_t readRawSensorsMask() {
    bool s1 = (digitalRead(IN_PIN_1) == HIGH);
    bool s2 = (digitalRead(IN_PIN_2) == HIGH);
    bool s3 = (digitalRead(IN_PIN_3) == HIGH);
    bool s4 = (digitalRead(IN_PIN_4) == HIGH);
    return packSensors(s1, s2, s3, s4);
}

void applyLedOutputs(const ECCResult& eval) {
    bool r = false;
    bool y = false;
    bool g = false;

    switch (ledMode) {
        case LedMode::AUTO:
            computeAutoLeds(eval.levelIndex, r, y, g);
            break;
        case LedMode::MANUAL:
            r = manualRed;
            y = manualYellow;
            g = manualGreen;
            break;
        case LedMode::OFF:
            r = false;
            y = false;
            g = false;
            break;
    }

    activeRed    = r;
    activeYellow = y;
    activeGreen  = g;

    digitalWrite(OUT_VERMELHO, activeRed    ? HIGH : LOW);
    digitalWrite(OUT_AMARELO,  activeYellow ? HIGH : LOW);
    digitalWrite(OUT_VERDE,    activeGreen  ? HIGH : LOW);
}

void escapeJsonString(const char* src, char* dst, size_t dstCap) {
    if (dstCap == 0) return;
    size_t out = 0;
    for (size_t i = 0; src[i] != '\0' && out + 2 < dstCap; ++i) {
        char c = src[i];
        if (c == '"' || c == '\\') {
            if (out + 2 >= dstCap) break;
            dst[out++] = '\\';
            dst[out++] = c;
        } else if (static_cast<unsigned char>(c) >= 0x20) {
            dst[out++] = c;
        }
    }
    dst[out] = '\0';
}

bool hasSignificantStateChange(const ECCResult& curr) {
    return (curr.rawMask != prevRawMask) ||
           (curr.correctedMask != prevCorrectedMask) ||
           (curr.levelIndex != prevLevelIndex) ||
           (curr.wasCorrected != prevWasCorrected) ||
           (curr.severity != prevSeverity) ||
           (curr.eccEnabled != prevEccEnabled) ||
           (ledMode != prevLedMode) ||
           (activeRed != prevActiveRed) ||
           (activeYellow != prevActiveYellow) ||
           (activeGreen != prevActiveGreen);
}

void recordSnapshot(const ECCResult& curr) {
    prevRawMask       = curr.rawMask;
    prevCorrectedMask = curr.correctedMask;
    prevLevelIndex    = curr.levelIndex;
    prevWasCorrected  = curr.wasCorrected;
    prevSeverity      = curr.severity;
    prevEccEnabled    = curr.eccEnabled;
    prevLedMode       = ledMode;
    prevActiveRed     = activeRed;
    prevActiveYellow  = activeYellow;
    prevActiveGreen   = activeGreen;
}

void printSerialStatus(const ECCResult& curr) {
    char rawStr[5];
    char corrStr[5];
    formatMaskS1toS4(curr.rawMask, rawStr);
    formatMaskS1toS4(curr.correctedMask, corrStr);

    Serial.printf(
        "Bruto[%s] -> Corrigido[%s] | Nivel: %-13s (%2u L / %3u%%) | "
        "LEDs[V:%d A:%d G:%d (%s)] | ECC:%s (%s, total=%lu) | MQTT:%s\n",
        rawStr,
        corrStr,
        levelLabel(curr.levelIndex),
        static_cast<unsigned>(curr.volumeLiters),
        static_cast<unsigned>(curr.percent),
        activeRed ? 1 : 0,
        activeYellow ? 1 : 0,
        activeGreen ? 1 : 0,
        ledModeToString(ledMode),
        curr.eccEnabled ? "ON" : "OFF",
        severityToString(curr.severity),
        static_cast<unsigned long>(curr.totalCorrections),
        mqttClient.connected() ? "OK" : "OFFLINE"
    );
}

// ============================================================================
// Comunicacao MQTT (telemetria, status LWT e recebimento de comandos)
// ============================================================================
void publishOnlineStatus() {
    if (!mqttClient.connected()) return;

    char payload[160];
    IPAddress ip = WiFi.localIP();
    int written = snprintf(
        payload, sizeof(payload),
        "{\"online\":true,\"ip\":\"%u.%u.%u.%u\",\"rssi\":%ld,\"fw\":\"%s\"}",
        ip[0], ip[1], ip[2], ip[3],
        static_cast<long>(WiFi.RSSI()),
        FIRMWARE_VERSION
    );

    if (written > 0 && static_cast<size_t>(written) < sizeof(payload)) {
        mqttClient.publish(topicStatus, payload, true);
    }
}

void publishTelemetry(const ECCResult& curr) {
    if (!mqttClient.connected()) return;

    char escapedMsg[192];
    escapeJsonString(curr.message, escapedMsg, sizeof(escapedMsg));

    const bool lowAlert   = (curr.volumeLiters <= 5);
    const bool emptyAlert = (curr.volumeLiters == 0);

    const uint8_t r0 = (curr.rawMask & 0x01) ? 1 : 0;
    const uint8_t r1 = (curr.rawMask & 0x02) ? 1 : 0;
    const uint8_t r2 = (curr.rawMask & 0x04) ? 1 : 0;
    const uint8_t r3 = (curr.rawMask & 0x08) ? 1 : 0;

    const uint8_t c0 = (curr.correctedMask & 0x01) ? 1 : 0;
    const uint8_t c1 = (curr.correctedMask & 0x02) ? 1 : 0;
    const uint8_t c2 = (curr.correctedMask & 0x04) ? 1 : 0;
    const uint8_t c3 = (curr.correctedMask & 0x08) ? 1 : 0;

    char payload[MQTT_BUFFER_SIZE - 64];
    int written = snprintf(
        payload, sizeof(payload),
        "{"
          "\"volume_liters\":%u,"
          "\"percent\":%u,"
          "\"level_index\":%u,"
          "\"level_label\":\"%s\","
          "\"low_alert\":%s,"
          "\"empty_alert\":%s,"
          "\"sensors_raw\":[%u,%u,%u,%u],"
          "\"sensors_corrected\":[%u,%u,%u,%u],"
          "\"raw_mask\":%u,"
          "\"corrected_mask\":%u,"
          "\"leds\":{\"red\":%u,\"yellow\":%u,\"green\":%u},"
          "\"led_mode\":\"%s\","
          "\"ecc\":{"
            "\"enabled\":%s,"
            "\"was_corrected\":%s,"
            "\"sequence_valid\":%s,"
            "\"severity\":\"%s\","
            "\"total_corrections\":%lu,"
            "\"fault_types\":[\"%s\",\"%s\",\"%s\",\"%s\"],"
            "\"message\":\"%s\""
          "},"
          "\"uptime_s\":%lu,"
          "\"rssi\":%ld,"
          "\"publish_interval_ms\":%lu"
        "}",
        static_cast<unsigned>(curr.volumeLiters),
        static_cast<unsigned>(curr.percent),
        static_cast<unsigned>(curr.levelIndex),
        levelLabel(curr.levelIndex),
        lowAlert ? "true" : "false",
        emptyAlert ? "true" : "false",
        static_cast<unsigned>(r0), static_cast<unsigned>(r1),
        static_cast<unsigned>(r2), static_cast<unsigned>(r3),
        static_cast<unsigned>(c0), static_cast<unsigned>(c1),
        static_cast<unsigned>(c2), static_cast<unsigned>(c3),
        static_cast<unsigned>(curr.rawMask),
        static_cast<unsigned>(curr.correctedMask),
        activeRed ? 1U : 0U,
        activeYellow ? 1U : 0U,
        activeGreen ? 1U : 0U,
        ledModeToString(ledMode),
        curr.eccEnabled ? "true" : "false",
        curr.wasCorrected ? "true" : "false",
        curr.sequenceValid ? "true" : "false",
        severityToString(curr.severity),
        static_cast<unsigned long>(curr.totalCorrections),
        faultTypeToString(curr.faultTypes[0]),
        faultTypeToString(curr.faultTypes[1]),
        faultTypeToString(curr.faultTypes[2]),
        faultTypeToString(curr.faultTypes[3]),
        escapedMsg,
        static_cast<unsigned long>(millis() / 1000UL),
        static_cast<long>(WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0),
        static_cast<unsigned long>(publishIntervalMs)
    );

    if (written > 0 && static_cast<size_t>(written) < sizeof(payload)) {
        if (mqttClient.publish(topicTelemetry, payload, true)) {
            lastPublishMs = millis();
            forceImmediatePublish = false;
        } else {
            Serial.println("[MQTT] Falha ao publicar telemetria.");
        }
    } else {
        Serial.println("[MQTT] Erro: payload excedeu o buffer.");
    }
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
    (void)topic;
    if (length == 0 || length >= MQTT_BUFFER_SIZE) {
        return;
    }

    char buf[MQTT_BUFFER_SIZE];
    memcpy(buf, payload, length);
    buf[length] = '\0';

    RemoteCommand cmd = parseRemoteCommand(
        buf, length, MIN_PUBLISH_INTERVAL_MS, MAX_PUBLISH_INTERVAL_MS
    );

    if (!cmd.validJson) {
        Serial.printf("[MQTT] Comando JSON invalido ignorado: %s\n", buf);
        return;
    }

    bool changed = false;

    if (cmd.hasLedMode) {
        ledMode = cmd.ledMode;
        changed = true;
    }
    if (cmd.hasRed) {
        manualRed = cmd.red;
        changed = true;
    }
    if (cmd.hasYellow) {
        manualYellow = cmd.yellow;
        changed = true;
    }
    if (cmd.hasGreen) {
        manualGreen = cmd.green;
        changed = true;
    }
    if (cmd.hasEccEnabled) {
        ecc.setEccEnabled(cmd.eccEnabled);
        changed = true;
    }
    if (cmd.hasPublishInterval) {
        publishIntervalMs = cmd.publishIntervalMs;
        changed = true;
    }
    if (cmd.hasAction) {
        if (cmd.action == CommandAction::RESET_COUNTERS) {
            ecc.resetCounters();
            changed = true;
        } else if (cmd.action == CommandAction::REFRESH) {
            forceImmediatePublish = true;
        }
    }

    if (changed) {
        uint8_t debouncedMask = debouncer.update(readRawSensorsMask());
        lastResult = ecc.evaluate(debouncedMask);
        applyLedOutputs(lastResult);
        forceImmediatePublish = true;
        Serial.printf("[MQTT] Comando aplicado: %s\n", buf);
    }
}

void maintainConnectivity(uint32_t now) {
    if (WiFi.status() != WL_CONNECTED) {
        if (now - lastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS) {
            lastWifiRetryMs = now;
            Serial.println("[WiFi] Reconectando...");
            WiFi.disconnect(false);
            WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
        }
        return;
    }

    if (!mqttClient.connected()) {
        if (now - lastMqttReconnectMs >= MQTT_RECONNECT_INTERVAL_MS) {
            lastMqttReconnectMs = now;
            Serial.printf("[MQTT] Conectando a %s:%d...\n", MQTT_HOST, MQTT_PORT);

            bool connected = false;
            const char* willPayload = "{\"online\":false}";
            if (strlen(MQTT_USER) > 0) {
                connected = mqttClient.connect(
                    mqttClientId,
                    MQTT_USER,
                    MQTT_PASS,
                    topicStatus,
                    1,
                    true,
                    willPayload
                );
            } else {
                connected = mqttClient.connect(
                    mqttClientId,
                    topicStatus,
                    1,
                    true,
                    willPayload
                );
            }

            if (connected) {
                Serial.println("[MQTT] Conectado com sucesso!");
                mqttClient.subscribe(topicCmd, 1);
                publishOnlineStatus();
                forceImmediatePublish = true;
            } else {
                Serial.printf("[MQTT] Falha (rc=%d). Nova tentativa em 5s.\n", mqttClient.state());
            }
        }
        return;
    }

    mqttClient.loop();
}

// ============================================================================
// Setup e Loop Principal
// ============================================================================
void setup() {
    Serial.begin(115200);
    uint32_t start = millis();
    while (!Serial && (millis() - start < 3000)) {
        delay(10);
    }

    // Configura entradas dos 4 sensores capacitivos com pull-down interno
    pinMode(IN_PIN_1, INPUT_PULLDOWN);
    pinMode(IN_PIN_2, INPUT_PULLDOWN);
    pinMode(IN_PIN_3, INPUT_PULLDOWN);
    pinMode(IN_PIN_4, INPUT_PULLDOWN);

    // Configura saidas dos 3 grupos de LEDs
    pinMode(OUT_VERMELHO, OUTPUT);
    pinMode(OUT_AMARELO,  OUTPUT);
    pinMode(OUT_VERDE,    OUTPUT);
    digitalWrite(OUT_VERMELHO, LOW);
    digitalWrite(OUT_AMARELO,  LOW);
    digitalWrite(OUT_VERDE,    LOW);

    // Monta topicos e ID unico baseado no MAC da ESP32-S3
    snprintf(topicTelemetry, sizeof(topicTelemetry), "%s/telemetry", MQTT_TOPIC_PREFIX);
    snprintf(topicStatus,    sizeof(topicStatus),    "%s/status",    MQTT_TOPIC_PREFIX);
    snprintf(topicCmd,       sizeof(topicCmd),       "%s/cmd",       MQTT_TOPIC_PREFIX);

    uint64_t mac = ESP.getEfuseMac();
    snprintf(mqttClientId, sizeof(mqttClientId), "esp32s3-galao-%04X%08X",
             static_cast<unsigned>((mac >> 32) & 0xFFFF),
             static_cast<unsigned>(mac & 0xFFFFFFFF));

    // Pre-carrega debouncer com leitura inicial para evitar viés de partida
    uint8_t initialMask = readRawSensorsMask();
    debouncer.init(initialMask);
    lastResult = ecc.evaluate(initialMask);
    applyLedOutputs(lastResult);
    recordSnapshot(lastResult);

    // Inicia Wi-Fi (nao bloqueante) e cliente MQTT
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    mqttClient.setServer(MQTT_HOST, MQTT_PORT);
    mqttClient.setBufferSize(MQTT_BUFFER_SIZE);
    mqttClient.setCallback(onMqttMessage);

    Serial.println("====================================================================");
    Serial.println("  Monitoramento IoT de Galao 20L - ESP32-S3 + ECC + MQTT");
    Serial.printf("  Client ID : %s\n", mqttClientId);
    Serial.printf("  Telemetria: %s\n", topicTelemetry);
    Serial.printf("  Status LWT: %s\n", topicStatus);
    Serial.printf("  Comandos  : %s\n", topicCmd);
    Serial.println("====================================================================");
    printSerialStatus(lastResult);
}

void loop() {
    uint32_t now = millis();

    // 1. Mantem conectividade Wi-Fi e MQTT sem travar a leitura local
    maintainConnectivity(now);

    // 2. Amostragem local dos sensores + Debounce + ECC + Acionamento dos LEDs
    if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
        lastSampleMs = now;

        uint8_t rawSample = readRawSensorsMask();
        uint8_t debounced = debouncer.update(rawSample);
        lastResult = ecc.evaluate(debounced);
        applyLedOutputs(lastResult);

        bool stateChanged = hasSignificantStateChange(lastResult);
        if (stateChanged) {
            forceImmediatePublish = true;
            recordSnapshot(lastResult);
            printSerialStatus(lastResult);
            lastSerialLogMs = now;
        } else if (now - lastSerialLogMs >= 2000) {
            lastSerialLogMs = now;
            printSerialStatus(lastResult);
        }
    }

    // 3. Publicacao de telemetria MQTT (imediata em mudancas ou periodica)
    if (mqttClient.connected()) {
        if (forceImmediatePublish || (now - lastPublishMs >= publishIntervalMs)) {
            publishTelemetry(lastResult);
        }
    }
}
