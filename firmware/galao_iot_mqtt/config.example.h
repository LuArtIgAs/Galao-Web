#ifndef CONFIG_H
#define CONFIG_H

#include <stdint.h>

// ============================================================================
// Credenciais Wi-Fi opcionais (fallback inicial; em branco abre Captive Portal)
// ============================================================================
#define WIFI_SSID "SEU_WIFI_2.4GHZ"
#define WIFI_PASSWORD "SUA_SENHA_WIFI"

// ============================================================================
// Configuracoes do Broker MQTT
// ============================================================================
// Broker publico padrao para testes rapidos (EMQX). Para uso local ou
// producao, altere para o IP do seu Mosquitto ou broker privado.
#define MQTT_HOST "broker.emqx.io"
#define MQTT_PORT 1883
#define MQTT_USER ""
#define MQTT_PASS ""
#define MQTT_TOPIC_NAMESPACE "ufpb/embarcados"
#define MQTT_TOPIC_PREFIX "ufpb/embarcados/galao20l"
#define USE_MAC_TOPIC 1

// Tamanho do buffer PubSubClient (padrao e 256 B; payloads JSON excedem 256 B)
#define MQTT_BUFFER_SIZE 1024

// ============================================================================
// Pinagem do Hardware (ESP32-S3-DevKit)
// ============================================================================
// 4 Entradas logicas - Sensores capacitivos XKC-Y25-V (do mais baixo ao mais alto)
static const int IN_PIN_1 = 4; // Sensor 1: base (5 L / 25%)
static const int IN_PIN_2 = 5; // Sensor 2: medio-baixo (10 L / 50%)
static const int IN_PIN_3 = 6; // Sensor 3: medio-alto (15 L / 75%)
static const int IN_PIN_4 = 7; // Sensor 4: topo (20 L / 100%)

// 3 Saidas logicas para os grupos de 3 LEDs em paralelo (resistor 330 ohm)
// ATENCAO: No relatorio base, a tabela de montagem cita GPIO 48 e o rascunho de
// firmware cita GPIO 47 para os LEDs vermelhos. Verifique a ligacao fisica na
// sua placa e ajuste abaixo se necessario.
static const int OUT_VERMELHO = 47;
static const int OUT_AMARELO = 38;
static const int OUT_VERDE = 1;

// ============================================================================
// Temporizacao e Filtragem
// ============================================================================
static const uint32_t SAMPLE_INTERVAL_MS = 40;            // Amostragem a cada 40 ms
static const uint8_t DEBOUNCE_WINDOW = 5;                 // Janela de maioria (~200 ms)
static const uint32_t DEFAULT_PUBLISH_INTERVAL_MS = 2000; // Envio periodico padrao
static const uint32_t MIN_PUBLISH_INTERVAL_MS = 250;      // Limite minimo remoto
static const uint32_t MAX_PUBLISH_INTERVAL_MS = 60000;    // Limite maximo remoto
static const uint32_t MQTT_RECONNECT_INTERVAL_MS = 5000;  // Tentativa nao-bloqueante
static const uint32_t WIFI_RETRY_INTERVAL_MS = 10000;     // Retry Wi-Fi nao-bloqueante
static const int PORTAL_BUTTON_PIN = 0;                   // Botao BOOT (3s = portal)
static const uint32_t WIFI_PORTAL_TIMEOUT_MS = 15000;     // Abre AP se Wi-Fi cair 15s
static const uint32_t IDENTIFY_DURATION_MS = 5000;        // Piscar LEDs ao identificar

// Versao do firmware reportada no topico /status
#define FIRMWARE_VERSION "2.1.0"

#endif // CONFIG_H
