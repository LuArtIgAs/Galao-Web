#include <cassert>
#include <cstdio>
#include <cstring>

#include "../firmware/galao_iot_mqtt/config.h"
#include "../firmware/galao_iot_mqtt/error_correction.h"
#include "../firmware/galao_iot_mqtt/cmd_parser.h"
#include "../firmware/galao_iot_mqtt/provisioning_logic.h"

using namespace galao;

static void testAll80TransitionsAndSpecificRules() {
    WaterLevelECC ecc;

    // 1. Testa todas as 16 mascaras x 5 estados prevValid (80 combinacoes)
    for (uint8_t prev = 0; prev < NUM_LEVELS; ++prev) {
        for (uint8_t mask = 0; mask < 16; ++mask) {
            ecc.reset();
            ecc.setLastValidLevel(prev);
            ECCResult r = ecc.evaluate(mask);

            assert(r.rawMask == mask);
            assert(r.eccEnabled == true);
            assert(isValidSequentialMask(r.correctedMask));
            assert(r.levelIndex < NUM_LEVELS);
            assert(r.correctedMask == VALID_MASKS[r.levelIndex]);
            assert(r.volumeLiters == r.levelIndex * 5);
            assert(r.percent == r.levelIndex * 25);

            // Verifica consistencia de faultTypes com rawMask vs correctedMask
            for (uint8_t i = 0; i < NUM_SENSORS; ++i) {
                bool rawBit = ((r.rawMask & (1U << i)) != 0);
                bool corrBit = ((r.correctedMask & (1U << i)) != 0);
                if (!rawBit && corrBit) {
                    assert(r.faultTypes[i] == SensorFaultType::FALSE_NEGATIVE);
                } else if (rawBit && !corrBit) {
                    assert(r.faultTypes[i] == SensorFaultType::FALSE_POSITIVE);
                } else {
                    assert(r.faultTypes[i] == SensorFaultType::NONE);
                }
            }

            if (isValidSequentialMask(mask)) {
                assert(r.sequenceValid == true);
                assert(r.wasCorrected == false);
                assert(r.severity == FaultSeverity::NONE);
                assert(r.correctedMask == mask);
                assert(r.totalCorrections == 0);
                assert(ecc.getLastValidLevel() == r.levelIndex);
            } else {
                assert(r.sequenceValid == false);
                assert(r.wasCorrected == true);
                assert(r.totalCorrections == 1);
                // Nao deve sobrescrever lastValidLevel durante falha
                assert(ecc.getLastValidLevel() == prev);
            }
        }
    }

    // 2. Caso explicito do usuario: S1=1, S2=0, S3=1, S4=0 (0x05 -> "1010")
    for (uint8_t prev = 0; prev < NUM_LEVELS; ++prev) {
        ecc.reset();
        ecc.setLastValidLevel(prev);
        uint8_t raw = packSensors(true, false, true, false);
        assert(raw == 0x05);
        char s[5];
        formatMaskS1toS4(raw, s);
        assert(strcmp(s, "1010") == 0);

        ECCResult r = ecc.evaluate(raw);
        assert(r.correctedMask == 0x07);
        assert(r.levelIndex == 3);
        assert(r.volumeLiters == 15);
        assert(r.percent == 75);
        assert(r.severity == FaultSeverity::CORRECTED);
        assert(r.faultTypes[0] == SensorFaultType::NONE);
        assert(r.faultTypes[1] == SensorFaultType::FALSE_NEGATIVE);
        assert(r.faultTypes[2] == SensorFaultType::NONE);
        assert(r.faultTypes[3] == SensorFaultType::NONE);
    }

    // 3. Outros falsos negativos unicos
    {
        ecc.reset();
        ECCResult r1 = ecc.evaluate(packSensors(true, true, false, true)); // 0x0B
        assert(r1.correctedMask == 0x0F && r1.levelIndex == 4);
        assert(r1.faultTypes[2] == SensorFaultType::FALSE_NEGATIVE);
        assert(r1.severity == FaultSeverity::CORRECTED);

        ecc.reset();
        ECCResult r2 = ecc.evaluate(packSensors(true, false, true, true)); // 0x0D
        assert(r2.correctedMask == 0x0F && r2.levelIndex == 4);
        assert(r2.faultTypes[1] == SensorFaultType::FALSE_NEGATIVE);

        ecc.reset();
        ECCResult r3 = ecc.evaluate(packSensors(false, true, true, true)); // 0x0E
        assert(r3.correctedMask == 0x0F && r3.levelIndex == 4);
        assert(r3.faultTypes[0] == SensorFaultType::FALSE_NEGATIVE);

        ecc.reset();
        ECCResult r4 = ecc.evaluate(packSensors(false, true, true, false)); // 0x06
        assert(r4.correctedMask == 0x07 && r4.levelIndex == 3);
        assert(r4.faultTypes[0] == SensorFaultType::FALSE_NEGATIVE);
    }

    // 4. Falsos positivos isolados
    {
        ecc.reset();
        ECCResult r1 = ecc.evaluate(packSensors(false, false, true, false)); // 0x04
        assert(r1.correctedMask == 0x00 && r1.levelIndex == 0);
        assert(r1.faultTypes[2] == SensorFaultType::FALSE_POSITIVE);

        ecc.reset();
        ECCResult r2 = ecc.evaluate(packSensors(false, false, false, true)); // 0x08
        assert(r2.correctedMask == 0x00 && r2.levelIndex == 0);
        assert(r2.faultTypes[3] == SensorFaultType::FALSE_POSITIVE);

        ecc.reset();
        ECCResult r3 = ecc.evaluate(packSensors(true, false, false, true)); // 0x09
        assert(r3.correctedMask == 0x01 && r3.levelIndex == 1);
        assert(r3.faultTypes[3] == SensorFaultType::FALSE_POSITIVE);
    }

    // 5. Empate temporal 0x02 (somente S2=1)
    {
        ecc.reset();
        ecc.setLastValidLevel(1);
        ECCResult low = ecc.evaluate(0x02);
        assert(low.correctedMask == 0x00 && low.levelIndex == 0);
        assert(low.faultTypes[1] == SensorFaultType::FALSE_POSITIVE);
        assert(low.severity == FaultSeverity::CORRECTED);

        ecc.reset();
        ecc.setLastValidLevel(2);
        ECCResult mid = ecc.evaluate(0x02);
        assert(mid.correctedMask == 0x03 && mid.levelIndex == 2);
        assert(mid.faultTypes[0] == SensorFaultType::FALSE_NEGATIVE);
        assert(mid.severity == FaultSeverity::CORRECTED);
    }

    // 6. Falhas duplas criticas (0x0A e 0x0C)
    {
        const uint8_t expected0A[5] = { 0, 0, 2, 2, 4 };
        for (uint8_t prev = 0; prev < NUM_LEVELS; ++prev) {
            ecc.reset();
            ecc.setLastValidLevel(prev);
            ECCResult r = ecc.evaluate(0x0A);
            assert(r.severity == FaultSeverity::CRITICAL);
            assert(r.levelIndex == expected0A[prev]);
        }

        const uint8_t expected0C[5] = { 0, 0, 0, 4, 4 };
        for (uint8_t prev = 0; prev < NUM_LEVELS; ++prev) {
            ecc.reset();
            ecc.setLastValidLevel(prev);
            ECCResult r = ecc.evaluate(0x0C);
            assert(r.severity == FaultSeverity::CRITICAL);
            assert(r.levelIndex == expected0C[prev]);
        }
    }
}

static void testEccDisabledAndCounterDeduplication() {
    WaterLevelECC ecc;

    // Deduplicacao do contador totalCorrections em leituras continuas (40 ms)
    ECCResult r1 = ecc.evaluate(0x05);
    ECCResult r2 = ecc.evaluate(0x05);
    ECCResult r3 = ecc.evaluate(0x05);
    assert(r1.totalCorrections == 1);
    assert(r2.totalCorrections == 1);
    assert(r3.totalCorrections == 1);

    // Transicao para outra falha incrementa
    ECCResult r4 = ecc.evaluate(0x08);
    assert(r4.totalCorrections == 2);

    // Retorno ao normal e nova entrada em falha incrementa novamente
    ECCResult r5 = ecc.evaluate(0x03);
    assert(r5.totalCorrections == 2);
    ECCResult r6 = ecc.evaluate(0x05);
    assert(r6.totalCorrections == 3);

    ecc.resetCounters();
    assert(ecc.getTotalCorrections() == 0);

    // Modo ECC desativado
    ecc.setEccEnabled(false);
    ECCResult offBad = ecc.evaluate(0x05);
    assert(offBad.eccEnabled == false);
    assert(offBad.correctedMask == 0x05);
    assert(offBad.levelIndex == 2); // popcount(0b0101) = 2
    assert(offBad.wasCorrected == false);
    assert(offBad.sequenceValid == false);
    assert(offBad.severity == FaultSeverity::CORRECTED);
    assert(offBad.totalCorrections == 0);

    ECCResult offGood = ecc.evaluate(0x07);
    assert(offGood.sequenceValid == true);
    assert(offGood.severity == FaultSeverity::NONE);
    assert(offGood.levelIndex == 3);
}

static void testDebouncerAndLeds() {
    SensorDebouncer deb(5);
    // Init com 0x07 evita viés para 0000 no arranque
    deb.init(0x07);
    // 1 amostra com glitch em S4 e queda em S2 deve ser rejeitada
    assert(deb.update(0x0D) == 0x07);
    // Limpa janela com 0x07 antes de testar transicao limpa para 0x0F
    assert(deb.update(0x07) == 0x07);
    assert(deb.update(0x07) == 0x07);
    assert(deb.update(0x07) == 0x07);
    assert(deb.update(0x07) == 0x07);

    // Mudanca sustentada (3 de 5 amostras) para 0x0F deve passar na 3a amostra
    assert(deb.update(0x0F) == 0x07);
    assert(deb.update(0x0F) == 0x07);
    assert(deb.update(0x0F) == 0x0F);

    // Tabela de LEDs do Briefing.md
    bool r, y, g;
    computeAutoLeds(0, r, y, g); assert(r && !y && !g);
    computeAutoLeds(1, r, y, g); assert(r && y && !g);
    computeAutoLeds(2, r, y, g); assert(!r && y && !g);
    computeAutoLeds(3, r, y, g); assert(!r && y && g);
    computeAutoLeds(4, r, y, g); assert(!r && !y && g);
}

static void testCommandParser() {
    // Comando completo valido
    const char* full =
        "{\"led_mode\":\"manual\",\"leds\":{\"red\":1,\"yellow\":false,\"green\":true},"
        "\"ecc_enabled\":false,\"publish_interval_ms\":500,\"action\":\"reset_counters\"}";
    RemoteCommand c1 = parseRemoteCommand(full, strlen(full), 250, 60000);
    assert(c1.validJson == true);
    assert(c1.hasLedMode && c1.ledMode == LedMode::MANUAL);
    assert(c1.hasRed && c1.red == true);
    assert(c1.hasYellow && c1.yellow == false);
    assert(c1.hasGreen && c1.green == true);
    assert(c1.hasEccEnabled && c1.eccEnabled == false);
    assert(c1.hasPublishInterval && c1.publishIntervalMs == 500);
    assert(c1.hasAction && c1.action == CommandAction::RESET_COUNTERS);

    // Clamping de intervalo e objetos desconhecidos aninhados
    const char* clampJson =
        "{\"extra\":{\"red\":1,\"arr\":[1,2,\"x\"]},\"publish_interval_ms\":10,\"led_mode\":\"off\"}";
    RemoteCommand c2 = parseRemoteCommand(clampJson, strlen(clampJson), 250, 60000);
    assert(c2.validJson == true);
    assert(!c2.hasRed); // 'red' estava dentro de 'extra', nao deve afetar!
    assert(c2.hasPublishInterval && c2.publishIntervalMs == 250);
    assert(c2.hasLedMode && c2.ledMode == LedMode::OFF);

    const char* clampHigh = "{\"publish_interval_ms\":999999,\"action\":\"refresh\"}";
    RemoteCommand c3 = parseRemoteCommand(clampHigh, strlen(clampHigh), 250, 60000);
    assert(c3.validJson == true);
    assert(c3.hasPublishInterval && c3.publishIntervalMs == 60000);
    assert(c3.hasAction && c3.action == CommandAction::REFRESH);

    // Novos comandos de identificacao, nome, Wi-Fi e portal AP
    const char* provIdentify = "{\"action\":\"identify\",\"device_name\":\"Galao Principal\"}";
    RemoteCommand p1 = parseRemoteCommand(provIdentify, strlen(provIdentify));
    assert(p1.validJson == true);
    assert(p1.hasAction && p1.action == CommandAction::IDENTIFY);
    assert(p1.hasDeviceName && strcmp(p1.deviceName, "Galao Principal") == 0);

    // Teste UTF-8 direto + acoes wifi_portal / reset_wifi + campos wifi/namespace
    const char* provUtf8 = "{\"action\":\"wifi_portal\",\"name\":\"Galão Copa\",\"wifi_ssid\":\"MinhaRede\",\"wifi_pass\":\"Senha123\",\"mqtt_namespace\":\"ufpb/bloco_a\"}";
    RemoteCommand p2 = parseRemoteCommand(provUtf8, strlen(provUtf8));
    assert(p2.validJson == true);
    assert(p2.hasAction && p2.action == CommandAction::WIFI_PORTAL);
    assert(p2.hasDeviceName && strcmp(p2.deviceName, "Galão Copa") == 0);
    assert(p2.hasWifiSsid && strcmp(p2.wifiSsid, "MinhaRede") == 0);
    assert(p2.hasWifiPass && strcmp(p2.wifiPass, "Senha123") == 0);
    assert(p2.hasMqttNamespace && strcmp(p2.mqttNamespace, "ufpb/bloco_a") == 0);

    const char* provReset = "{\"action\":\"reset_wifi\",\"device_name\":\"Lab 02\"}";
    RemoteCommand p3 = parseRemoteCommand(provReset, strlen(provReset));
    assert(p3.validJson == true);
    assert(p3.hasAction && p3.action == CommandAction::RESET_WIFI);
    assert(p3.hasDeviceName && strcmp(p3.deviceName, "Lab 02") == 0);

    // JSON malformado deve ser rejeitado com segurança
    const char* badInputs[] = {
        "",
        "{",
        "{\"led_mode\":\"manual\"",
        "[]",
        "\"hello\"",
        "{\"led_mode\":\"manual\"} trailing",
        "{\"ecc_enabled\":tru}",
        "{\"leds\":{\"red\":1"
    };
    for (size_t i = 0; i < sizeof(badInputs) / sizeof(badInputs[0]); ++i) {
        RemoteCommand bad = parseRemoteCommand(badInputs[i], strlen(badInputs[i]));
        assert(bad.validJson == false);
        assert(!bad.anyFieldSet());
    }
}

static void testProvisioningLogic() {
    char buf[96];

    // MAC suffix de 6 hex chars (bytes 3..5 de efuseMac: b3=A1, b4=B2, b5=C3)
    formatMacSuffix6(0xC3B2A1112233ULL, buf, sizeof(buf));
    assert(strcmp(buf, "A1B2C3") == 0);

    // Namespace: sanitize & extract
    extractNamespaceFromPrefix("/ufpb/embarcados/galao20l/", buf, sizeof(buf));
    assert(strcmp(buf, "ufpb/embarcados") == 0);

    sanitizeNamespace(" /empresa/+invalido ", buf, sizeof(buf));
    assert(strcmp(buf, "ufpb/embarcados") == 0);

    sanitizeNamespace("  /ufpb/copa/  ", buf, sizeof(buf));
    assert(strcmp(buf, "ufpb/copa") == 0);

    // Prefixo MAC + AP SSID
    buildMacTopicPrefix("/ufpb/embarcados/", "A1B2C3", buf, sizeof(buf));
    assert(strcmp(buf, "ufpb/embarcados/galao-A1B2C3") == 0);

    buildApSsid("A1B2C3", buf, sizeof(buf));
    assert(strcmp(buf, "Galao-A1B2C3") == 0);

    // Placeholder Wi-Fi SSID
    assert(isPlaceholderWifiSsid(nullptr) == true);
    assert(isPlaceholderWifiSsid("") == true);
    assert(isPlaceholderWifiSsid("   ") == true);
    assert(isPlaceholderWifiSsid("SEU_WIFI_2.4GHZ") == true);
    assert(isPlaceholderWifiSsid("MinhaRede24") == false);

    // Device name (preserva UTF-8, remove controle, fallback MAC)
    sanitizeDeviceName("  Galão Copa \n", "A1B2C3", buf, sizeof(buf));
    assert(strcmp(buf, "Galão Copa") == 0);

    sanitizeDeviceName("   ", "A1B2C3", buf, sizeof(buf));
    assert(strcmp(buf, "Galao A1B2C3") == 0);

    // HTML escape & overflow-safe
    escapeHtml("<script>\"a&b'c</script>", buf, sizeof(buf));
    assert(strcmp(buf, "&lt;script&gt;&quot;a&amp;b&#39;c&lt;/script&gt;") == 0);

    char tiny[8];
    escapeHtml("<<<", tiny, sizeof(tiny));
    assert(strcmp(tiny, "&lt;") == 0);

    // Identify LED blink window
    assert(computeIdentifyLeds(0, 5000, 220) == true);
    assert(computeIdentifyLeds(220, 5000, 220) == false);
    assert(computeIdentifyLeds(440, 5000, 220) == true);
    assert(computeIdentifyLeds(5000, 5000, 220) == false);
    assert(computeIdentifyLeds(5100, 5000, 220) == false);

    // Validacao de senha WPA2 do AP local (minimo 8 caracteres)
    assert(isValidApPassword(nullptr) == false);
    assert(isValidApPassword("") == false);
    assert(isValidApPassword("1234567") == false);
    assert(isValidApPassword("12345678") == true);
    assert(isValidApPassword("galao1234") == true);

    // Selecao de candidatos de broker local no modo AP (sem duplicar primaryHost)
    selectApBrokerCandidate("192.168.4.2", 192, 168, 4, 2, 4, 0, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.2") == 0);
    selectApBrokerCandidate("192.168.4.2", 192, 168, 4, 2, 4, 1, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.3") == 0);
    selectApBrokerCandidate("192.168.4.2", 192, 168, 4, 2, 4, 2, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.4") == 0);
    selectApBrokerCandidate("192.168.4.2", 192, 168, 4, 2, 4, 3, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.2") == 0);

    // Primary fora da faixa entra primeiro e depois varre 2..3
    selectApBrokerCandidate("192.168.4.10", 192, 168, 4, 2, 3, 0, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.10") == 0);
    selectApBrokerCandidate("192.168.4.10", 192, 168, 4, 2, 3, 1, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.2") == 0);
    selectApBrokerCandidate("192.168.4.10", 192, 168, 4, 2, 3, 2, buf, sizeof(buf));
    assert(strcmp(buf, "192.168.4.3") == 0);
}

static void dumpParityJson() {
    WaterLevelECC ecc;
    printf("{\n  \"transitions\": [\n");
    bool first = true;
    for (uint8_t prev = 0; prev < NUM_LEVELS; ++prev) {
        for (uint8_t mask = 0; mask < 16; ++mask) {
            ecc.reset();
            ecc.setLastValidLevel(prev);
            ECCResult r = ecc.evaluate(mask);
            if (!first) printf(",\n");
            first = false;
            printf(
                "    {\"prev\":%u,\"raw\":%u,\"corr\":%u,\"lvl\":%u,"
                "\"vol\":%u,\"pct\":%u,\"wasCorr\":%s,\"seqValid\":%s,"
                "\"sev\":\"%s\",\"faults\":[\"%s\",\"%s\",\"%s\",\"%s\"]}",
                static_cast<unsigned>(prev),
                static_cast<unsigned>(r.rawMask),
                static_cast<unsigned>(r.correctedMask),
                static_cast<unsigned>(r.levelIndex),
                static_cast<unsigned>(r.volumeLiters),
                static_cast<unsigned>(r.percent),
                r.wasCorrected ? "true" : "false",
                r.sequenceValid ? "true" : "false",
                severityToString(r.severity),
                faultTypeToString(r.faultTypes[0]),
                faultTypeToString(r.faultTypes[1]),
                faultTypeToString(r.faultTypes[2]),
                faultTypeToString(r.faultTypes[3])
            );
        }
    }
    printf("\n  ],\n  \"leds\": [\n");
    for (uint8_t lvl = 0; lvl < NUM_LEVELS; ++lvl) {
        bool r = false, y = false, g = false;
        computeAutoLeds(lvl, r, y, g);
        printf("    {\"lvl\":%u,\"red\":%s,\"yellow\":%s,\"green\":%s}%s\n",
               static_cast<unsigned>(lvl),
               r ? "true" : "false",
               y ? "true" : "false",
               g ? "true" : "false",
               (lvl + 1 < NUM_LEVELS) ? "," : "");
    }
    printf("  ]\n}\n");
}

int main(int argc, char** argv) {
    testAll80TransitionsAndSpecificRules();
    testEccDisabledAndCounterDeduplication();
    testDebouncerAndLeds();
    testCommandParser();
    testProvisioningLogic();

    if (argc > 1 && strcmp(argv[1], "--dump-table") == 0) {
        dumpParityJson();
    } else {
        printf("PASS: Todos os testes C++ (ECC 80 estados, Debouncer, LEDs, Parser, Provisioning) passaram!\n");
    }
    return 0;
}
