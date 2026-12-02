#ifndef CAPTIVE_PORTAL_H
#define CAPTIVE_PORTAL_H

#include <Arduino.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>

#include "provisioning_logic.h"

namespace galao {

static const char* const NVS_NAMESPACE = "galao_cfg";
static const size_t MAX_SCANNED_NETS = 12;

struct ScannedNetwork {
    char ssid[33];
    int32_t rssi;
    bool open;
};

inline void loadDeviceConfig(
    DeviceConfig& cfg,
    const char* defaultWifiSsid,
    const char* defaultWifiPass,
    const char* defaultMqttHost,
    uint16_t defaultMqttPort,
    const char* defaultMqttUser,
    const char* defaultMqttPass,
    const char* defaultNamespace,
    const char* mac6
) {
    memset(&cfg, 0, sizeof(cfg));

    Preferences prefs;
    prefs.begin(NVS_NAMESPACE, true);

    String nvsSsid = prefs.getString("wifi_ssid", "");
    String nvsPass = prefs.getString("wifi_pass", "");
    String nvsHost = prefs.getString("mqtt_host", "");
    uint16_t nvsPort = prefs.getUShort("mqtt_port", 0);
    String nvsUser = prefs.getString("mqtt_user", "");
    String nvsMqttPass = prefs.getString("mqtt_pass", "");
    String nvsNs = prefs.getString("mqtt_ns", "");
    String nvsName = prefs.getString("dev_name", "");

    prefs.end();

    if (nvsSsid.length() > 0) {
        copyTruncated(cfg.wifiSsid, sizeof(cfg.wifiSsid), nvsSsid.c_str());
        copyTruncated(cfg.wifiPass, sizeof(cfg.wifiPass), nvsPass.c_str());
    } else {
        copyTruncated(cfg.wifiSsid, sizeof(cfg.wifiSsid), defaultWifiSsid);
        copyTruncated(cfg.wifiPass, sizeof(cfg.wifiPass), defaultWifiPass);
    }

    copyTruncated(
        cfg.mqttHost,
        sizeof(cfg.mqttHost),
        nvsHost.length() > 0 ? nvsHost.c_str() : defaultMqttHost
    );
    cfg.mqttPort = (nvsPort > 0) ? nvsPort : defaultMqttPort;

    if (nvsUser.length() > 0 || nvsHost.length() > 0) {
        copyTruncated(cfg.mqttUser, sizeof(cfg.mqttUser), nvsUser.c_str());
        copyTruncated(cfg.mqttPass, sizeof(cfg.mqttPass), nvsMqttPass.c_str());
    } else {
        copyTruncated(cfg.mqttUser, sizeof(cfg.mqttUser), defaultMqttUser);
        copyTruncated(cfg.mqttPass, sizeof(cfg.mqttPass), defaultMqttPass);
    }

    const char* rawNs = nvsNs.length() > 0 ? nvsNs.c_str() : defaultNamespace;
    sanitizeNamespace(rawNs, cfg.mqttNamespace, sizeof(cfg.mqttNamespace));
    sanitizeDeviceName(nvsName.c_str(), mac6, cfg.deviceName, sizeof(cfg.deviceName));
}

inline void saveDeviceConfig(const DeviceConfig& cfg) {
    Preferences prefs;
    if (!prefs.begin(NVS_NAMESPACE, false)) return;
    prefs.putString("wifi_ssid", cfg.wifiSsid);
    prefs.putString("wifi_pass", cfg.wifiPass);
    prefs.putString("mqtt_host", cfg.mqttHost);
    prefs.putUShort("mqtt_port", cfg.mqttPort);
    prefs.putString("mqtt_user", cfg.mqttUser);
    prefs.putString("mqtt_pass", cfg.mqttPass);
    prefs.putString("mqtt_ns", cfg.mqttNamespace);
    prefs.putString("dev_name", cfg.deviceName);
    prefs.end();
}

inline void saveDeviceNameOnly(const char* name) {
    Preferences prefs;
    if (!prefs.begin(NVS_NAMESPACE, false)) return;
    prefs.putString("dev_name", name ? name : "");
    prefs.end();
}

inline void saveWifiOnly(const char* ssid, const char* pass) {
    Preferences prefs;
    if (!prefs.begin(NVS_NAMESPACE, false)) return;
    prefs.putString("wifi_ssid", ssid ? ssid : "");
    prefs.putString("wifi_pass", pass ? pass : "");
    prefs.end();
}

inline void saveMqttNamespaceOnly(const char* ns) {
    Preferences prefs;
    if (!prefs.begin(NVS_NAMESPACE, false)) return;
    prefs.putString("mqtt_ns", ns ? ns : "");
    prefs.end();
}

inline void clearWifiCredentials() {
    Preferences prefs;
    if (!prefs.begin(NVS_NAMESPACE, false)) return;
    prefs.remove("wifi_ssid");
    prefs.remove("wifi_pass");
    prefs.end();
}

class CaptivePortalManager {
public:
    CaptivePortalManager()
        : server_(80),
          active_(false),
          forcedByUser_(false),
          pendingReboot_(false),
          rebootAtMs_(0),
          scannedCount_(0),
          routesRegistered_(false) {
        memset(&cfg_, 0, sizeof(cfg_));
        memset(mac6_, 0, sizeof(mac6_));
        memset(apSsid_, 0, sizeof(apSsid_));
        memset(scanned_, 0, sizeof(scanned_));
    }

    bool isActive() const { return active_; }
    bool isForcedByUser() const { return forcedByUser_; }

    void start(
        const char* apSsid,
        const DeviceConfig& cfg,
        const char* mac6,
        bool forcedByUser
    ) {
        cfg_ = cfg;
        copyTruncated(mac6_, sizeof(mac6_), mac6);
        copyTruncated(apSsid_, sizeof(apSsid_), apSsid);
        forcedByUser_ = forcedByUser;
        pendingReboot_ = false;

        WiFi.mode(WIFI_AP_STA);
        scanNearbyNetworks();
        WiFi.softAP(apSsid_);
        delay(100);

        IPAddress apIp = WiFi.softAPIP();
        dnsServer_.start(53, "*", apIp);

        if (!routesRegistered_) {
            registerRoutes();
            routesRegistered_ = true;
        }
        server_.begin();
        active_ = true;

        Serial.printf(
            "[PORTAL] Captive Portal ativo: Wi-Fi AP '%s' -> http://%u.%u.%u.%u/\n",
            apSsid_,
            apIp[0], apIp[1], apIp[2], apIp[3]
        );
    }

    void stop() {
        if (!active_) return;
        server_.stop();
        dnsServer_.stop();
        WiFi.softAPdisconnect(true);
        WiFi.mode(WIFI_STA);
        active_ = false;
        forcedByUser_ = false;
        pendingReboot_ = false;
        Serial.println("[PORTAL] Captive Portal encerrado.");
    }

    void loop(uint32_t now) {
        if (!active_) return;
        dnsServer_.processNextRequest();
        server_.handleClient();

        if (pendingReboot_ && static_cast<int32_t>(now - rebootAtMs_) >= 0) {
            Serial.println("[PORTAL] Reiniciando ESP32 para aplicar configuracoes...");
            delay(50);
            ESP.restart();
        }
    }

private:
    DNSServer dnsServer_;
    WebServer server_;
    bool active_;
    bool forcedByUser_;
    bool pendingReboot_;
    uint32_t rebootAtMs_;
    DeviceConfig cfg_;
    char mac6_[7];
    char apSsid_[24];
    ScannedNetwork scanned_[MAX_SCANNED_NETS];
    size_t scannedCount_;
    bool routesRegistered_;

    void scanNearbyNetworks() {
        scannedCount_ = 0;
        int n = WiFi.scanNetworks(false, false);
        if (n <= 0) {
            WiFi.scanDelete();
            return;
        }
        for (int i = 0; i < n && scannedCount_ < MAX_SCANNED_NETS; ++i) {
            String s = WiFi.SSID(i);
            if (s.length() == 0) continue;
            bool dup = false;
            for (size_t j = 0; j < scannedCount_; ++j) {
                if (strcmp(scanned_[j].ssid, s.c_str()) == 0) {
                    dup = true;
                    break;
                }
            }
            if (dup) continue;
            copyTruncated(scanned_[scannedCount_].ssid, sizeof(scanned_[scannedCount_].ssid), s.c_str());
            scanned_[scannedCount_].rssi = WiFi.RSSI(i);
            scanned_[scannedCount_].open = (WiFi.encryptionType(i) == WIFI_AUTH_OPEN);
            ++scannedCount_;
        }
        WiFi.scanDelete();
    }

    void registerRoutes() {
        server_.on("/", HTTP_GET, [this]() { handleRoot(nullptr); });
        server_.on("/scan", HTTP_GET, [this]() {
            scanNearbyNetworks();
            server_.sendHeader("Location", "/", true);
            server_.send(302, "text/plain", "");
        });
        server_.on("/save", HTTP_POST, [this]() { handleSave(); });

        auto redirectToRoot = [this]() {
            IPAddress ip = WiFi.softAPIP();
            char url[40];
            snprintf(url, sizeof(url), "http://%u.%u.%u.%u/", ip[0], ip[1], ip[2], ip[3]);
            server_.sendHeader("Location", url, true);
            server_.send(302, "text/plain", "");
        };

        server_.on("/generate_204", HTTP_GET, redirectToRoot);
        server_.on("/hotspot-detect.html", HTTP_GET, redirectToRoot);
        server_.on("/fwlink", HTTP_GET, redirectToRoot);
        server_.on("/ncsi.txt", HTTP_GET, redirectToRoot);
        server_.on("/connecttest.txt", HTTP_GET, redirectToRoot);
        server_.onNotFound(redirectToRoot);
    }

    void handleRoot(const char* errorBanner) {
        char escName[96], escSsid[96], escHost[140], escUser[96], escNs[140];
        char topicPreview[96], escTopic[192], escAp[64];

        escapeHtml(cfg_.deviceName, escName, sizeof(escName));
        escapeHtml(cfg_.wifiSsid, escSsid, sizeof(escSsid));
        escapeHtml(cfg_.mqttHost, escHost, sizeof(escHost));
        escapeHtml(cfg_.mqttUser, escUser, sizeof(escUser));
        escapeHtml(cfg_.mqttNamespace, escNs, sizeof(escNs));
        buildMacTopicPrefix(cfg_.mqttNamespace, mac6_, topicPreview, sizeof(topicPreview));
        escapeHtml(topicPreview, escTopic, sizeof(escTopic));
        escapeHtml(apSsid_, escAp, sizeof(escAp));

        String html;
        html.reserve(4096);
        html += F(
            "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            "<title>Configurar Galão ESP32</title>"
            "<style>"
            "body{font-family:system-ui,-apple-system,sans-serif;background:#0b1220;color:#e2e8f0;margin:0;padding:16px}"
            ".card{max-width:440px;margin:0 auto;background:#111b2e;border:1px solid #24324d;border-radius:16px;padding:18px;box-shadow:0 14px 40px rgba(0,0,0,.45)}"
            "h1{font-size:19px;margin:0 0 4px}p.sub{font-size:13px;color:#94a3b8;margin:0 0 14px}"
            ".meta{font-family:monospace;font-size:12px;background:#0f172a;border:1px solid #1e293b;border-radius:10px;padding:8px 10px;margin-bottom:14px;word-break:break-all}"
            ".err{background:#7f1d1d;color:#fecaca;padding:8px 10px;border-radius:10px;font-size:13px;margin-bottom:12px}"
            "label{display:block;font-size:12px;color:#cbd5e1;margin:10px 0 4px}"
            "input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #334155;background:#0f172a;color:#f8fafc;font-size:14px}"
            ".nets{display:flex;flex-direction:column;gap:6px;margin:8px 0 10px;max-height:170px;overflow:auto}"
            ".net{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:10px;border:1px solid #24324d;background:#0f172a;color:#f8fafc;cursor:pointer;font-size:13px;text-align:left}"
            ".net span{color:#94a3b8;font-size:12px}"
            ".row{display:flex;justify-content:space-between;align-items:center;margin-top:8px}"
            "a.btn,button.sec{background:#1e293b;color:#cbd5e1;border:1px solid #334155;padding:7px 10px;border-radius:8px;font-size:12px;text-decoration:none}"
            "details{margin-top:12px;border-top:1px solid #1e293b;padding-top:10px}"
            "summary{font-size:13px;color:#94a3b8;cursor:pointer}"
            "button.pri{width:100%;margin-top:14px;padding:11px;border:0;border-radius:10px;background:#0284c7;color:#fff;font-size:15px;font-weight:600;cursor:pointer}"
            "</style></head><body><div class='card'>"
        );
        html += F("<h1>Configurar ");
        html += escAp;
        html += F("</h1><p class='sub'>Defina o Wi-Fi e o nome deste galão.</p>");
        html += F("<div class='meta'>MAC: ");
        html += mac6_;
        html += F("<br>Tópico MQTT: ");
        html += escTopic;
        html += F("</div>");

        if (errorBanner && errorBanner[0] != '\0') {
            char escErr[160];
            escapeHtml(errorBanner, escErr, sizeof(escErr));
            html += F("<div class='err'>");
            html += escErr;
            html += F("</div>");
        }

        html += F("<div class='row'><span style='font-size:12px;color:#94a3b8'>Redes Wi-Fi próximas</span>"
                  "<a class='btn' href='/scan'>Atualizar redes</a></div><div class='nets'>");
        if (scannedCount_ == 0) {
            html += F("<div style='font-size:12px;color:#64748b'>Nenhuma rede encontrada.</div>");
        } else {
            for (size_t i = 0; i < scannedCount_; ++i) {
                char escNet[96];
                escapeHtml(scanned_[i].ssid, escNet, sizeof(escNet));
                html += F("<button type='button' class='net' onclick=\"document.getElementById('wifi_ssid').value=this.dataset.s\" data-s=\"");
                html += escNet;
                html += F("\"><strong>");
                html += escNet;
                html += F("</strong><span>");
                html += String(scanned_[i].rssi);
                html += scanned_[i].open ? F(" dBm (aberta)") : F(" dBm");
                html += F("</span></button>");
            }
        }
        html += F("</div><form method='POST' action='/save'>");
        html += F("<label for='wifi_ssid'>Nome da rede Wi-Fi (SSID 2.4 GHz)</label>");
        html += F("<input id='wifi_ssid' name='wifi_ssid' required maxlength='32' value='");
        html += escSsid;
        html += F("'>");

        html += F("<label for='wifi_pass'>Senha do Wi-Fi</label>");
        html += F("<input id='wifi_pass' name='wifi_pass' type='password' maxlength='64' placeholder='Deixe vazio se aberta'>");

        html += F("<label for='device_name'>Nome deste galão na UI</label>");
        html += F("<input id='device_name' name='device_name' maxlength='40' value='");
        html += escName;
        html += F("'>");

        html += F("<details><summary>Configurações avançadas MQTT</summary>");
        html += F("<label for='mqtt_host'>Broker MQTT</label><input id='mqtt_host' name='mqtt_host' maxlength='64' value='");
        html += escHost;
        html += F("'>");
        html += F("<label for='mqtt_port'>Porta TCP MQTT</label><input id='mqtt_port' name='mqtt_port' type='number' min='1' max='65535' value='");
        html += String(cfg_.mqttPort);
        html += F("'>");
        html += F("<label for='mqtt_ns'>Namespace MQTT</label><input id='mqtt_ns' name='mqtt_ns' maxlength='64' value='");
        html += escNs;
        html += F("'>");
        html += F("<label for='mqtt_user'>Usuário MQTT (opcional)</label><input id='mqtt_user' name='mqtt_user' maxlength='32' value='");
        html += escUser;
        html += F("'>");
        html += F("<label for='mqtt_pass'>Senha MQTT (opcional)</label><input id='mqtt_pass' name='mqtt_pass' type='password' maxlength='64' placeholder='Manter em branco para não alterar'>");
        html += F("</details>");

        html += F("<button class='pri' type='submit'>Salvar e conectar</button>");
        html += F("</form></div></body></html>");

        server_.send(200, "text/html; charset=utf-8", html);
    }

    void handleSave() {
        String ssid = server_.arg("wifi_ssid");
        ssid.trim();
        if (ssid.length() == 0) {
            handleRoot("Informe o nome da rede Wi-Fi (SSID).");
            return;
        }

        DeviceConfig next = cfg_;
        copyTruncated(next.wifiSsid, sizeof(next.wifiSsid), ssid.c_str());

        if (server_.hasArg("wifi_pass")) {
            copyTruncated(next.wifiPass, sizeof(next.wifiPass), server_.arg("wifi_pass").c_str());
        }
        if (server_.hasArg("device_name")) {
            sanitizeDeviceName(
                server_.arg("device_name").c_str(),
                mac6_,
                next.deviceName,
                sizeof(next.deviceName)
            );
        }
        if (server_.hasArg("mqtt_host")) {
            String host = server_.arg("mqtt_host");
            host.trim();
            if (host.length() > 0) {
                copyTruncated(next.mqttHost, sizeof(next.mqttHost), host.c_str());
            }
        }
        if (server_.hasArg("mqtt_port")) {
            long port = server_.arg("mqtt_port").toInt();
            if (port >= 1 && port <= 65535) {
                next.mqttPort = static_cast<uint16_t>(port);
            }
        }
        if (server_.hasArg("mqtt_ns")) {
            sanitizeNamespace(
                server_.arg("mqtt_ns").c_str(),
                next.mqttNamespace,
                sizeof(next.mqttNamespace)
            );
        }
        if (server_.hasArg("mqtt_user")) {
            copyTruncated(next.mqttUser, sizeof(next.mqttUser), server_.arg("mqtt_user").c_str());
        }
        if (server_.hasArg("mqtt_pass") && server_.arg("mqtt_pass").length() > 0) {
            copyTruncated(next.mqttPass, sizeof(next.mqttPass), server_.arg("mqtt_pass").c_str());
        }

        saveDeviceConfig(next);
        cfg_ = next;

        char topicOut[96], escTopic[192], escSsid[96];
        buildMacTopicPrefix(cfg_.mqttNamespace, mac6_, topicOut, sizeof(topicOut));
        escapeHtml(topicOut, escTopic, sizeof(escTopic));
        escapeHtml(cfg_.wifiSsid, escSsid, sizeof(escSsid));

        String okHtml;
        okHtml += F("<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>"
                    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                    "<title>Salvo</title><style>body{font-family:system-ui,sans-serif;background:#0b1220;color:#e2e8f0;padding:24px}"
                    ".card{max-width:420px;margin:24px auto;background:#111b2e;border:1px solid #24324d;border-radius:16px;padding:20px}"
                    "code{display:block;margin-top:8px;padding:8px;background:#0f172a;border-radius:8px;word-break:break-all}</style></head><body>"
                    "<div class='card'><h2>Configuração salva!</h2><p>Reiniciando para conectar em <strong>");
        okHtml += escSsid;
        okHtml += F("</strong>.</p><p>Topico deste galao:</p><code>");
        okHtml += escTopic;
        okHtml += F("</code></div></body></html>");

        server_.send(200, "text/html; charset=utf-8", okHtml);
        pendingReboot_ = true;
        rebootAtMs_ = millis() + 1200;
    }
};

} // namespace galao

#endif // CAPTIVE_PORTAL_H
